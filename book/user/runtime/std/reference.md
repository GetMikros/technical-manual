---
title: Rust standard library reference
description: The items of std os mikros with the C library functions that each calls, their errors, and the types that carry a handle or a process description.
---

## Overview

This page lists what the patched [Rust standard library](index.md) adds in `std::os::mikros`, with the function of the [C library](../libc/reference.md) that each one calls. The items of `io`, `process`, `startup` and `namespace`, and `directory`, are behind the unstable feature `mikros_handles`. A handle is a `u32`, `RawHandle`. The functions that return a handle that the process keeps open give a `BorrowedHandle<'static>`, and those that give one to the caller give an `OwnedHandle`.

## Operations

### `AsHandleExt::handle`

```text
fn handle(&self) -> io::Result<OwnedHandle>
```

For any value that has a file descriptor.

| Field | Value |
|---|---|
| Calls | `mikros_fd_handle(fd)` |
| Effects | A new handle with the same rights to the object behind the descriptor: the stream of a pipe or a standard stream, or the connection to a file or directory. The caller owns it. |
| Errors | The negated number that the C library returns, as an operating system error |

### `ChildExt::take_process_handle`

```text
fn take_process_handle(&mut self) -> io::Result<OwnedHandle>
```

| Field | Value |
|---|---|
| Calls | `mikros_process_handle(pid)` of the child |
| Effects | The process handle that the process manager gave when it started the child. It can be taken once, until the child is waited for; later calls fail. |
| Errors | The negated number that the C library returns, for a process that is not a child, or whose handle was taken |

### `directory`

```text
fn directory() -> BorrowedHandle<'static>
```

The process's connection to its `Directory`, from `mikros_directory`. The C library never closes it.

### `startup::take_handle`

```text
fn take_handle(role: u32, id: u32) -> Option<OwnedHandle>
```

| Field | Value |
|---|---|
| Calls | `mikros_take_startup_handle(role, id)` |
| Effects | The startup handle with that role and `id` that no descriptor took, once. The caller owns it. |
| Errors | `None` when the handle was taken before or the process never had it (the C library returned 0) |

### `process::current`, `process::launcher`

```text
fn current() -> BorrowedHandle<'static>
fn launcher() -> BorrowedHandle<'static>
```

`current` is the process's own handle, with the right to map, from `mikros_process_self`. `launcher` is the process's `Launcher` connection from the startup transfer, from `mikros_launcher`, for calls such as `Spawn` with startup handles. The C library never closes either.

### `process::list`

```text
fn list() -> io::Result<Vec<u32>>
```

| Field | Value |
|---|---|
| Calls | `mikros_process_list(pids, max)` |
| Effects | The IDs of the processes that the process manager lists to the caller. The function asks with the capacity of its vector, and when the count that returns is larger, makes room for it and asks again. |
| Errors | The last operating system error when the call returns a negative count |

### `process::info`

```text
fn info(pid: u32) -> io::Result<ProcessInfo>
```

| Field | Value |
|---|---|
| Calls | `mikros_process_info(pid, &info)` |
| Effects | What the process manager knows of the process, in a `ProcessInfo`. The text fields are read up to their `NUL` and lossy-converted from UTF-8. |
| Errors | `ESRCH` (3) for a `pid` that does not fit an `i32`; otherwise the last operating system error of the call |

### `namespace::entries`

```text
fn entries() -> io::Result<Vec<NamespaceEntry>>
```

| Field | Value |
|---|---|
| Calls | `mikros_namespace_entry(index, path, len, &directory)`, with index 0, 1, 2, and so on |
| Effects | The entries in the order the process got them, those below others' paths included. The path buffer starts at 256 bytes and doubles on `ERANGE`. The call ends with `ENOENT` past the last entry. |
| Errors | Any other error of the call, and an `InvalidData` error for a path with no `NUL` |

### The metadata of a file

`std::os::mikros::fs::MetadataExt` for `Metadata` gives `st_dev`, `st_ino`, `st_mode`, `st_nlink`, `st_uid`, `st_gid`, `st_rdev`, `st_size`, `st_atime`, `st_atime_nsec`, `st_mtime`, `st_mtime_nsec`, `st_ctime`, `st_ctime_nsec`, `st_blksize` and `st_blocks` from the file status that the [C library](../libc/files.md#status) fills. `st_blocks` counts 512-byte blocks.

## Types

| Type | Definition |
|---|---|
| `RawHandle` | `u32`, the value of a kernel handle |
| `OwnedHandle` | A handle that the value owns and closes with `mikros_handle_close` when it is dropped. `from_raw_handle` takes a handle, `as_raw_handle` shows it, and `into_raw_handle` gives it up and keeps it open. |
| `BorrowedHandle<'a>` | A handle that the value borrows and never closes; `borrow_raw` takes the raw value and `as_raw_handle` shows it. |
| `NamespaceEntry` | The `path` (a `PathBuf`) of the entry, and its `directory`, a `BorrowedHandle<'static>` |
| `ProcessInfo` | `pid`, `parent`, `process_group`, `session`, `login_session`, `user` (each `u32`), `koid` (`u64`), `app_id` (`String`) and `path` (`PathBuf`) |

### The layout of the process's description

`ProcessInfo` is read from `struct mikros_process_info`, whose fields are, in order, `pid`, `parent`, `process_group` and `session` (each `i32`), `login_session` and `user` (each `u32`), `koid` (`u64`), `app_id` (129 bytes) and `path` (1025 bytes).

### The raw types

`std::os::mikros::raw` defines the aliases `blkcnt_t` (`i64`), `blksize_t` (`c_long`), `dev_t` (`u64`), `ino_t` (`u64`), `mode_t` (`c_uint`), `nlink_t` (`c_ulong`), `off_t` (`i64`), `time_t` (`i64`) and `pthread_t` (`c_ulong`). They are marked as deprecated since 1.8.0.

## Errors

An error of these functions is the operating system error whose number the C library returned: the negated result of a function that returns a handle or a length, and `errno` for a function that returns -1. The numbers are those of the [C library](../libc/reference.md#the-numbers).
