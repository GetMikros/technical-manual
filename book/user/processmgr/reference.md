---
title: Process manager reference
description: The process manager serves a few interfaces to init and to every process. This page lists their operations and access, the messages it sends to a new process, the constants and the log lines.
---

## Overview

The interfaces that the process manager serves, the ones it calls, the startup transfer that it sends to every process, and its constants, limits and log lines. It serves `Launcher` to each process it starts, `InitBootstrap` and `ManagerBootstrap` to init, and `Elevations` to the session manager. The 14 operations of `Launcher` are cards in [Launching and ending processes](launcher.md#operations), and the cards of `Elevations` are in [Permissions in the process manager](permissions.md). The cards below are the operations of `InitBootstrap` and `ManagerBootstrap`, the messages of `Bootstrap` that the process manager sends, and its `Bind` call. How the process manager works is in [Process manager](index.md). The ordinals and types come from the MIDL files in `midl/mikros.process` and `midl/mikros.service`, and the errors are the values of `mikros.base.Status`.

## Interfaces

### Served

| Interface | Ordinal | Operation | Request and reply |
|---|---|---|---|
| `Launcher` | 1 | [`Spawn`](launcher.md#spawn) | `SpawnRequest` to `pid: u32`, `process: handle<Process>`, error `Status` |
| | 2 | [`Exec`](launcher.md#exec) | `SpawnRequest` to nothing, error `Status`. On success the caller has been killed, and the reply reaches no one. |
| | 3 | [`Kill`](launcher.md#kill) | `pid: u32`, `signo: u32` to nothing, error `Status` |
| | 4 | [`Wait`](launcher.md#wait) | `selector: i32`, `options: WaitOptions`, `deadline: MonotonicTime` to `pid: u32`, `status: ExitStatus`, error `Status` |
| | 5 | [`GetInfo`](launcher.md#getinfo) | `pid: u32` to `info: ProcessInfo`, error `Status` |
| | 6 | [`List`](launcher.md#list) | nothing to `pids: vector<u32, 4096>` |
| | 7 | [`CreateSession`](launcher.md#createsession) | nothing to `session: u32`, error `Status` |
| | 8 | [`SetProcessGroup`](launcher.md#setprocessgroup) | `pid: u32`, `process_group: u32` to nothing, error `Status` |
| | 9 | [`KillGroup`](launcher.md#killgroup) | `process_group: u32`, `signo: u32` to nothing, error `Status` |
| | 10 | [`Fork`](launcher.md#fork) | `entry`, `stack`, `arg` as `u64` to `pid: u32`, `process: handle<Process>`, error `Status` |
| | 11 | [`KillLoginSession`](launcher.md#killloginsession) | `login_session: u32`, `signo: u32` to nothing, error `Status` |
| | 12 | [`OpenElevations`](launcher.md#openelevations) | `server: server_end<Elevations>` to nothing, error `Status` |
| | 13 | [`KillChecked`](launcher.md#killchecked) | `pid: u32`, `koid: u64`, `signo: u32` to nothing, error `Status` |
| | 14 | [`GetReason`](launcher.md#getreason) | `pid: u32`, `koid: u64`, `permission: string<64>` to `reason: string<256>`, error `Status` |
| `InitBootstrap` | 1 | [`Register`](#register) | nothing to nothing, error `Status` |
| | 2 | [`StartServiceManager`](#startservicemanager) | `handles: vector<StartupHandle, 32>` to `pid: u32`, `process: handle<Process>`, error `Status` |
| `ManagerBootstrap` | 1 | [`Start`](#start) | `startup: ManagerStartup`, no reply |
| `Elevations` | 1 | `SetAdmin` | `koid: u64`, `admin: u32` to nothing, error `Status` |
| | 2 | `GetAdmin` | `koid: u64` to `admin: u32`, error `Status` |

### Called and sent

| Interface | Ordinal | Operation | Used for |
|---|---|---|---|
| `ProcessDirectory` | 1 | [`Bind`](#bind) | Binding the `Directory` of each process, and the process manager's own, to an identity, on the control endpoint. |
| | 2 | `RootAvailable` | `usr`, `etc`, `drivers`, `state` as `client_end<Node>` to nothing, error `Status`. It announces the root file system, as [Namespaces of a process](namespaces.md) describes. |
| `Bootstrap` | 1 | [`Begin`](#begin) | The first message of the startup transfer to a process. |
| | 2 | [`Handles`](#handles) | A batch of the process's startup handles. |
| | 3 | [`Namespace`](#namespace) | The entries of the process's namespace. |
| | 4 | [`Complete`](#complete) | The end of the transfer. |
| `Directory` | 1 | `Connect` | `protocol: string<128>`, `instance: string<64>?`, `server: handle<Channel>` to nothing, error `Status`. It reaches `mikros.time.Clock` and `mikros.log.ProcessSources`, and the services of the other pages, through directories of the process manager's own. |
| `Clock` | 2 | `GetTimePage` | The time page for the startup transfer, as `page: handle<MemoryObject>`. |
| `ProcessSources` | 1 | `Add` | `pid: u32`, `app_id: string<128>`, `output: handle<Stream>?`, `error: handle<Stream>?` to nothing, error `Status`. It hands the output streams of a process to the log service. |

`ProcessDirectory` is served by the service manager on the control endpoint that the process manager makes for it. `ClientIdentity`, the first argument of `Bind`, has `pid: u32`, `user: u32`, `app_id: string<128>`, `admin: u32`, `koid: u64` and `portable_checksum: string<71>`.

## Access policy of the Launcher

The file `launcher.policy` declares one access for each operation, and xtask checks that each operation has one entry of a valid form. The process manager does not read the file, and the checks are in its code. The table says what the entry names, what the code checks, and which statuses those checks give besides the errors of a start. The exact conditions and the state after each error are in the cards of [Launching and ending processes](launcher.md#operations).

A caller's identity for the broker is built from its record: its process ID, user, app ID, elevation, kernel object ID and portable checksum. A broker question is a call to the permission broker for that identity, and only the answer `Allowed` counts. It has two exceptions. Without a connection to the broker, or when the call fails, which also drops the connection, the answer is no. Until the broker has answered once, and again after a call to it failed, the service manager that init asked for holds `system.identity.set` and no other permission, and every other caller gets no. [Permissions in the process manager](permissions.md) has the connection.

| Operation | Declared | What the code checks | Statuses |
|---|---|---|---|
| `Spawn` | `data-dependent`, `processmgr::launcher::spawn` | The path starts with `/`. `system.user_id.set` for any `user` but `CALLER_USER` and for `login_session`. For `app_id`, `named_app`: `system.cli` for a program in `system/bin` with `user.full_disk.access`, else `system.identity.set` for every app ID, and then, outside `system.`, a program in the app's package; for a `system.` app ID a valid program manifest, if one exists and the app ID is not a service's, must name the program as its `binary` and list the caller's app ID in `spawned_by`, and a manifest that is missing, invalid or a service's counts as none. A caller with a command's app ID is refused, and so is a caller whose login session is killed. | `INVALID_ARGS`, `ACCESS_DENIED`, `BAD_STATE` (no caller record, no control endpoint, killed login session), `NO_RESOURCES` (no process ID), and the errors of a start. |
| `Exec` | `data-dependent`, `processmgr::launcher::exec` | As `Spawn`, but a `user` other than `CALLER_USER`, or `login_session`, is always refused, and a killed login session is not looked at. On success the caller is killed and the reply reaches no one. | As `Spawn`, without the killed login session and the process ID, and `BAD_STATE` when the caller's record has ended. |
| `Kill` | `data-dependent`, `processmgr::launcher::kill` | A descendant, a process of the caller's user and app ID, or `system.processes.control`. | `BAD_STATE`, `NOT_FOUND`, `ACCESS_DENIED`, then the kernel's `INVALID_ARGS`, `BAD_STATE` and resource errors. |
| `Wait` | `data-dependent`, `processmgr::launcher::wait` | The children of the caller only. | `NOT_FOUND` when no child matches, `TIMED_OUT` at the deadline. |
| `GetInfo` | `data-dependent`, `processmgr::launcher::get_info` | A process of the caller's user, or `system.processes.read`. | `BAD_STATE`, `NOT_FOUND` for a missing target or one the caller may not see. |
| `List` | `data-dependent`, `processmgr::launcher::list` | The processes of the caller's user, or all with `system.processes.read`. | None. |
| `CreateSession` | `public` | The caller's record exists and its process group is not its own ID. It sets the group and the session to the caller's ID. | `BAD_STATE`. |
| `SetProcessGroup` | `data-dependent`, `processmgr::launcher::set_process_group` | The target is the caller or its running child, in the caller's session, and the group is the target's own ID or one that a record of that session is in. | `BAD_STATE`, `ACCESS_DENIED` for a bad target, another session or a group that is not there. |
| `KillGroup` | `data-dependent`, `processmgr::launcher::kill_group` | Each running member that the caller may signal itself, which is a descendant or a process of its user and app ID. The broker is asked for `system.processes.control` only when some running member is not one of those, and then covers all of them. The first signal that fails ends the call, after the earlier members have the signal. | `BAD_STATE`, `NOT_FOUND` when no record has the group, success with no signal when only ended members remain, `ACCESS_DENIED` when none is signalled, and the statuses of a signal. |
| `Fork` | `public` | Every call is refused. | `ACCESS_DENIED` for a command's app ID, `NOT_SUPPORTED` for any other. |
| `KillLoginSession` | `data-dependent`, `processmgr::launcher::kill_login_session` | `system.user_id.set`. With signal 9 the session is marked killed before the signals go out. | `ACCESS_DENIED`, `INVALID_ARGS` for login session 0, and the statuses of a signal. |
| `OpenElevations` | `data-dependent`, `processmgr::launcher::serve` | The caller's app ID is `system.sessionmgr`. | `ACCESS_DENIED`. |
| `KillChecked` | `data-dependent`, `processmgr::launcher::kill` | As `Kill`, and the kernel object ID of the target is `koid`. | As `Kill`, and `NOT_FOUND` when the object ID differs. |
| `GetReason` | `data-dependent`, `processmgr::launcher::get_reason` | The caller's app ID is `system.permbroker`. | `BAD_STATE`, `ACCESS_DENIED`, `NOT_FOUND` for no record with that process ID and object ID; an empty reason when there is none. |

`InitBootstrap`, `ManagerBootstrap` and `Bootstrap` are `public` in their policy files. They are served on the channels that init and the process manager give each other and the startup transfer, and nothing else reaches them.

## Operations

### `Register`

```text
Register() -> () error Status
```

Ordinal 1 of `InitBootstrap`.

| Field | Value |
|---|---|
| Parameters | None. |
| Rights | None. The process handle of init that the process manager got in `Start` is used. |
| Blocks | No. |
| Effects | The record of process 1 is made: parent 0, process group and session 1, login session 0, user 0, app ID `system.init`, path `init`, the boot file system as its programs, and a duplicate of the root budget. The process handle moves into the record. |

| Error | Returned when | State after |
|---|---|---|
| `BAD_STATE` | `Register` was called before, whatever its result, or the ID 1 is in use. | Nothing changed. |
| The status of the kernel | The object ID of init's process cannot be read, or the budget handle cannot be duplicated. | No record is made, and the process handle of init is gone, so `Register` cannot be called again and `StartServiceManager` no longer waits for it. |

### `StartServiceManager`

```text
StartServiceManager(handles: vector<StartupHandle, 32>) -> (pid: u32, process: handle<Process>) error Status
```

Ordinal 2 of `InitBootstrap`.

| Field | Value |
|---|---|
| Parameters | `handles` are at most 32 handles, each with the role `USER` and an ID from 1 to 5. |
| Rights | None checked on the handles. They move into the service manager's transfer behind the control endpoint, which has the role `USER` and the ID 0. |
| Blocks | Until the service manager is started and has acknowledged the binding of its directory. Init's other requests wait. |
| Effects | The service manager starts as process `pid` from `/system/servicemgr` of the boot image: app ID `system.servicemgr`, user 0, parent 1, group and session 1, working directory `/`, umask `0o022`. Its arguments are its path, and the kernel command line's word `selftest` or `selftest=names` when there is one. The control endpoint, the identity setter and the tasks of the start-up are set up as [Process manager](index.md#the-start-from-init) says. `process` is the handle that `process_create` returned. |

| Error | Returned when | State after |
|---|---|---|
| `BAD_STATE` | `Register` has not taken the process handle of init yet, or an earlier call of this operation got as far as reserving a process ID, whatever came after. A `Register` that failed on a kernel status has taken the handle, so this call then goes on. | Nothing changed. |
| `INVALID_ARGS` | A handle has another role than `USER`, or an ID outside 1 to 5. | Nothing changed, and a later call can go on. |
| `NO_RESOURCES` | No process ID is free. | Nothing changed, and a later call can go on. |
| `NO_RESOURCES` | The control channel cannot be made. | The ID stays reserved and is never released, and every later call gets `BAD_STATE`. |
| The status of the kernel | The arguments object cannot be made. | As above. |
| The errors of [Errors of a start](launcher.md#errors-of-a-start) | The start of the service manager fails. | The control endpoint and the identity setter are cleared, the ID is released, and later calls get `BAD_STATE`. |
| The status of `Bind`, `PEER_CLOSED` or `NO_RESOURCES` | The binding of the process manager's own directory fails after the start. | The service manager is killed, and the control endpoint and the identity setter are cleared. Its record and ID stay. |
| The status of the kernel | The identity of the process manager's own directory cannot be made, at the end. It uses the lookup that the first binding used, so it does not happen. | The service manager runs, and the control endpoint and the identity setter stay set. The reply is the error, the process handle is dropped, and the task that connects to the broker is not started. |

### `Start`

```text
Start(startup: ManagerStartup)
```

Ordinal 1 of `ManagerBootstrap`. The message has no reply. What init puts in each field is in the [Init reference](../init/reference.md#managerstartup).

| Field | Value |
|---|---|
| Parameters | `version: u32`, which is 2. Handles of the process manager's `process` and `thread`, of `init_process` and of the root `budget`. The memory objects `boot_image` and `clock_page`, which carry `DUPLICATE`, `TRANSFER`, `READ`, `MAP` and `INSPECT`. The `log` handle, with `WRITE`. `init_bootstrap`, the server end of `InitBootstrap`. `command_line: string<4096>`. |
| Rights | As listed. The process manager closes `thread`. |
| Blocks | The process manager waits for the message with no deadline, and then for the channel to close. |
| Effects | The process manager keeps the handles, makes its executor and state, and serves `InitBootstrap`. It uses `process` for its allocator and its program mappings, `log` for its log lines, and `command_line` for the namespaces and the selftest word. |

| Error | Returned when | State after |
|---|---|---|
| No reply | The message does not decode, the version is not 2, another message follows, or the bootstrap channel closes without a `Start`. | The process manager exits with -1. After a message that decoded, the log and allocator handles are already set, and every handle is closed on the way out. |

### `Bind`

```text
Bind(client: ClientIdentity, directory: server_end<Directory>) -> () error Status
```

Ordinal 1 of `ProcessDirectory`, called by the process manager.

| Field | Value |
|---|---|
| Parameters | `client` is the identity of a process: its process ID, user, app ID, elevation, kernel object ID, and portable checksum. The directory's own identity has process ID 0, user 0, app ID `system.processmgr`, and the object ID of the process manager. |
| Rights | `directory` is moved to the service manager. |
| Blocks | Until the service manager replies. |
| Effects | The service manager serves `Directory` on `directory` for that identity. |

| Error | Returned when | State after |
|---|---|---|
| The status of the reply | The service manager answers with an error. | The caller returns that status. |
| `PEER_CLOSED` | The call fails on the channel. | The caller returns it. |

### `Begin`

```text
Begin(startup: StartupHeader)
```

Ordinal 1 of `Bootstrap`, one-way.

| Field | Value |
|---|---|
| Parameters | The header, with the values of [The startup transfer](#the-startup-transfer). |
| Rights | `process` and `thread` carry all the rights of the originals. `time_page` and `clock_page` carry `TRANSFER`, `READ`, `MAP` and `INSPECT`. `launcher` and `directory` are the client ends of two new channels. |
| Blocks | No. |
| Effects | Six handles go to the process, and seven when the time page is there. |

| Error | Returned when | State after |
|---|---|---|
| `PEER_CLOSED` | The message cannot be sent: the channel is closed, or a string is longer than its field. | The start fails and the process is killed. A duplicate that fails before the send gives the status of the kernel instead. |

### `Handles`

```text
Handles(offset: u32, handles: vector<StartupHandle, 32>)
```

Ordinal 2 of `Bootstrap`, one-way. It is sent once for each 32 handles, with `offset` the number of handles sent before, and not at all without handles. The handles keep the role and ID that the request gave them. The process manager adds a stream for `STDOUT` and then for `STDERR` when the starter gave none of that role and the list has fewer than 32 handles, so a list of 31 gets only `STDOUT`, and the log service `system.logsvc` gets none. The streams have the IDs `STDOUT_ID` and `STDERR_ID`. A failed send is `PEER_CLOSED`: the start fails and the process is killed.

### `Namespace`

```text
Namespace(offset: u32, entries: vector<NamespaceEntry, 32>)
```

Ordinal 3 of `Bootstrap`, one-way. It is sent once, with `offset` 0 and every entry. An entry is a path of at most 1024 bytes and the client end of a `Node`. More than 32 entries do not fit the message: the send fails and the start ends with `PEER_CLOSED`, and so does any other failed send.

### `Complete`

```text
Complete()
```

Ordinal 4 of `Bootstrap`, one-way. It is sent after the binding of the process's `Directory` is acknowledged. When that binding fails, `Complete` is not sent, the start fails with the binding's status and the process is killed; a failed send of `Complete` is `PEER_CLOSED`, with the same effect. The child's side of the transfer is in [Program start and the runtime](../runtime/index.md).

## The startup transfer

The process manager sends `Begin`, the `Handles` messages, `Namespace`, and `Complete` in this order, on the new end of `Bootstrap` that it passed to the process as its first argument. The fields of `StartupHeader` get:

| Field | Value |
|---|---|
| `version` | 4. |
| `pid`, `parent`, `user`, `app_id` | The process ID, the parent's ID, the user and the app ID of the record. |
| `bundle` | The folder of the app's package as the process sees it, when the program lies in it, and absent otherwise. |
| `arguments` | The arguments memory object, as [Launching and ending processes](launcher.md#the-startup-transfer) describes. |
| `handle_count`, `namespace_count` | The number of handles in the `Handles` messages and of entries in `Namespace`. |
| `process`, `thread` | The process and its main thread, with all rights. |
| `launcher`, `directory` | The client ends of the process's `Launcher` and of its bound `Directory`. |
| `time_page` | A duplicate of the time page, absent until the time service has given it. |
| `clock_page` | A duplicate of the clock page that init gave. |
| `program_base`, `program_phdr`, `program_phnum` | Where the loader put the program: the address that its addresses were moved by, the address of its program headers and their number. |
| `interpreter_base` | Where the dynamic linker was loaded, 0 when there is none. |
| `working_directory`, `umask` | As [Launching and ending processes](launcher.md#what-a-new-process-gets) gives them. |
| `program` | The path of the executable in the process's namespace: the normalized path, and for a program of an app the path as the app sees it. For a script it is the interpreter's. |

## Types

| Name | Value | Meaning |
|---|---|---|
| `VERSION` of `Start` | 2 | The only version of `ManagerStartup` that is accepted. |
| `VERSION` of the transfer | 4 | The value of `StartupHeader.version`. |
| `INIT_PID` | 1 | The ID of init, and the parent of the children of a process that ended. |
| `PID_MAX` | 2147483647 | The highest process ID. |
| `INIT_GROUP` | 1 | The process group and session of init and of the service manager. |
| `BOOT_HANDLE_IDS` | 1 to 5 | The IDs of the `USER` handles that init passes to the service manager. |
| `CONTROL_ID` | 0 | The ID of the `USER` handle of the service manager's control endpoint. |
| `CALLER_USER` | `u32::MAX` | A `user` in a request that means the caller's. |
| `DEFAULT_UMASK` | `u32::MAX` | A `umask` in a request that means `0o022`. Any other value is masked with `0o777`. |
| `UMASK` | `0o022` | The umask of the service manager and the default. |
| Handles of a start | 32 | The most handles in a `Handles` message, and the length at which the process manager adds no more streams: a list of 32 handles gets none. |
| `ARGUMENTS_MAX` | 1 MiB | The most that is read of an arguments object that is rewritten. |
| Script line | 256 bytes | The first line of a script, with its line feed. |
| `LIST_MAX` | 4096 | The most process IDs in the reply of `List`. |
| Outstanding requests | 64 | `OUTSTANDING_MAX` of the generated MIDL server: the two-way requests of one endpoint that have been read and have no reply yet, after which the server stops reading the channel. |
| Name of a process | 32 bytes | The most that the kernel takes for the name of a process and a thread. The process manager gives it the whole last component of the program path without shortening it, so a program whose file name is longer fails to start with `INVALID_ARGS`. |
| `STDOUT_ID`, `STDERR_ID` | `0x2000_0001`, `0x2000_0002` | The IDs of the streams that the process manager gives, the kind 2 in the top bits and the descriptor in the low ones. |
| Main stack | 8 MiB | The stack of the main thread, mapped by the loader. |
| Dynamic linker | `/system/libraries/ld-mikros.dlib` | The only linker an image may name. |
| `LINE_MAX` | 4096 bytes | The most of a line of output kept before it is written without a line feed. |
| Kernel message | 256 bytes | The most of one log message, which a longer line is cut into at character boundaries, each with the prefix. |
| Output retry | 1 second | The wait of the output forwarder when nothing can be read, and between the attempts to connect to the log service. |
| `SIGKILL`, `CHLD` | 9, 17 | The signal that marks a login session as killed, and the one a parent gets. |

The types of the wire are in the MIDL files. `SpawnRequest` has `path: string<1024>`, `arguments: handle<MemoryObject>`, `handles: vector<StartupHandle, 32>`, `app_id: string<128>?`, `user: u32`, `login_session: bool`, `new_session: bool`, `working_directory: string<1024>?` and `umask: u32`. `StartupHandle` has `role: HandleRole`, `id: u32` and `handle`. `HandleRole` has `STDIN` 1, `STDOUT` 2, `STDERR` 3, `PROVIDER` 4, `PRIORITY` 5, `TERMINAL` 6 and `USER` 16. `ProcessInfo` has `pid`, `parent`, `process_group`, `session`, `login_session` and `user` as `u32`, `app_id: string<128>`, `path: string<1024>`, `koid: u64` and `portable_checksum: string<71>`. `ExitStatus` has `kind: StatusKind`, `exit_code: i64`, `term_signal: u32` and `stop_signal: u32`, and `StatusKind` has `EXITED` 1, `STOPPED` 2 and `CONTINUED` 3. `WaitOptions` has the bits `STOPPED` 0x1 and `CONTINUED` 0x2.

## Log lines

The process manager writes its own lines to the kernel log through the handle that init gave it. The lines of the namespace, volume and permission code are in the pages of [Namespaces of a process](namespaces.md) and [Permissions in the process manager](permissions.md).

| Severity | Line | When |
|---|---|---|
| Error | `creating the executor failed: {status}` | The executor cannot be made. The process manager exits with -1. |
| Error | `serving the boot image failed: {status}` | The boot image cannot be served, or its own process handle cannot be duplicated. It exits with -1. |
| Warning | `process-manager: binding {path} of pid {pid} failed: {reply}` | A namespace entry cannot be bound with `Restrict`. The reply is shown in its debug form. |
| Error | `/system/programs/{app_id}.yaml: {app_id} is a service's app ID; the program manifest is ignored` | A `system.` app ID is named, and a service manifest exists for it. |
| Error | `/system/programs/{app_id}.yaml:{line}:{column}: {kind}` | The program manifest of a named `system.` app ID does not parse. The kind is shown in its debug form. |
| Info or Error | `{app_id} {pid}: {line}` | A line that a process wrote to its standard output (Info) or error (Error), while the process manager forwards it itself. A line is cut into parts of at most 4096 bytes, and a part into messages that fit the kernel's 256 bytes with the prefix, at character boundaries. |
