---
title: Init
description: Init is the first program of user space and starts the process manager and the service manager. This page explains what it receives from the kernel, its steps and failures, and what it watches after.
---

## Overview

`init` is the one program that the kernel starts itself. It runs on the runtime `mikros-rt`, without the standard library, from the boot module `init`. It loads the process manager `processmgr` from the boot image and starts it, registers with it as process 1, and asks it to start the service manager. It then waits for either of the two to end. When one ends, init logs it and exits with code 1, and the kernel panics. When a step of the start fails, init logs the step and sleeps for ever.

Init serves no protocol, and no other program calls it. It depends on the kernel's [startup message and handles](../../kernel/startup/reference.md#the-startup-message), on the libraries `mikros-bootimage` and `mikros-loader`, and on the process manager's interfaces `ManagerBootstrap` and `InitBootstrap`. The [reference](reference.md) lists the handles, the messages, the constants and the log lines.

## Model

### Init as a component

The package `init` is a `core` component of the boot image, built on `mikros-rt` (`runtime = "rt"`). Its metadata sets `path = "init"`, so its member name in the boot image is `init`, the path that the kernel looks for. Its build script links it without position independence, because the kernel starts only a static executable and refuses an image with an interpreter, a dynamic section or thread-local storage, as [Kernel start-up](../../kernel/startup/index.md#loading-and-starting-init) says. The kernel gives init's only thread a stack of 256 KiB, with a page below it that cannot be accessed, as [Constants](../../kernel/startup/reference.md#constants) lists. The 8 MiB stack in the sections below is the one that the loader gives the process manager.

### What init receives from the kernel

The kernel starts init with its bootstrap channel as the first argument. The channel holds one message, the startup message, with the handles listed in [The startup handles](../../kernel/startup/reference.md#the-startup-handles). The runtime reads the message, closes the channel and calls `main` with a `Startup`, as [Program start and the runtime](../runtime/index.md) describes. A message that does not decode ends init with exit code -1 before `main` runs, and with no log line, because the runtime sets the log handle only after the message has decoded.

Init uses every startup handle except the thread handle, which it never uses. It keeps all of them, and it gives out duplicates of the ones it uses, the framebuffer handle among them when the message has one. From the message it reads the size of the boot image, the command line, the number of memory map entries and the framebuffer geometry, for the first log lines and for the process manager's command line. It does not read the firmware table address, the architecture, the boot time, the framebuffer's PCI function or the `DMA_ISOLATED` flag. The service manager gets them anyway, because init copies the whole message into the platform information object. The [reference](reference.md#handles-received) says what each handle is used for.

### The two managers

The process manager is the one process that init loads itself, from the boot image, with the library `mikros-loader`. The service manager is the other: init asks the process manager to start it, and gives it the handles that only init has. Init keeps one handle to each of the two processes, and nothing restarts either.

## Behavior

### The start

```mermaid
flowchart TD
    A["The runtime reads the startup message"] -- "it does not decode" --> X1["Return -1 before main, with no log line: the kernel panics"]
    A --> B["Log init started, and the framebuffer"]
    B --> C["Map the boot image read-only, find the module processmgr"]
    C -- "map fails, index not valid, no such module" --> F["Log the failure, then sleep for ever"]
    C --> D["Copy the module into a new memory object"]
    D -- "mem_create or mem_write fails" --> F
    D --> E["process_create in the root budget"]
    E -- "fails" --> F
    E --> G["Loader: check the image, map its segments and its stack"]
    G -- "a check or a mapping fails" --> F
    G --> H["thread_create, make the ManagerBootstrap channel"]
    H -- "fails" --> F
    H --> I["process_start: the process manager runs and waits for Start"]
    I -- "fails" --> F
    I --> J["Duplicate handles, make the InitBootstrap channel"]
    J -- "fails: the process manager sees its channel close and exits" --> F
    J --> K["Write Start, then close the channel"]
    K -- "the write fails" --> F
    K --> L["Call Register"]
    L -- "refused, or the channel is closed" --> F
    L -- "no reply" --> W["Blocked in the call, no deadline, nothing is watched"]
    L --> M["Make the platform information, build the handle list"]
    M -- "fails" --> F
    M --> N["Call StartServiceManager"]
    N -- "refused, or the channel is closed" --> F
    N -- "no reply" --> W
    N --> O["Log the service manager's process ID, close the InitBootstrap channel"]
    O --> P["Make a port, wait for TERMINATED on both processes"]
    P -- "the port or a wait fails" --> F2["Log a line of its own, not in the step form, then sleep for ever"]
    P --> Q["port_wait, no deadline"]
    Q -- "a packet of a manager" --> X2["Log it, process_exit 1: the kernel panics"]
    Q -- "the wait fails, or another packet" --> Q
```

A failed step of the start is logged as `<step> failed: <reason>`, with the steps and reasons that the [reference](reference.md#log-lines) lists. A failure to watch the managers is logged with its own text, which the reference lists too. Init does not stop or undo what it started when a step fails.

1. The runtime reads the startup message as the previous section says. `main` logs `init started` with the number of memory map entries, the size of the boot image and the command line, and, when the message has a framebuffer, a second line with its width, height and physical address.
2. `member` maps the whole boot image object read-only into init, reads its index with `mikros-bootimage`, copies the contents of the module `processmgr` to a vector on init's heap and unmaps the image. A failed mapping, an index that is not valid and a missing module are three failures; the last two both give `not found`.
3. `load` creates a memory object of the size of the module rounded up to 4096 bytes, writes the copy into it, and creates the process `processmgr` in the root budget. The memory object is the `shared` object of the loader.
4. The loader checks the image and maps its segments and the main thread's stack into the new process, as the next two sections say.
5. Init creates the thread `processmgr` in the new process and a channel of the protocol `ManagerBootstrap`. It starts the process with the entry point of the image, the top of the stack, the server end of the channel as the argument, and 0 as the second argument. The server end moves into the process manager's handle table. From here the process manager runs and waits for a `Start` message on its bootstrap channel.
6. Init duplicates the process handle, to watch it later, makes a channel of the protocol `InitBootstrap`, and builds `ManagerStartup`: the process and thread handles of the process manager move into it, the server end of `InitBootstrap` moves into it, and duplicates of init's own process, the root budget, the boot image, the clock page and the log go into it, all with the rights of the originals. The command line is the kernel's, with bytes that are not UTF-8 replaced and cut to at most 4096 bytes at a character boundary.
7. Init writes `Start` on the `ManagerBootstrap` channel. `Start` has no reply. The client end is dropped after the write, which closes the channel, and the process manager waits for that.
8. Init calls `Register` with no deadline. The call is answered when the process manager has made its own executor and its file system over the boot image, and serves init's channel.
9. Init makes the platform information: a memory object of the size of the startup message rounded up to 4096 bytes, with the message written into it. It builds the list of `USER` startup handles from duplicates of the root resource, the log and the root budget, the framebuffer when there is one, and the platform information object, which it moves. The ids are in the [reference](reference.md#the-handles-of-startservicemanager).
10. Init calls `StartServiceManager` with the list, and no deadline. The process manager starts the service manager with the arguments `/system/servicemgr` and, when the command line that init passed in `Start` has a word `selftest` or `selftest=<names>`, the first such word. The process manager reads the word, and init does not look at it. The reply comes after six calls on the service manager's control endpoint, which the service manager has to answer, each with no deadline. The first binds the service manager's own directory, in the startup transfer, before the process is completed. The second binds the process manager's own directory, and the third to the sixth bind four more directories of its own, for the root file system, the EFI system partition, `/volumes` and the time page. A failure of the first or the second fails the request. A failure of the third to the sixth is ignored, but the reply waits for each of them. The reply has the process ID of the service manager and a handle to its process.
11. Init logs `service manager started as process <pid>`. `start` returns, which drops the client end of `InitBootstrap` and closes the channel. The process manager stops serving init when it sees that, and goes on with its other tasks.

The process manager's side of these steps, the record that `Register` makes and the way it starts the service manager are in [Process manager](../processmgr/index.md). The process manager's entry reads its bootstrap channel itself. It accepts one `Start` of version 2 followed by the closed channel, and ends with exit code -1 for any other message, and for a channel that closes without one, so a failure in init after `process_start` and before `Start` ends the process manager on its own. After it has accepted `Start` it can still end with -1: when it cannot make its executor or the file system over the boot image, it logs `creating the executor failed: <status>` or `serving the boot image failed: <status>`, and init then sees `Register` fail with `Closed`.

### What the loader checks

`mikros-loader` checks the file header, in the order of the table below, then each program header in turn, then the count of loadable segments and the ABI note, before it maps anything, so the first check that fails names the error. The checks of the segments, including the rounding of every segment's end to a page, are all made before the first system call. The program header table's address fails only after the segments are mapped. The base address is the address that the kernel picks minus the lowest page of the image, and the entry point and the address of the program headers are added to it, all as plain arithmetic. In the debug, fuzz and diag kinds, which are built with overflow checks, a crafted image whose lowest page is above the address that the kernel picks, or whose entry point or program header address is large enough, makes init panic. In the production kind the arithmetic wraps. The kernel's own start of `init` does not use the loader.

| Error | Raised when |
|---|---|
| `NotElf` | Checked first: the file is shorter than 64 bytes, does not start with the ELF magic, is not 64-bit and little-endian, or is not for the machine x86-64 (62). Checked third, after the type: the program header entries are not 56 bytes. |
| `NotPositionIndependent` | Checked second: the type is not `ET_DYN`. A file with a wrong entry size and another type gets this error. |
| `OutsideFile` | The program header table, a `PT_INTERP` segment or a `PT_LOAD` segment lies outside the file. A `PT_NOTE` segment that lies outside the file is skipped, which ends in `NoAbiNote`. |
| `WriteExecute` | A `PT_LOAD` segment is both writable and executable. |
| `Overlap` | The byte ranges from `vaddr` for `memsz` bytes of two `PT_LOAD` segments overlap. Two segments that share a page and no byte pass. The loader maps whole pages, one segment after the other in header order, and each mapping removes what is mapped on its pages first, so the later segment replaces the earlier one's part of the shared page. |
| `Interpreter` | A `PT_INTERP` segment is not the path `/system/libraries/ld-mikros.dlib` followed by a zero byte. |
| `NoAbiNote` | No `PT_NOTE` segment holds a note named `Mikros` of type 1 with an 8-byte description, which holds the minimum and the target ABI level. |
| `AbiLevel` | The minimum ABI level of the note is above 0, the level of the running system. The target level is not read. |
| `Unmappable` | There is no `PT_LOAD` segment, or more than 16. A segment's file offset and address differ within a page, its file size is above its memory size, it is not writable and larger in memory than in the file, or its end does not fit in 64 bits. The image has no program header table address, neither a `PT_PHDR` nor a segment that holds the table. |
| `Status(s)` | A system call of the load failed with the status `s`. |

The loader reserves one range of the new process for all the segments, at an address that the kernel picks, so the image moves by a base address. A segment without `PF_W` is mapped from the `shared` object at its file offset. A writable segment that has file bytes is mapped from a private copy of its file pages, made with `mem_clone`, with the bytes after its file part on the last page set to zero, and the rest of its memory is anonymous memory. The stack is 8 MiB of anonymous memory with one page below it that cannot be accessed. Init applies no relocation to the new process. The process manager is an `ET_DYN` image, and the entry code of the runtime applies its `R_X86_64_RELATIVE` relocations before any Rust code of it runs. The same entry code does nothing in init, which is linked as a static executable of the type `ET_EXEC`.

### What init does not check

- The identity of the module. Any ELF image that passes the loader and has the path `processmgr` in the boot image is the process manager. Neither init nor the loader verifies a hash or a signature.
- That the entry point lies in a loaded segment. The loader returns the base plus the entry of the ELF header. `process_start` checks only that it lies in the user address range, and that the stack pointer lies in it too or is its end, and fails with `INVALID_ARGS` otherwise, which init logs as `starting the process manager failed: status -10`.
- Most of the loader's result. Init reads only `entry`. It ignores `base`, `phdr`, `phnum`, `interpreter` and `code`. An image whose `PT_INTERP` names the dynamic linker passes the loader and starts at its own entry point, without the linker. Init sets no policy and no syscall gate on the process.
- That the process manager received `Start`. Nothing acknowledges it, and the first sign of a refusal is the closed channel that fails `Register`.
- How a manager ends. Init does not read the exit code.

### Watching the managers

After the start, init makes a port and registers a one-shot wait for the signal `TERMINATED` on each of the two process handles: the key 1 for the process manager and the key 2 for the service manager. Then it waits on the port with no deadline. A signal that is already set when the wait is registered still fires.

When a packet carries one of the two keys, init logs `init: the <name> terminated` and calls `process_exit(1)`. The kernel stops with `init terminated with exit code 1`, as [Termination](../../kernel/processes/index.md#termination) describes and [Panics](../../kernel/diagnostics/index.md#panics) shows on the screen. A failed `port_wait` and a packet with another key send the loop round again at once, with no pause, so a wait that keeps failing makes init spin. The port is never closed.

When the port cannot be made, or a wait cannot be registered, init logs it and returns from `watch`. The two process handles close as `main` leaves the match, init sleeps, and nothing watches the managers: their end no longer stops the kernel.

### Sleeping

`main` ends with a loop that calls `thread_sleep(i64::MAX)`. Init reaches it only by a return of `manager::start` with an error, or a return of `watch` without an exit. The kernel does not stop. The process manager may still run, or may have exited already, as it has when `Register` fails with `Closed`, and the system stays in whatever state the failed step left it.

### Reading the boot image

The kernel builds the boot image object from the boot modules, as [The boot image object](../../kernel/startup/reference.md#the-boot-image-object) describes, and `mikros-bootimage` reads it. `modules` checks the magic `MIKROSBM`, the version 1 and every entry of the index, and fails the whole image with `Header` or with `Entry(i)` for the first entry whose path or contents lie outside the image. `find` calls `modules` and returns the contents of the first module in index order whose path equals the given bytes. It drops the reason, so a bad index and a missing module look the same to init. The same library is read by the boot file system of the process manager, which serves the modules as files below `system/`.

### Where the boot image comes from

The membership is decided by the build tool `xtask` from the package metadata: a package with `image = "boot"`, that the build kind and the edition install, goes into the boot image with its program and the files its metadata names, as [Manifests](../manifests/index.md) describes. `xtask` adds the DejaVu font files with their licence and `fonts.conf`, and the compiled time zone files. A `core` component is installed as `system/<name>`, and the key `path` replaces that name, which is how `init` has the name `init`. The boot image of the integration tests holds the program `test-init` under the name `init` instead, and the system test images have the real `init`.

`xtask` writes the members as a ustar archive, `boot.img`, with mode `0755` for every file, and a text listing of the names with the size and SHA-256 of each file beside it. It does not write the `MIKROSBM` index. The root file system builder copies the members into the system version and writes the boot list `boot/modules`: one line for each regular file or link of the archive, in the order of the archive, with `system/` removed from the front of the name. A member outside `system/` whose first directory is `config`, `state`, `logs`, `drivers`, `libraries`, `apps`, `public` or `users` has no line. The bootloader loads the files of the list as the boot modules, and may add the modules of its `drivers` list after them, as [The boot list](../../boot/loader/index.md#the-boot-list) describes, and the kernel builds the index from them. A module path is therefore the member name without `system/`. `processmgr` is installed as `system/processmgr`, and `init`, which the key `path` names, has no `system/` to lose. The boot list holds every regular file and link of the archive that is outside the shared directories, so the boot modules are not only the programs: they include the font files, the time zone files, the manifests of the services and drivers and the other files of the boot components, and both init and the process manager's boot file system see them. The system image holds every member of the boot image too.

## Implementation

The package has two modules. `main` holds the entry, the log lines of the start, `watch` and the sleep loop. `manager` holds `start`, which runs the sequence above, and its steps `member`, `load` and `boot_handles`, and the types `Failure` and `Managers`. The libraries are `mikros-bootimage`, `mikros-loader` and the runtime `mikros-rt`, whose generated bindings of `mikros.process` give the clients `ManagerBootstrapClient` and `InitBootstrapClient`.

A `Failure` is the name of the step and a reason: a system call status, a loader error, a channel error, a refusal by the process manager, or a missing module. Its text is `<step> failed: <reason>`. A `Managers` holds the two process handles for `watch`. A handle is an `OwnedHandle` that closes when it is dropped, so a step that fails closes what it made, and a handle that moved into a message is not closed by init.

Init copies the process manager twice, into a vector on its heap and into the memory object that the loader maps from. The vector lives until `start` returns. The memory object's handle closes when `load` returns, and the process keeps its mappings. Init makes all calls on the channels with the generated clients on its only thread, and the calls `Register` and `StartServiceManager` wait with the deadline `i64::MAX`.

## Invariants

- Init keeps every handle of the startup message. What it gives to another process is a duplicate, made with the rights of the original so that `TRANSFER` stays, or a handle that init made for that purpose.
- Init holds no channel after `start` returns, and serves nothing.
- Init's own code ends it only through `process_exit(1)` in `watch`, or with exit code -1 when the runtime cannot decode the startup message or init panics. Every failed start leaves it asleep.
- Init loads one process manager, once, and never restarts it or the service manager.
- `Register` precedes `StartServiceManager` on the one `InitBootstrap` channel, and each is called once.

Deliberately absent: a restart of a manager, a deadline on `Register` and on `StartServiceManager`, a check of the process manager's image beyond the loader's, an acknowledgment of `Start`, any request that another program can make to init, and any reading of how a manager ended.

## Failure modes

The log lines are in the [reference](reference.md#log-lines).

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The kernel cannot start init | `BootInfo` has a minor version below 4 or fewer than `0x108` bytes (the kernel refuses another major version earlier), there is no boot module `init`, the module count is 0 or above 4096 or a module entry is bad, or the image `init` is refused as an executable | The kernel panics before init runs, as [Kernel start-up](../../kernel/startup/index.md#loading-and-starting-init) says. | None. |
| The startup message does not decode | The message has another version, too few bytes, a count of handles that is not exactly 7, or 8 when the flag for a framebuffer is set, a memory map offset that is not a multiple of 8, or a range outside the message | The runtime returns exit code -1 before `main`, with no log line, and the kernel panics with `init terminated with exit code -1`. | None. |
| Init panics | A Rust panic in init | The runtime logs `panic: <info>` and ends init with exit code -1, and the kernel panics. | None. |
| The module is not found | The index is not valid, or no module has the path `processmgr` | Init logs `finding processmgr failed: not found` and sleeps. Nothing runs. | Boot a boot image that holds `processmgr`. |
| The image cannot be loaded | A loader check or a mapping fails | Init logs `loading the process manager failed: <error>` and sleeps. The new process is never started. | Boot an image that passes the loader's checks. |
| A system call of the start fails | A call returns an error, such as `NO_RESOURCES` when a budget is full | Init logs `<step> failed: status <n>` and sleeps. Before `process_start` nothing runs. After it, the process manager sees its `ManagerBootstrap` channel close and exits with -1, or, once it has `Start`, goes on serving. | None in the running system. |
| The process manager refuses `Start`, or cannot go on | It decodes a version other than 2, or the message is not valid. After a valid `Start` it cannot make its executor or its file system over the boot image | It exits with -1. For a refusal it logs nothing, and for the two later failures it logs `creating the executor failed` or `serving the boot image failed`. Init's `Register` fails with `Closed`, init logs `registering as process ID 1 failed: Closed` and sleeps. | None. |
| `Register` or `StartServiceManager` is refused | The process manager answers with a `Status` | Init logs the step and the name of the status, such as `BadState`, and sleeps. The process manager keeps running. Once it has reserved an ID for the service manager, a second `StartServiceManager` gets `BAD_STATE`, even after a failure. When the start fails, or the bind of the process manager's own directory that follows it, the process manager ends the service manager's process if it was made, and clears the control endpoint and the identity setting. A failure of the process manager's own identity, after that bind, returns the error and leaves the service manager running with the control endpoint and the identity setting in place. | None in the running system. |
| The process manager does not answer | It never serves init's channel, or never finishes the call | Init stays blocked in the call, with no log line, and watches nothing. | None. |
| The watch cannot be set up | `port_create` or `object_wait_async` fails | Init logs it and sleeps. A manager that ends later does not stop the kernel. | None. |
| A manager ends | The process manager or the service manager terminates | Init logs `init: the <name> terminated` and exits with 1. The kernel panics with `init terminated with exit code 1`. | Restart the machine. |

## Security considerations

- Init holds the strongest handles of the system: the root resource, the root budget and the log with `MANAGE`. It gives the service manager duplicates of the root resource, the log and the root budget with the rights that init has, and the framebuffer. It gives the process manager the root budget with all its rights, the log, which the receiving binding reduces to `WRITE`, the boot image and the clock page as the kernel gave them, and its own process with the rights of init's handle.
- Whoever holds the handle to init's process with `MANAGE`, which the process manager does, can end init, and the end of init stops the kernel. The process manager's `Launcher` is a second route: a caller may signal a process that has its own user and app ID, and its descendants, and any other process only when it holds the broker permission `system.processes.control`. Init is the descendant of no process, since its record has the parent 0, and nothing refuses init, whose record is process 1, user 0 and app `system.init`, or its process group 1. So a holder of that permission, or a caller with init's own user and app ID, can end init with `Kill`, `KillChecked` or `KillGroup`.
- Whoever holds the root budget with `MANAGE` can end every process that belongs to it with `task_kill`, init among them, as [Processes and threads](../../kernel/processes/index.md#security-considerations) says. The process manager and the service manager hold it, and so does any service whose manifest asks for the boot handle `root_budget`.
- Init serves nothing and holds no channel after the start. The only input it takes is the kernel's message and the replies to its two calls, and a reply that does not decode closes the channel and fails the step with `Invalid`.
- Init trusts the boot image. The boot chain verifies no hash or signature of a boot module, as [Bootloader](../../boot/loader/index.md#security-considerations) says, and neither does init or the loader.
- The platform information object that init makes is writable by its holder when init sends it. The service manager removes `WRITE` from the copies it gives to services, as [Service manager](../servicemgr/index.md) describes.

## Considerations

**Sleep after a failed start, exit after a manager ends.** The comment on the sleep loop says that init must not end, so a failed start leaves it asleep. The documentation of `watch` says that nothing restarts the managers, so their end makes init exit, and the kernel panic.

**Duplicates with the rights of the original.** Init duplicates handles with `SAME_RIGHTS` so that they keep `TRANSFER`, which a handle needs to travel in a message. Of the typed handles of `ManagerStartup`, only `boot_image`, `clock_page` and `log` declare rights, and the receiver's binding replaces them with handles that have exactly those rights. `process`, `thread`, `init_process` and `budget` declare none and keep what init sent, and the handles of the `StartupHandle` list are untyped and keep the rights of init's duplicates. The comment of the binding says that a handle with no declared rights loses its rights, and the code does not.
