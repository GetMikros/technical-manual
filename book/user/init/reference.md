---
title: Init reference
description: Init works with a few handles, messages and constants. This page lists the handles it receives, the ManagerStartup and StartServiceManager fields, the boot image layout and the log lines it writes.
---

## Overview

The handles that init receives from the kernel and what it does with each, the three calls that it makes on the process manager with the structures it sends, the way it reads the boot image, the constants of the program, and the log lines that it writes. How the start runs and what happens when a step fails is in [Init](index.md). Init has no interface of its own, so this page has no operation cards: the operations of `ManagerBootstrap` and `InitBootstrap` are in the [Process manager reference](../processmgr/reference.md), and the layout of the messages is in [MIDL and the wire format](../midl/reference.md).

## Calls that init makes

The definitions are in the MIDL library `mikros.process`. All three operations have the access policy `public`, and the channels they travel on exist only between init and the process manager.

| Interface | Operation | Ordinal | Kind | Init sends | Init gets back | Deadline |
|---|---|---|---|---|---|---|
| `ManagerBootstrap` | `Start` | 1 | One-way message | `startup: ManagerStartup` | Nothing | None, it is a write |
| `InitBootstrap` | `Register` | 1 | Call | Nothing | An empty reply, or a `Status` | `i64::MAX` |
| `InitBootstrap` | `StartServiceManager` | 2 | Call | `handles: vector<StartupHandle, 32>` | `pid: u32` and `process: handle<Process>`, or a `Status` | `i64::MAX` |

A call that returns a `Status` fails the step with that status, which init logs by its name, such as `BadState` or `InvalidArgs`. A failure of the channel fails the step with the error of the generated bindings, which init logs in its debug form. `Closed` is a closed peer or a channel that a protocol error closed. `Invalid` is a reply that does not decode, which also closes the channel. `Status(n)` is a system call that failed with the status `n`, such as `Status(-3)` for `NO_RESOURCES`.

`Start` is sent once, and the client end is dropped after it, which closes the channel. `Register` is called once, and `StartServiceManager` once after it, on the one `InitBootstrap` channel. Init drops its client end when `start` returns.

## Types

### Handles received

The kernel writes the handles in this order, and the runtime names them in the `Startup` structure. The rights are in [The startup handles](../../kernel/startup/reference.md#the-startup-handles), and the decoding is in [Program start and the runtime](../runtime/index.md). The runtime accepts the message only with 7 handles, or 8 when the framebuffer flag is set.

| Index | Field of `Startup` | Object | What init does with it |
|---|---|---|---|
| 0 | `process` | Init's process | Maps the boot image into it and unmaps it again. The runtime's heap maps its memory into it. A duplicate goes to the process manager as `ManagerStartup.init_process`. |
| 1 | `thread` | Init's thread | Not used. |
| 2 | `root_resource` | The root resource | A duplicate goes to the service manager as id 1. |
| 3 | `boot_image` | The boot image object | Mapped read-only to read the module `processmgr`. A duplicate goes to the process manager as `ManagerStartup.boot_image`. |
| 4 | `log` | The kernel log | The runtime writes init's log lines to it. A duplicate goes to the process manager as `ManagerStartup.log`, and another to the service manager as id 2. |
| 5 | `budget` | The root budget | The process manager is created in it. A duplicate goes to the process manager as `ManagerStartup.budget`, and another to the service manager as id 3. |
| 6 | `clock_page` | The clock page | A duplicate goes to the process manager as `ManagerStartup.clock_page`. Init does not map it. |
| 7 | `framebuffer.memory` | The framebuffer memory object, only with the framebuffer flag | A duplicate goes to the service manager as id 4. |

The handle of the bootstrap channel is the first argument of init's entry point. The runtime closes it after it has read the message. Init keeps every handle in the table, and closes none.

Init reads these fields of the message, which the runtime decodes:

| Field | Use |
|---|---|
| `boot_image_size` | The length of the boot image mapping and of the slice that is searched. Logged. |
| `cmdline` | Logged as text, or as `<not UTF-8>` when it is not UTF-8. A copy with the invalid bytes replaced and cut to 4096 bytes goes into `ManagerStartup.command_line`. |
| `memory_map()` | The entries are counted, for the log line. |
| `framebuffer` | `width`, `height` and `phys_base` for the log line, and `memory` for the handle. |
| `message()` | The bytes of the whole message, copied into the platform information object. |

Init does not read `firmware_table_phys`, `arch`, `boot_time`, the framebuffer's PCI function or the flag `DMA_ISOLATED`. They are in the platform information object.

### `ManagerStartup`

The structure of `Start`, as `midl/mikros.process` defines it. The receiver checks the type of each handle, and for a handle with declared rights, checks that it has at least them and replaces it with one that has exactly them. A handle of another type, or lacking one of the declared rights, makes the message invalid, and the process manager ends. A handle with no declared rights is kept as it is.

| Field | Type | What init sends |
|---|---|---|
| `version` | `u32` | 2. |
| `process` | `handle<Process>` | The handle that `process_create` returned for the process manager. It moves. |
| `thread` | `handle<Thread>` | The handle that `thread_create` returned. It moves. The process manager does not use it. |
| `init_process` | `handle<Process>` | A duplicate of init's own process, with the rights of the original. |
| `budget` | `handle<Budget>` | A duplicate of the root budget, with the rights of the original. |
| `boot_image` | `handle<MemoryObject, DUPLICATE \| TRANSFER \| READ \| MAP \| INSPECT>` | A duplicate of the boot image object. The kernel gave it exactly these rights. |
| `clock_page` | `handle<MemoryObject, DUPLICATE \| TRANSFER \| READ \| MAP \| INSPECT>` | A duplicate of the clock page. The kernel gave it exactly these rights. |
| `log` | `handle<Log, WRITE>` | A duplicate of the log, with all its rights, which the receiver reduces to `WRITE`. |
| `init_bootstrap` | `server_end<InitBootstrap>` | The server end of the new channel on which init calls `Register` and `StartServiceManager`. It moves. |
| `command_line` | `string<4096>` | The kernel's command line. The process manager reads it, and passes a `selftest` word on to the service manager, as [Init](index.md#the-start) says. |

### The handles of `StartServiceManager`

The request is a vector of `StartupHandle`, at most 32. Each has a `role`, an `id` and an untyped `handle`, which the receiver does not check or reduce. Init uses only the role `USER`, whose value in `HandleRole` is 16. The other roles are in the [Process manager reference](../processmgr/reference.md). The process manager accepts only the role `USER` and the ids 1 to 5, and refuses the request with `INVALID_ARGS` otherwise. It puts the control endpoint of the service manager first, as the `USER` handle with the id 0, and passes the others on.

| Id | Object | What init sends |
|---|---|---|
| 1 | The root resource | A duplicate of startup handle 2, with the rights of the original. |
| 2 | The log | A duplicate of startup handle 4, with the rights of the original. |
| 3 | The root budget | A duplicate of startup handle 5, with the rights of the original. |
| 4 | The framebuffer memory object | A duplicate of startup handle 7, only when the message has the framebuffer flag. |
| 5 | The platform information | A new memory object that holds the startup message, with the default rights of a memory object, `WRITE` among them. It moves. |

The platform information object has the size of the startup message rounded up to 4096 bytes, and holds the message from offset 0, so the bytes after the message read as zero. The order in the vector is the order of the ids.

The reply holds `pid`, the process ID of the service manager, which init logs, and `process`, which init keeps as the handle to watch. It is the handle that the process manager created the process with, and `handle<Process>` declares no rights.

### The boot image as read

All values are little-endian. The kernel writes the layout, with its padding and alignment, as [The boot image object](../../kernel/startup/reference.md#the-boot-image-object) says. `mikros-bootimage` reads these fields and checks what the last column says.

| Offset | Size | Field | What the reader checks |
|---|---|---|---|
| 0 | 8 | Magic | It is `MIKROSBM`. Otherwise `Header`. |
| 8 | 4 | Version | It is 1. Otherwise `Header`. |
| 12 | 4 | Count | It is read. An image shorter than 16 bytes gives `Header`. |
| 16 + 24 times *i* | 8 | Offset of the contents | The range from it, for the size, lies inside the image. |
| 24 + 24 times *i* | 8 | Size of the contents | As above. |
| 32 + 24 times *i* | 4 | Offset of the path | The range from it, for the length, lies inside the image. |
| 36 + 24 times *i* | 4 | Length of the path | As above. |

The entry *i* that fails a check, or that lies outside the image, gives `Entry(i)`, and the entries after it are not read. `find` returns the contents of the first module whose path is the same bytes as the name it looks for, and `None` for any error and for no match alike. An empty module has the offset 0 and the size 0, and its contents are an empty slice.

The reader does not check the alignment of an offset, the padding, that two modules or a path and a module do not overlap, or that a path is unique. The path of a module may be anywhere in the image. The kernel, which builds the image, refuses a module count of 0 or above 4096, an invalid path and a path that appears twice, before it writes the index, so an image of a running system has unique paths.

### Constants

| Name | Value | Meaning |
|---|---|---|
| `PROCESS_MANAGER` | `processmgr` | The module path that init looks up. It is also the name of the new process and its thread. |
| `PAGE_SIZE` | 4096 bytes | The unit to which init rounds the sizes of the mapping, of the memory object holding the process manager, and of the platform information. |
| `PERM_READ` | 1 | The permission of the mapping of the boot image. |
| `SAME_RIGHTS` | `1 << 31` | The rights argument of every `handle_duplicate` that init makes. |
| `ManagerStartup.version` | 2 | The only version of `Start` that the process manager accepts. |
| Command line limit | 4096 bytes | The length of `ManagerStartup.command_line`. |
| `TERMINATED` | `1 << 4` | The signal that init waits for on the two processes. |
| `PACKET_SIZE` | 48 bytes | The buffer of `port_wait`. The key is its first 8 bytes. |
| Watch keys | 1 and 2 | 1 is the process manager, 2 is the service manager. |
| Deadline | `i64::MAX` | Of `Register`, `StartServiceManager`, `port_wait` and `thread_sleep`. |
| Exit code of a manager's end | 1 | What init passes to `process_exit`. |
| `PANIC_EXIT_CODE` | -1 | The code of the runtime when the startup message does not decode, and after a panic. |
| `STACK_SIZE` | 8 MiB | The loader's stack of the process manager, with one page below it that cannot be accessed. |
| `INTERPRETER` | `/system/libraries/ld-mikros.dlib` | The only path that a `PT_INTERP` may name. |
| `ABI_LEVEL` | 0 | The level of the running system; a note with a higher minimum is refused. |
| Loadable segments | 16 | The most `PT_LOAD` segments that the loader accepts. |
| `MESSAGE_MAX` | 256 bytes | The longest log text that the kernel takes. The runtime cuts a longer one at a character boundary. |

### Log lines

Init writes to the kernel log through the `Log` handle that the runtime keeps, with the severity `Info` or `Error`. The text between angle brackets is replaced.

| Severity | Text | Written when |
|---|---|---|
| `Info` | `init started: <n> memory map ranges, boot image of <size> bytes, command line "<cmdline>"` | `main` begins, after the message has decoded. The runtime cuts it at 256 bytes, so a long command line loses its closing quote. |
| `Info` | `framebuffer <width>x<height> at <phys_base>` | The message has a framebuffer. The address is in hexadecimal with the prefix `0x`. |
| `Error` | `<step> failed: <reason>` | A step of the start fails. The steps are below. |
| `Info` | `service manager started as process <pid>` | `StartServiceManager` has replied. |
| `Error` | `init: no port to watch the managers on` | `port_create` fails. |
| `Error` | `init: cannot watch the <name>: <status>` | `object_wait_async` fails for the process manager or the service manager. The status is the number of the system call's status. |
| `Error` | `init: the <name> terminated` | A watched process has the signal `TERMINATED`. Init then calls `process_exit(1)`. |
| `Error` | `panic: <info>` | A Rust panic in init, written by the runtime before it exits with -1. |

The name in the two last `init:` lines is `process manager` or `service manager`. The reason of a failed step has one of these forms:

| Reason | Form | Steps |
|---|---|---|
| A system call | `status <n>`, the number of the status | The system calls of the steps below. |
| The loader | The name of the loader error, such as `NotElf`, or `Status(<n>)` | `loading the process manager` |
| The channel | The name of the error of the bindings, such as `Closed` | The steps with a channel. |
| The process manager | The name of the `Status`, such as `BadState` | `registering as process ID 1`, `starting the service manager` |
| No module | `not found` | `finding processmgr` |

The steps, in the order of the start:

| Step | Failing call | Reason |
|---|---|---|
| `mapping the boot image` | `vm_map` of the boot image | System call |
| `finding processmgr` | `mikros_bootimage::find` | No module |
| `creating a memory object` | `mem_create` for the copy of the module | System call |
| `copying the process manager` | `mem_write` into it | System call |
| `creating the process manager` | `process_create` | System call |
| `loading the process manager` | `mikros_loader::load` or `mikros_loader::stack` | The loader |
| `creating its thread` | `thread_create` | System call |
| `creating a channel` | `channel_create` for `ManagerBootstrap` or for `InitBootstrap` | The channel |
| `starting the process manager` | `process_start` | System call |
| `duplicating a handle` | `handle_duplicate` of any handle that init sends or keeps | System call |
| `sending Start` | The write of `Start` | The channel |
| `registering as process ID 1` | `Register` | The process manager or the channel |
| `creating the platform information` | `mem_create` for the platform information | System call |
| `writing the platform information` | `mem_write` into it | System call |
| `starting the service manager` | `StartServiceManager` | The process manager or the channel |
