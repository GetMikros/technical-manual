---
title: Permission broker reference
description: Every method and event of the broker's four protocols with its access check and errors, the calls the broker makes, the permission names with their scopes, and the limits and timings.
---

## Overview

The broker serves `mikros.permissions.Broker` (12 methods and 2 events), `AppNumbers` (2 methods), `Permissions` (1 method) and `SystemGrants` (1 method) on the connections that the service manager forwards, and calls `Prompter` on the channel that the session manager registers. [Permission broker](index.md) describes the service, [Permission decisions and questions](decisions.md) how an answer is made, [Grants, revocation and confirmation](grants.md), [Registered permissions and system grants](registrations.md) and [Permission broker files and app numbers](files.md) the rest.

The ordinal of a method is the number after `@` in its MIDL file. Every method with an error clause returns a value of `mikros.base.Status`. The row `Access` gives the check that the code makes: the broker identifies a caller by the app ID of the `ClientIdentity` that the service manager forwarded with the connection, and looks it up among the permissions that manifests gave through `GrantSystem` and the broker's own start (not among grants and grant lists). The policy file of each protocol names the same access. Other than the connection's caller, a `ClientIdentity` argument names the process that a question is about, and the broker takes it as it is.

## Operations

### `Broker.Check`

```text
Check(client: ClientIdentity, permission: string<64>) -> (decision: Decision) error Status
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `client` is the identity asked about, and `permission` a name of the table in [Types](#types). |
| Access | The caller holds `system.permissions.read`. Policy file: `permission:system.permissions.read`. |
| Blocks | No. |
| Effects | None on the records. An answer `ALLOWED` that only the client's elevation gives is logged at Info, and so is the first `ALLOWED` for a process and a permission that a manifest or grant list registered, once the registrations are done ([Registered permissions and system grants](registrations.md#the-log-lines)). |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The caller does not hold `system.permissions.read`. | Unchanged. |
| `NOT_FOUND` | The broker does not know `permission`. | Unchanged. |

The answer is `UNDETERMINED`, `ALLOWED` or `DENIED`, as [Permission decisions and questions](decisions.md#check) works out. `Check` never asks anyone.

### `Broker.Request`

```text
Request(client: ClientIdentity, permission: string<64>, reason: string<256>) -> (decision: Decision) error Status
```

Ordinal 2.

| Field | Value |
|---|---|
| Parameters | As `Check`, and `reason`, the text that the prompter or the administrator sees. When it is empty and a user is to be asked, the broker asks the process manager for the reason of the client's app entry. |
| Access | The caller holds `system.permissions.request`. Policy file: `permission:system.permissions.request`. |
| Blocks | Yes, while a user or an administrator is asked, with no limit of time. Each request runs as a task of its own, so the connection serves its other requests. |
| Effects | A user's answer is recorded as a grant and written to the grants file about a second later (a build's allowed answer is held for its process instead). An administrator's `ALLOWED` is held for the client's process. A question names the caller's app ID as `via` unless the caller is the process manager or the client is the caller's own process. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The caller does not hold `system.permissions.request`. | Unchanged. |
| `NOT_FOUND` | The broker does not know `permission`. | Unchanged. |

A question that nobody answers, a missing prompter or session manager, and an administrator who refuses are not errors: the answer is `DENIED`. A `system` permission that the client does not hold gives `UNDETERMINED`. [Permission decisions and questions](decisions.md#request) has the table.

### `Broker.Watch`

```text
Watch(permission: string<64>) -> () error Status
```

Ordinal 3.

| Field | Value |
|---|---|
| Parameters | `permission` is a name that the broker knows. |
| Access | The caller holds `system.permissions.read`. Policy file: `permission:system.permissions.read`. |
| Blocks | No. |
| Effects | The connection is added to the watchers of `permission`, up to `WATCHES_MAX` watches for the connection, `WatchConfirmed` included. A second `Watch` of the same name adds a second watch. Nothing is reported for grants that exist. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The caller does not hold `system.permissions.read`. | Unchanged. |
| `NOT_FOUND` | The broker does not know `permission`. | Unchanged. |
| `NO_RESOURCES` | The connection has `WATCHES_MAX` watches. | Unchanged. |

### `Broker.OnRevoked`

```text
event OnRevoked(user: u32, app_id: string<128>, permission: string<64>)
```

Ordinal 4. Sent to every connection that watches `permission` when a `SetGrant` takes the permission away from `app_id` for `user`, whoever the watcher acts for. It is not acknowledged and the broker does not wait for it. A send that fails is ignored.

### `Broker.SetGrant`

```text
SetGrant(grant: Grant) -> () error Status
```

Ordinal 5.

| Field | Value |
|---|---|
| Parameters | `grant` has the `user`, the `app_id`, a `permission` of the scope `user` or `default`, and the `decision`, `ALLOWED` or `DENIED`. |
| Access | Data-dependent. The caller holds `system.grants.manage`. When the grant is for another user than the caller's, or its decision is `ALLOWED`, the broker also asks, as `Request` would for the caller, for `admin.grants.manage`, which an administrator may allow. Policy file: `data-dependent:permbroker::service::broker::set_grant`. |
| Blocks | While an administrator is asked, and, when the grant takes a permission away, until every service that watches it with confirmation has confirmed, or 5 seconds. |
| Effects | The grant is stored for the installed app (no checksum), and the grants file is written about a second later. A permission taken away is reported to the watchers. [Grants, revocation and confirmation](grants.md) has the sequence. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The caller lacks `system.grants.manage`, or `admin.grants.manage` is needed and not allowed, or no administrator answered. | Unchanged. |
| `INVALID_ARGS` | The decision is not one of the three values, is `UNDETERMINED`, the permission is of the scope `system` or `admin`, or a manifest or grant list grants the permission to `app_id`, whether at the first check or after the administrator answered. | Unchanged. |
| `NOT_FOUND` | The broker does not know the permission. | Unchanged. |

### `Broker.ListGrants`

```text
ListGrants(user: u32) -> (grants: vector<Grant, 256>) error Status
```

Ordinal 6.

| Field | Value |
|---|---|
| Parameters | `user`, whose grants for installed apps are listed. A portable app's grants are not listed. |
| Access | Data-dependent. The caller holds `system.grants.manage`, and `admin.grants.manage` when `user` is not the caller's own user. Policy file: `data-dependent:permbroker::service::broker::list_grants`. |
| Blocks | While an administrator is asked. |
| Effects | None. The reply holds at most `LIST_MAX` grants, by app ID and permission. It has no cursor: the grants beyond `LIST_MAX` are not returned. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The caller lacks `system.grants.manage`, or `admin.grants.manage` is needed and not allowed. | Unchanged. |

### `Broker.GrantSystem`

```text
GrantSystem(app_id: string<128>, permissions: vector<string<64>, 32>) -> () error Status
```

Ordinal 7.

| Field | Value |
|---|---|
| Parameters | `app_id`, any string, and the names to add to what manifests grant it. |
| Access | The caller holds `system.permissions.set`. Policy file: `permission:system.permissions.set`. |
| Blocks | No. |
| Effects | The names are added for every user, and nothing is ever removed. After `RegistrationsDone`, each `admin` and `user` name is logged at Info as granted. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The caller does not hold `system.permissions.set`. | Unchanged. |
| `NOT_FOUND` | A name is not known; the first bad name of the list decides. | Nothing added. |
| `INVALID_ARGS` | A name has the scope `default`; the first bad name decides. | Nothing added. |

### `Broker.RegisterPrompter`

```text
RegisterPrompter(prompter: client_end<Prompter>) -> () error Status
```

Ordinal 8.

| Field | Value |
|---|---|
| Parameters | `prompter`, the client end of a `Prompter` channel that the caller serves. |
| Access | Data-dependent. The caller's app ID is `system.sessionmgr` and it holds `system.prompts.use`. Policy file: `data-dependent:permbroker::service::broker::serve`. |
| Blocks | No. |
| Effects | The channel replaces the broker's prompter, if one was registered. The prompter is forgotten when a question to it fails with a transport error. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The caller's app ID is not `system.sessionmgr`, or it lacks `system.prompts.use`. | The old prompter is kept, and the new channel is closed. |

### `Broker.WatchConfirmed`

```text
WatchConfirmed(permission: string<64>) -> () error Status
```

Ordinal 9.

| Field | Value |
|---|---|
| Parameters | `permission`, as for `Watch`. |
| Access | The caller holds `system.permissions.read`. Policy file: `permission:system.permissions.read`. |
| Blocks | No. |
| Effects | The connection is added to the confirming watchers of `permission`, and counts against `WATCHES_MAX` as `Watch` does. A revocation is then sent to it as `OnRevokedConfirmed`, and the process that holds the connection is killed unless it confirms in time, as [Grants, revocation and confirmation](grants.md#confirmation) says. |

The errors are those of `Watch`.

### `Broker.OnRevokedConfirmed`

```text
event OnRevokedConfirmed(sequence: u64, user: u32, app_id: string<128>, permission: string<64>)
```

Ordinal 10. Sent to every confirming watcher of `permission`, with a new `sequence` from a counter of the broker that goes up by 1 for each such event, from 1. The watcher answers with `RevocationDone` on the same connection.

### `Broker.RevocationDone`

```text
RevocationDone(sequence: u64) -> ()
```

Ordinal 11. No error clause.

| Field | Value |
|---|---|
| Parameters | `sequence` of an `OnRevokedConfirmed` that the connection received. |
| Access | None. Policy file: `public`. |
| Blocks | No. |
| Effects | `sequence` is added to the set of confirmations of this connection, whether or not the connection was sent such a revocation. A confirmation counts only for the connection that makes it. |

The reply is always empty.

### `Broker.ListPermissions`

```text
ListPermissions(after: string<64>) -> (permissions: vector<string<64>, 128>) error Status
```

Ordinal 12.

| Field | Value |
|---|---|
| Parameters | `after`, the last name that the caller has, or empty for the first page. |
| Access | None. Policy file: `public`. |
| Blocks | No. |
| Effects | None. The reply holds the names after `after` in byte order, at most `LIST_PAGE`. The table has 68 names, so one page holds all of them. |

The method has no error of its own; the code always replies `OK`.

### `Broker.GrantList`

```text
GrantList(app_id: string<128>, permissions: vector<string<64>, 32>) -> () error Status
```

Ordinal 13.

| Field | Value |
|---|---|
| Parameters | `app_id` of a system app, and the names of its grant list. |
| Access | The caller holds `system.permissions.set`. Policy file: `permission:system.permissions.set`. |
| Blocks | No. |
| Effects | The names replace the earlier list of `app_id`, whole. A list is not written to the grants file. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The caller does not hold `system.permissions.set`. | Unchanged. |
| `BAD_STATE` | `RegistrationsDone` succeeded before. | Unchanged. |
| `INVALID_ARGS` | `app_id` does not start with `system.mikros.`, or a name is unknown or one that a list may not hold. | Nothing registered. |

### `Broker.RegistrationsDone`

```text
RegistrationsDone() -> () error Status
```

Ordinal 14.

| Field | Value |
|---|---|
| Parameters | None. |
| Access | The caller holds `system.permissions.set`. Policy file: `permission:system.permissions.set`. |
| Blocks | No. |
| Effects | Grant lists are closed for good, and the broker starts logging the first `ALLOWED` of each process for a registered permission. It logs each registered `admin` and `user` pair as granted. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The caller does not hold `system.permissions.set`. | Unchanged. |
| `BAD_STATE` | An earlier call succeeded. | Unchanged. |

### `AppNumbers.Number`

```text
Number(app_id: string<128>) -> (number: u32) error Status
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `app_id`, any string. |
| Access | The caller holds `system.permissions.read`, the permission of `Check`. Policy file: `permission:system.permissions.read`. |
| Blocks | Until the broker has read its stored numbers, which can be never ([Permission broker files and app numbers](files.md#loading)). The connection serves nothing meanwhile. |
| Effects | A new number is the lowest from 1 that no app ID has, and the numbers file is written about a second later. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The caller does not hold `system.permissions.read`. | Unchanged. |

### `AppNumbers.AppId`

```text
AppId(number: u32) -> (app_id: string<128>) error Status
```

Ordinal 2. Access: none, policy file `public`. It does not wait for the stored numbers to be read.

| Error | Returned when | State after |
|---|---|---|
| `NOT_FOUND` | No app ID has `number`, which includes a stored number that is not read yet. | Unchanged. |

### `Permissions.Ask`

```text
Ask(permission: string<64>) -> (decision: Decision) error Status
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `permission` of the scope `user`. |
| Access | None: the caller asks for its own identity. Policy file: `public`. |
| Blocks | While the user is asked, with no limit of time. Each call runs as a task of its own. |
| Effects | As `Request` for the caller's own identity, with an empty reason and no `via`; a user who is asked sees the reason that the process manager's `GetReason` gives. At most `MOST_ASKS` calls count in `ASK_PERIOD` for a user and app ID. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_FOUND` | The broker does not know `permission`. | Unchanged. |
| `INVALID_ARGS` | The scope is not `user`. | Unchanged. |
| `NO_RESOURCES` | The user and app ID made `MOST_ASKS` calls in the last `ASK_PERIOD`. | Unchanged. |

The reply is `ALLOWED` or `DENIED`, never `UNDETERMINED`. [Permission decisions and questions](decisions.md#questions) has what is asked.

### `SystemGrants.List`

```text
List(after_app_id: string<128>, after_permission: string<64>) -> (grants: vector<SystemGrant, 128>) error Status
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | The pair after which the page starts, or two empty strings for the first page. |
| Access | The caller holds `system.grants.manage`. Policy file: `permission:system.grants.manage`. |
| Blocks | No. |
| Effects | None. The reply holds the pairs of app ID and permission that manifests, the broker's start and grant lists grant, of every scope, in byte order of the pair, at most `SYSTEM_LIST_MAX` of those greater than the pair given. A pair that a manifest and a list both grant is listed once. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The caller does not hold `system.grants.manage`. | Unchanged. |

## Types

The broker calls `Prompter.Ask(client, via, permission, reason) -> (decision)` on the channel that `RegisterPrompter` gave. The reply `UNDETERMINED` means that nobody answered. [Permission broker](index.md#the-calls-the-broker-makes) lists its other calls.

`Decision` has the values `UNDETERMINED` 0, `ALLOWED` 1 and `DENIED` 2. `Grant` is `user: u32`, `app_id: string<128>`, `permission: string<64>`, `decision: Decision`. `SystemGrant` is `app_id: string<128>` and `permission: string<64>`. `ClientIdentity` is in [the service manager reference](../../servicemgr/reference.md).

| Name | Value | Meaning |
|---|---|---|
| `WATCHES_MAX` | 256 | Watches of one connection, `Watch` and `WatchConfirmed` together. `NO_RESOURCES` beyond it. |
| `LIST_PAGE` | 128 names | A page of `ListPermissions`. |
| `LIST_MAX` | 256 grants | The reply of `ListGrants`; the rest is not returned. |
| `SYSTEM_LIST_MAX` | 128 pairs | A page of `SystemGrants.List`. |
| `REASON_MAX` | 256 bytes | The reason that goes to `Authorize`; a longer one is cut from the end. |
| `CONFIRM_WAIT`, `CONFIRM_POLL` | 5 s, 20 ms | How long a revocation waits for confirmations, and how often the broker looks. |
| `REFUSED_FOR` | 60 s | How long a process whose question nobody answered is refused the same permission. |
| `ASK_PERIOD`, `MOST_ASKS` | 1 s, 10 | The window of `Ask` calls for a user and app ID, and how many it holds. |
| `SAVE_DELAY` | 1 s | The wait between a change and the write of the files. |
| `FILE_MAX`, `WRITE_MAX` | 16 MiB, 32768 bytes | The largest file that the broker reads, and the size of each read and write. |
| `WRITER_TRIES`, `WRITER_WAIT` | 600, 100 ms | The attempts to reach the log service's `Writer`, and the wait between them. |

The 68 permission names and their scopes:

| Scope | Names |
|---|---|
| `admin` (13) | `accounts.manage`, `acls.manage`, `apps.write`, `devices.read`, `grants.manage`, `logs.read`, `packages.install`, `power.control`, `public.write`, `services.control`, `settings.write`, `time.set`, `volumes.mount` |
| `default` (5) | `background.use`, `game_controllers.use`, `gpu.use`, `network.use`, `realtime.use` |
| `system` (25) | `boot_state.set`, `devices.manage`, `diagnostics.read`, `display.control`, `filesystems.mount`, `gpu_priority.use`, `grants.manage`, `identity.set`, `input.control`, `log_sources.create`, `permissions.read`, `permissions.request`, `permissions.set`, `processes.control`, `processes.debug`, `processes.read`, `prompts.use`, `raw_storage.use`, `services.create`, `settings.manage`, `splash.control`, `subvolumes.manage`, `unions.create`, `user_id.set`, `users.authenticate` |
| `user` (25) | `accessibility.use`, `background_controllers.use`, `bluetooth.use`, `camera.use`, `components.install`, `desktop.access`, `developer.access`, `documents.access`, `downloads.access`, `full_disk.access`, `global_shortcuts.use`, `input.read`, `layer_surfaces.use`, `local_network.use`, `location.read`, `microphone.use`, `music.access`, `network_volumes.access`, `pictures.access`, `power.control`, `raw_hid.use`, `screen.read`, `shares.use`, `videos.access`, `volumes.access` |

Each name is the scope and a dot before it, for example `admin.accounts.manage`. Of the `admin` names, `admin.settings.write` is single use ([Permission decisions and questions](decisions.md#single-use-and-elevation)).
