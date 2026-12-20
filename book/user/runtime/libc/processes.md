---
title: Processes, services and users in the C library
description: How the C library starts, signals and waits for processes through the process manager, connects to services by protocol name, and answers user, group, uname and sysinfo calls.
---

## Overview

A C program has no `fork`. The layer of the [C library](index.md) starts a process with `posix_spawn` and replaces it with `execve`, each a call of the process manager's [`Launcher`](../../processmgr/launcher.md) with the descriptors that the child inherits. It identifies processes by the numbers that the manager keeps, signals them through the manager, and waits for them with `wait4`. It also connects a program to services by protocol name, answers questions about users and groups from the accounts service, and gives fixed answers for `uname` and `sysinfo`. This page covers `process`, `spawn`, `services`, `users`, `uname` and `sysinfo`.

It depends on the [process manager](../../processmgr/index.md), whose `Launcher` connection the process got in its [startup transfer](../index.md#starting-through-the-c-library), on the directory connection that gives access to services, and on the [accounts service](../../services/accountsvc/index.md). The functions that C programs call are in the [reference](reference.md#exported-functions).

## Model

### Identity

The process ID and the parent's ID come from the startup transfer and are numbers of the process manager. `getpid` and `getppid` return them. `getpgid` and `getsid` ask `GetInfo` for the process group and the session, and `setpgid` and `setsid` ask `SetProcessGroup` and `CreateSession`. The calls to the manager for `Spawn`, `Exec`, `Kill`, `CreateSession`, `SetProcessGroup` and the lookups run with every signal blocked, and the mask is restored afterwards, so that a handler cannot run between the request and the reply. `wait4` is the exception: it runs with the mask as it is and can be interrupted.

The user ID comes from the startup transfer. `getuid`, `geteuid`, `getgid` and `getegid` all return it, and the group of a user has the number of the user. A user of the accounts service that is an administrator is also in the group `admin` (1). `getgroups` returns the user and, for an administrator, the group 1.

### The process manager's errors

| The manager says | The call returns |
|---|---|
| Not found | `ESRCH` (for `wait4`, `ECHILD`) |
| Access denied | `EPERM` |
| Bad state, for `setsid` | `EPERM` |
| The transport fails | `EIO` |
| A failure of a start | By the table of [start statuses](reference.md#errors-of-kernel-statuses); status -2 is `ENOEXEC` |

## Behavior

### Starting a process

`posix_spawn` makes a request from the program path (made absolute against the caller's current folder, not against one that a file action sets), the arguments and the environment, packed into a memory object of whole pages as `argc`, `envc` and the `NUL`-terminated strings, the handles of the child, the working folder, and the process's creation mask. The app ID is not named, the user is the caller's, and the session is not a new one. It calls `Spawn`, and returns 0 or a positive error number, and stores the process ID.

1. The attributes are checked: only `POSIX_SPAWN_RESETIDS` (1), `POSIX_SPAWN_SETSIGDEF` (4), `POSIX_SPAWN_SETSIGMASK` (8) and `POSIX_SPAWN_USEVFORK` (64) are accepted, and any other flag gives `ENOSYS`. A signal mask with any bit set gives `ENOSYS`. `RESETIDS` and `SETSIGDEF` are accepted and change nothing.
2. The layer takes a snapshot of the descriptor table and applies the file actions to the snapshot. `FDOP_CLOSE` (1) removes a descriptor, with no error for a closed one. `FDOP_DUP2` (2) copies one, `EBADF` for a closed source. `FDOP_OPEN` (3) opens a path relative to the working folder, `ENOENT` when it cannot be normalized, with `O_CLOEXEC` honored and with the action's mode as it is, without the creation mask that an ordinary open applies. `FDOP_CHDIR` (4) and `FDOP_FCHDIR` (5) change the working folder of the child. Any other action gives `ENOSYS`.
3. The child gets the descriptors that are not close-on-exec and that can be passed (not epoll, timer or folder descriptors), as handles duplicated with the same rights. The descriptors 0, 1 and 2 have the roles `Stdin`, `Stdout` and `Stderr`, the others `User`, with the `id` made from the descriptor number and the kind. More than 32 handles, or a descriptor number above 2^24 - 1, gives `E2BIG`; a descriptor whose connection cannot be duplicated gives `EBADF`.
4. The request goes to `Spawn`. A failure of the manager becomes an error number by the table above, and a transport failure `EIO`.
5. On success the layer keeps the child's process handle in a table of children until `mikros_process_handle` takes it, or `wait4` sees the child exit.

`execve` makes the same request with the working folder and the descriptors of the caller and calls `Exec`. On success it ends the process with status 0, because the manager has already replaced the process; on an error it returns the negated number. The new program starts in the current folder with every signal unblocked and at its default.

### Waiting

`wait4(pid, status, options, rusage)` takes the options `WNOHANG` (1), `WUNTRACED` (2) and `WCONTINUED` (8) and gives `EINVAL` for any other bit. A process ID that is not a 32-bit number gives `ECHILD`. The selectors -1, 0 and the negative group IDs go to the manager's `Wait` as they are. `WNOHANG` waits until now and returns 0 when nothing has changed. The manager's statuses map by the table of kernel statuses (not found gives `ECHILD`, an interruption `EINTR`), and a failure of the call itself gives `EIO`. The status word is `(signal << 8) | 0x7f` for a stopped child, `0xffff` for a continued one, the signal number masked with `0x7f` for a child that a signal ended, and `(exit code & 0xff) << 8` otherwise. The resource usage is zero, 144 bytes. The call returns the process ID. A child whose status is of the kind that `wait4` reports as exited is removed from the table of children.

### Signalling

`kill(pid, signal)` accepts the signals 0 to 64. A process ID of 1 or more is a process, 0 is the caller's group, and -2 or less is the group of the absolute value; these are calls of `Kill` and `KillGroup`. `kill(-1, ...)` lists the processes and signals each except init and itself; it succeeds when one signal succeeds, gives `EPERM` when all are refused and `ESRCH` when there was no process. The signal 0 is sent to the manager like any other. The thread calls `tkill` and `tgkill` are in the [events page](events.md).

### Services

A program reaches a service through the directory connection that it keeps from its startup transfer. Each of these functions takes strings that are `NUL`-terminated and UTF-8, and a null pointer, a string over its limit or one that is not UTF-8 gives `InvalidArgs`. The limits are 128 bytes for a protocol, 64 for an instance and a service name, 128 for an ID, and 255 for a component name.

| Function | Behavior |
|---|---|
| `mikros_service_connect(protocol, instance, server)` | Asks the directory to connect the server end `server`, which the caller passes as a handle and which the layer takes in every case, to the protocol; returns `Ok` or the directory's status. |
| `mikros_service_register(protocol, instance, &provider)`, `mikros_service_unregister` | Register or remove a provider with `mikros.service.Registrar`. |
| `mikros_service_provider(&provider)` | The startup handle with the role `Provider`; `NotFound` when there is none. |
| `mikros_service_accept(provider, ...)` | Waits for the next client of a provider and returns its protocol, instance, server handle and the client's process ID, user, app ID and koid. |
| `mikros_service_status(name, &status)` | Pages through the list of `mikros.service.Services` until it finds the name; `NotFound` otherwise. |
| `mikros_service_start`, `_stop`, `_restart` | `mikros.service.ServiceControl`, with the service's name. |
| `mikros_own_log_read(after, records, max, &count)` | Reads up to 32 of the process's own log records after a sequence number from `mikros.log.OwnReader`. |
| `mikros_public_create`, `mikros_public_open(id, server)` | `CreatePublic` and `OpenPublic` of `mikros.packages.Installer`, which [Install service public folders](../../services/pkgsvc/public-folders.md) describes; the ID is at most 128 bytes. |
| `mikros_component_add(name)`, `mikros_component_install(package)` | `AddComponent` and `InstallComponent` of the same protocol, for the app's own ID; the name is at most 255 bytes. See [Install service components](../../services/pkgsvc/components.md). |

The functions return a `mikros_status_t`; a call that fails in the transport returns the peer-closed status.

### Users and groups

The accounts come from `mikros.session.Accounts`, paged by ID; the user 0 is named `system`. `__mikros_user` looks a user up by name or number and fills a name of at most 32 bytes and a full name of at most 128; `ENOENT` for an unknown one and `ERANGE` when a buffer is too small. `__mikros_group` knows the group `admin` (1), whose members are all administrators, and the group of each user, which has no other members. A member list is each name with its `NUL` and one more `NUL`. A failure to reach the accounts service gives `EIO`.

### uname, sysinfo and the host name

`uname` fills six fields of 65 bytes: the system name `Mikros`, the node name, the release (empty), the version (empty), the machine `x86_64` and the domain (empty). The node name is the content of `/system/config/hostname`, read at each call: 1 to 63 ASCII letters, digits and hyphens that do not start or end with a hyphen, with one final newline removed; a file that is missing, unreadable or not valid gives `mikros`. `sethostname` always gives `EPERM`. A null pointer gives `EFAULT`.

`sysinfo` fills a 368-byte record of which only the total and the free memory (offsets 32 and 40) and the memory unit (offset 104, 4096) are set; all other fields are 0.

## Invariants

- A process is started only by a call of the process manager; the layer has no `fork`.
- The child gets only the descriptors that are not close-on-exec and that can be passed.
- Every call to the process manager but `wait4` runs with all signals blocked.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A spawn is refused | The attributes or a file action are not supported | `ENOSYS` | Start with the supported ones |
| A spawn names too many handles | More than 32 descriptors pass, or one is above 2^24 - 1 | `E2BIG` | Close descriptors or mark them close-on-exec |
| The process manager is gone | The transport of a call fails | `EIO` | None |
| The accounts service is not reachable | The directory has no `mikros.session.Accounts` | `EIO` from the user and group calls | Retry |
| `/system/config/hostname` is invalid | The name breaks the rules | `uname` gives `mikros` | Correct the file |

## Security considerations

A kill or a wait is only a request: the process manager decides who may signal whom, and answers `AccessDenied` that the layer turns into `EPERM`. The layer never gives a child a handle that is not in its table of descriptors. `sethostname` is refused for every process, and `chown` changes nothing, so a program cannot change the system's identity through these calls.
