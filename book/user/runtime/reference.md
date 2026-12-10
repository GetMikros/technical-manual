---
title: Program start reference
description: The startup messages and the runtime have fixed layouts and limits. This page lists the entry forms, the header and handle layouts, the arguments object, the constants and the errors of the receiver.
---

## Overview

The entry points of `mikros-rt`, the functions that receive the startup state, the four messages of the protocol `Bootstrap`, and the layouts, limits and constants of program start. How a program starts is in [Program start and the runtime](index.md). The kernel's message to `init` is laid out in the [kernel start-up reference](../../kernel/startup/reference.md#the-startup-message), and this page lists only how the runtime decodes it. The wire format of the messages is in [MIDL](../midl/index.md).

## Operations

The macros and the functions of `managed` are in the crate `mikros-rt`. The four messages of `Bootstrap` are one-way: none has a reply and none returns a `Status`. The `Error` tables of the messages list instead what the receiver does when a message breaks a rule. The receiver ends with a value of `Refused`, and drops its partial state, as the card of `receive` says.

### `main!`

```text
main!(function)    function: fn(&Startup) -> i64
```

| Field | Value |
|---|---|
| Parameters | `function` is the path of the function of the program. It gets the decoded message of the kernel, and its result is the exit code of the process. |
| Rights | The macro takes the bootstrap handle, the first argument of the process, and the runtime closes it after the one read. The handles of the message are in `Startup`, and the function owns them. |
| Blocks | No. The kernel wrote the message before the process started. |
| Effects | Defines `__mikros_entry`, which `start` calls. Before the function runs: one `channel_read` into static buffers of 65536 bytes and 64 handles, `handle_close` of the bootstrap handle, the decoding of [the message](#the-startup-message-as-the-runtime-decodes-it), `log::set_handle` with the log handle, and `heap::set_process` with the process handle. After it, `exit` with its result. |

| Error | Returned when | State after |
|---|---|---|
| Exit code -1 | `channel_read` fails, or the decoder refuses the message. | The function does not run. The bootstrap handle is closed, and so is every handle that came with a refused message. Nothing is logged. |

### `managed_main!`

```text
managed_main!(function)    function: fn(&Managed) -> i64
```

| Field | Value |
|---|---|
| Parameters | `function` is the path of the function of the program. It gets the whole transfer, which stays alive for as long as the function runs, and its result is the exit code. |
| Rights | The bootstrap handle becomes the server end of the channel, which the `Managed` value keeps open. |
| Blocks | Until `Complete` arrives, without a deadline. |
| Effects | Defines `__mikros_entry`. Calls `managed::receive`, then the function with the result, then `exit`. |

| Error | Returned when | State after |
|---|---|---|
| Exit code -1 | `managed::receive` returns a `Refused`. | The function does not run. The partial state is dropped, which closes its handles and the channel. |

### `raw_main!`

```text
raw_main!(function)    function: fn(Handle, u64) -> i64
```

| Field | Value |
|---|---|
| Parameters | `function` gets the bootstrap handle and the second argument of the process, which is 0 when the kernel starts `init`, `init` starts the process manager, and the process manager starts a program. Its result is the exit code. |
| Rights | The function owns the bootstrap handle. The runtime does not read or close it. |
| Blocks | No. |
| Effects | Defines `__mikros_entry`, which calls the function. The function reads the channel itself, with `managed::receive` or `managed::receive_async`, or with the server of another protocol. |

The call has no error.

### `managed::receive`

```text
receive(bootstrap: Handle) -> Result<Managed, Refused>
```

| Field | Value |
|---|---|
| Parameters | `bootstrap` is the bootstrap handle, which the call takes. |
| Rights | The handles of the messages go to the partial state, and from it to `Managed`: `header`, `handles` and `namespace`. The server of the channel is kept in `Managed` and closes with it. |
| Blocks | For each message, until it is readable or the channel is closed, without a deadline. |
| Effects | Receives `Begin`, then the `Handles` messages, then the `Namespace` messages, then `Complete`, as [the messages](#begin) say. A sender that has no handle may send no `Handles` message, and one that has no entry may send no `Namespace` message; the process manager sends no `Handles` message for no handle, but it sends one `Namespace` message always, an empty one for no entry, which the receiver refuses. Each of the two may come in several batches, and a `Namespace` batch needs every handle to have arrived, so a `Handles` batch never follows one. `heap::set_process` is called with the process handle of the header when `Begin` has been read and decoded, before its version is checked. The message is copied into a vector before that, while the allocator has no process handle, so a `Begin` of more than 2048 bytes fails that allocation. |

| Error | Returned when | State after |
|---|---|---|
| `Refused::Channel(Error::Closed)` | The peer closed the channel, with no message left to read, before `Complete`. | The partial state is dropped. |
| `Refused::Channel(Error::Invalid)` | A message does not decode as its method declares, by the rules of [MIDL](../midl/index.md): among them, a handle of the wrong object type or without a right that its field declares. | The channel is closed and the partial state is dropped. |
| `Refused::Channel(Error::Status(s))` | A system call of the read or of the wait fails with the status `s`. | The partial state is dropped. |
| `Refused::Order`, `Version`, `Count`, `Offset` | A message breaks a rule of the cards below. A first message that `Bootstrap` declares and that is not `Begin` gives `Order`. A message with an ordinal that `Bootstrap` does not declare and the flexible flag is discarded by the generated reader, with its handles, and does not count as the first message; without the flag it is `Invalid`. | The message and the partial state are dropped, and the channel closes. |

A refusal ends a program started by `managed_main!` with the exit code -1, and one started through the C library with 127. Every refusal drops every handle that the receiver holds, including those of the message that broke the rule, and the bootstrap channel. Once `Begin` has arrived, the process handle that the allocator uses is among them.

### `managed::receive_async`

```text
async receive_async(
    bootstrap: Handle,
    reactor: Reactor,
    handles_received: impl FnMut(&mut Vec<StartupHandle>),
) -> Result<Managed, Refused>
```

| Field | Value |
|---|---|
| Parameters | As for `receive`. `reactor` is that of the executor that polls the future. `handles_received` is called once, when every startup handle has arrived and before the first `Namespace` message. It sees the handles received so far and may remove some. When the header counts no handles, it is called before the next message after `Begin`. |
| Rights | As for `receive`. A handle that the function removes is the function's. |
| Blocks | Not the thread: it waits on the executor, so that other tasks run. |
| Effects | As for `receive`. The count of handles that arrived includes those that the function removed. |

The errors are those of `receive`.

### `managed::take_entry`

```text
take_entry<'a>(namespace: &mut Vec<NamespaceEntry>, path: &'a str)
    -> Option<(ClientEnd<Node>, &'a str)>
```

| Field | Value |
|---|---|
| Parameters | `namespace` is the list of entries of `Managed`. `path` is meant to be absolute, and the call does not check it. |
| Rights | The directory of the entry moves to the caller. |
| Blocks | No. |
| Effects | Finds the entries whose path is `path` or an ancestor of it by whole components, takes the one with the longest path, removes it by moving the last entry into its place, and returns its directory with the rest of `path` below it, or `.` when the entry's path is `path`. A trailing `/` of an entry's path is ignored, so an entry `/` and an entry with an empty path match every path that starts with `/`. A path that does not start with `/` matches an entry only when the entry's path is a prefix of it by whole components. Of two entries with a path of the same length, the later one is taken. |

| Error | Returned when | State after |
|---|---|---|
| `None` | No entry's path is `path` or an ancestor of it by whole components. | Nothing changed. |

The service manager calls `take_entry(&mut managed.namespace, "/system/services")`. With the namespace that the process manager builds before the root file system is in use, whose entries are `/` and `/dev`, it gets the entry `/` with the rest `system/services`. With the namespace of the root file system, whose entries include `/system` and `/system/config`, it gets `/system` with the rest `services`.

### `Begin`

```text
Begin(startup: StartupHeader)
```

Ordinal 1, one-way, flexible. The access policy is `public`. The channel has two ends, and the process manager holds the one that the program does not.

| Field | Value |
|---|---|
| Parameters | `startup` is the header, laid out [below](#the-startup-header). |
| Rights | `arguments`, `process` and `thread` must be handles of a memory object, a process and a thread, with the rights that the sender gave. `launcher` and `directory` must be channels. `clock_page` and `time_page` must be memory objects with at least `READ` and `MAP`, and are replaced with handles that have exactly those two. |
| Blocks | No. |
| Effects | Starts the transfer. The receiver gives the allocator `process` as its process handle, then checks `version` and the counts, and keeps the header. |

| Error | Returned when | State after |
|---|---|---|
| `Refused::Order` | A `Begin` arrives when the transfer has begun already. | The message and the partial state are dropped. |
| `Refused::Version` | `version` is not 4. | The header is dropped, and the allocator keeps the number of its process handle, which is closed. |
| `Refused::Count` | `handle_count` or `namespace_count` is above `COUNT_MAX`, 32. | As for `Version`. |
| `Refused::Channel(Error::Invalid)` | The message does not decode, as `receive` says. | The channel is closed, and the handles of the message are closed. |
| None: an allocation error | The message has more than 2048 bytes. It has, when the strings `app_id`, `bundle`, `working_directory` and `program` take more than 1872 bytes together, each rounded up to a multiple of 8. | The copy of the message fails before the receiver sees it, and the allocation-error handler runs. No `Refused` is returned. |

### `Handles`

```text
Handles(offset: u32, handles: vector<StartupHandle, 32>)
```

Ordinal 2, one-way, flexible. The access policy is `public`.

| Field | Value |
|---|---|
| Parameters | `offset` is the number of handles that arrived before this batch, those that a callback took included. `handles` has at least 1 and at most 32 elements, and the total may not pass `handle_count`. |
| Rights | The handles are not checked: any type and any rights. |
| Blocks | No. |
| Effects | Appends the batch to the handles in the order received. |

| Error | Returned when | State after |
|---|---|---|
| `Refused::Order` | A `Namespace` entry has arrived. | The transfer ends. |
| `Refused::Offset` | The batch is empty, or `offset` is not the count of handles that arrived. | The transfer ends. |
| `Refused::Count` | The batch would take the total past `handle_count`. | The transfer ends. |

The process manager sends the handles in batches of at most 32. The receiver accepts several batches, as long as the total stays at `handle_count`, which it accepts up to 32. The sender's batches and the total of at most 32 make one `Handles` message in practice. The process manager sends none when it has no handle.

### `Namespace`

```text
Namespace(offset: u32, entries: vector<NamespaceEntry, 32>)
```

Ordinal 3, one-way, flexible. The access policy is `public`.

| Field | Value |
|---|---|
| Parameters | `offset` is the number of entries that arrived before this batch. `entries` has at least 1 and at most 32 elements, and the total may not pass `namespace_count`. Each path is a string of at most 1024 bytes. |
| Rights | Each `directory` must be a channel. |
| Blocks | No. |
| Effects | Appends the entries in the order received. |

| Error | Returned when | State after |
|---|---|---|
| `Refused::Order` | Not every startup handle has arrived. | The transfer ends. |
| `Refused::Offset` | The batch is empty, or `offset` is not the count of entries that arrived. | The transfer ends. |
| `Refused::Count` | The batch would take the total past `namespace_count`. | The transfer ends. |

The process manager sends all entries in one message with the offset 0, and sends the message also when it has no entry. An empty batch is refused with `Refused::Offset`, so a process with no namespace entry cannot start. That does not happen: the namespace that the process manager builds always has the entry `/dev`, and the binding of the entries keeps their number. A namespace of more than 32 entries does not start either, as the [concept page](index.md#the-start-of-any-other-program) says.

### `Complete`

```text
Complete()
```

Ordinal 4, one-way, flexible. The access policy is `public`.

| Field | Value |
|---|---|
| Parameters | None. |
| Rights | None. |
| Blocks | No. |
| Effects | Ends the transfer: the receiver returns `Managed` with the header, the handles and the namespace, and keeps the server of the channel open. The process manager sends it after it has bound the process's `Directory` with the service manager. |

| Error | Returned when | State after |
|---|---|---|
| `Refused::Count` | Not every startup handle has arrived, or the entries that arrived are fewer than `namespace_count`. | The transfer ends. |

### `heap::set_process`

```text
set_process(process: Handle)
```

| Field | Value |
|---|---|
| Parameters | `process` is a handle to the process itself. 0 means none. |
| Rights | The allocator keeps the number, and does not own the handle. The handle must stay open while the program runs. |
| Blocks | No. |
| Effects | From now on the allocator maps memory into `process`. Before, it serves only blocks of at most 2048 bytes, from the static arena of 64 KiB, which it uses once: when the arena has no room, or for a larger block, an allocation returns null. After `process` is known the arena is used once more as a fallback, when the mapping of a region fails and the arena is unused. |

The call has no error.

## Types

### Constants

Of these, `OK`, `PANIC_EXIT_CODE`, `log::MESSAGE_MAX` and `log::WRITER_MESSAGE_MAX` are public. The others are constants private to their modules, listed for their values: a program cannot name them. The packet size of `exec` is `PACKET_SIZE` in the private module `reactor`, and the crate does not export it.

| Name | Value | Meaning |
|---|---|---|
| `managed::VERSION` | 4 | The only version of `Begin`. |
| `managed::COUNT_MAX` | 32 | The most startup handles, and the most namespace entries, that a transfer holds. |
| `startup::BYTES_MAX`, `midl::BYTES_MAX` | 65536 bytes | The buffers of a message. |
| `startup::HANDLES_MAX`, `midl::HANDLES_MAX` | 64 handles | The handles that the buffers take. |
| `startup::HEADER_SIZE` | `0x68` bytes | The shortest kernel message. |
| `startup::ENTRY_SIZE` | 24 bytes | One entry of the memory map. |
| `startup::FIXED_HANDLES` | 7 | The handles that every kernel message carries before the framebuffer. |
| `OK` | 0 | The status of a successful call. |
| `PANIC_EXIT_CODE` | -1 | The exit code after a panic or a refused transfer under `main!` and `managed_main!`. |
| `log::MESSAGE_MAX` | 256 bytes | The longest message to the kernel log. |
| `log::WRITER_MESSAGE_MAX` | 1024 bytes | The longest message to the log service. |
| `files::READ_MAX` | 32768 bytes | The most that one read of a file asks for. |
| `exec` packet | 48 bytes | The packet of the port, as the [kernel](../../kernel/waiting/reference.md#ports-and-packets) lays it out. The key 0 is the wake-up of the executor. |
| `heap` `MIN_BLOCK`, `SMALL_MAX` | 16, 2048 bytes | The smallest and the largest size class: 8 classes in powers of two. |
| `heap` `REGION_SIZE`, `ARENA_SIZE` | 64 KiB each | A region of small blocks, and the static arena, which serves one region before the process handle is known, or, once, as the fallback when the mapping of a region fails, and is not used again once taken. |
| `heap` `LARGE_MAX`, `KEEP_MAX` | 64 KiB, 256 KiB | The largest block whose mapping is kept when freed, in 5 classes of 1 to 16 pages, and the most bytes of kept mappings. |
| `midl` `SLOTS` | 8 | The sets of kept reply buffers, each of 65792 bytes. |
| `midl` `IDLE_TICKS` | 3,000,000,000 ticks | The idle time of a slot after the first before it is given up, in ticks of the time stamp counter. |

### The startup message as the runtime decodes it

`startup::receive` reads the message once into buffers of `BYTES_MAX` bytes and `HANDLES_MAX` handles. It refuses it unless all of these hold.

| Check | Refused when |
|---|---|
| Length | The message has fewer than `0x68` bytes. |
| Version | The `u32` at `0x00` is not 1. |
| Handles | The count is not 7, or 8 when bit 0 of the flags at `0x04` is set. |
| Command line | The offset at `0x48` and the length at `0x4C` give a range outside the message. |
| Memory map | The offset at `0x50` is not a multiple of 8, or the count at `0x54` times 24 from that offset lies outside the message. |

The call fails too when `channel_read` returns an error. The decoder does not check the types or rights of the handles, that the command line starts at `0x68`, that the command line and the memory map do not overlap, that the command line is text, or the kinds of the memory map. It ignores bits 2 and 3 of the flags and the framebuffer's PCI function. The handles are taken by position, in the order of [the startup handles](../../kernel/startup/reference.md#the-startup-handles). `Startup` has these fields:

| Field | Type | From |
|---|---|---|
| `process`, `thread`, `root_resource`, `boot_image`, `log`, `budget`, `clock_page` | `Handle` | Handles 0 to 6. |
| `framebuffer` | `Option<Framebuffer>` | Present when bit 0 of the flags is set: the handle 7 as `memory`, and the framebuffer fields of the kernel's table, from the base to the reserved mask, as `phys_base`, `size`, `width`, `height`, `stride`, `format`, `red_mask`, `green_mask`, `blue_mask` and `reserved_mask`. |
| `firmware_table_phys`, `boot_image_size`, `arch` | `u64`, `u64`, `u32` | The fields of the kernel's table of the same meaning. |
| `boot_time` | `Option<i64>` | The boot time, present when bit 1 of the flags is set. |
| `cmdline` | `&'static [u8]` | The command line. |
| `memory_map()` | iterator of `MemoryRange` | The entries of the memory map, as `phys_start`, `page_count` and `kind`. |
| `message()` | `&'static [u8]` | The whole message, for the fields that `Startup` does not decode: the bits 2 and 3 of the flags and the framebuffer's PCI function. |

### The messages on the wire

All values are little-endian. A message of `Bootstrap` is a header of 16 bytes, then the body, which begins at offset 16 of the message. The rules of the encoding are in [MIDL](../midl/index.md).

| Message | Body, inline | Out of line, at most | Handles, at most |
|---|---|---|---|
| `Begin` | `StartupHeader`, 160 bytes | The four strings: 128, 1024, 1024 and 1024 bytes, each padded to a multiple of 8 | 7 |
| `Handles` | `offset` at 0 (4 bytes), 4 bytes of padding that must be zero, the vector at 8 (16 bytes): 24 bytes | 32 elements of 12 bytes | 32 |
| `Namespace` | `offset` at 0 (4 bytes), 4 bytes of padding that must be zero, the vector at 8 (16 bytes): 24 bytes | 32 elements of 24 bytes, and each path padded to a multiple of 8, up to 1024 | 32 |
| `Complete` | none | none | 0 |

### The startup header

`StartupHeader` is a structure of 160 bytes, aligned to 8. The offsets are inside the structure, which starts at offset 16 in `Begin`. A string or a vector takes 16 bytes inline, and its bytes follow in the message. A handle takes 4 bytes. The receiver of the runtime uses only the fields named below the table, and the program or the C library uses the others.

| Offset | Size | Field | MIDL type | Meaning |
|---|---|---|---|---|
| `0x00` | 4 | `version` | `u32` | 4. The receiver refuses another value. |
| `0x04` | 4 | `pid` | `u32` | The process ID. The C library answers `getpid` with it. |
| `0x08` | 4 | `parent` | `u32` | The process ID of the parent. The C library answers `getppid` with it. |
| `0x0C` | 4 | `user` | `u32` | The user of the process. |
| `0x10` | 16 | `app_id` | `string<128>` | The app ID. The C library marks a process as a system component when it starts with `system.`. |
| `0x20` | 16 | `bundle` | `string<1024>?` | The folder of the program's package in the process's namespace, absent when the program is not a file of an installed app's package. |
| `0x30` | 4 | `arguments` | `handle<MemoryObject>` | The [arguments object](#the-arguments-object). |
| `0x34` | 4 | `handle_count` | `u32` | The startup handles that the `Handles` messages carry. The receiver refuses a count above 32, which the sender does not check. |
| `0x38` | 4 | `namespace_count` | `u32` | The entries that the `Namespace` messages carry. The receiver refuses a count above 32, which the sender does not check. |
| `0x3C` | 4 | `process` | `handle<Process>` | A handle to the process itself, with the rights of the process manager's own. The allocator maps with it. |
| `0x40` | 4 | `thread` | `handle<Thread>` | A handle to the first thread. |
| `0x44` | 4 | `launcher` | `client_end<Launcher>` | The connection to the process manager's `Launcher`, served for this process ID. |
| `0x48` | 4 | `directory` | `client_end<mikros.service.Directory>` | The process's connection to the service directory, bound to its identity by the service manager. |
| `0x4C` | 4 | `time_page` | `handle<MemoryObject, READ \| MAP>?` | The page of the time service, when the process manager has it. |
| `0x50` | 4 | `clock_page` | `handle<MemoryObject, READ \| MAP>` | The kernel's clock page. |
| `0x54` | 4 | padding | | Zero. The receiver refuses a message with a non-zero byte in it. |
| `0x58` | 8 | `program_base` | `u64` | The load bias of the program's image: its link-time addresses plus this value are its run-time addresses. |
| `0x60` | 8 | `program_phdr` | `u64` | The run-time address of the program headers of the image. |
| `0x68` | 4 | `program_phnum` | `u32` | The number of program headers. |
| `0x6C` | 4 | padding | | Zero, as above. |
| `0x70` | 8 | `interpreter_base` | `u64` | The load bias of the dynamic linker, or 0 when the program has none. |
| `0x78` | 16 | `working_directory` | `string<1024>` | The folder the program starts in. |
| `0x88` | 4 | `umask` | `u32` | The file creation mask. |
| `0x8C` | 4 | padding | | Zero, as above. |
| `0x90` | 16 | `program` | `string<1024>` | The path of the executable in the process's namespace. |

The receiver uses `version`, `handle_count`, `namespace_count` and `process`. The sender duplicates `process` and `thread` with the rights of its own handles, and `clock_page` and `time_page` with `TRANSFER`, `READ`, `MAP` and `INSPECT`, of which the receiver keeps `READ` and `MAP`. The object types in the table are those that the decoder checks.

### Startup handles and the namespace

| Type | Field | Value |
|---|---|---|
| `StartupHandle`, 12 bytes | `role`, `u32`, at 0 | A `HandleRole`. |
| | `id`, `u32`, at 4 | Chosen by the sender and read by the program, as the roles below say. |
| | `handle`, a handle of any type, at 8 | The handle. |
| `NamespaceEntry`, 24 bytes | `path`, `string<1024>`, at 0 | The absolute path of the entry. |
| | `directory`, `client_end<Node>`, at 16 | The connection to the directory that the path names. The bytes 20 to 23 are padding, and must be zero. |

`HandleRole` is a flexible enumeration of `u32`: a value that it does not name is kept as it is.

| Value | Role | Use |
|---|---|---|
| 1 | `STDIN` | The C library installs the handle as descriptor 0. |
| 2 | `STDOUT` | Descriptor 1. The process manager gives a stream, with the id `1 \| 2 << 28`, when the starter gave no handle with the role, the app is not `system.logsvc` and the process has fewer than 32 handles. The service manager gives its own streams to the services that it starts. |
| 3 | `STDERR` | Descriptor 2. Given as `STDOUT` is, with the id `2 \| 2 << 28`. |
| 4 | `PROVIDER` | The server end of the channel that the starter keeps the client end of. For a service, which the service manager starts, it is a `mikros.service.Provider` channel, on which the service manager sends `Connect` for each connection to a protocol that the service provides. For a driver, which the device manager starts, it is a `mikros.driver.Driver` channel, on which the device manager is the client. Services and drivers take the first one. |
| 5 | `PRIORITY` | A `PRIORITY` resource with the id 0 that covers the priorities from 17 to the one that the manifest of a service or a driver sets, up to 31. The service manager and the device manager give none for a priority up to 16, and a priority above 31 fails the start of the service or the driver. |
| 6 | `TERMINAL` | Named in the enumeration. Nothing in the repository sends or reads a handle with this role. |
| 16 | `USER` | A handle that the sender and the program agree on by its `id`. The C library installs one whose `id` names a descriptor. |

A program of the C library takes the others once with `mikros_take_startup_handle(role, id)`, which gives 0 for a handle that it has not. The receiver accepts at most 32 handles, and the process manager adds `STDOUT` and `STDERR` only while it has fewer than 32.

The C library reads the `id` of a standard role or a `USER` handle as a descriptor:

| Bits | Meaning |
|---|---|
| 0 to 23 | The descriptor number. For `STDIN`, `STDOUT` and `STDERR` it must be 0, 1 and 2, and a handle with another number is closed. |
| 24 to 27 | Zero. Any other value closes the handle, and so does a descriptor number of 1024 or more, or one in use. |
| 28 to 31 | The kind of the descriptor: 1 a file or directory, a channel of `Node`; 2 a stream; 4 a memory object; 8 a slave terminal, an event; 9 a channel; 10 any other handle. A `USER` handle with another kind stays for the program. |

A handle whose object type is not that of the kind is closed, and its descriptor stays closed. A handle with a standard role is taken as a descriptor whatever its kind: with a kind that is not in the table, which includes the kind 0 of a bare `id` of 0, 1 or 2, it is closed and not installed. The C library then reserves the descriptor: it holds nothing, and calls on it fail as on a closed descriptor.

### The arguments object

The `arguments` object is a memory object that the sender fills. All counts are little-endian.

| Offset | Size | Field |
|---|---|---|
| 0 | 4 | `argc`, the number of arguments. |
| 4 | 4 | `envc`, the number of environment strings. |
| 8 | to the end | `argc` arguments, then `envc` strings of the form `NAME=value`, each followed by a byte 0. |

The process manager builds an object of whole pages, so zero bytes follow the strings. Its `start::arguments` makes the object for the service manager, with `envc` 0; the other objects are those that its callers give it. Before it sends the object, it builds a new one from it for each of these cases, in this order. For a script, the interpreter's path, the argument of the script's first line when there is one, and the script's path come before the arguments after the first, and the environment stays as it was, so `envc` does not change; an object that does not hold as many strings as it counts is `INVALID_ARGS`, and the start is killed. When the namespace has an entry `/tmp`, every string that begins with `TMPDIR=` is removed and `TMPDIR=/tmp` is appended to the environment. For an app, `MIKA_MODE` and `MIKA_EXECUTABLE` are set, and so is `HOME` when the app ID is not the spawner's, and `XDG_CACHE_HOME` too when the app has a cache; each replaces a string of its name and is appended. An object that does not hold as many strings as it counts is passed on unchanged by the last two. Only the last two make sure that `envc` is at least 1. [Launching and ending processes](../processmgr/launcher.md) has the rules. `mikros-rt` does not decode the object: a program on it reads it itself. The C library and the process manager read at most 1 MiB of it, the first 1048576 bytes, and drop the rest without a message. The C library refuses the process, with the exit code 127, when the size or the contents of the object cannot be read, when the object is shorter than 8 bytes, or when it has fewer strings than the counts say, and otherwise builds `argv` and `envp` from the strings.

### The ABI note and the relocation

A program with the feature `entry` has a note in the section `.note.mikros.abi`, 28 bytes, little-endian:

| Offset | Size | Value |
|---|---|---|
| 0 | 4 | 7, the length of the name. |
| 4 | 4 | 8, the length of the descriptor. |
| 8 | 4 | 1, the type. |
| 12 | 8 | `Mikros` and a byte 0, padded to 4 bytes. |
| 20 | 4 | The minimum ABI level that the image needs: 0. |
| 24 | 4 | The ABI level that it was built for: 0. |

`__mikros_relocate` acts on these entries of the dynamic section, which has 16-byte entries, and on nothing else:

| Tag | Number | Handling |
|---|---|---|
| `DT_NULL` | 0 | Ends the walk. |
| `DT_RELA` | 7 | The address of the table, relative to the load bias. |
| `DT_RELASZ` | 8 | The size of the table in bytes. |
| `DT_RELAENT` | 9 | The size of an entry. It must be 24, the value when the tag is absent. |
| `DT_REL`, `DT_RELR` | 17, 36 | `ud2`. |

An entry of the table is 24 bytes: the offset at 0, the information at 8 and the addend at 16. Its type, the low 32 bits of the information, must be `R_X86_64_RELATIVE` (8), and the routine stores the bias plus the addend at the bias plus the offset. Any other type is `ud2`. The bias is the address of `__ehdr_start` minus the `p_vaddr` of the `PT_LOAD` segment at file offset 0. The routine does nothing when `e_type` is not 3, when there is no such segment, or when there is no `PT_DYNAMIC`. It does not look at `DT_JMPREL`, and it does not check the symbol part of the information.
