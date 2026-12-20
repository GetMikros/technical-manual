---
title: The Rust standard library on Mikros
description: Rust programs use the standard library with eleven patches that add the target OS mikros to its Unix backend and the module os::mikros. This page lists what the patches change and what they refuse.
---

## Overview

A Rust program on Mikros uses the Rust standard library, built for the target OS `mikros`. The library is the upstream one with eleven patches. They add `mikros` to the lists of systems for which the Unix backend of the library is used, so that files, descriptors, pipes, threads, time, memory and the other parts that the patches leave alone run on the [C library](../libc/index.md) as they do on other Unix systems. They change what Mikros needs beyond that: how a process is started, the path of the executable, the first three descriptors, and a new module, `std::os::mikros`, that gives the kernel handles behind descriptors, the startup handles, the namespace, the launcher and the process manager's list of processes.

The library starts in the C library, which receives the [startup transfer](../index.md#starting-through-the-c-library). The functions and types of `std::os::mikros`, and the functions of the C library that they call, are in the [reference](reference.md).

## Model

### The patches

Each patch adds to the ones before it. All of them name the target OS `mikros`.

| Patch | What it changes |
|---|---|
| Platform | Adds the target to the Unix backend: the build script's list of systems, the arguments, the error text, and the helper `unsupported` of the platform layer. It takes random bytes from `getrandom`, and marks the setting of a thread's name and the executable's path as unsupported (the next patches but one replace the path). Adds `std::os::mikros` with `fs` (`MetadataExt`) and `raw` (type aliases), and has `std::os::unix` take it as its platform module. Links `unwind` statically from the sysroot. |
| Spawn | Enables the descriptor and pipe code that a Unix target has, and starts every process with `posix_spawn`, never with `fork`. |
| Current executable | Gives `current_exe` the path that the process manager keeps. |
| Handles | Adds `std::os::mikros::io` (`OwnedHandle`, `AsHandleExt`) and `std::os::mikros::process::ChildExt`. |
| Startup | Adds `BorrowedHandle`, `std::os::mikros::directory` and `std::os::mikros::startup::take_handle`. |
| Process self | Adds `std::os::mikros::process::current`. |
| Process list | Adds `std::os::mikros::process::list`, `info` and `ProcessInfo`. |
| Birth time | Has `Metadata::created` read the fields `st_birthtime` and `st_birthtime_nsec` of the file status, as other systems with a birth time do, and not ask `statx`. |
| Namespace | Adds `std::os::mikros::namespace`. |
| Launcher | Adds `std::os::mikros::process::launcher`. |
| Standard descriptors | Reserves descriptors 0, 1 and 2 at the start of a program that was started without them. |

The handle functions of `std::os::mikros` are behind the unstable feature `mikros_handles`. `MetadataExt` of `std::os::mikros::fs` and the type aliases of `std::os::mikros::raw` are stable; the aliases are marked deprecated since version 1.8.0 in favor of the `libc` crate.

### What the library leaves alone

Every module of the library that the patches do not name uses the code that the library has for Unix systems, which calls the C library. That holds for the file system (apart from the birth time), time, threads (apart from their names), synchronization, memory, standard streams, environment variables and the network module. What the C library does with those calls is in [the C library](../libc/index.md), among them the calls that it refuses.

## Behavior

### Starting a process

`std::process::Command` starts a process through `posix_spawn` of the C library, which [launches the program through the process manager](../../processmgr/launcher.md). The patch refuses the cases that need `fork`. `Command::spawn` and the functions built on it fail with an error of the kind `Unsupported` and the text "these process options need `fork`, which Mikros does not have" when the command sets a user ID, a group ID, a list of groups, a root directory, a closure to run in the child, or a new session, and when `posix_spawn` declines for any other reason that makes the library fall back to `fork`.

A command that sets or removes the `PATH` of the child and names the program without a slash is looked up by the patch, because `posix_spawn` takes a path. A bare program name with no change of `PATH` is passed to `posix_spawn` as it is and is not searched; the C library resolves it against the caller's current folder. The library takes the `PATH` that the child gets and tries the directories one after the other, an empty directory standing for `.`, with `posix_spawn` of `<directory>/<program>`. A child that has no `PATH` is searched in `/system/bin`. A directory that does not have the program, or is not a directory (`ENOENT`, `ENOTDIR`), is passed over; `EACCES` is remembered and tried past; any other result, success included, ends the search. When no directory takes the program, the error is `EACCES` if one refused with it, and `ENOENT` otherwise.

### The path of the executable

`std::env::current_exe` calls `mikros_executable_path` with a buffer of 1024 bytes. It grows the buffer to the length that the call returns when that is longer, and calls again. A negative result is an error: the value is the negated error number.

### The first three descriptors

At the start of a program the library looks at the descriptors 0, 1 and 2. A descriptor that is closed (`fcntl` with `F_GETFD` fails with `EBADF`) is replaced: the library opens `/dev/null` for reading and writing once, `dup2`s it onto each closed descriptor, and closes the `/dev/null` descriptor that it opened. When `/dev/null` cannot be opened the library stops there. The library has two other checks of the same descriptors for other systems, one with `poll` and one with `fcntl`; the patch turns both off for Mikros, and this block takes their place.

### The handles

`std::os::mikros` gives access to what a program receives beyond descriptors. The C library keeps the process's own handle, the connection to its `Directory` and to its `Launcher`, and the entries of its namespace open for as long as the program runs; the functions return them as `BorrowedHandle`, which never closes them. The other handles that a program asks for are owned: `OwnedHandle` closes the handle when it is dropped. The cards are in the [reference](reference.md).

## Invariants

- `Command::spawn` never calls `fork`: a process starts only through `posix_spawn`.
- A handle returned as `OwnedHandle` is closed once, when the value is dropped, and `into_raw_handle` gives up the closing.
- The handles of `directory`, `current`, `launcher` and the namespace are borrowed for `'static`: the C library never closes them while the program runs.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A command is refused | It sets a user, a group, groups, a root directory, a closure to run in the child, or a new session | `spawn` returns an `Unsupported` error and no process starts | Start the process without those options |
| A program is not found | No directory of the child's `PATH` has it | `ENOENT`, or `EACCES` when a directory refused it | Give the path of the program, or fix the `PATH` |
| `current_exe` fails | The C library cannot give the path | The error number that it returned | None |
| A handle is taken twice | `take_handle` or `take_process_handle` called again | `None`, or an error | None: the first caller owns the handle |

## Security considerations

The patches give a program no authority that it did not receive. `std::os::mikros` returns handles that the process manager gave to the process at its start. The refusal of `fork` means that a child never starts as a copy of its parent with the parent's handles: it gets only the descriptors and handles that the spawn gives it.
