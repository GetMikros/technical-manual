---
title: C library reference
description: The system calls that the C library handles with their numbers, the functions it exports, its constants and layouts, and the tables that turn statuses and file server errors into error numbers.
---

## Overview

This page lists what the layer of the [C library](index.md) answers. A system call arrives in `__mikros_syscall` with a Linux x86-64 number and up to six arguments, and returns a value or the negated error number. A number that the table does not list returns `ENOSYS`. The exported functions are the ones that C programs, musl's patches and the Rust standard library call. The constants and layouts come after them, then the tables of errors.

Each area has a page that explains the behavior: [descriptors](descriptors.md), [files](files.md), [memory, threads and time](memory.md), [events](events.md) and [processes](processes.md).

## Syscalls

### Files and descriptors

| Numbers | Calls | Behavior |
|---|---|---|
| 0, 1, 19, 20, 17, 18, 8 | `read`, `write`, `readv`, `writev`, `pread64`, `pwrite64`, `lseek` | [Files](files.md) |
| 2, 257, 3 | `open`, `openat`, `close` | `open` is `openat` with `AT_FDCWD` |
| 4, 6, 5, 262, 332 | `stat`, `lstat`, `fstat`, `newfstatat`, `statx` | `lstat` is `stat` with `AT_SYMLINK_NOFOLLOW` |
| 83, 258, 95 | `mkdir`, `mkdirat`, `umask` | The mode of a new directory is masked with the umask before the call |
| 74, 75 | `fsync`, `fdatasync` | Both are `fsync` |
| 84, 87, 263 | `rmdir`, `unlink`, `unlinkat` | `rmdir` is with `AT_REMOVEDIR` |
| 82, 264, 316 | `rename`, `renameat`, `renameat2` | `renameat2` passes its flags |
| 86, 265, 88, 266 | `link`, `linkat`, `symlink`, `symlinkat` | |
| 90, 91, 268, 452 | `chmod`, `fchmod`, `fchmodat`, `fchmodat2` | `fchmodat2` passes its flags |
| 76, 77 | `truncate`, `ftruncate` | |
| 280 | `utimensat` | |
| 137, 138 | `statfs`, `fstatfs` | |
| 92, 93, 94, 260 | `chown`, `fchown`, `lchown`, `fchownat` | `lchown` is with `AT_SYMLINK_NOFOLLOW`; `fchownat` passes its flags |
| 217 | `getdents64` | |
| 79, 80, 81 | `getcwd`, `chdir`, `fchdir` | |
| 89, 267 | `readlink`, `readlinkat` | |
| 21, 269, 439 | `access`, `faccessat`, `faccessat2` | `faccessat2` passes its flags |
| 22, 293 | `pipe`, `pipe2` | `pipe` has no flags |
| 319 | `memfd_create` | |
| 32, 33, 292 | `dup`, `dup2`, `dup3` | |
| 72 | `fcntl` | |
| 16 | `ioctl` | Only a terminal descriptor takes it; a closed descriptor gives `EBADF` and any other kind `ENOTTY` |

### Memory and threads

| Numbers | Calls | Behavior |
|---|---|---|
| 9, 10, 11 | `mmap`, `mprotect`, `munmap` | [Memory](memory.md) |
| 12 | `brk` | Returns 0 |
| 205 | `set_thread_area` | Sets the thread pointer, with no check |
| 218, 186 | `set_tid_address`, `gettid` | |
| 202 | `futex` | |
| 60, 231 | `exit`, `exit_group` | `exit` ends the thread, `exit_group` the process |
| 24 | `sched_yield` | Returns 0 |

### Time and events

| Numbers | Calls | Behavior |
|---|---|---|
| 228, 35, 230 | `clock_gettime`, `nanosleep`, `clock_nanosleep` | [Memory, threads and time](memory.md) |
| 7, 271, 23, 270 | `poll`, `ppoll`, `select`, `pselect6` | [Events](events.md) |
| 213, 291, 233, 232, 281 | `epoll_create`, `epoll_create1`, `epoll_ctl`, `epoll_wait`, `epoll_pwait` | `epoll_wait` is `epoll_pwait` with no mask |
| 283, 286, 287 | `timerfd_create`, `timerfd_settime`, `timerfd_gettime` | |
| 13, 14, 127, 130, 34, 128, 131 | `rt_sigaction`, `rt_sigprocmask`, `rt_sigpending`, `rt_sigsuspend`, `pause`, `rt_sigtimedwait`, `sigaltstack` | |
| 62, 200, 234 | `kill`, `tkill`, `tgkill` | `tgkill` is `tkill` of its second and third arguments |

### Processes, identity and the system

| Numbers | Calls | Behavior |
|---|---|---|
| 39, 110 | `getpid`, `getppid` | [Processes](processes.md) |
| 102, 107, 104, 108, 115 | `getuid`, `geteuid`, `getgid`, `getegid`, `getgroups` | The first four return the same number |
| 109, 121, 112, 124 | `setpgid`, `getpgid`, `setsid`, `getsid` | |
| 59, 61 | `execve`, `wait4` | |
| 63, 99 | `uname`, `sysinfo` | |
| 170 | `sethostname` | `EPERM` |
| 140, 141 | `getpriority`, `setpriority` | `getpriority` returns 20; `setpriority` gives `EPERM` |
| 318 | `getrandom` | Fills the buffer from the system's random source, ignores the flags, and returns the length |

## Exported functions

These are the functions that a program, musl or the standard library calls by name. All are declared in `<mikros/...>` headers, apart from the ones named as without one.

### Startup and handles

| Function | Behavior |
|---|---|
| `mikros_abi_level()` | The ABI level of the running system, 0 |
| `mikros_take_startup_handle(role, id)` | The handle of the startup list with that role and `id`, once; 0 otherwise |
| `mikros_directory()` | The process's directory connection, which the layer keeps |
| `mikros_launcher()` | The process's `Launcher` connection |
| `mikros_process_self()` | The process's own handle, with the right to map |
| `mikros_namespace_entry(index, path, len, &directory)` | The `index`th entry of the namespace: its path with a `NUL` and its connection. `ENOENT` past the last, `ERANGE` when the path does not fit, `EFAULT` for a null pointer, `EIO` when the connection cannot be made; returns 0 or -1 with `errno` |
| `mikros_fd_from_handle`, `mikros_handle_from_fd`, `mikros_fd_handle` | [Descriptors and handles](descriptors.md#descriptors-and-handles) |

### Processes

| Function | Behavior |
|---|---|
| `mikros_executable_path(buf, len)` | The executable path that the process manager keeps, without a `NUL`: copies at most `len` bytes and returns the full length, or the negated error |
| `mikros_process_handle(pid)` | The handle of a child, once, until `wait4` has seen it exit; the negated error otherwise |
| `mikros_process_list(pids, max)` | The process IDs that the manager lists to the caller: stores at most `max` and returns the count, or -1 with `errno` `EIO` |
| `mikros_process_info(pid, &info)` | Fills a `struct mikros_process_info` (below); `ESRCH` for an unknown process or one that the caller may not see; 0 or -1 with `errno` |

### Services and the log

The functions are those of the [services](processes.md#services) table, with the types `mikros_client_t` (process ID, user, app ID of at most 128 bytes with its `NUL`, and the kernel object ID of the client), `mikros_service_status_t` and `mikros_log_record_t` (sequence, time stamps, process ID, app ID, severity, and a message of at most 1024 bytes with its `NUL`).

### Without a header

| Function | Behavior |
|---|---|
| `__mikros_syscall(n, a1 .. a6)` | The dispatcher of the table above |
| `__mikros_start`, `__mikros_dynamic_start`, `__mikros_system_process` | [The start](index.md#static-and-shared-builds) |
| `__mikros_volume_path(path, len, cap)` | [Files](files.md#other-calls) |
| `__mikros_runpath(path, origin, buf, len)`, `__mikros_library_path(kind, buf, len)`, `__mikros_library_file(name, buf, len)` | [Dynamic libraries](index.md#dynamic-libraries) |
| `__mikros_cpu_count()`, `__mikros_sched_affinity(...)`, `__mikros_thread_affinity(...)` | [Affinity](memory.md#affinity) |
| `__mikros_timezone(buf, len, refresh)` | [Clocks](memory.md#clocks) |
| `__mikros_user(...)`, `__mikros_group(...)` | [Users and groups](processes.md#users-and-groups) |
| `__mikros_clone`, `__mikros_unmapself`, `__mikros_thread_joined` | [Threads](memory.md#ending-a-thread) |
| `pthread_yield` | `sched_yield` |
| `mikros_<name>` | One function for each system call of the kernel, generated at build time from the kernel's table of system calls, such as `mikros_handle_close`; the standard library and the layer call them |

## Types

### `struct mikros_process_info`

All fields are in the order of the C structure.

| Field | Type | Meaning |
|---|---|---|
| `pid` | `i32` | The process ID |
| `parent` | `i32` | The parent's ID |
| `process_group` | `i32` | The process group |
| `session` | `i32` | The session |
| `login_session` | `u32` | The login session |
| `user` | `u32` | The user |
| `koid` | `u64` | The kernel object ID of the process |
| `app_id` | `char[129]` | The app ID with its `NUL` |
| `path` | `char[1025]` | The executable's path with its `NUL` |

### Limits and constants

| Name | Value | Meaning |
|---|---|---|
| `FDS_MAX` | 1024 | Descriptors; also the most that `poll` and `select` take |
| `ID_FD` | 2^24 - 1 | The largest descriptor number of a startup handle |
| `PATH_MAX` | 4096 | The longest path with its `NUL` |
| `REDIRECTS_MAX` | 40 | Redirects of an open |
| `ARGUMENTS_MAX` | 1 MiB | The `arguments` object that is read |
| `CHUNK_MAX` | 32768 | A file or terminal transfer of one call |
| `HANDLES_MAX` | 32 | Handles that a spawn passes |
| `NESTS_MAX` | 4 | Nested epoll instances |
| `SIGNALS` | 64 | Signal numbers |
| `ALTSTACK_MIN` | 16384 | The smallest alternate signal stack |
| `PROTOCOL_MAX`, `INSTANCE_MAX`, `NAME_MAX`, `ID_MAX`, `COMPONENT_MAX` | 128, 64, 64, 128, 255 | Strings of the services calls |
| `RECORDS_MAX` | 32 | Log records of one `mikros_own_log_read` |
| `SAME_RIGHTS` | 1 << 31 | The rights argument of a duplicate that keeps all rights |
| `UMASK` | `0o022` | The creation mask before the start has received the transfer's, which then replaces it |
| `REFUSED` | 127 | The exit code of a process whose start is refused |

### Terminal ioctl requests

A terminal descriptor takes these requests, and any other gives `ENOTTY`.

| Request | Value | Behavior |
|---|---|---|
| `TCGETS` | `0x5401` | Writes the 60-byte `termios` |
| `TCSETS`, `TCSETSW`, `TCSETSF` | `0x5402`, `0x5403`, `0x5404` | Sets the attributes now, after the output drains, or after it drains and the input is flushed |
| `TCSBRK` | `0x5409` | A nonzero argument drains the output, 0 sends a break |
| `TCFLSH` | `0x540B` | The argument 0 flushes the input, 1 the output, 2 both; any other `EINVAL` |
| `TIOCSCTTY` | `0x540E` | Makes the terminal the controlling terminal |
| `TIOCGPGRP`, `TIOCSPGRP` | `0x540F`, `0x5410` | Reads and sets the foreground group as an `i32`; a negative value gives `EINVAL` |
| `TIOCGWINSZ`, `TIOCSWINSZ` | `0x5413`, `0x5414` | Four `u16`: rows, columns, width, height |
| `TIOCGPTN` | `0x80045430` | Writes a `u32` |

The `termios` is 60 bytes: the input, output, control and local flags (four `u32` at 0, 4, 8 and 12), `c_line` at 16 (0), 32 control characters from 17, the input speed at 52 and the output speed at 56.

## Errors

### Errors of kernel statuses

| Status | Name | Error |
|---|---|---|
| -2 | `NOT_SUPPORTED` | `ENOTSUP` (`ENOEXEC` for the status of a start) |
| -3 | `NO_RESOURCES` | `EAGAIN` |
| -4 | `NO_MEMORY` | `ENOMEM` |
| -10 | `INVALID_ARGS` | `EINVAL` |
| -11 | `BAD_HANDLE` | `EBADF` |
| -13 | `ACCESS_DENIED` | `EACCES` |
| -14 | `OUT_OF_RANGE` | `ERANGE` |
| -21 | `TIMED_OUT` | `ETIMEDOUT` |
| -22 | `SHOULD_WAIT` | `EAGAIN` |
| -24 | `PEER_CLOSED` | `EPIPE` |
| -25 | `NOT_FOUND` | `ENOENT` |
| -26 | `ALREADY_EXISTS` | `EEXIST` |
| -27 | `INTERRUPTED` | `EINTR` |
| Any other | | `EIO` |

### Errors of the file servers

| File server error | Error |
|---|---|
| `NotFound` | `ENOENT` |
| `Exists` | `EEXIST` |
| `NotDirectory` | `ENOTDIR` |
| `IsDirectory` | `EISDIR` |
| `NotEmpty` | `ENOTEMPTY` |
| `NoSpace` | `ENOSPC` |
| `ReadOnly` | `EROFS` |
| `AccessDenied` | `EACCES` |
| `Invalid`, `BadState` | `EINVAL` |
| `NameTooLong` | `ENAMETOOLONG` |
| `CrossDevice` | `EXDEV` |
| `Loop` | `ELOOP` |
| `Io`, `Unknown` | `EIO` |
| `NotSupported` | `ENOTSUP` |
| `Busy` | `EBUSY` |
| `TooBig` | `EFBIG` |
| `WouldBlock` | `EAGAIN` |
| `Refused` | `ECONNREFUSED` |

### The numbers

The layer uses the Linux numbers of x86-64: `EPERM` 1, `ENOENT` 2, `ESRCH` 3, `EINTR` 4, `EIO` 5, `E2BIG` 7, `ENOEXEC` 8, `EBADF` 9, `ECHILD` 10, `EAGAIN` 11, `ENOMEM` 12, `EACCES` 13, `EFAULT` 14, `EBUSY` 16, `EEXIST` 17, `EXDEV` 18, `ENODEV` 19, `ENOTDIR` 20, `EISDIR` 21, `EINVAL` 22, `EMFILE` 24, `ENOTTY` 25, `EFBIG` 27, `ENOSPC` 28, `ESPIPE` 29, `EROFS` 30, `EPIPE` 32, `ERANGE` 34, `ENAMETOOLONG` 36, `ENOSYS` 38, `ENOTEMPTY` 39, `ELOOP` 40, `ENOTSUP` 95, `ETIMEDOUT` 110 and `ECONNREFUSED` 111.
