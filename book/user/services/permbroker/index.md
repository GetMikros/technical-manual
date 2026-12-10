---
title: Permission broker
description: The permission broker decides whether a process holds a permission, asks users and administrators, keeps their grants, and reports revocations. This page covers its model, start-up and failures.
---

## Overview

The permission broker, `permbroker`, answers whether a process holds a permission. It decides from the permissions that manifests registered for app IDs, from the grants that users made, and from what an administrator allowed one process. When a `user` permission is undecided it has a user asked, and when a process lacks an `admin` permission it has an administrator asked, both through the session manager. It stores the users' grants in a file, gives each app ID a number, and tells the services that watch a permission when a grant takes it away.

It is the first service that the service manager starts, and every other service waits for it. It depends on the service manager, which forwards every connection with the identity of the caller and gives the broker its own manifest, on the process manager for the reason of a prompt and to end a late watcher, on the session manager for the questions, and on the root file system for its files. The rules are in [Permission decisions and questions](decisions.md), [Grants, revocation and confirmation](grants.md), [Registered permissions and system grants](registrations.md) and [Permission broker files and app numbers](files.md). The [reference](reference.md) has every method.

## Model

### The state

| State | Holds | Page |
|---|---|---|
| `Store` | The registrations of manifests and grant lists, the users' grants, the permissions held by processes, and the numbers of app IDs. | [Permission decisions and questions](decisions.md#the-records) |
| `Asks` | The open questions, the refusals, and the times of `Ask` calls. | [Permission decisions and questions](decisions.md#questions) |
| The prompter | The channel of the session manager that is asked to prompt a user. At most one, replaced on each registration. | [The reference](reference.md#brokerregisterprompter) |
| The watchers | The connections that watch a permission, and those that watch it with confirmation. | [Grants, revocation and confirmation](grants.md#the-watches) |
| `logged` | The processes that were allowed a registered permission, which the broker logged. | [Registered permissions and system grants](registrations.md#the-log-lines) |

Nothing but the grants and the numbers survives the broker.

### The protocols

The broker's manifest provides four protocols and gives none a permission or a list of `admits`, so the service manager connects every process to each. The broker checks each method itself, by the app ID of the identity that the service manager forwarded with the connection.

| Protocol | Methods | Used by |
|---|---|---|
| `mikros.permissions.Broker` | 12 methods, 2 events | The callers below. |
| `mikros.permissions.AppNumbers` | `Number`, `AppId` | The callers below. |
| `mikros.permissions.Permissions` | `Ask` | Any process, for its own `user` permissions. |
| `mikros.permissions.SystemGrants` | `List` | A caller that holds `system.grants.manage`. |

The callers of the broker in the tree, apart from the tests:

| Caller | Calls |
|---|---|
| The service manager | `Check`, `Request`, `GrantSystem`, `GrantList`, `RegistrationsDone`, `ListPermissions`. |
| The process manager | `Check`, `Request`, `WatchConfirmed`, `RevocationDone`, `AppNumbers.Number`. |
| The device manager | `GrantSystem` for each driver, and `Request`. |
| The session manager | `RegisterPrompter`. |
| The accounts service, the ACPI driver | `Check`, `Request`. |
| The diagnostic service, the `gpudev` library | `Check`. |
| The time, settings and package services | `Request`. The package service also calls `AppNumbers.Number`. |
| The compositor | `Request`, `WatchConfirmed`, `RevocationDone`. |
| The temporary file system and the btrfs driver, through the access-check library | `Request`, `AppNumbers.AppId`. |
| The library of commands | `ListPermissions`. |
| The command `permissions` | `SetGrant`, `ListGrants`. |
| Any process | `Permissions.Ask`, `AppNumbers.AppId`, `ListPermissions`, `RevocationDone`. |

### The manifest

| Key | Value |
|---|---|
| `name`, app ID | `permbroker`, `system.permbroker`. |
| `start`, `after` | `boot`, none. |
| `restart` | Not given, so `never`. |
| Image | `boot`, with the runtime `mikros-rt` and no `std`. |
| `permissions` | `system.filesystems.mount`, to reach the root and temporary file systems for its files; `system.processes.control`, to kill a watcher that does not confirm; `system.processes.read`, to tell whether a process that it answered still runs. |
| Boot handles, `namespace` | None. |

The broker's own permissions come from this manifest at its start, and the service manager registers those of every other service. How the service manager starts the broker first, gives it the manifest sealed, registers `system.processmgr`, and what a broker that fails to start does to the boot, is in [Running and restarting services](../../servicemgr/supervisor.md#the-broker-and-the-grants). How the directory asks the broker is in [The service directory](../../servicemgr/directory.md#the-permission-check), and how the process manager does in [Permissions in the process manager](../../processmgr/permissions.md#the-broker-connection).

## Behavior

### Start-up

```mermaid
flowchart TD
    A["receive the startup message"] -- "fails" --> X["exit with -1"]
    A --> B["take the USER handle 0, the manifest"]
    B -- "missing, unreadable, writable, not write-sealed, too large, or not a valid manifest of permbroker" --> X
    B --> C["Store::bootstrap with the manifest's permissions"]
    C -- "an unknown name, or one of the scope user or default" --> X
    C --> D["take the PROVIDER handle 0"]
    D -- "missing" --> X
    D --> E["start the log task and the files task"]
    E --> F["serve Provider.Connect"]
    F -- "the channel closes" --> X
```

The manifest must be in a memory object whose handle lacks `WRITE`, with the write seal set ([Memory objects](../../../kernel/memory-objects/index.md)). The broker reads the object's size, which may not exceed 16 MiB, reads its bytes, takes them to end at the last byte that is not zero, and parses them as the service manifest of the folder `system.permbroker`. Its `permissions` then give the broker's own registration.

Two tasks start before the first connection. The log task asks the directory for `mikros.log.Writer` up to 600 times, 100 ms apart, as the log service starts after the broker, and uses the first that connects for the broker's log lines. The files task is [Permission broker files and app numbers](files.md#loading).

### Serving

`Provider.Connect` is the only request. A connection whose protocol is one of the four, and that names no instance, is served; any other is dropped, which closes it. Each connection has a task of its own, which reads a request, answers it, and goes on to the next.

| Calls | Answered |
|---|---|
| `Check`, `Watch`, `WatchConfirmed`, `RevocationDone`, `ListPermissions`, `GrantSystem`, `GrantList`, `RegistrationsDone`, `RegisterPrompter`, `AppNumbers.AppId`, `SystemGrants.List` | In the connection's task, without a wait. |
| `AppNumbers.Number` | In the connection's task, after the stored numbers are loaded: the connection serves nothing else until then. |
| `Request`, `SetGrant`, `ListGrants`, `Permissions.Ask` | In a task of its own, because they may wait for a user or an administrator. |

All tasks share the one executor. The records are behind `RefCell`s that are borrowed only between two waits.

## Implementation

The crate has two parts. `permissions` has the rules and builds on the host, with its tests: `Store`, the table of 68 names with their scopes in `table`, and `Asks`. `service` runs on Mikros only: `mod` for the start and the provider loop, `broker` for the four protocols and `Inner`, which holds the store, the files, the directory, the prompter, the open questions, the watchers, the counter of revocations, the `logged` records, the launcher and the executor's reactor and spawner, and `files` for the files.

`Inner::authorize` looks the caller's app ID up in the registrations. The identity of a question is taken from the request, and the caller's own identity only decides whether the caller may ask. The broker has `forbid(unsafe_code)`.

### The calls the broker makes

| Call | Why |
|---|---|
| `Prompter.Ask(client, via, permission, reason) -> (decision)` on the registered channel | A `user` permission that the user has not decided. |
| `mikros.session.Authorization.Authorize(client, via, action, reason) -> (allowed, admin)`, on a new connection to the session manager for each question; the reason is cut to 256 bytes and only `allowed` is read | An `admin` permission, or `admin.grants.manage`. |
| `Launcher.GetReason(pid, koid, permission)` | The reason of a prompt, when the request has none. |
| `Launcher.GetInfo(pid)` | Whether a recorded process still runs. |
| `Launcher.KillChecked(pid, koid, 9)` | A confirming watcher that is late. |
| `Directory.Connect`, `List` and `Watch`, `Filesystem.GetRoot`, and `Node` calls | The files. |
| `mikros.log.Writer` | The broker's log lines, once the log service answers. |

## Invariants

- A method is allowed to a caller only through the permissions that manifests registered for its app ID, which a grant or a list does not change.
- The app ID of a caller is the one that the service manager forwarded, never a field of the request.
- No borrow of a record lasts across a wait.

Deliberately absent: a limit on connections, a limit of time on the prompter and on `Authorization`, and a check of the identities that callers name.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The broker does not start | Its startup message fails, the manifest handle is missing, writable or not sealed, the manifest is invalid, or the provider handle is missing | The process ends with exit code -1. The service manager's start of the broker fails, as [the supervisor](../../servicemgr/supervisor.md#the-broker-and-the-grants) describes. | Correct the image. |
| The provider channel closes | The other end of the channel is closed | The process ends with exit code -1. | None by itself: the manifest has no `restart`. |
| No log service | It has not started in 60 seconds, or does not answer | Its log lines do not reach the log service, and it does not try again. | None. |
| The session manager is missing | It has not started, or does not answer | `admin` permissions are `DENIED`. No `user` question is asked until it registers. | The session manager starts. |
| A caller closes its channel | It does not wait for a reply | A `Request`, `SetGrant`, `ListGrants` or `Ask` that it made goes on, and its effects stay: a recorded answer, a stored grant. The reply fails and is ignored. | None. |

The failures of a decision are in [Permission decisions and questions](decisions.md#failure-modes), of revocation in [Grants, revocation and confirmation](grants.md#failure-modes), and of the files in [Permission broker files and app numbers](files.md#failure-modes).

## Performance

`Check` is one request and one reply on an open connection, a lookup in the ordered maps of the store, and no wait. `Request` and `Ask` make the same lookup, and wait only for a user or an administrator, or for the question that is open. When a process is allowed a registered permission for the first time, the broker also asks the process manager's `GetInfo` about every process that it has recorded, in a task of its own, so that its records of ended processes are dropped. A change of the grants or the numbers writes the whole file once a second at most.

## Security considerations

- Every method is checked against the caller's app ID. `Check` and `Request` let the caller name the client, so only the services that a manifest gives `system.permissions.read` or `system.permissions.request` may use them. `Permissions.Ask` is for a caller's own identity.
- The broker takes its manifest only from a memory object that is write-sealed and whose handle has no `WRITE`, so what it trusts at its start cannot change after the object is handed over.
- The permissions of `system.servicemgr` are fixed in the broker. They let the service manager register everything else.
- A permission of the scope `system` comes only from a manifest registration, or from a grant list for the three names that a list may hold, so no user or administrator can allow one.
- The files are `0o600` in a folder of `0o700`, and the answers that matter for an `admin` permission are in memory only.

## Considerations

**The broker looks for the log service again and again.** It starts before that service, so it tries 600 times, 100 ms apart.

**Only the session manager asks users.** `RegisterPrompter` takes a channel from the app ID `system.sessionmgr` only, and then only when that app ID holds `system.prompts.use`.

**An `admin` permission is never stored.** It is held for one process by an administrator's answer, or registered by a manifest.
