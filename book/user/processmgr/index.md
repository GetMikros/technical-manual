---
title: Process manager
description: The process manager starts and ends programs and keeps the records of processes, users, sessions and budgets. This page explains how it starts, its model, its failure modes and its security.
---

## Overview

The process manager, `processmgr`, starts every process of the system except init and itself. Init starts it from the boot image and registers with it as process 1, and it starts the service manager. From then on a process asks it for another through its own `Launcher` endpoint. It loads the program, builds the namespace and the arguments, sends the startup transfer, binds the process's service directory, keeps the process table and reports how a process ended.

It owns the table of process records with their parents, process groups, sessions and login sessions, the budget of each user and of each app of a user, the file system server of the boot image, and the streams that carry the standard output and error of a process. It runs on `mikros-rt` on one thread. It depends on init, on the service manager for the binding of directories, on the permission broker, on file system servers for programs, and on the log, time, install and accounts services. How it builds namespaces is in [Namespaces of a process](namespaces.md), and how it asks permissions in [Permissions in the process manager](permissions.md). The steps of a start and the operations of the endpoint are in [Launching and ending processes](launcher.md), and the interfaces, limits and log lines are in the [reference](reference.md).

## Model

### Records

The process manager keeps one record for each process that it started, and one for init. It has no record of its own process. A record holds:

| Field | Holds |
|---|---|
| `koid` | The kernel object ID of the process. It tells two processes with the same process ID apart, after an exec or a reuse. |
| `parent` | The process ID of the parent, 0 for init. |
| `process_group`, `session` | The IDs of the process group and the session. |
| `login_session` | The ID of the login session, 0 for none. |
| `user`, `app_id` | The user ID and the app ID of the process. |
| `admin` | The administrator who elevated the process or one it descends from, 0 for none. |
| `rebound` | The client end of the directory connection that is bound again when the process is elevated, kept so that the binding lasts as long as the record. |
| `budget` | A handle to the budget of the user and app ID, kept so that it stays open. The record of init holds a duplicate of the root budget instead. |
| `path` | The path that the process was started with: the path of the request, or for a package file that starts as a portable app the path of the app's executable in `/apps/id/`. For a script it is the script's. |
| `programs` | Where the programs that the process names come from, which is its namespace's view of them. |
| `portable` | How the process runs when it is a portable app or a build. |
| `process` | A handle to the process, used to signal it. |
| `exit` | The exit code and the terminating signal, once the process ended. |
| `stopped`, `continued` | The latest stop or continue that its parent has not been told, as [Launching and ending processes](launcher.md#ending-and-reporting-a-process) describes. |

### Process IDs

A process ID is a number from 1 to `PID_MAX`, which is 2147483647. 0 stands for no parent. Init is process 1, and the first process that the process manager starts after it, the service manager, is process 2. An ID is reserved before the process is started, and given back when the start fails. The next ID is the first one after the ID given last that is neither in a record nor reserved, and when none is left up to `PID_MAX` the search goes on from 1. So an ID comes back only after all the IDs after it have been given, and a request for an ID fails with `NO_RESOURCES` when all of them are taken.

The ID of a process group, a session or a login session is the ID of the process that began it. A process group or session is not tied to the process that gave it the ID: the number stays while any record is in it.

### Parents, children and descendants

The spawner is the parent. An exec keeps the parent, and its new record has no `rebound` handle, so the old record's elevation binding goes with the old process. When a process ends, its record keeps the exit status until its parent collects it with `Wait`, the records of its ended children that were not collected are dropped, and its running children get the parent 1. A process is a descendant of another when the chain of parents from it reaches the other. A signal needs no permission for a descendant, for the caller's own process, and for a process of the same user and app ID.

Only the records that exist when a process ends are reparented. A `Spawn` takes its caller as the parent when the request is checked, and an `Exec` takes the caller's parent, and the record of the child is added only when the start is done. When the spawner ends in between, the child is added with the ended record as its parent, and nothing reparents it later. While the ended record exists, the end of the child sends `CHLD` to nobody. Once the record has been collected and its ID given again, the child's parent field names the new holder of that ID. That process then gets `CHLD` for the child's end, stops and continues, finds the child with `Wait`, signals it without a permission, as a descendant, and moves it with `SetProcessGroup`.

### Groups, sessions and login sessions

A new process starts in the process group and session of its spawner. With `new_session` it leads a new group and session, both with its own ID. `CreateSession` does the same for the caller, and fails when the caller's group already has its own ID. `SetProcessGroup` moves the caller, or a running child of the caller, to a group of the target's session. A group that has the target's own ID as its number is always allowed, with members or without, and the caller may be the target even when its record has ended. The login session is the ID of the process that was spawned with `login_session`, and every process below it keeps that ID. Init and the service manager have login session 0, so do the processes that they start without one. `KillLoginSession` signals every running process of a login session. An `Exec` cannot change the user or the login session: one that names a user or asks for a login session fails with `ACCESS_DENIED`.

A group, session or login session number is the ID of the process that began it, and nothing ties it afterwards to that process or to one session. The process manager does not compare the ID of a new leader with the numbers of the groups that still have members, and `KillGroup` selects its members by the group number alone, in every session. After the process IDs have wrapped, a new leader can share its number with an older group of another session, and `KillGroup` of that number reaches the members of both that the caller may signal. `Wait` with a group selector looks only among the caller's own children. The selectors of `Wait`, its results, and the calls that are refused (`Fork`, and `OpenElevations` for any caller but the session manager) are in [Launching and ending processes](launcher.md#operations).

### Users and budgets

A process has a user ID. Init and the service manager run as user 0. Budgets form a tree under the root budget that init gave. The process manager makes the budget of a user the first time it needs it for a start, and below it the budget of a user and an app ID, the first time that pair needs it. Both are made with no limits on kernel memory and pages. A process is created in the budget of its user and app ID, which pays for the process record, its threads, and what the process itself makes the kernel hold, as [Objects and handles](../../kernel/objects/index.md#budgets) says. What the process manager creates for a child with its own calls is charged to the process manager's budget, which is the root budget that init created it in: the arguments objects that it rewrites, the private copies of writable segments, the stack and the other anonymous memory that the loader makes, and the standard streams. Init's own record holds the root budget. No code removes a budget.

### What else it keeps

The shared state of the process manager also holds the file system server of the boot image, the `/dev` and `/volumes` directories that processes get, how namespaces are built, the connection to the permission broker, the folder grants, the program manifests that name commands, the set of login sessions that `KillLoginSession` sent signal 9 (`KILL`), the time page, the clock page and the connection to the log service. [Namespaces of a process](namespaces.md) and [Permissions in the process manager](permissions.md) describe most of these.

## Behavior

### The start from init

```mermaid
sequenceDiagram
    participant I as init
    participant P as process manager
    participant S as service manager
    I->>P: Start on ManagerBootstrap, then the channel closes
    alt not version 2, or another message follows
        P->>P: drop every handle and exit with -1
    end
    P->>P: make the executor, serve the boot image
    alt the executor, the boot image or a handle duplicate fails
        P->>P: log the failure, exit with -1
    end
    I->>P: Register
    P-->>I: success with no fields, or BAD_STATE when registered already
    I->>P: StartServiceManager(boot handles)
    alt not registered, started before, or a handle that is not USER 1 to 5
        P-->>I: BAD_STATE or INVALID_ARGS
    end
    P->>P: reserve an ID, make the control endpoint
    P->>S: load servicemgr, send Begin, Handles and Namespace
    P->>S: Bind the service manager's Directory over the control endpoint
    S-->>P: acknowledged
    P->>S: Complete
    P->>S: Bind the process manager's own Directory
    S-->>P: acknowledged
    alt a step fails
        P->>S: kill it, clear the control endpoint
        P-->>I: the status
    end
    P-->>I: process ID 2 and the process handle
    P->>P: start the tasks for the root file system, the EFI partition, the volumes, the time page, the log service and the permission broker
```

The process manager's entry reads one `Start` from its bootstrap channel with no deadline, sets the log handle and the process handle that its allocator maps memory with, and accepts only version 2 followed by the closing of the channel, which it also waits for with no deadline. A closed channel without a `Start`, a wrong version, or another message after the first ends it with exit code -1, after the handles it received are dropped. It makes its executor, serves the boot image from the memory object that init gave, duplicates its own process handle, and then serves init's `InitBootstrap` requests one after the other. When init closes its end, that task ends and the others go on for ever.

`Register` makes the record of init: process 1, parent 0, group and session 1, user 0, app ID `system.init`, the boot file system as its programs. It takes the process handle that init gave before it reads the object ID of that process and duplicates the budget, so it works once even when one of those fails: it then leaves no record, and `StartServiceManager` goes on without a record of init.

`StartServiceManager` accepts handles only with the role `USER` and the IDs 1 to 5, which are the ones that init passes. The process manager adds its own control endpoint with the ID 0 in front, as a channel of the protocol `ProcessDirectory` whose client end it keeps. It starts `/system/servicemgr` from the boot image with app ID `system.servicemgr`, user 0, parent 1, group and session 1, working directory `/`, and the arguments `/system/servicemgr`, and the word `selftest` or `selftest=names` of the kernel command line when there is one. The service manager serves the control endpoint, and so answers the `Bind` of its directory, as soon as the handles of its transfer have arrived, before its `Namespace` and `Complete`. Until the permission broker has answered, this process holds only the permission to set an app ID, and no process holds any other, as [Permissions in the process manager](permissions.md) describes. The reply to init is the process ID and the process handle.

Then the process manager binds its own directory, with the identity of process 0 and app ID `system.processmgr`, for the connection to the permission broker, and four more for tasks of the process manager: the profiles of the root file system, the EFI system partition, the `/volumes` directory, and the time page of the time service. The first bind is part of the start: when it fails, `StartServiceManager` fails with its status, kills the service manager and clears the control endpoint and the identity setter. A failed bind of any of the four later ones skips its task, with no log line. The process manager also starts the task that connects to the log service and the task that connects to the broker and watches the folder grants.

### The output of a process

A process whose starter gave it no `STDOUT` or `STDERR` gets a stream for each, with the roles `STDOUT` and `STDERR`, unless it is the log service, `system.logsvc`, or its list already has 32 handles. The process manager keeps the other end of each in a forwarder task of its own for the process. Until the process manager is connected to `mikros.log.ProcessSources`, the forwarder reads both streams itself, whenever one is readable or a second has passed, and writes each line to the kernel log with the severity Info for the output and Error for the error, after the prefix `app_id pid: `. Bytes that are not UTF-8 are replaced. A part of a line that reaches 4096 bytes is written without waiting for a line feed. When the buffer is valid UTF-8 except for an incomplete sequence at its end, that sequence goes on with the next part. When the buffer holds an invalid sequence, the part is cut at its full length, even through an incomplete sequence at its end. A line, or a part, that does not fit one kernel message of 256 bytes with the prefix is cut into several messages, also at character boundaries. A stream that can be read no more, because its peer closed, is dropped after its last partial line is written, and the forwarder ends when both are gone.

While it is not connected, the task `connect` makes one attempt at a time to connect to `ProcessSources` through a new directory of the process manager's own, gives up an attempt after a second, and pauses a second after each, so the attempts are one to two seconds apart. Once it is connected, a forwarder writes the partial lines it has to the kernel log, hands both ends and the process ID and app ID to `Add`, and ends. When `Add` fails, the connection is dropped, which `connect` makes again at its next pass, and the two ends are gone with the call, so that process's output is lost.

### A spawn

```mermaid
flowchart TD
    A["Spawn on the caller's endpoint"] --> B["Check the request: path, user, app ID, command, portable app, caller, killed login session"]
    B -- "refused" --> X1["Error, nothing started"]
    B --> C["Control endpoint set, reserve a process ID"]
    C -- "no control endpoint or no ID" --> X1
    C --> D["Budget of user and app, namespace, working folder"]
    D -- "fails" --> X2["Error, the ID is released"]
    D --> E["Find the program, script, application checks, create the process, map it, map the linker, stack, thread, process_start"]
    E -- "fails" --> X2
    E --> F["Arguments, restrict the namespace entries, add the output streams"]
    F -- "fails" --> X3["Kill the process, release the ID, error"]
    F --> G["Send Begin, Handles and Namespace, bind the Directory, send Complete"]
    G -- "fails" --> X3
    G --> H["Duplicate the process handle twice, add the record"]
    H -- "fails" --> X3
    H --> I["Start the watcher and the output forwarder"]
    I --> J["Duplicate the process handle for the reply"]
    J -- "fails" --> X4["Error, but the process runs and has its record"]
    J --> K["Reply with the process ID and the handle"]
```

An `Exec` takes the same way, with the caller's process ID instead of a reserved one, no killed-session check, and the new record put in place of the old one, which kills the old process. A failure of the load before `process_start` only drops the handles of the process that `process_create` made, which the kernel then discards: nothing is killed. A failure after it kills the process, and a failed `Spawn` gives its ID back while a failed `Exec` leaves the caller and its record as they were. [Launching and ending processes](launcher.md#starting-a-program) has every step and its errors.

### The end of a process

```mermaid
flowchart TD
    A["The watcher waits for TERMINATED, and for SUSPENDED or CONTINUED"] -- "the wait fails" --> X1["The watcher ends, the record stays as running"]
    A -- "stopped or continued" --> C["Read the process information"]
    C -- "fails" --> X1
    C --> D{"The stop or continue counts changed?"}
    D -- "no" --> A
    D -- "yes, and the record is the process's" --> E["Keep the change, CHLD to the parent, wake the waiters"]
    D -- "the record is replaced or gone" --> X2["The watcher ends"]
    E --> A
    A -- "terminated" --> F["Read the exit code and the signal"]
    F -- "unreadable" --> G["Exit code 0 and no signal"]
    F --> H{"The record of the ID has this object ID?"}
    G --> H
    H -- "no: an exec replaced it" --> X2
    H -- "yes" --> I["Keep the exit, drop the uncollected ended children, give the others the parent 1"]
    I --> J["CHLD to the parent unless it ended, wake the waiters"]
    J --> K["The parent's Wait collects the record"]
```

## Implementation

The package is one binary. `main.rs` declares `program`, which is built only on Mikros, and `gate`, the state of the gate of a pending entry, which [Permissions in the process manager](permissions.md) describes and which also builds on the host with its tests. `program` has the modules `init` (serving init), `records` (the table), `processes` (the shared state, the budgets, the start and the watcher), `start` (loading programs, the arguments and the transfer), `launcher` (the `Launcher` endpoint) and `output` (the standard streams), which this chapter describes. Its other modules are described in the pages of this chapter that name them: `namespace` (`Namespaces`, the entries and programs of a namespace), `devfs` (`/dev`), `volumes` (`/volumes`), `portable` (portable apps and builds) and `users` (the accounts, union, install and subvolume services) in [Namespaces of a process](namespaces.md); and `broker` (the permission broker), `grants` (folder grants), `pending` (the gates of pending entries), `elevations` (the `Elevations` interface) and `commands` (the table of commands) in [Permissions in the process manager](permissions.md), which also describes `gate`.

The program runs on one thread, on the executor of `mikros-rt`, and its state is in `Shared`, an `Rc` that every task holds, with `RefCell` and `Cell` fields and no lock. The tasks are the one that serves init, one `Launcher` task and one watcher and one output forwarder for each process, a task for each request that can wait, and the tasks that the start of the service manager begins. The launcher, the start and the watcher never hold a borrow of the process table across a wait: a task that has to ask the permission broker or a file system server copies what it needs first and looks at the table again after the answer.

`Records` has a map from process ID to record, the set of reserved IDs and the ID given last. `Shared` has one map of budgets by user and one by user and app ID. A change counter and a list of wakers let `Wait` sleep until any process ends, stops or continues, or its deadline passes. A program file on a file system server is mapped read-only into the process manager for as long as it is loaded, and the mapping is removed when the load ends.

## Invariants

- A process ID is never both reserved and in the table, and an ID that a start gave up is free again, except the one that `StartServiceManager` reserved and then returned early with: it stays reserved.
- Every request on a `Launcher` endpoint acts for the current record of the process ID that the endpoint was made for. After an `Exec` that record is the new program's, whichever client end the request came from.
- The record of a process is added in the step in which `Complete` is sent, with no wait between the two. The record is not there while the transfer is being sent and the `Directory` bound, though the `Launcher` task of the process runs from the start of the transfer.
- A record has an exit at most once, set by the watcher whose object ID is the record's.
- The parent of a record is 0 for init, the ID of its spawner, or 1 when its spawner ended while the record existed. A record that is added after its spawner ended keeps the spawner's ID.

Deliberately absent: a limit on the processes, the memory or the pages of a user or an app, a way to remove a budget or to undo `KillLoginSession`, a restart of a process that ended, a reaper for the processes that were given to init, a check of a group, session or login session ID against the reuse of a process ID after the IDs wrapped, and a way for the process manager to start a process on its own.

## Failure modes

The exact state after each call is in the error tables of [Launching and ending processes](launcher.md#operations) and of the [reference](reference.md#operations).

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The process manager ends at start | `Start` is not a version 2 message followed by the closed channel, the executor cannot be made, the boot image cannot be served | It exits with -1 and its channels close. Init's next call fails, and init logs the step and sleeps, as [Init](../init/index.md) describes. | None in the process manager. |
| `StartServiceManager` fails | The control channel or the arguments cannot be made, the start fails, or the binding of the first directory fails | The service manager counts as started once an ID was reserved, so a second call gets `BAD_STATE`. When the channel or the arguments fail, the ID stays reserved and nothing else changed. When the start or the binding fails, the process is killed if it had started, and the control endpoint and the identity setter are cleared. | Init logs the failure. |
| `StartServiceManager` fails late | The identity of the process manager's own directory cannot be made, after the service manager runs (it uses the lookup that the first binding used, so it does not happen) | The service manager runs, with the control endpoint and the identity setter still set and no kill. The reply to init is the error and the process handle is dropped. The task that connects to the broker is not started. | None. |
| `Register` fails | The object ID of init's process cannot be read, or the budget cannot be duplicated | The process handle of init is gone and there is no record of init. `StartServiceManager` goes on, and its record can take process ID 1 and be its own parent. | None. |
| A start fails | Any step of [Starting a program](launcher.md#starting-a-program) | The process is killed when it started, no record is made, and a `Spawn` gives its ID back. An `Exec` leaves the caller running as it was. | Ask again. |
| A spawn fails after the process runs | The duplicate of the reply handle fails | The caller has an error, and the child has its record and parent. | The caller finds the child with `List` or `GetInfo`, and `Wait`s for it or kills it. |
| An exec fails late | The caller's record ended before the new record replaced it | The new process, which had begun to run, is killed. | None. |
| A signal to a group or login session stops half-way | One member is terminating and its record is not yet marked ended | The members before it got the signal and the members after it did not. For `KillLoginSession` with signal 9 the session is marked first. | Send again. |
| The service manager is gone | Its control channel closes | Every start that has to bind a directory fails with `PEER_CLOSED`. The control endpoint is not cleared. | None. |
| A watcher ends early | The wait on the process or its information fails | The record stays as running, the parent gets no `CHLD`, and a `Wait` for it lasts until its deadline. | None. |
| A record is never collected | The parent is init, or the parent never waits | The record and its process ID stay, and it is listed. | The parent collects it. |
| The streams of a process are lost | `ProcessSources.Add` fails | The ends of the streams are gone, the process's writes fail with `PEER_CLOSED`, and the process manager connects again. | Connect again, for the processes after it. |
| A `Launcher` endpoint closes | A message does not decode, or the peer closes | The task that serves it ends. Requests that were being served finish. | None: a process gets its endpoint only in its startup transfer. |
| A namespace is too big | More than 32 entries: the encoder refuses a vector above the bound of the `Namespace` message, and every send error becomes `PEER_CLOSED` | The transfer fails with `PEER_CLOSED`, and the process is killed. | None. |
| A child has an ended parent | The spawner of a `Spawn` ended, or the parent of an `Exec`'s caller, before the start was done | The child's record has the ended record as its parent, and is never reparented. No one gets `CHLD` for it, until the ended record is collected and its ID given again: then the new holder is its parent in every respect that a parent matters. | None. |

## Performance

A start costs one round trip to the service manager for the binding, three calls to the file system server of a program that is not in the boot image (open, attributes and memory object, for the program and for the dynamic linker), and one `Restrict` for each namespace entry once namespaces come from the root file system. The entries are bound one after the other. The messages to the child are `Begin`, one `Handles` for each 32 handles, one `Namespace` and `Complete`. A spawn that names no app ID and starts no command also looks for a build: for a program in a folder of the root file system outside `/system` it opens the folder and `manifest.yaml`, and a path that ends in `.mika` opens the package file. The questions to the permission broker and the lookups of app numbers are not counted. A rewrite of the arguments, for a script, for `/tmp`, and for an app, each reads the object and writes a new one, so one start copies the arguments up to three times. Loading a program maps the file read-only into the process manager and copies the pages of the writable segments into new memory objects, on the one thread, so a start holds up the other tasks for the time of its loader and its copies. At most 64 two-way requests of one `Launcher` endpoint wait for their reply at once (`OUTSTANDING_MAX` of the generated MIDL server, counted from the read of a request to the sending of its reply), and the channel is not read meanwhile. A `Wait` with no deadline holds one of the 64 until it has something to report, or until a change of any process shows that no child matches any more.

## Security considerations

- The caller's identity is the record of the process ID that the endpoint serves, never a field of the request. Whoever holds the client end of an endpoint acts for that record, with its user, app ID, elevation and permissions. The process manager does not look at whether the process ended or whether the object ID still matches: while an ended record is not collected, `Spawn`, `Kill`, `List`, `GetInfo` and the other calls through a client end that the process passed on still act for it, and a child that it starts gets the ended record as its parent. After the record is collected and its ID given again, they act for the new holder. The endpoint is bound to the process ID and not to the process, so after an `Exec` the old endpoint acts as the new program: only a process that the old program passed its client end to can still hold it, and what it can do is what the new program's app ID, user and permissions allow.
- A request that names a user, the caller's own included, or asks for a new login session needs `system.user_id.set`. An app ID needs `system.identity.set`, except `system.cli` for a program in `system/bin`, which needs `user.full_disk.access`. An app ID outside `system.` needs the program to lie in the app's package. A `system.` app ID is granted on that permission alone, unless a valid program manifest exists for it, it is not a service's app ID, and the program is not its binary or the caller's app ID is not in its `spawned_by`; a manifest that is missing, invalid or a service's counts as none. A program of an installed package starts as that app whoever starts it, and the binary of a command as the command. A process with the app ID of a command starts nothing.
- The handles in a request move into the new process unchecked by the process manager. A caller can give a child only the handles that it can send.
- After `KillLoginSession` with signal 9, the processes of the session cannot `Spawn`, but a process of it that survives can still `Exec`.
- `KillGroup` names a group by its number, and the number is not tied to a session. A caller can name any number, and signals the running members that it may signal itself, or all of them with `system.processes.control`, whatever their session.
- A spawner gets a handle to the child with `WAIT`, `INSPECT`, `SIGNAL` and `TRANSFER`, and `MANAGE` only when the child has its user and app ID.
- `Kill` is open to a descendant, to a process of the same user and app ID and to the holders of `system.processes.control`. `GetInfo` and `List` show the processes of another user only to the holders of `system.processes.read`.
- While the process manager forwards the output of a child itself, each line goes to the kernel log with the prefix of the child's app ID and process ID.
- Until the permission broker answers, the service manager that init asked for holds one permission, the one to set an app ID, so it can start the broker. If the connection to the broker later fails, it holds that again.

## Considerations

**The namespace is built before the program is loaded.** A process that may not start fails as such whatever its program.

**Requests that can wait run as tasks.** One that waits holds up no other request of the endpoint.

**An application needs the dynamic linker.** An application makes system calls only through the dynamic linker, which is also the C library, so a program that names none is refused, and the process's system calls are limited to the linker's code.

**A stop or a continue is told by counts.** The watcher compares the counts of stops and continues that the kernel keeps, so that both are seen when they happen between two looks, and only the latest change is kept.

**A start fails whole when an entry cannot be bound.** Once namespaces come from the root file system, the first entry that fails to bind ends the start, so that no entry is ever given unbound or bound to another process. Before that, entries are given as they are.
