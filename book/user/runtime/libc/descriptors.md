---
title: Descriptors in the C library
description: The C library keeps the table of file descriptors. This page lists what a descriptor can be, how the table is filled and duplicated, the conversions to handles, and the memory and terminal kinds.
---

## Overview

A C program names its open files, pipes, terminals and memory by small numbers. The layer of the [C library](index.md) keeps them in one table of up to 1024 entries; each entry holds a description of one of ten kinds, shared by every descriptor that was duplicated from it, and a close-on-exec flag of its own. The descriptors that a process is started with come from the handles of its startup transfer. The functions `mikros_fd_from_handle`, `mikros_handle_from_fd` and `mikros_fd_handle` move between descriptors and kernel handles.

The page covers the table (`fd`), memory descriptors (`memfd`) and terminals (`terminal`). What a file or folder descriptor does is on the [files page](files.md), and polling and timers on the [events page](events.md). The page depends on the [startup transfer](../index.md#starting-through-the-c-library) for the handles and on the [terminal service](../../services/termsvc/index.md) for terminals.

## Model

### The kinds

| Kind | What it holds | Passed to a child |
|---|---|---|
| Stream | The handle of a stream: a pipe or a standard stream | Yes, as a stream handle |
| File | A connection to a file, with its path and the namespace device; the cursor is kept by the file server | Yes, the connection |
| Directory | A connection to a directory and its listing | Yes, the connection |
| Folder | A folder above the namespace entries, made by the layer | No |
| Epoll | An epoll instance | No |
| Timer | A timer descriptor | No |
| Terminal | A token of a terminal | Yes, the token only |
| Memory | A memory object and its byte size | Yes |
| Channel | A channel handle | Yes |
| Handle | Any handle | Yes |

An entry is a description and the flag `close_on_exec`. `dup` makes another entry for the same description, so that the cursor of a file and the status flags are shared. `O_APPEND` is applied when a file is opened, and `O_NONBLOCK` is read only by terminal and timer descriptors: on files and memory descriptors the stored flags change nothing for `read` and `write`. A file or directory description keeps the path that it was opened with, the device (the index of its namespace entry plus 1), and the flags of the open without `O_CREAT`, `O_EXCL`, `O_TRUNC` and `O_CLOEXEC`.

### The table

The table has `FDS_MAX` = 1024 entries. A new descriptor takes the lowest free number that is at least the number asked for. A table that has no free number gives `EMFILE`. The descriptors 0, 1 and 2 that the process was started without are reserved when the layer installs the table: no new descriptor takes them, calls on them fail as for a closed descriptor, and `close` of a reserved one returns `EBADF` once and releases it. `dup2` and `dup3` onto one release it too.

### The ID of a startup handle

A startup handle of the role `User` names a descriptor in its `id`: the descriptor number is the low 24 bits (the largest is 2^24 - 1), bits 24 to 27 are 0, and the kind is the top four bits, shifted down 28.

| Kind | Value | The object it needs |
|---|---|---|
| File | 1 | A channel; its attributes tell a file from a directory |
| Stream | 2 | A stream |
| Memory | 4 | A memory object |
| Terminal | 8 | An event |
| Channel | 9 | A channel |
| Handle | 10 | Any object |

## Behavior

### Installing the table

At the start the layer takes from the transfer the handles with the roles `Stdin`, `Stdout` and `Stderr`, which become descriptors 0, 1 and 2, and the `User` handles of the kinds above. It leaves the other handles in the list of startup handles. A handle becomes a descriptor only when its `id` is valid, the number is free, and its object has the type of the kind. Otherwise the layer closes the handle and the descriptor stays closed. A handle with the role `Stdin`, `Stdout` or `Stderr` must have the `id` 0, 1 or 2 to match. A file or directory that is installed this way has an empty path and device 0, so a relative path that is given with it as the directory of an `*at` call is resolved from `/`, and `fchdir` to it leaves the working folder empty. Last, each of 0, 1 and 2 that is not open is reserved.

### Duplicating

| Call | Behavior |
|---|---|
| `dup` | The lowest free number |
| `fcntl` `F_DUPFD`, `F_DUPFD_CLOEXEC` | The lowest free number from the argument on; `EINVAL` when the argument is 1024 or more; `EBADF` for a closed descriptor |
| `dup2` | Replaces the entry at the target and closes the one it had; `EBADF` when the target is 1024 or more or the source is closed |
| `dup3` | As `dup2`; the flags may only be `O_CLOEXEC`, and the same number for both gives `EINVAL` |

`fcntl` also reads and sets the close-on-exec flag (`F_GETFD`, `F_SETFD`) and the status flags (`F_GETFL`, `F_SETFL`). `F_SETFL` changes only `O_APPEND` and `O_NONBLOCK`. For a stream, epoll, folder, memory, channel and handle description, `F_GETFL` reports `O_RDWR` and `F_SETFL` has no effect. `F_ADD_SEALS` and `F_GET_SEALS` are for memory descriptors; any other kind gives `EINVAL`, and a closed descriptor `EBADF`. An unknown command gives `EINVAL`.

### Pipes

`pipe` and `pipe2` make a stream and two descriptors on it. The only flag is `O_CLOEXEC`; any other gives `EINVAL`. When the second descriptor cannot be made, the first is closed and the error returned. A read on a stream waits for data or for the peer to close, and a closed peer reads as end of file (0). A write waits for room; with the peer closed it sends `SIGPIPE` to the calling thread and returns `EPIPE`. The flag `O_NONBLOCK` has no effect on a stream, which always waits. A stream has no position: `pread`, `pwrite` and `lseek` give `ESPIPE`.

### Descriptors and handles

| Function | Behavior |
|---|---|
| `mikros_fd_from_handle(handle, kind)` | Makes a descriptor of the kind for the handle, taking the handle; the kinds it accepts are File and Channel (1 and 9, which need a channel), Stream (2), Timer (3, which needs a timer), Memory (4) and Handle (10); Terminal (8) and every other kind are refused. Returns the number, or -1 with `errno`: `EBADF` for a handle that is not valid, `EINVAL` when the kind does not fit the object, `EMFILE` for a full table. On success the handle belongs to the descriptor; with `EBADF` or `EINVAL` it stays with the caller, and with `EMFILE` the layer closes it. |
| `mikros_handle_from_fd(fd, &handle)` | A new handle to the object of a stream, channel, handle or memory descriptor, with the same rights. Returns 0, or -1 with `errno`: `EBADF` for a closed descriptor, `EINVAL` for any other kind or when the duplicate fails, `EFAULT` for a null pointer. |
| `mikros_fd_handle(fd)` | A new handle with the same rights to the object behind the descriptor: the stream of a stream, the token of a terminal, the connection of a file or directory, the memory object, the channel or the handle. Returns the handle, or the negated error number. Epoll, timer and folder descriptors have none, and neither has a closed one: the result is `-EBADF`. |

### Memory descriptors

`memfd_create(name, flags)` accepts the flags `MFD_CLOEXEC` (1) and `MFD_ALLOW_SEALING` (2), and any other gives `EINVAL`; the name only has to be a non-null pointer (`EFAULT`). It makes a resizable memory object of one page and a descriptor on it, and the descriptor takes close-on-exec from the flag. Without `MFD_ALLOW_SEALING` it applies the seal `F_SEAL_SEAL` at once.

The layer keeps the byte size and the offset; the object holds whole pages, at least one. `read` and `pread` are limited to the size and copy in pieces of 1 MiB; a failed piece returns the error even when earlier pieces were copied. `write` and `pwrite` grow the object to the end of the write when it lies beyond the size, without checking the seals, then copy in pieces of 1 MiB; an offset plus length that overflows gives `EINVAL`. `read` and `write` advance the offset by what they transferred, and `pread` and `pwrite` leave it. `lseek` takes `SEEK_SET`, `SEEK_CUR` and `SEEK_END` on the byte size, and any other whence or a negative result gives `EINVAL`.

`ftruncate` sets the size with the seals checked: shrinking with `F_SEAL_SHRINK` set, or growing with `F_SEAL_GROW` set, gives `EPERM`. A size that changes the number of pages changes the object's size, and a shrink zeroes the bytes between the new size and the end of its last page. `F_ADD_SEALS` takes `F_SEAL_SEAL` (1), `F_SEAL_SHRINK` (2), `F_SEAL_GROW` (4) and `F_SEAL_WRITE` (8); any other bit gives `EINVAL`, and a seal that the object cannot take gives `EBUSY`. A shared mapping of the descriptor maps the same object; a private mapping maps a copy-on-write clone.

### Terminals

A terminal descriptor holds the token of a terminal. The layer connects to `mikros.terminal.Terminal` through the process's directory on the first use and keeps the connection; a failure gives `EIO`. A read asks for at most 32768 bytes in one request and copies what it gets; a write sends 32768 bytes at a time and stops at a short write. `O_NONBLOCK` gives a deadline of 0, any other descriptor waits without a limit. A status of the terminal service becomes an error number: `ShouldWait` and `TimedOut` give `EAGAIN`, `Interrupted` `EINTR`, `AccessDenied` `EPERM`, `BadHandle` `EBADF`, `InvalidArgs` and `OutOfRange` `EINVAL`, `NotSupported` `ENOTTY`, and any other `EIO`. Waiting for readiness uses an event of the terminal service: `USER0` is readable input and `USER1` is room for output. The `ioctl` requests that a terminal takes are in the [reference](reference.md#terminal-ioctl-requests).

## Invariants

- The table never holds more than 1024 entries.
- A descriptor that the process was started without is not handed out by `open`, `dup`, `pipe` or `memfd_create` until it has been closed or replaced.
- A duplicated descriptor shares the description of the first: one cursor, one set of status flags.
- A handle that `mikros_fd_from_handle` accepts belongs to the descriptor.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The table is full | 1024 descriptors are open | `EMFILE` from `open`, `dup`, `pipe`, `memfd_create` and `mikros_fd_from_handle` | Close descriptors |
| A startup handle is dropped | Its `id` is not valid, the number is taken, or the object has the wrong type | The handle is closed and the descriptor stays closed (reserved when 0 to 2) | Start the process with correct handles |
| A pipe's peer closes | The reader or writer ended | A read gives 0; a write raises `SIGPIPE` and gives `EPIPE` | Handle the signal and the error |
| A terminal is not reachable | The process has no `mikros.terminal.Terminal` in its directory | `EIO` | Start the process in a terminal session |

## Security considerations

A handle that the layer returns is a duplicate with the rights of the original: no call raises the rights. A child gets only the descriptors that the spawn names, never the epoll, timer or folder descriptors. A terminal passes to a child as its token, and the child connects to the service by itself.
