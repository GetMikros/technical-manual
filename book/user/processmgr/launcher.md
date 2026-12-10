---
title: Launching and ending processes
description: A program starts through the Launcher interface of the process manager. This page explains each step of a start, how a process ends and is reported, and the 14 operations of the Launcher.
---

## Overview

Every process that the process manager starts gets a `Launcher` endpoint, and asks through it for other processes: `Spawn` starts a child, `Exec` replaces the caller's program and keeps its process ID. The process manager loads the program from the namespace of the caller, builds the namespace and the arguments of the new process, sends them in a startup transfer, binds the new process's service directory, and only then lets the process run. It watches the process until it ends, keeps how it ended for its parent, and tells the parent with the signal `CHLD`.

This page follows a start from the request to the record, then the end of a process and what `Wait` reports, and lists the 14 operations of the endpoint as cards. The records and the model are in [Process manager](index.md), the namespace that a process gets is in [Namespaces of a process](namespaces.md), the questions to the permission broker are in [Permissions in the process manager](permissions.md), and the ordinals and the access policy are in the [reference](reference.md). The child's side of the transfer is in [Program start and the runtime](../runtime/index.md).

## Model

### The endpoint

The process manager serves one `Launcher` endpoint for each process that it starts, in a task bound to the process ID of that process. A request carries no identity: every operation acts for the record of the process ID, and whoever holds the client end acts as that process. Init has no endpoint, because it is registered and not started by the process manager.

The task reads one request at a time. `CreateSession`, `SetProcessGroup` and `OpenElevations` are answered in the loop itself. Every other operation runs as a task of its own, so that one that waits does not hold up the others, and replies can come in another order than the requests. The generated server stops reading the channel while 64 two-way requests of the connection wait for their reply, so the requests then queue in the channel. A message that does not decode closes the channel, and the task ends when the channel closes. The task is bound to the process ID and not to the process. After an `Exec` the task of the old endpoint goes on serving the same process ID until its channel closes, and the new program gets a second task for its own endpoint. A request on the old endpoint, which only a process that the old program passed its client end to can send, acts for the new record, with the app ID, user and permissions that record has.

The record of a process is added after `Complete` is sent, and the task that serves its endpoint runs from the start of the transfer. A request that reaches the task before the record exists, or after the parent collected the record of an ended process, finds no record of its caller. The rows below that say the caller has no record are the answer.

### What a new process gets

| Property | `Spawn` | `Exec` |
|---|---|---|
| Process ID | The next free ID, reserved before the start. | The caller's. |
| Parent | The caller. | The caller's parent. |
| Process group and session | The caller's. With `new_session`, the new process ID for both. | The caller's. With `new_session`, the caller's ID for both. |
| Login session | The caller's. With `login_session`, the new process ID. | The caller's. |
| User | The caller's, or `user` when it is not `CALLER_USER` and the caller holds `system.user_id.set`. | The caller's. |
| Elevation (`admin`) | The caller's. | The caller's. |
| App ID | The first that applies of [the choice below](#the-app-id-of-the-new-process). | The same. |
| Budget | The budget of its user and app ID. | The same, with the new app ID. |
| Working directory | `working_directory` of the request, or `/`. For a command whose request has a `working_directory` that lies in a folder of the root file system, that folder at its real path replaces it. An app that starts under an app ID other than its spawner's starts in the app's folder instead, unless a command's folder was given. | The same. |
| Umask | `umask` masked with `0o777`, or `0o022` for `DEFAULT_UMASK`. | The same. |
| Handles | Those of the request, then a stream for `STDOUT` and one for `STDERR`, each when the request has none of that role and the list has fewer than 32 handles. The log service gets none. | The same. |

The parent is fixed when the request is checked, before the process ID is reserved and the start begins: for a `Spawn` it is the caller's ID, for an `Exec` the caller's parent, which is read then. When the caller ends before the start is done, the new record has the ended caller as its parent and is not reparented, as [Parents, children and descendants](index.md#parents-children-and-descendants) says.

### The app ID of the new process

The app ID decides the namespace, the budget and the permissions of the process. `new_process` takes the first of these that applies, and the namespace of the process is that of the same app ID, except in the fifth case.

1. The `app_id` of the request, when it has one and `named_app` accepts it.
2. The owner of the command that the path reaches through the caller's `/system/commands`, as the install service names it for the user.
3. The ID of the portable app that the program starts as: a package file, or a program whose own folder holds a manifest.
4. The installed app whose package holds the program, judged by the caller's namespace.
5. For a binary that is a command of the system, the command's app ID, with the namespace of the caller's app ID.
6. The caller's own app ID.

A process whose app ID equals its spawner's keeps its spawner's portable-app state. For an app it gets `MIKA_MODE` and `MIKA_EXECUTABLE` like any app, but not `HOME`, `XDG_CACHE_HOME` or the app's folder as its working directory: those stay as the request gives them. A process with the app ID of a command starts no other process: its `Spawn` and `Exec` fail with `ACCESS_DENIED`.

## Starting a program

### The request

`Spawn` and `Exec` check the request in this order, in `new_process`. The first failure ends the call.

1. The path must start with `/`, else `INVALID_ARGS`.
2. A `user` other than `CALLER_USER` (`u32::MAX`), the caller's own ID included, or `login_session`, needs a `Spawn` by a caller that holds `system.user_id.set`, else `ACCESS_DENIED`. An `Exec` that asks for either always fails so. A caller without a record holds no permission, so it gets `ACCESS_DENIED` here and not `BAD_STATE`.
3. With an `app_id`, `named_app` decides, as the next section says. Without one, the process manager looks for a command: a path `/system/commands/name` with one more component, reached through an entry of the caller's namespace at `/system/commands` that no longer entry covers. It asks the install service for the owner of `name` for the user, and finds the folder of the root file system that `working_directory` lies in, with the rights of its entry, as the command's working folder. A failure of the install service is the status of the call: `NOT_FOUND` when the service cannot be reached, `PEER_CLOSED` when the call fails, otherwise the status it returns.
4. With neither, a program that is not in an installed package of the caller's namespace may start as a portable app or a build, as [Portable apps and builds](namespaces.md#portable-apps-and-builds) describes: a build is never started from `/system`, and a package file in a user's home folder that is named like one of the home folder's reserved folders is refused. Its errors are those of that step, among them `INVALID_ARGS`, `NOT_SUPPORTED`, `ALREADY_EXISTS` and `ACCESS_DENIED`. The step can make the app's folder on the file system, and the folder stays when a later step fails.
5. The caller's record must exist, else `BAD_STATE`. The steps 3 and 4 that read it fail the same way.
6. A caller whose app ID is a command's gets `ACCESS_DENIED`.
7. For `Spawn`, a caller whose login session is in the killed set gets `BAD_STATE`.
8. The app ID, the namespace, the user and the working directory are chosen as above. The arguments object is duplicated with the same rights, which fails with the status of `handle_duplicate`, `ACCESS_DENIED` when the object has no `DUPLICATE` right.

When the caller's app ID is `system.devicemgr` and namespaces come from the root file system, the new process's program is looked for first in the root file system's programs and the installed drivers, for a path under `/system`.

`Spawn` then needs the control endpoint of the service manager, else `BAD_STATE`, and reserves a process ID, else `NO_RESOURCES`. It sets the login session and the group and session of the request, and calls `Shared::start`. `Exec` sets the group and session for `new_session`, needs the control endpoint, else `BAD_STATE`, and calls `Shared::replace`.

### The check of a named app ID

`named_app` accepts `app_id` in one of these cases, and otherwise returns `ACCESS_DENIED`. The caller's record must exist, else `BAD_STATE`. Each question to the broker is asked for the caller's identity, and until the broker has answered the service manager that init asked for holds only `system.identity.set`, as [Permissions in the process manager](permissions.md) says.

- The app ID is `system.cli`, the program lies in `system/bin` of the boot image, and the caller holds `user.full_disk.access`.
- Otherwise the caller must hold `system.identity.set`, and then:
  - An app ID that does not start with `system.` must not contain `/`, and the program must lie in the app's package: below `/apps/id/`, below a user's `/users/user/apps/id/package/` once the path is normalized, or in `apps/id` of the boot image.
  - A `system.` app ID is accepted without a program manifest, that is without `programs/id.yaml` below `/system`. With one, the program must be the manifest's `binary` and the caller's app ID must be in its `spawned_by`. On the root file system the program and the binary are compared as paths, on the boot file system as the same file.
  - A manifest does not count, and the app ID is accepted, when `services/system.name/service.yaml` exists for the app ID (the app ID is a service's, and the log says so), or when the manifest does not parse (the log says where).

### Loading the program

`Shared::start_as` takes the budget of the user and app ID first, so that a failure to make a budget, `NO_RESOURCES`, comes before any namespace error. It then builds the namespace before it loads anything, so that a process that may not start fails as such whatever its program. It builds the namespace entries (`Namespaces::of`, with the errors that [Namespaces of a process](namespaces.md) lists), and for a command adds the working folder as an entry unless the namespace has one at its path. Then `start::load` runs:

1. The program is looked for in the caller's namespace, which is the `programs` that the caller's record keeps, and not in the new process's. A process whose namespace is an app's, installed or portable, looks in its own namespace first, for every path, and the device manager's spawn looks first in the root file system's programs for a path under `/system`. Only `NOT_FOUND` there goes on to the caller's namespace. The entry with the longest path that holds the program decides where the file comes from. A path that does not normalize gives `INVALID_ARGS`, and no entry that holds the path gives `NOT_FOUND`. An entry that is not executable, or a folder entry, gives `ACCESS_DENIED`. The boot image gives `NOT_FOUND` for a missing file and `ACCESS_DENIED` for one that is not a regular file or has no execute bit. A file system server is opened with `READ` and `EXECUTE`, must be a regular file whose mode has an execute bit, and is mapped read-only into the process manager for the load.
2. A file that starts with the package magic `MIKAPKG1` gives `INVALID_ARGS`. So does a file on a file system server that is refused with `ACCESS_DENIED` for lacking the right or the execute bit but starts with the magic. A boot image file that is not a regular file or has no execute bit gives `ACCESS_DENIED` without a look at its content.
3. A file that is not an ELF file must start with `#!`. The first line, at most 256 bytes with its line feed, must be UTF-8 and name an absolute interpreter, and may have one argument, the rest of the line after the blanks that follow the interpreter, else `NOT_SUPPORTED`. The interpreter is looked for in the same way and must be an ELF file, else `NOT_SUPPORTED`, so a script whose interpreter is a script fails so too, before any process is created.
4. An executable that is not a system component is an application: a file that lies outside `/system` of the boot image, or of the root file system when it comes from there. An application must name the dynamic linker, else `NOT_SUPPORTED`. The test runs the loader's checks of the file, before any process exists, and a refusal maps as in step 6.
5. `process_create` makes the process in the budget, named for the last component of the path. A name of more than 32 bytes gives `INVALID_ARGS`.
6. The loader maps the image, with the checks that [What the loader checks](../init/index.md#what-the-loader-checks) lists. The process manager gives it the bytes of the file, a `shared` memory object that holds the file (the paged object of a boot file, or the object that the file system server gives for `EXECUTE`), from which segments without `PF_W` are mapped, and a function that makes the private copy of a writable segment: a new memory object filled with the file's bytes, with zeros after them. The error `NotElf`, which covers a file that is shorter than 64 bytes, is not ELF64, little-endian and for x86-64, or has program header entries of another size, is `NOT_SUPPORTED`. A failed system call gives its own status, and every other refusal, among them an `ET_EXEC` image, a `PT_INTERP` other than the linker's path, a missing ABI note and a minimum ABI level above 0, is `INVALID_ARGS`.
7. For an image that names the dynamic linker, `/system/libraries/ld-mikros.dlib` is looked for as in step 1 and loaded into the same process, and the process starts at its entry. A linker that is itself dynamic gives `INVALID_ARGS`. For an application, the pages of the first executable segment of the linker, the first `PT_LOAD` with `PF_X`, become the only range from which the process may make system calls (`process_set_syscall_gate`, [the syscall gate](../../kernel/processes/index.md#the-syscall-gate-and-io-ports)), and a linker without an executable segment gives `INVALID_ARGS`.
8. The main thread's stack of 8 MiB is mapped, with a page below it that cannot be accessed, a thread is created, and `process_start` runs the thread with the new end of the `Bootstrap` channel as its argument. A failure before this point only drops the handles of the unstarted process, which the kernel discards, and kills nothing.

### The startup transfer

After the load, `start_as` prepares what the transfer carries, and a failure of any step kills the process.

1. The kernel object ID of the process is read.
2. For a script, the arguments become the interpreter, its argument, the script's path and the original arguments after the first. An arguments object that does not hold as many strings as it counts gives `INVALID_ARGS`.
3. When the namespace has an entry `/tmp`, `TMPDIR=/tmp` replaces the `TMPDIR` of the environment.
4. For an app, `MIKA_MODE` and `MIKA_EXECUTABLE` are set, and, when its app ID is not its spawner's, `HOME` is the app's folder, `XDG_CACHE_HOME` is its cache when it has one, and the working directory is the app's folder unless a command's folder was given. `MIKA_MODE` is `global` for an app installed for every user or a system app, `local` for one installed for the user, and `portable` for a portable app or a build. A variable of the same name in the environment is replaced and not added, and the new ones come last.
5. Steps 2 to 4 read at most 1 MiB of the object with `object_get_info` and `mem_read`, and make a new memory object. So the handle that the caller sent needs `INSPECT` and `READ`, besides the `DUPLICATE` that the copy of the handle in `new_process` needs. One that lacks them fails the start with the kernel's status, `ACCESS_DENIED`, after the process was started, and the process is killed. An object that does not hold as many strings as it counts is given on as it is by steps 3 and 4, and fails step 2 with `INVALID_ARGS`. When no rewrite applies, the child receives the memory object of the caller as it is, shared and not copied, with the rights that the caller gave it.
6. Once namespaces come from the root file system, each entry is bound to the process with `Restrict`, one entry after the other, with the whole identity of the process and the number of its app ID. The first entry that fails ends the start with its status, `IO` for a failed call, and a warning in the log.
7. Standard output and error streams are added to the handles, as the table says. The process manager keeps the other ends.
8. `Transfer` makes the `Launcher` and `Directory` channels, starts the task that serves the `Launcher`, and sends `Begin`, the `Handles` batches of at most 32, and one `Namespace` message with every entry. It then waits for the service manager to acknowledge the binding of the process's `Directory` over the control endpoint, with the identity of the process, and only then sends `Complete`. A failure of a send is `PEER_CLOSED`, a failure to duplicate a handle of the header is the status of the kernel, and a failure of the binding is the status of the service manager's reply or `PEER_CLOSED`.

A namespace of more than 32 entries does not fit its message: the generated encoder refuses a vector above its bound and sends nothing, and `send` turns every error of a send into `PEER_CLOSED`, so the transfer fails with that status and the process, which has the `Begin` and the handles, is killed. A string of the header above its bound, such as a `program` or `bundle` of more than 1024 bytes, fails the same way. The fields of `Begin` and what each holds are in the [reference](reference.md#the-startup-transfer).

### Records and watchers

After `Complete` the process runs. In the same step, without waiting, the process manager duplicates the process handle twice, one for the record and one for the watcher, and puts the record in the table: `insert` for a spawn, which fails with `BAD_STATE` when the ID is in use, and `replace` for an exec, which fails with `BAD_STATE` when the record is gone or ended, and otherwise puts the new record in place of the old and kills the replaced process. A failure at this point kills the new process, which has begun to run. Then the process manager starts the task that watches the process and the task that forwards its output, and returns the process handle. `Spawn` hands the caller a duplicate of it, as the card says.

### Errors of a start

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | The path has no leading `/` or does not normalize; the file is a package; the loader refuses the image for another reason than `NotElf`; the dynamic linker is dynamic, or an application's has no executable segment; the file name is longer than 32 bytes; the arguments object of a script is malformed. | Before `process_start`: nothing of the process remains, and the budgets of a new user and app stay. After it: the process is killed. |
| `NOT_FOUND` | No entry of the namespace holds the path, the file is missing, the interpreter or the dynamic linker is missing, or the install service cannot be reached. | As above. |
| `ACCESS_DENIED` | The entry or the file is not executable; the file system refuses; the request checks of the first section; a start of user 0 that the namespace refuses; `Restrict` refuses. | As above. |
| `NOT_SUPPORTED` | A file that is neither an ELF file nor a script with a valid first line; a script whose interpreter is not an ELF file; an application that names no dynamic linker; an ELF file that the loader calls `NotElf`. | As above. |
| `NO_RESOURCES` | No process ID is free, a budget, a handle table or a file system has no room, or a channel cannot be made. | As above. |
| `BAD_STATE` | The service manager's control endpoint is not set; the caller's login session was killed (`Spawn` only); the record could not be added or replaced. | For the last cause the process is killed. |
| `PEER_CLOSED` | A message of the transfer cannot be sent, the control channel fails, or `Complete` cannot be sent. | The process is killed. |
| Other statuses | A system call, the file system, the install service or the service manager fails with its own status. | As above. |

A failed `Spawn` releases the process ID it reserved. A failed `Exec` reserves none: the caller keeps its ID and its record, and runs on. A start that fails after the transfer began leaves no record, and the new process is killed, which ends its `Launcher` task when its channel closes.

## Ending and reporting a process

The task `watch` of a process holds its own duplicate of the process handle and the object ID that the record had when the task began. It waits for the signal `TERMINATED` of the process and for one more: `SUSPENDED` at first, which the kernel sets when the process stops, and then, after each look, the one that is not set, `CONTINUED` after a stop and `SUSPENDED` after a continue. The signal `CHLD` is number 17.

It reads the information of the process with `object_get_info`, as [Information records](../../kernel/processes/reference.md#information-records) lays out the record of the topic `INFO_PROCESS`, 0x28 bytes, and the topic `INFO_BASIC` for the object ID. These are the fields it uses:

| Offset | Size | Field | Use |
|---|---|---|---|
| 0x00 | 8 | The exit code, `i64` | The `exit_code` of `Wait`, once the process has terminated. |
| 0x08 | 4 | The state | The value 3 (`STOPPED`) means a stop, any other a continue. |
| 0x10 | 4 | The signal that ended the process | The `term_signal` of `Wait`. |
| 0x14 | 4 | The signal that stopped it last | The `stop_signal` of `Wait`. |
| 0x20 | 4 | The number of stops | Compared with the number seen last. |
| 0x24 | 4 | The number of continues | Compared with the number seen last. |

When a stop or continue signal wakes it, the task reads the record. When neither count differs from the last look, nothing is reported. Otherwise it keeps the counts, and the change is kept in the record, `stopped` with the stop signal or `continued`, and only the latest change is kept: a stop that a continue followed is not reported, nor a continue that a stop followed. The task sends `CHLD` to the parent when the parent's record exists and is not ended, and wakes the tasks that wait. It ends without a change when the wait for a signal fails, when a read fails, or when the record of the process ID is gone or has another object ID. The record then stays as it is, running, with no watcher.

When the process terminates, the task reads the exit code and the signal that ended it. When that read fails, the exit is recorded as code 0 and no signal. It records the exit, drops the records of the process's ended children that nobody collected, gives its other children that exist then the parent 1, and sends `CHLD` to the parent. The exit is not recorded when the record was replaced by an exec, which is the case when the object ID differs, nor when the record is gone.

Besides that, only `Wait` removes a record: a parent that collects the exit of a child removes it, and its process ID can then be given again, after the IDs that follow it up to `PID_MAX` have been given. Init collects nothing, so a process that was reparented to process 1 keeps its ended record for as long as the process manager runs.

### Standard output and error

A process that is given no `STDOUT` or `STDERR` gets a stream for each, and the process manager forwards what it writes: to the log service's `mikros.log.ProcessSources` once connected to it, and until then to the kernel log, one line at a time, after the prefix `app_id pid: `. A line that reaches 4096 bytes is written in parts. The log service itself gets no streams. [Process manager](index.md#the-output-of-a-process) has the details.

## Operations

### `Spawn`

```text
Spawn(request: SpawnRequest) -> (pid: u32, process: handle<Process>) error Status
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `path` string of at most 1024 bytes. `arguments` a memory object. `handles` at most 32 `StartupHandle` values, each a role, an ID and a handle, which move into the new process. `app_id` optional string of at most 128 bytes. `user` a user ID, `CALLER_USER` for the caller's. `login_session` and `new_session` booleans. `working_directory` optional string of at most 1024 bytes. `umask` a mask, `DEFAULT_UMASK` (`u32::MAX`) for `0o022`, otherwise masked with `0o777`. |
| Rights | `arguments` needs `DUPLICATE`, and `INSPECT` and `READ` when a rewrite of the arguments applies, as [the startup transfer](#the-startup-transfer) says. The caller needs `system.user_id.set` for a `user` and for `login_session`, and the permissions of [the named app ID](#the-check-of-a-named-app-id) for `app_id`. A command's app ID cannot spawn. |
| Blocks | Until the process is loaded, the transfer is acknowledged and the record is made. The endpoint serves other requests meanwhile. The permission broker, the install service, the accounts service and the file system servers are asked on the way. |
| Effects | A new process, its record with the caller as parent, a watcher, a task that serves its `Launcher`, and a stream for each of `STDOUT` and `STDERR` that the request lacks. `process` has the rights `WAIT`, `INSPECT`, `SIGNAL` and `TRANSFER`, and `MANAGE` when the new process has the caller's app ID and user. |

| Error | Returned when | State after |
|---|---|---|
| Every error of [Errors of a start](#errors-of-a-start) | As listed there. | As listed there. |
| `NO_RESOURCES` or `NO_MEMORY` | The duplicate of the process handle for the reply fails. | The process runs and has its record, with the caller as parent. The caller gets the error, so it never learns the process ID. |

### `Exec`

```text
Exec(request: SpawnRequest) -> () error Status
```

Ordinal 2.

| Field | Value |
|---|---|
| Parameters | As `Spawn`, but `user` must be `CALLER_USER` and `login_session` false. `new_session` makes the caller the leader of a new group and session. |
| Rights and blocks | As `Spawn`. |
| Effects | The new program starts as the caller's process ID with the caller's parent, children, groups, login session and elevation. The old process is killed once the new one has its record, and its end is not reported: the exit of the process ID is the new process's. The record's `rebound` handle of an elevation is dropped. `stopped` and `continued` start clear. On success the process that called was killed, so its program sees no reply. |

| Error | Returned when | State after |
|---|---|---|
| Every error of [Errors of a start](#errors-of-a-start) | As listed there, but the killed-session check does not apply and `user` or `login_session` always gives `ACCESS_DENIED`. | The caller goes on running unchanged, with its ID and its record. |
| `BAD_STATE` | The caller's record has ended or is gone when the record is replaced. | The new process is killed. The caller keeps its ID. |

### `Kill`

```text
Kill(pid: u32, signo: u32) -> () error Status
```

Ordinal 3.

| Field | Value |
|---|---|
| Parameters | `pid` the target process ID. `signo` a signal number, passed to `process_signal` with the value 0. A `signo` of 0 sends nothing and succeeds once the checks have passed, also for a target that has ended. |
| Rights | The caller may signal a descendant, or a process with its user and app ID, itself included. Any other target needs the caller to hold `system.processes.control`. |
| Blocks | On the broker's answer, asked only when the target is neither a descendant nor of the caller's user and app ID. |
| Effects | The signal is sent to the target's process. |

| Error | Returned when | State after |
|---|---|---|
| `BAD_STATE` | The caller has no record. | Nothing changed. |
| `NOT_FOUND` | No record has the process ID, also after the broker answered. | Nothing changed. |
| `ACCESS_DENIED` | The target is neither a descendant nor of the caller's user and app ID, and the broker does not say that the caller holds `system.processes.control`. | Nothing changed. |
| `INVALID_ARGS` | `signo` is above 64. The kernel checks it after the three checks above, and before the state of the target. | Nothing changed. |
| `BAD_STATE` | For a `signo` other than 0, the target's process is not running or stopped: it has ended or is terminating, including a child that is not collected yet. The kernel checks it after `signo`. | Nothing changed. |
| `SHOULD_WAIT`, `NO_RESOURCES`, `NO_MEMORY` | The kernel refuses the signal, as [Signals and exceptions](../../kernel/processes/signals.md#process_signal) says. | Nothing changed. |

### `Wait`

```text
Wait(selector: i32, options: WaitOptions, deadline: MonotonicTime) -> (pid: u32, status: ExitStatus) error Status
```

Ordinal 4.

| Field | Value |
|---|---|
| Parameters | `selector`: a positive process ID chooses that child; 0 the children in the caller's process group; -1 every child; any other negative value the children in the process group of its absolute value. `options`: `STOPPED` (0x1) also reports a stop, `CONTINUED` (0x2) also reports a continue, other bits are ignored. `deadline` is an absolute time on the monotonic clock, `i64::MAX` for none. |
| Rights | Only the caller's own children are chosen. |
| Blocks | Until a chosen child ended, or stopped or was continued when asked, or the deadline passed. Any change of any process wakes it to look again. |
| Effects | The chosen child with the lowest process ID that has something to report is reported. A child that ended is reported as `EXITED` with its exit code and the signal that ended it, and its record is removed. A stop is reported as `STOPPED` with the stopping signal, and a continue as `CONTINUED`, each once. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_FOUND` | No child of the caller matches the selector, at the first look or later, including when the children were all collected or reparented meanwhile, and when the caller has no record, which has no children. | Nothing changed. |
| `TIMED_OUT` | The deadline passed with no change to report. A deadline that has passed already still reports a change that is waiting. | Nothing changed. |

### `GetInfo`

```text
GetInfo(pid: u32) -> (info: ProcessInfo) error Status
```

Ordinal 5.

| Field | Value |
|---|---|
| Parameters | `pid` a process ID. `info` has `pid`, `parent`, `process_group`, `session`, `login_session`, `user`, `app_id` (at most 128 bytes), `path` (at most 1024 bytes, the `path` of its record), `koid`, and `portable_checksum` (at most 71 bytes, empty for a process that is not a portable app). |
| Rights | A target of the caller's user, or any when the caller holds `system.processes.read`. |
| Blocks | On the broker's answer, asked only when the target has another user than the caller. |
| Effects | None. An ended record that was not collected is reported as it was. |

| Error | Returned when | State after |
|---|---|---|
| `BAD_STATE` | The caller has no record. | Nothing changed. |
| `NOT_FOUND` | No record has the process ID, also when it was collected while the broker answered, or the target is of another user and the caller does not hold `system.processes.read`. | Nothing changed. |

### `List`

```text
List() -> (pids: vector<u32, 4096>)
```

Ordinal 6.

| Field | Value |
|---|---|
| Rights | The caller's user's processes, or all of them when it holds `system.processes.read`. |
| Blocks | On the broker's answer, which is always asked. |
| Effects | The process IDs in ascending order, ended and uncollected processes included, at most 4096: the lowest are given and the rest are dropped without a sign. A caller that has no record and holds no permission gets an empty list. |

The call has no error.

### `CreateSession`

```text
CreateSession() -> (session: u32) error Status
```

Ordinal 7.

| Field | Value |
|---|---|
| Rights | None beyond a record of the caller. |
| Blocks | No. |
| Effects | The caller becomes the leader of a process group and a session, both its process ID, which is the reply. Its children keep their groups and session. |

| Error | Returned when | State after |
|---|---|---|
| `BAD_STATE` | The caller has no record, or its process group is already its process ID. | Nothing changed. |

### `SetProcessGroup`

```text
SetProcessGroup(pid: u32, process_group: u32) -> () error Status
```

Ordinal 8.

| Field | Value |
|---|---|
| Parameters | `pid` the target. `process_group` is `pid` itself, which is always allowed whether or not a record is in that group, or else a group that a record of the target's session is in, ended records included. |
| Rights | The target is the caller, even when its record has ended, or a running child of the caller, and in the caller's session. |
| Blocks | No. |
| Effects | The process group of the target changes. |

| Error | Returned when | State after |
|---|---|---|
| `BAD_STATE` | The caller has no record. | Nothing changed. |
| `ACCESS_DENIED` | The target is not the caller or a running child, is in another session, or no record of the session is in `process_group` and it is not the target's ID. | Nothing changed. |

### `KillGroup`

```text
KillGroup(process_group: u32, signo: u32) -> () error Status
```

Ordinal 9.

| Field | Value |
|---|---|
| Parameters | `process_group` an ID. `signo` as for `Kill`. |
| Rights | The caller may signal each member as for `Kill`, or hold `system.processes.control`, which is asked only when some member is not one it may signal. |
| Blocks | On the broker's answer, asked only when some running member is one that the caller may not signal itself. |
| Effects | The signal goes to every running member that the caller may signal, in the order of process ID, whatever the member's session. A group whose members all ended but are not collected gets no signal and no error. |

| Error | Returned when | State after |
|---|---|---|
| `BAD_STATE` | The caller has no record. | Nothing changed. |
| `NOT_FOUND` | No record, ended or running, is in the group. | Nothing changed. |
| `ACCESS_DENIED` | The group has running members, and the caller may signal none of them. | Nothing changed. |
| The statuses of `Kill` for a signal | The signal to a member fails, among them `BAD_STATE` for a member that is terminating but not yet recorded as ended. | The members before it have the signal and the members after it do not. |

### `Fork`

```text
Fork(entry: u64, stack: u64, arg: u64) -> (pid: u32, process: handle<Process>) error Status
```

Ordinal 10.

| Field | Value |
|---|---|
| Parameters | None of the three is read. |
| Blocks | Reads the program manifests when they are not cached. |
| Effects | None: every `Fork` is refused. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The caller's app ID is a command's. | Nothing changed. |
| `NOT_SUPPORTED` | Every other caller. | Nothing changed. |

### `KillLoginSession`

```text
KillLoginSession(login_session: u32, signo: u32) -> () error Status
```

Ordinal 11.

| Field | Value |
|---|---|
| Parameters | `login_session` the ID of a login session, which is the process ID of its first process. `signo` as for `Kill`. |
| Rights | The caller holds `system.user_id.set`. |
| Blocks | On the broker's answer, which is always asked. |
| Effects | With `signo` 9, the login session is added to the killed set first, so that its processes start no process by `Spawn` from then on, for as long as the process manager runs. The signal goes to every running process of the session in order of process ID. A session with no running process is not an error. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The caller does not hold the permission, or has no record. | Nothing changed. |
| `INVALID_ARGS` | `login_session` is 0. | Nothing changed. |
| The statuses of `Kill` for a signal | The signal to a process fails, among them `BAD_STATE` for a process that is terminating but not yet recorded as ended. | With `signo` 9 the session is in the killed set. The processes before it have the signal and those after it do not. |

### `OpenElevations`

```text
OpenElevations(server: server_end<Elevations>) -> () error Status
```

Ordinal 12.

| Field | Value |
|---|---|
| Parameters | `server` the server end of an `Elevations` channel. |
| Rights | The caller's app ID is `system.sessionmgr`. |
| Blocks | No. |
| Effects | A task serves `Elevations` on `server`, as [Permissions in the process manager](permissions.md) describes. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The caller's app ID is another, or the caller has no record. | Nothing changed. |

### `KillChecked`

```text
KillChecked(pid: u32, koid: u64, signo: u32) -> () error Status
```

Ordinal 13.

| Field | Value |
|---|---|
| Parameters | As `Kill`, with `koid` the kernel object ID that the target's process must have. |
| Rights and blocks | As `Kill`. The broker is asked only when the target is neither a descendant nor of the caller's user and app ID. |
| Effects | As `Kill`, and the object ID is looked at again right before the signal, after the broker answered. |

The errors are those of `Kill`, and `NOT_FOUND` also when the record with the process ID has another object ID. Nothing is signalled then.

### `GetReason`

```text
GetReason(pid: u32, koid: u64, permission: string<64>) -> (reason: string<256>) error Status
```

Ordinal 14.

| Field | Value |
|---|---|
| Parameters | `pid` and `koid` name a process. `permission` is the name of a permission. |
| Rights | The caller's app ID is `system.permbroker`. |
| Blocks | While the app entry is read from the root file system. The broker is not asked. |
| Effects | None. The app entry is the first `app.yaml` that can be read, of at most 65536 bytes, in this order: the selected copy of a system app (`/system/apps/id`, or `/apps/id` when its version is higher), `/apps/id`, and for a user other than 0 the user's `/users/name/apps/id/package`. The reason is the string under the permission's name in its `reasons` map. It is empty when namespaces do not come from the root file system yet, the app ID is not a valid package ID, no entry can be read (the target is not an installed app), `permission` does not start with `user.`, or the string is missing, is empty, has more than 256 bytes or has a control character. |

| Error | Returned when | State after |
|---|---|---|
| `BAD_STATE` | The caller has no record. | Nothing changed. |
| `ACCESS_DENIED` | The caller's app ID is not `system.permbroker`. | Nothing changed. |
| `NOT_FOUND` | No record has the process ID with that object ID. | Nothing changed. |
