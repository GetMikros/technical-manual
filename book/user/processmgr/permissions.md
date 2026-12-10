---
title: Permissions in the process manager
description: The process manager asks the permission broker before it acts for a process. This page explains the permissions it checks, folder grants, elevations and the gate that pauses a start for a prompt.
---

## Overview

The process manager does not decide permissions. It asks the permission broker, a service of its own, whether a process holds one (`Check`), and, when a process first uses something that needs an answer, it calls `Request` and waits for the broker's decision. This page is the process manager's side only.

It uses the answers in three places. A launcher call that needs a permission asks the broker. A namespace build asks for the folder permissions of an app and gives the folders as revocable views. A folder whose permission is not held becomes a pending entry, a directory that the process manager serves, whose first use asks. The process manager also watches the folder permissions for revocation, serves the `Elevations` interface that marks a process as elevated, and keeps the table of commands.

How the entries are built is in [Namespaces of a process](namespaces.md). The launcher calls are in [Launching and ending processes](launcher.md).

## Model

### The permissions the process manager asks about

| Permission | Asked | In |
|---|---|---|
| `system.identity.set` | A `Spawn` or `Exec` names an app ID, except `system.cli` for a program of `system/bin` of the boot image when the caller holds full disk. | [Launching and ending processes](launcher.md) |
| `system.user_id.set` | A `Spawn` names another user or a new login session; `KillLoginSession`. | The same |
| `system.processes.control` | `Kill`, `KillChecked` or `KillGroup` of a process that is not a descendant of the caller, nor of its user and app. | The same |
| `system.processes.read` | Every `List`, whoever the caller is; `GetInfo` only for a process of another user. | The same |
| `user.full_disk.access` | The `Spawn` or `Exec` that names `system.cli` for a program of `system/bin` of the boot image, which is the only place where the namespace of `system.cli` depends on it. `grant_entries`, whose scope is below, where it gives `/users/<name>` and `/apps` and makes no folder pending. | [Launching and ending processes](launcher.md), and [Folder grants](#folder-grants) |
| `user.desktop.access`, `user.documents.access`, `user.downloads.access`, `user.pictures.access`, `user.music.access`, `user.videos.access`, `user.developer.access` | `Check` in `grant_entries`, whose scope is below; the first use of a pending entry, with `Request`; revocation, by watch. | [Folder grants](#folder-grants) |
| `user.volumes.access` | `Check` in every namespace built from the root file system except `system.cli`'s, whatever the kind of process and the user, services, programs, drivers and the service manager included; a namespace built before the root file system serves is the boot namespace and asks nothing. The namespace of `system.cli` gets `/volumes` with no check. The first use of a pending entry, with `Request`, in the scope of `grant_entries`; revocation, by watch. | The same |
| `admin.apps.write` | A namespace build of a global installed app that is not a system app's base copy: whether its package is writable. A local install is writable without asking. | [Namespaces of a process](namespaces.md#what-each-kind-of-process-gets) |
| `system.permissions.read` | Once, for the process manager itself, to learn that the broker serves. | [The broker connection](#the-broker-connection) |

A `Check` carries an identity: process ID, user, app ID, admin flag, kernel object ID and portable checksum. The launcher's checks name the calling process. A namespace build names no process yet, so its identity has process ID 0 and kernel object ID 0, the user and the checksum the process will have, the admin flag of the new process, and the app ID that the namespace is built for, which for a command of the system is its spawner's.

### The broker connection

`Permissions` holds the process manager's own `Directory`, a connection to `mikros.permissions.Broker`, whether the broker has `serving`, a connection to `mikros.permissions.AppNumbers` and the numbers it gave. It is made once, after the service manager started, by `connect`: it connects to the broker, to `AppNumbers` when it can, and checks `system.permissions.read` for the process manager's own identity. When that call completes, whatever the decision, the broker is `serving`.

The access policy of the broker's interfaces lets a caller use `Check`, `Watch` and `WatchConfirmed`, and `AppNumbers.Number`, only when it holds `system.permissions.read`, and `Request` only when it holds `system.permissions.request`. The process manager's calls need both. It has them because the service manager registers them for the app `system.processmgr` with `GrantSystem` when it starts the broker, with other permissions of the process manager. The probe at the end of `connect` is a `Check` of `system.permissions.read` for the process manager's own identity.

`holds(identity, bootstrap, permission)` answers:

- Until the broker is `serving`, a caller that is the service manager init asked for (`bootstrap`) holds `system.identity.set` and nothing else; so does it again after the connection failed.
- With no connection to the broker, nothing is held.
- Otherwise `Check` decides: only the decision `ALLOWED` holds. A decision `DENIED` or `UNDETERMINED`, and an error status, do not. A call that does not complete (the channel failed) drops the connection and clears `serving`, and the connection is never made again.

`app_number` asks `AppNumbers` for the number of an app ID, keeps what it gets, and gives 0 when it has no connection or the broker gives none. The numbers go into the subjects of the entries ([Binding to the process](namespaces.md#binding-to-the-process)).

`request` is the other call. It does not use the connection above: it makes a new connection to the broker through the directory, calls `Request` with an empty reason, and waits as long as the question does. It fails with `BAD_STATE` when the new connection cannot be made (the directory is missing, or the broker does not accept the connection), `PEER_CLOSED` when the call does not complete, and otherwise with the broker's status. `Request` carries no reason. The launcher's `GetReason`, which only the app `system.permbroker` may call, gives the reason that a process's app entry has for a permission.

### Folder grants

A grant is a user, an app ID and a permission, and has a key: a number that `Grants` gives on first use, starting at `1 << 40`, and a key is never used again once its grant is revoked. An app that holds a folder's permission gets the folder through a revocable view of the union service, created with the grant's key. All views of the grant, for all processes of the app and user, share the key.

| Permission | Entry | Rights |
|---|---|---|
| `user.desktop.access` and the other six | `/users/<name>/desktop`, `documents`, `downloads`, `pictures`, `music`, `videos`, `developer` | `READ` `WRITE` |
| `user.full_disk.access` | `/users/<name>` | `READ` `WRITE` |
| `user.full_disk.access` | `/apps` | `READ` |
| `user.volumes.access` | `/volumes` | `READ` `WRITE` |

`grant_entries` runs in the branch of a namespace that is built for an installed app, a portable app or a build, or a system app that has a base copy in the system version, and only for a user other than 0 and the greeter account. It asks `Check` for full disk first, and then for each of the folders in the order above except where the namespace already has an entry at its path.

```mermaid
flowchart TD
    A["each folder of the user"] --> B{"the namespace has the path"}
    B -- "yes" --> Z["skip it"]
    B -- "no" --> C{"Check allows the permission"}
    C -- "yes" --> D["open the folder with its rights"]
    D -- "cannot" --> Z
    D --> E["revocable view under the grant key"]
    E -- "no union service, or the key was revoked meanwhile" --> Z
    E --> F["entry in the namespace"]
    C -- "no" --> G{"full disk held, or no pending entry for the permission"}
    G -- "yes" --> Z
    G -- "no" --> H["pending entry, a gate behind a revocable view"]
    H -- "no view" --> Z
    H --> F
```

Eight permissions have a pending entry: the seven folders and `user.volumes.access`. `user.full_disk.access` has none, so `/users/<name>` and `/apps` exist only when it is held. The entry `/volumes` is built apart from `grant_entries`. The namespace of `system.cli` always has the directory itself, `READ` `WRITE`, as a plain entry with no `Check` and no view, so no revocation reaches it. For every other namespace, a `Check` of `user.volumes.access` that allows gives a view, and when it does not, a pending entry is made only in the scope of `grant_entries`.

Two kinds of namespace get `/users/<name>` and `/apps` with no permission check of their own, as plain entries and not as views.

- The namespace of `system.cli` always has `/apps` (`READ` `EXECUTE`) and, for a user other than 0, `/users/<name>` (`READ` `WRITE` `EXECUTE`), whenever the app ID that the namespace is built for is `system.cli`. The check of `user.full_disk.access` covers only the spawn that names `system.cli` for a program of `system/bin`. A caller that holds `system.identity.set` and not full disk can have `system.cli` accepted like any `system.` app ID (when `programs/system.cli.yaml` exists, the program must be its `binary` and the caller's app ID must be in its `spawned_by`), and the namespace is the same.
- The namespace of a process whose admin flag is not 0 gets `/users/<name>` (`READ` `WRITE`, for a user other than 0) and `/apps` (`READ`) when it has no entry at those paths, for every kind of namespace built from the root file system. The admin flag alone gives them. When `grant_entries` ran before and the broker allowed full disk, the two paths are already revocable views, and this step leaves them.

### Pending entries and gates

A pending entry is a directory served by the process manager, with a `Gate` for one grant of one process. The entry in the namespace is a revocable view of the union service over the gate. When the namespace is bound to the process, `Restrict` on the view reaches the gate, which serves a connection for that subject. The gate keeps a `Machine` for each subject, in one of four phases.

| Phase | Meaning |
|---|---|
| `Idle` | Nothing is known. The next call that needs an answer asks. |
| `Asking` | A `Request` is open. Calls that need an answer wait for it. |
| `Allowed` | The answer was `ALLOWED` and the folder is bound to the subject. Calls go to the folder. |
| `Revoked` | The grant was revoked. Every call that needs an answer fails with `ACCESS_DENIED`, and nothing is asked again. |

A call that needs an answer is any call of `Node` except `Restrict`, `GetAttributes`, `Access`, `QueryFilesystem` and `Clone`, which are the quick calls. The routing of the calls:

| Call | No subject | A subject, never forwarded | After the first answer `ALLOWED` |
|---|---|---|---|
| `Restrict` | Binds a new connection to the subject, or fails with `INVALID` when `portable_checksum` is longer than 71 bytes, which the bound of the message does not let through. | `BAD_STATE`. | `BAD_STATE`. |
| `GetAttributes` | A directory, mode `0o555`, 2 links, inode 1. | The same. | Forwarded. |
| `Access` | `READ`. | The same. | Forwarded. |
| `QueryFilesystem` | `NOT_SUPPORTED`. | The same. | Forwarded. |
| `Clone` | A new connection with the same subject, for rights within the connection's, else `ACCESS_DENIED`. | The same. | Forwarded. |
| `Lock` that waits | `ACCESS_DENIED`. | Waits for the answer, in a task of its own. | Forwarded, in a task of its own. |
| Every other call | `ACCESS_DENIED`. | Waits for the answer, one call after the other on the connection. | Forwarded, one call after the other. |

"After the first answer `ALLOWED`" holds also after a revocation. The gate keeps one state for each subject, which all the connections bound to that subject share, so once a subject was allowed, the quick calls of all its connections are forwarded, and after a revocation they fail with `ACCESS_DENIED` like the others. A subject of a gate that was revoked before it ever allowed keeps getting the quick calls answered by the gate itself.

```mermaid
stateDiagram-v2
    [*] --> Idle
    [*] --> Revoked : a subject bound after the revocation
    Idle --> Asking : a call that needs an answer arrives
    Asking --> Allowed : Request allowed and the folder bound
    Asking --> Idle : denied or failed, the waiting calls fail
    Idle --> Revoked : revoke
    Asking --> Revoked : revoke, the waiting calls fail
    Allowed --> Revoked : revoke
    Revoked --> Revoked : arriving calls fail
```

### Commands

A program manifest with `command: true` in `/system/programs` makes a command. `Commands` maps the binary of each, a path relative to the root, to the manifest's app ID. A manifest whose app ID `system.<name>` has a service manifest `services/system.<name>/service.yaml` is ignored, as is one that does not parse. The table is read once for each state of the namespaces, once from the boot file system and once from the root file system. `app_of` finds a command by the exact binary path, and on the boot file system also by a file that is the same file. `has_app` says whether an app ID is a command's. The launcher uses both. `app_of` is the last of the routes that give a new process its app ID: the request's `app_id` comes first, then a path through `/system/commands`, whose owner the install service names for the user, then a portable app or build, then the app whose package holds the program, and only then this table ([Launching and ending processes](launcher.md#the-app-id-of-the-new-process)). A binary of the table, reached by none of the others, starts with the command's app ID and the namespace of its spawner's. A process whose app ID is in the table, with `has_app`, can start nothing: `Spawn` and `Exec` fail with `ACCESS_DENIED`, and so does `Fork`, which fails with `NOT_SUPPORTED` for every other process. `has_app` looks only at this table, which holds the app IDs of program manifests: the owner that the install service names for a command of a package is not looked up in it.

## Operations

The process manager serves `mikros.process.Elevations` to the session manager. A process opens it through the launcher's `OpenElevations`, which fails with `ACCESS_DENIED` unless the caller's app ID is `system.sessionmgr`; each call serves one more connection until it closes. The access policy of both operations is `public`, so the only gate is that call. A process is named by its kernel object ID, so a later process with the same process ID is never taken for it. Only a running process matches: an ended one that its parent has not collected does not.

### `SetAdmin`

```text
SetAdmin(koid: u64, admin: u32) -> ()
```

Message 1.

| Field | Value |
|---|---|
| Parameters | `koid` is the kernel object ID of a running process. `admin` is the administrator who elevated it, and is not 0. |
| Rights | None: the policy is `public`, and the connection comes from `OpenElevations` of the session manager. |
| Blocks | Until the service manager has acknowledged the new binding of the process's `Directory`. |
| Effects | The record's admin flag is set, once. The process's `Directory` is bound again over the service manager's control endpoint with an identity that carries `admin`. The record keeps the client end of the new binding in `rebound`, which nothing in the process manager reads afterwards: it is kept so that the binding stays open as long as the record. The service manager looks up the identity of a `Directory` connection by process ID on every request, so from the new binding on, the requests of the process's earlier connections use its identity. When the latest binding closes, the service manager forgets that identity and the earlier connections use the identities they were bound with, and a bound connection that closes removes the instances that its process ID registered ([The service directory](../servicemgr/directory.md)). The client end is kept when the record with that process ID still has the kernel object ID `koid`, whether or not the process has ended since, and it is dropped, which closes the binding, when the record is gone or belongs to another process. The entries of the process's namespace are not rebuilt or bound again. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `admin` is 0. | Unchanged. |
| `NOT_FOUND` | No running record has `koid`. | Unchanged. |
| `BAD_STATE` | The record is elevated already. | Unchanged. |
| `BAD_STATE` | There is no control endpoint. | The admin flag is written, no binding is kept. |
| `NO_RESOURCES` | The endpoints for the new `Directory` cannot be made. | The admin flag is written, no binding is kept. |
| `PEER_CLOSED` | The call to the service manager does not complete. A status in the reply of `Bind` is returned as it is, and the service manager replies `OK` to every `Bind` ([the reference](../servicemgr/reference.md)). | The admin flag is written, no binding is kept. |

After one of the last three, a new `SetAdmin` for the process fails with `BAD_STATE`.

### `GetAdmin`

```text
GetAdmin(koid: u64) -> (admin: u32)
```

Message 2. Returns the admin flag of the running process with `koid`: 0 when it is not elevated.

| Error | Returned when | State after |
|---|---|---|
| `NOT_FOUND` | No running record has `koid`. | Unchanged. |

The flag is kept in the record. A process started by `Spawn` has its spawner's flag, and a process that `Exec`s keeps its own, so a new process of an elevated one gets the elevated entries without any check. It goes into every identity the process manager builds for the process: its launcher checks, the identity of its `Directory` binding at start, the subjects of its namespace entries, the identity of a gate's question, and the namespaces of the processes it starts, which get the elevated entries and are checked with it ([Namespaces of a process](namespaces.md#what-each-kind-of-process-gets)).

## Behavior

### A prompt

The first call of a process on a pending entry that needs an answer asks. The question runs as a task of its own, so that it ends whatever the connections do.

```mermaid
sequenceDiagram
    participant C as Child
    participant G as Gate
    participant R as Records
    participant B as Broker
    C->>G: a call, through the revocable view
    G->>G: the first call asks, later calls wait
    G->>R: look up the record of the subject
    R-->>G: none, or another koid or user: Failed NOT_FOUND, back to Idle, the waiting calls get NOT_FOUND
    G->>B: Request with an empty reason on a new connection
    B-->>G: an error status: Failed, back to Idle, the waiting calls get the mapped error
    B-->>G: DENIED or UNDETERMINED: back to Idle, ACCESS_DENIED to the waiting calls
    B-->>G: ALLOWED
    G->>G: open the folder and bind it to the subject
    G-->>G: cannot: Failed, back to Idle, the waiting calls get the mapped error
    G-->>C: Allowed, the waiting calls go on in order, to the folder
```

The identity of the question is built from the record of the subject's process ID, which must have the subject's kernel object ID and user, with its app ID, admin flag and checksum from the record. An ended process whose status is still kept has such a record. Two layers report errors. `Permissions::request` returns a `Status`: `BAD_STATE`, `PEER_CLOSED`, or the broker's own. The gate then turns a status into a file system error: `NOT_FOUND`, `ACCESS_DENIED`, `INVALID` (for `INVALID_ARGS`), `NOT_SUPPORTED` and `BAD_STATE` keep their meaning, and every other status, `PEER_CLOSED` included, becomes `IO`. For a folder, binding opens the folder with `READ` and `WRITE`, which makes it when it is missing, and binds a connection to the subject. For the volumes it binds a new connection to the `/volumes` directory.

A denial is not remembered: the machine goes back to `Idle` and the next call that needs an answer asks again.

### Revocation

The process manager watches the seven folder permissions, `user.full_disk.access` and `user.volumes.access` with `WatchConfirmed`, on a connection of its own, which the task that connects to the broker makes once, after that connection. When that connection cannot be made, nothing is watched and nothing is logged. A watch that fails is logged and the others go on.

```mermaid
sequenceDiagram
    participant B as Broker
    participant P as Process manager
    participant U as Union service
    B->>P: OnRevokedConfirmed with sequence, user, app ID, permission
    P->>P: revoke the gates of the grant, the waiting calls fail
    opt the grant has a key
        P->>P: forget the key of the grant
        P->>U: Revoke with the key
        U-->>P: no connection or an error, log Error, go on
    end
    P->>B: RevocationDone with the sequence
```

The gates are revoked first, before anything waits for the union service, so that a call that arrives meanwhile does not ask again. A grant that has no key, because no view was ever attempted for it, gets no `Revoke` call and no log line. The key is made before the union service is asked, so a grant whose view could not be made has a key: its revocation calls `Revoke`, which fails when the union service cannot be reached or does not know the key, and the failure is logged as an error. The union service ends the connections made through the view. It revokes a memory object that the view shares only when the node behind the view hands out a `MemoryRevocation` control, and nothing in the system serves that protocol, so a view shares no memory object and none is revoked. `RevocationDone` is sent whatever came of the `Revoke`, and its result is ignored. A view that was being made under the key when it was revoked is dropped when it is done, because the key is no longer the grant's, so no namespace built across the revocation keeps it. The grant's next key is a new number.

## Implementation

`broker` holds `Permissions` and the constants of the permission names. `grants` holds `Grants`, which has the current key of each grant, the counter of keys, and, for each grant, weak references to the gates of its pending entries, which a revocation closes; and the `watch` task and `folders`, the list of folders. `gate` is a module that builds on the host too: `Machine`, the phases, the table `PENDING` of eight permissions with what each shows (a folder name or the volumes), and `route`, which decides what a gate connection does with a call. `pending` holds the `Gate`, its connections and `forward`, which forwards each `Node` call to the folder or fails it. `elevations` serves the interface and `commands` holds the table.

A `Gate` has the grant's permission, what it shows, the folder's path, whether it is revoked, and a state for each subject: the machine, whose waiting calls hold a slot each, and the connection to the folder bound to that subject, once allowed. A connection to the gate serves a call that needs no turn (`Lock` that waits, and the quick calls once forwarded) in a task of its own, and the other calls one after the other in one task, so a slow call holds up only those after it. A gate connection's calls end when the connection closes. Each forwarding connection makes its own connection to the folder from the subject's. The `server` ends of `Open` and `Clone` go to the folder as they are, so the folder's file system serves the nodes itself.

The union service is reached through the process manager's directory for each view and each revocation. Each question costs a new connection to the broker.

## Invariants

- A permission is held only when the broker says `ALLOWED`; the one exception is `system.identity.set` for the service manager that init asked for, while the broker is not `serving`.
- A key is never used for another grant, and a revoked grant gets a new key.
- A revoked gate never asks again, and every call that needs an answer and arrives or waits then fails with `ACCESS_DENIED`.
- A gate connection without a subject serves no call that needs an answer.
- A question is asked for a process only when its record has the subject's process ID, kernel object ID and user.
- A process's admin flag is never changed once set.

Deliberately absent: reconnecting to the broker for checks, a memory of denials, and a way to clear a process's admin flag.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| No broker connection | The directory has no broker when `connect` runs, or a call on the connection does not complete | Every `Check` is false, except `system.identity.set` for the service manager that init asked for. Folders become pending entries. A question does not use the connection: it connects again each time, and `request` fails with `BAD_STATE` when that cannot be done and with `PEER_CLOSED` when the call does not complete, which the gate gives the waiting calls as `BAD_STATE` and `IO`. | None for `Check`. A question succeeds when the broker accepts a connection then. |
| A question is denied | The broker answers `DENIED` or `UNDETERMINED` | The waiting calls fail with `ACCESS_DENIED`. | The next call asks again. |
| A question fails | `Request` fails, the process's record is gone, or the folder cannot be opened or bound | The waiting calls fail with the file system error that the gate maps the status to, or `NOT_FOUND` for a missing record. | The next call asks again. |
| A grant is revoked | `OnRevokedConfirmed` | The gates are closed for good, the key is forgotten and revoked at the union service. | A new namespace build gets a new key. |
| A revocation fails | The union service cannot be reached or refuses `Revoke` | The failure is logged as an error. `RevocationDone` is still sent. | None. |
| A revocation is not seen | The watch of a permission failed, or the broker connection ended | Gates and views of that permission are not closed. No reconnection. | None. |
| No revocation is watched | The connection for the watch cannot be made when the task runs | `grants::watch` never runs, no permission is watched and nothing is logged. Gates and views are never revoked. | None. |
| A view is not made | The union service is missing, refuses, or the key was revoked meanwhile | The namespace goes without the folder, with a warning for the first two. | None. |
| `SetAdmin` stays half done | The control endpoint is missing, the endpoints for the new `Directory` cannot be made, or the call to the service manager does not complete | The process is elevated in the record but has no new binding. | None. |
| The commands are out of date | A program manifest changed after the table was read | The table keeps its entries for that state of the namespaces. | A restart. |

## Security considerations

- Every permission is decided by the broker, with one exception: while the broker has not answered, `holds` gives the service manager that init asked for `system.identity.set` without asking, and nothing else. The process manager builds the identity of a question from its own record of the process, never from what the process says, and compares the kernel object ID so that a reused process ID is not taken for the process.
- The comparison of the kernel object ID is the process manager's. The service manager keys the identity of the `Directory` connections by process ID alone, so a connection that a process left open when it ended, or that it gave to another process, takes on the identity of the next binding for that process ID: the new program's after an `Exec`, and a later process's after the ID is reused, which happens only when the counter has gone through all the IDs up to the highest and the old record was collected.
- A pending entry does not reveal its folder before an answer: its attributes are fixed. On a connection that has a subject every call that could read or change the folder waits for the answer, and on one that has none every such call fails with `ACCESS_DENIED`.
- The grant key is shared by all processes of an app and user, so one revocation ends all their views of the permission. Each process has gates of its own, so a question is asked for each process.
- A denied call asks again with the next call, so a process can make the broker ask repeatedly; whether the user is asked again is the broker's.
- `Elevations` is reachable only through `OpenElevations` of the session manager. `SetAdmin` checks nothing of the administrator named, and cannot lower or change a set flag.
- An elevated process's already built namespace is not changed. Only what it starts afterwards gets the elevated entries, and the admin flag alone gives them, with no check of `user.full_disk.access`.
- The namespace of `system.cli` has `/apps`, the user's home folder and `/volumes` whatever the check of the spawn was, so what the broker decides about full disk reaches only the spawn of a program from `system/bin`, and what it decides about `user.volumes.access` does not reach `system.cli`.
- A process whose app ID is a command of the system can neither `Spawn`, `Exec` nor `Fork`, so such a command cannot start anything with its own permissions.

## Considerations

**One connection for each question.** `request` uses a connection of its own so that a question that waits holds up no other call to the broker.

**Gates close before the union service.** A revocation revokes the gates first, so that a call that arrives while the union service is revoking does not ask again.

**A view that outlives a revocation is dropped.** A view made under a key that was revoked meanwhile is dropped, so that no namespace built across the revocation keeps it.
