---
title: The C library
description: The Mikros C library is musl with a layer that carries out Linux system calls with kernel and MIDL calls, starts programs and keeps the descriptor table. This page gives its model and its start.
---

## Overview

The C library of Mikros is musl 1.2.5 with a layer below it, the package `mikros-libc`. Musl makes every system call with a Linux x86-64 number, and the layer takes each in one function, `__mikros_syscall`, and carries it out with kernel calls and MIDL calls to the process manager, the file servers and the services. The layer also receives the startup transfer, keeps the table of descriptors that C programs use, and exports functions that give a program the handles behind its descriptors.

The layer is built twice. `libc.slib` is linked with musl into every static program. With the feature `shared` it is `libc.dlib`, the shared library that is also the dynamic linker. It is written in Rust without the standard library, on [`mikros-rt`](../index.md), which gives it the startup receiver, the MIDL interfaces and the system calls. Programs written in C, C++ or Rust with the [standard library](../std/index.md) start in it.

The page depends on the [startup transfer](../index.md#starting-through-the-c-library), the [process manager](../../processmgr/index.md), whose `Launcher` the layer calls for processes, and the file servers named by [manifests](../../manifests/index.md) and [services](../../services/index.md). Musl itself, with its patches, is the port `musl`, which [the ports chapter](../../ports/runtime.md#musl) describes. The syscalls, the exported functions, the constants and the errors are in the [reference](reference.md).

## Model

### The layers

| Layer | Holds |
|---|---|
| The program | C, C++ or Rust code |
| musl | The standard C functions, which call the layer for everything that the system does |
| The Mikros layer | The system calls of musl, the program's start, the descriptor table, namespace paths, threads, signals and the exported `mikros_*` functions |
| `mikros-rt` | The startup receiver, MIDL interfaces and the kernel's system calls |
| The kernel | Handles, channels, memory objects, ports, timers and threads |

### The modules of the layer

| Area | Page | Modules |
|---|---|---|
| Start, startup handles, ABI | this page | `start`, `startup`, `abi`, `crt1.S`, the ABI note |
| Dynamic libraries | this page | `library` |
| Descriptors, memory descriptors, terminals | [Descriptors](descriptors.md) | `fd`, `memfd`, `terminal` |
| Files, folders, paths | [Files](files.md) | `fs`, `files`, `stat`, `dir`, `io` |
| Memory, threads, time | [Memory, threads and time](memory.md) | `privmap`, `thread`, `futex`, `clock`, `affinity` |
| Polling, timers, signals | [Events](events.md) | `poll`, `epoll`, `timerfd`, `signal` |
| Processes, services, users | [Processes](processes.md) | `process`, `spawn`, `services`, `users`, `uname`, `sysinfo` |
| Dispatch, errors | [reference](reference.md) | `syscall`, `errno`, `lock` |

### Errors

A call returns a result or the negated error number, as the Linux system calls do. The numbers are the Linux numbers of musl (`ENOENT` is 2, `ENOSYS` is 38). A kernel or MIDL status becomes an error number by a fixed table that the [reference](reference.md) lists, and a file server's error by another. A call that finds no handler for a syscall number returns `ENOSYS`.

### Locks

The layer's locks spin until they take the state, without yielding. They guard short sections of tables, the table of threads and the table of children among them.

## Behavior

### Program start

A program starts at `_start` of `crt1.o`, which clears the frame pointer and calls `__mikros_start` with the bootstrap handle and the address of `main`. How the transfer is received, and how the arguments, the environment and the auxiliary vector are made from it, [the runtime page](../index.md#starting-through-the-c-library) describes. This page adds the order in which the layer installs what it received, and the two builds.

```mermaid
flowchart TD
    A["__mikros_start: align the stack, relocate"] --> B["receive the transfer"]
    B -- "refused" --> X["exit 127"]
    B --> C["set the process and the thread, keep the first thread's handle and the process manager's connection"]
    C --> D["install the clocks, then the descriptors"]
    D --> E["install the namespace, the working folder, the umask, the user, the app ID, the library search"]
    E --> F["read the arguments"]
    F -- "missing or malformed" --> X
    F --> G["make 16 random bytes and the entry address"]
    G --> H["keep the other startup handles, forget the transfer"]
    H --> I["make the program's terminal the controlling terminal"]
    I --> J["__libc_start_main with the vector"]
    J --> K["exit with what main returned"]
```

The steps in order:

1. The runtime receives the transfer; a refusal ends the process with 127.
2. The layer takes the kernel object ID of the first thread (1 when it cannot be read) and records the process and thread for the system calls, stores the first thread's handle (the entry in the table of threads appears when musl first calls `set_tid_address`), and installs the process ID, the parent and the `Launcher` of the process manager.
3. It installs the clocks (the process and thread handles, the directory connection, the clock page and the time page, when the transfer has them), then the descriptors.
4. It installs the namespace, the working folder, the umask, the user, the app ID and the library search (the bundle and the program path).
5. A process whose app ID starts with `system.` is marked as a system process.
6. It builds the arguments; a missing or malformed `arguments` object ends the process with 127. It takes 16 random bytes for the auxiliary vector.
7. The entry address is the program's base plus `e_entry`, read from the program's ELF header.
8. It keeps the startup handles that the descriptors did not take, forgets the transfer so that the handles in it stay open, and, when descriptor 0 is a terminal and the process leads its session, makes the terminal its controlling one; an error there is ignored.
9. `run` calls musl's `__libc_start_main` with `main`, `argc` and `argv`, with no initializer or finalizer arguments, and ends the process with the value that it returns.

The vector that musl gets is `argc`, the `argv` pointers and a null, the `envp` pointers and a null, and the auxiliary pairs `AT_PHDR`, `AT_PHENT` (56), `AT_PHNUM`, `AT_PAGESZ` (4096), `AT_BASE` (the interpreter's base), `AT_ENTRY`, `AT_UID`, `AT_EUID`, `AT_GID` and `AT_EGID` (all 0), `AT_RANDOM` (16 bytes) and `AT_NULL`.

### Static and shared builds

`libc.slib` has the whole start above in `__mikros_start`, which relocates the image first, so that the relocation does not wait for the transfer.

`libc.dlib` is the dynamic linker; the system image carries a copy of it as `ld-mikros.dlib`, the interpreter that programs name. The linker saves the bootstrap handle and calls `__mikros_dynamic_start`, which does the receive and returns the vector; it then jumps to the program's entry with `EDI` 0. The program's own `__mikros_start` only runs `run`. The vector is null until the receive has stored it, and the shared `__mikros_start` takes no part in it and does not guard against a call before it. `__mikros_system_process` tells the linker whether the process is a system process, so that it leaves out the library search path of the environment for system components.

### The startup handles

The handles of a transfer that no descriptor took stay with the layer in a list, with a role and an `id`. `mikros_take_startup_handle(role, id)` removes the first handle with that role and `id` and returns it, once; later calls and a handle that the process never had return 0. The directory connection is kept apart and is not in the list; `mikros_directory`, `mikros_launcher` and `mikros_process_self` give the process's directory connection, its `Launcher` and its own process handle, which the layer never closes. [The reference](reference.md#exported-functions) lists them.

### Dynamic libraries

A dynamic library is named by a bare file name or by `<id>:<path>`. The name `<id>:<path>` is the file `<id>/<path>.dlib`; its parts are not empty, are not `.` or `..`, hold no `:`, and the ID holds no `/`. The linker looks in this order:

1. The folders of `LD_LIBRARY_PATH`, unless the process is a system process.
2. The `DT_RUNPATH` entries of the object that needs the library, only those that start with `$ORIGIN` or `${ORIGIN}`, contain no other `$`, and stay within the program's package. The origin of the main program is the path that it started from. A process with no bundle has none.
3. The `libraries` folder of the package, `__mikros_library_path`.
4. For a bare name, `/system/libraries`; for `<id>:<path>`, `/libraries`.

`__mikros_runpath`, `__mikros_library_path` and `__mikros_library_file` give these results to the linker, and write a result only when it fits the buffer; the return value is the length that it needs. The loading of the files is in the linker patches of musl and not in this layer.

### The ABI level

An image carries the note `.note.mikros.abi`, whose descriptor holds two numbers, the lowest ABI level that it needs and the level that it was built for; the toolchain links `crti.o` with it into every program and library, and into this library. The note of this library has 0 and 0. `mikros_abi_level` returns 0, the level of the running system, and the loader refuses an image whose lowest level is above it.

## Invariants

- Every system call of musl goes through `__mikros_syscall`; a number without a handler gives `ENOSYS`.
- The layer has no `brk`: it returns 0, and `malloc` maps memory.
- The transfer's handles are never closed: the layer forgets the transfer, so that the handles that it installed or kept stay open.
- Descriptors 0, 1 and 2 are never used by an `open` while the process lacks them (see [Descriptors](descriptors.md)).

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The program does not start | The transfer is refused, or `arguments` is missing or malformed | The process ends with 127 before `main` | Start it through the process manager |
| `arguments` too long | The object holds more than 1 MiB and its counts need more | The first 1 MiB is read and the parse fails: exit 127 | Start with fewer arguments |
| A startup handle is taken twice | `mikros_take_startup_handle` called again for the same role and `id` | 0 | None: the first caller owns the handle |
| A library is not found | No directory of the search has it | The linker's error | Install the library in a place of the search |

## Security considerations

The layer runs in the process and has the authority of the handles it received; it gives a program no more. A path reaches only the namespace entries the process has. A mapping that is both writable and executable is refused with `EACCES`, and `mprotect` refuses execute over the read-only private file mappings that the layer tracks; shared file mappings are not tracked. A signal or a kill to another process goes through the process manager, which decides. The layer's functions that return handles duplicate them with the same rights.
