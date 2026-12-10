---
title: Grants, revocation and confirmation
description: How the broker sets and lists the grants that users made, when it needs an administrator, which changes count as a revocation, and how services that watch a permission confirm it or are killed.
---

## Overview

A grant is a user's `ALLOWED` or `DENIED` for an app and a `user` or `default` permission. `SetGrant` stores one, `ListGrants` lists a user's, and a change that takes a permission away is told to the services that watch it. A service that watches with confirmation must stop its access and say so within 5 seconds, or the broker kills it. This page covers those calls and the watches. How a prompt makes a grant is in [Permission decisions and questions](decisions.md#questions), and the file in [Permission broker files and app numbers](files.md).

The process manager watches the folder permissions with confirmation, and revokes the folder views of an app when one is taken away ([Permissions in the process manager](../../processmgr/permissions.md#revocation)).

## Model

### Who may set and list

Both calls need `system.grants.manage` for the caller's app ID. They need `admin.grants.manage` too in two cases.

| Call | `admin.grants.manage` is also needed when |
|---|---|
| `SetGrant` | The grant's user is not the caller's user, or its decision is `ALLOWED`. Denying for oneself needs only `system.grants.manage`. |
| `ListGrants` | The user asked about is not the caller's user. |

The broker asks for `admin.grants.manage` as a `Request` for the caller's own identity would. A caller whose manifest holds it, or that was allowed it before for its process, passes. An elevated caller passes and the answer is logged as an elevation. Any other caller with a process makes the session manager ask an administrator, with the reason `allow <permission> for <app ID>` or `deny <permission> for <app ID>`, with ` for user <user>` after it when the grant is for another user, and `list the grants of user <user>` for `ListGrants`. A caller without a process, and an administrator who refuses, give `ACCESS_DENIED`.

### What counts as a revocation

`SetGrant` stores the decision for the installed app (the key has no checksum) and compares it with the one before. It reports a revocation of the grant's permission, for the grant's user and app ID, when:

- the decision before was `ALLOWED` and the new one is not, or
- the permission has the scope `default`, the new decision is `DENIED`, and the one before was not.

When the permission is `user.full_disk.access` and that took it away, the seven folder permissions are reported as well, each one for which the user and app ID have no `ALLOWED` grant of their own, whether or not the folder was ever used. Allowing never revokes. A prompt's answer never revokes either, because a prompt asks only for an undetermined permission.

### The watches

| Call | Watcher gets | Waits for the watcher |
|---|---|---|
| `Watch` | `OnRevoked(user, app_id, permission)` | No. |
| `WatchConfirmed` | `OnRevokedConfirmed(sequence, user, app_id, permission)` | Yes, until `RevocationDone(sequence)`. |

Both need `system.permissions.read` and a permission that the broker knows, and a connection has at most 256 watches of both kinds. A watcher is told of every revocation of its permission, whichever user it concerns. There is no call that ends a watch: it ends with the connection.

## Behavior

### SetGrant

```mermaid
sequenceDiagram
    participant C as Caller
    participant B as Broker
    participant A as Authorization
    participant W as Confirming watcher
    C->>B: SetGrant(grant)
    alt no system.grants.manage, a bad decision, a permission of another scope, or a registered one
        B-->>C: ACCESS_DENIED, INVALID_ARGS or NOT_FOUND
    else admin.grants.manage is needed and not held
        B->>A: Authorize(caller, admin.grants.manage, reason)
        A-->>B: not allowed, or no answer
        B-->>C: ACCESS_DENIED
    else the grant is stored
        B->>B: store the grant, mark the file as changed
        B-->>W: OnRevoked and OnRevokedConfirmed for each revocation
        W-->>B: RevocationDone(sequence)
        B-->>C: OK
    end
```

The call checks, in this order: the caller's `system.grants.manage`; that the decision is one of the three values; that the permission is known (`NOT_FOUND`), has the scope `user` or `default` and the decision is not `UNDETERMINED` (`INVALID_ARGS`); that no manifest or grant list grants the permission to the app ID (`INVALID_ARGS`); then `admin.grants.manage` when it is needed. The store checks the last two again when it applies the grant, which fails with `INVALID_ARGS` if a registration came while the administrator was asked.

The broker marks the grants file as changed even when the store refuses the grant. It sends the events of every revocation first, and then waits once, for all of them together, as the next section says. The reply is `OK` after that, whether or not a watcher was killed. The call runs as a task of its own, so a long wait holds up no other call.

### Confirmation

```mermaid
sequenceDiagram
    participant B as Broker
    participant W as Confirming watcher
    participant L as Launcher
    B->>W: OnRevokedConfirmed(sequence, user, app_id, permission)
    loop every 20 ms, for at most 5 s
        B->>B: has the connection confirmed the sequence, or closed
    end
    W-->>B: RevocationDone(sequence)
    B->>B: the watcher is done
    alt not done after 5 s and the app ID is not system.processmgr or system.servicemgr
        B->>B: log the error
        B->>L: KillChecked(pid, koid, 9)
    else the watcher is critical
        B->>B: log the error only
    end
```

The `sequence` is a counter of the broker that goes up by 1 for each event sent to a confirming watcher, and a watcher of one permission is sent one event for each revocation of it. A watcher that watches the permission twice gets two events and has to confirm both. A confirmation is a number in a set that belongs to the connection, so a connection cannot confirm for another one.

The broker looks every 20 ms. A watcher is done when its connection has confirmed the sequence or has closed, and a closed connection is never killed. The deadline is 5 seconds after the events went out, for all the watchers of all the revocations of one `SetGrant`. At the deadline, each watcher that is not done is logged at Error as `permbroker: process <pid> (<app ID>) did not confirm revocation <sequence> within 5 s`. Then `Launcher.KillChecked` ends it with signal 9, with the process ID and kernel object ID of the connection's caller, so that a process that got the ID since is not killed. The result of the kill is ignored. The process manager and the service manager are only logged: they are critical.

### ListGrants

The call checks `system.grants.manage`, then `admin.grants.manage` when the user is not the caller's. It returns the grants of the user for installed apps, by app ID and then permission, up to 256. A portable app's grants and a build's are not in the reply. There is no way to continue past 256.

## Implementation

`Inner` keeps `watchers`, a list of the permission and a weak reference to the connection's server for each `Watch`, and `confirming`, the same plus the connection's `ClientIdentity` and its set of confirmed sequences for each `WatchConfirmed`. The references are weak, so a closed connection frees its server. The broker drops the entries of closed connections whenever a revocation passes through the lists, and not before. `revoked` sends the events and returns one `Pending` for each event to a confirming watcher, and `confirmed` waits for them.

## Invariants

- A `SetGrant` that revokes something replies only after each confirming watcher has confirmed or closed, or after 5 seconds.
- A grant is stored only for a known `user` or `default` permission, with `ALLOWED` or `DENIED`.
- A confirmation counts for the connection that sent it, and for no other.
- The process manager and the service manager are never killed for a late confirmation.

Deliberately absent: a call that deletes a grant, a call that ends a watch, and a notice to a watcher when a permission is allowed.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A watcher is late | It does not send `RevocationDone` in 5 seconds | One error line, and its process is killed unless it is critical. `SetGrant` replies `OK` at the deadline. | The service is started again. |
| A watcher's connection closes | The process ended | It is done, and nothing is killed. | None needed. |
| The kill fails | The process ended, the process ID is another's, or the broker lacks `system.processes.control` | The result is ignored. | None. |
| No administrator answers | `Authorization` waits for one | The `SetGrant` or `ListGrants` waits, and the broker serves everything else. | None in the broker. |
| A grant is registered meanwhile | A manifest or list granted the permission while the administrator was asked | `INVALID_ARGS`, nothing stored. | None needed. |
| The grants file cannot be written | See [Permission broker files and app numbers](files.md#saving) | The grant holds in memory and is lost when the broker ends. | None. |

## Security considerations

- A user's grant for an app can be allowed, or made for another user, only by a caller with `admin.grants.manage`, which an administrator allows through the session manager. A caller can deny for its own user with `system.grants.manage` alone.
- A grant that a manifest or grant list already gives cannot be set, so a user cannot override a registration by storing a denial.
- A watcher cannot keep a revoked access by staying silent: it is killed after 5 seconds, except the two services that the system cannot run without.
- A confirmation names a sequence and is kept per connection, so a process cannot confirm for a watcher that it does not hold the connection of.
- The kill names the kernel object ID of the watcher's process as well as its process ID.

## Considerations

**The call runs as a task of its own.** Asking an administrator may take long, and the connection must go on.

**The watchers are told only once access has stopped.** The reply to `SetGrant` follows the confirmations, with one time limit for all of them, so a caller that sets a grant knows that the access was stopped or the watcher was ended.

**Only the process that was too late is killed.** The kill carries the object ID, so a process that got the ID of an ended one is spared.
