---
title: Permission decisions and questions
description: How the broker decides a check and a request, with the rules by scope, elevation, single-use permissions, builds and portable apps, full disk, and the questions put to a user or an administrator.
---

## Overview

The broker answers `Check` from its records and never asks anyone. It answers `Request` the same way, except for a `user` permission that the user has not decided and an `admin` permission that the client does not hold: for those it asks the session manager, which asks a user through the prompter or an administrator through `Authorization`. This page has the rules, in the order the code applies them. The records are written to disk as [Permission broker files and app numbers](files.md) says, and the other registrations are in [Registered permissions and system grants](registrations.md).

The calls are in the [reference](reference.md#brokercheck). The session manager's side of the questions is in [the session manager](../sessionmgr/index.md).

## Model

### The identity

A decision is for an identity: the `user`, the `app_id`, the `admin` flag (the administrator who elevated the client's process, 0 for none), the kernel object ID `koid` of the client's process (0 for none) and the `portable_checksum`. The process ID of the `ClientIdentity` is not used by a decision.

| Kind of client | `portable_checksum` | What it keeps |
|---|---|---|
| An installed app, or a service | Empty | Grants by user and app ID; every registration of its app ID. |
| A portable app | The checksum of its package | Its own grants, by checksum; no registration of a manifest or grant list. |
| A build | `build` | Nothing on disk: what it is allowed is held for its process only; no registration. |

### The records

| Record | Holds | On disk |
|---|---|---|
| `system` | Permissions that manifests registered for an app ID, of the scopes `system`, `admin` and `user`, for every user. It starts with the service manager's and the broker's own. | No |
| `lists` | The grant list of each system app. | No |
| `grants` | The decision `ALLOWED` or `DENIED` for a user, app ID, checksum and permission. | Yes |
| `held` | `admin` permissions that an administrator allowed, by kernel object ID of the process, and a build's allowed answers. | No |

### The scopes

| Scope | Who grants it | A grant is kept |
|---|---|---|
| `system` | Manifests only, never a user. | In `system`, not on disk. |
| `admin` | A manifest, an elevation, or an administrator for one process. | In `held`, not on disk. |
| `user` | The user, by answering a prompt or by `SetGrant`; a manifest for every user, and a grant list for every user but 0. | In `grants`. |
| `default` | Every app, unless the user denies it with `SetGrant`. | A denial in `grants`. |

## Behavior

### Check

`Check` works out the decision in this order. A name that the broker does not know fails with `NOT_FOUND`.

1. The permission `admin.settings.write` is single use. For a client whose `admin` is 0 the decision is `DENIED`, and nothing else is looked at.
2. The scope decides.

| Scope | Rule, first match |
|---|---|
| `system`, `admin`, `user` | `ALLOWED` when the checksum is empty and either the app ID's grant list holds the permission and the client's user is not 0, or no list of the app ID holds it and a manifest registered it. |
| `system` | `DENIED` when the app ID's grant list holds the permission and the client is user 0 or has a checksum. Otherwise `UNDETERMINED`. |
| `admin` | `ALLOWED` when an administrator allowed it to this process. Otherwise `UNDETERMINED`. |
| `user` | One of the seven folder permissions is `ALLOWED` when the client holds `user.full_disk.access` ([Folders and full disk](#folders-and-full-disk)). Otherwise the stored grant: `ALLOWED`, `DENIED`, or `UNDETERMINED` when there is none. A build has no stored grant: it is `ALLOWED` when its process was allowed the permission, else `UNDETERMINED`. |
| `default` | `DENIED` when the stored grant is `DENIED`, else `ALLOWED`. |

3. A client with `admin` not 0 holds every `admin` and `user` permission. When the decision so far is not `ALLOWED`, which includes a `DENIED` that the user decided, it becomes `ALLOWED` and is marked as given by the elevation, which `Check` logs. A `system` or `default` decision is not changed.

### Request

`Request` makes the check above, which fails the same way, and then looks at what the check found.

| Permission | Client | Outcome |
|---|---|---|
| `admin.settings.write` | A process (`koid` not 0) | The session manager is asked, every time, even for an elevated client, and an `ALLOWED` answer is not held. |
| `admin.settings.write` | No process | `DENIED`, with no question. |
| `user`, decision `UNDETERMINED` | Any | The prompter is asked, as [Questions](#questions) says. |
| `admin`, decision `UNDETERMINED` | A process | The session manager's `Authorize` is asked. |
| `admin`, decision `UNDETERMINED` | No process | `DENIED`, with no question. |
| Anything else | Any | The decision of the check. For a `system` permission that the client does not hold it is `UNDETERMINED`. |

```mermaid
sequenceDiagram
    participant C as Caller
    participant B as Broker
    participant P as Prompter
    participant A as Authorization
    C->>B: Request(client, permission, reason)
    alt the caller lacks system.permissions.request
        B-->>C: ACCESS_DENIED
    else the permission is unknown
        B-->>C: NOT_FOUND
    else the check decides
        B-->>C: the decision
    else a user permission, undetermined
        B->>P: Ask(client, via, permission, reason)
        alt answered ALLOWED or DENIED
            P-->>B: the answer
            B->>B: record it
        else UNDETERMINED, an error, or no prompter
            B->>B: record nothing, refuse the waiting processes for 60 s
        end
        B-->>C: the decision, DENIED when nobody answered
    else an admin permission, not held
        B->>A: Authorize(client, via, permission, reason)
        alt allowed
            A-->>B: allowed
            B->>B: hold the permission for the process
        else refused, an error, or no connection
            B->>B: hold nothing
        end
        B-->>C: ALLOWED, or DENIED
    end
```

The administrator is asked through a connection that the broker makes to `mikros.session.Authorization` for each question, so that a session manager that was started again answers the next one. A connection that cannot be made, a call that fails and an answer that is not `allowed` all give `DENIED`. The broker reads only `allowed` from the reply. An allowed `admin` permission is held for the kernel object ID of the client's process: a later process, even with the same process ID, does not hold it, and the broker forgets it only when it ends.

The `via` of a question is the app ID of the caller of `Request` when the client is another process than the caller and the caller is not the process manager, and empty otherwise. It tells the prompter and the administrator that a service asks for a client. The reason is the request's, cut to 256 bytes for `Authorize`. For the prompter, an empty reason is replaced by what the process manager's `GetReason` gives for the client's process and permission, or stays empty when that call fails.

### Questions

A question to the prompter is open for a grant: the user, app ID, checksum and permission, and, for a build, the process. Requests for the same grant share it.

| A request for a grant | Result |
|---|---|
| Its process was refused the permission less than `REFUSED_FOR` ago | `DENIED`, with no question. |
| A question is open | It waits for the answer and returns the same decision. |
| No question is open | It opens one and asks. |

When the question ends, the open entry is removed and the waiting requests get the decision. A question is unanswered when no prompter is registered, when the prompter answers `UNDETERMINED`, and when the call to it fails. An unanswered question is not recorded, and every process that waited for it, the one that asked included, is refused that permission for 60 seconds. A client without a process is never refused. An answered question refuses nobody, and a question about a grant that is stored asks nothing. A prompter whose call fails with a transport error is forgotten, and the next question finds none until the session manager registers again. The broker puts no limit of time on the prompter's answer: a prompter that never answers keeps the question open, and every request for that grant waits.

The answer `ALLOWED` or `DENIED` is recorded for an installed or portable app as a stored grant that the next request and check find, and the grants file is written about a second later. For a build, `ALLOWED` is held for its process, and `DENIED` is forgotten, so that the next request asks again. A `default` or `system` permission never reaches a question.

`Permissions.Ask` is the same flow for the caller itself. It takes a `user` permission only, answers `ALLOWED` or `DENIED` only, passes no `via` and an empty reason, which the prompter gets as the one that the process manager's `GetReason` gives, and counts the call against the limit of `MOST_ASKS` in `ASK_PERIOD` for the caller's user and app ID, checked after the permission was found to be a `user` one. A call over the limit fails with `NO_RESOURCES`.

### Single use and elevation

`admin.settings.write` is the only single-use permission. A check says `DENIED` for a client that is not elevated, whatever an administrator allowed before, because `hold` records nothing for it. A request of it always goes to `Authorize`. A client without a process is `DENIED`, and an elevated client with a process is asked as well.

An elevated client's `admin` and `user` permissions are not recorded: the check marks the answer as given by the elevation and logs `permbroker: allowed <permission> to process <pid> (<app ID>) by the elevation of user <admin>` at Info each time, and no grant is made for it. When the permission is allowed to the client anyway, by a registration, a stored grant or a held answer, the answer is not marked and nothing is logged.

### Folders and full disk

`user.full_disk.access`, as a stored `ALLOWED` grant of the user and app ID or, for a build, as an answer held for its process, answers for the seven folder permissions `user.desktop.access`, `user.documents.access`, `user.downloads.access`, `user.pictures.access`, `user.music.access`, `user.videos.access` and `user.developer.access`, whatever their own grants say, even a stored `DENIED`. It does not answer for `user.volumes.access` or for another user's apps. A registration of `user.full_disk.access` by a manifest does not answer for the folders, because the check of full disk looks at the stored grant and the held answer only. When a `SetGrant` takes `user.full_disk.access` away, the seven folders are reported as revoked too, except those for which the user and app ID have an `ALLOWED` grant of their own ([Grants, revocation and confirmation](grants.md#what-counts-as-a-revocation)).

## Implementation

The `permissions` module holds the rules and builds on the host too. `Store` has the four records and the number tables; `table` has the 68 names with their scopes, kept sorted so that a lookup is a binary search; `asks` has the open questions, the refusals and the `Ask` limits as `Asks`. The `service` module's `Inner` has the asynchronous parts: the prompter, the table of open questions with a waker list for the requests that wait, and the connection to the session manager. The store is behind a `RefCell` that is borrowed only between two waits, so no borrow is held while a question is open.

`Asks` keeps `open`, the grants with the kernel object IDs of the processes that wait; `refused`, the process, permission and time of each refusal, of which the expired ones are dropped when the next request begins; and `calls`, the times of each user and app ID's `Ask` calls within the last `ASK_PERIOD`.

## Invariants

- A check never changes a grant, a hold or a registration, and never asks anyone.
- A stored grant is only `ALLOWED` or `DENIED`, for a known permission of the scope `user` or `default`. `SetGrant` also refuses an app ID that a manifest or grant list grants the permission to.
- A build's answer is held for its process only, and a build's grant is never written.
- At most one question is open for a grant, and a request that finds it open does not ask again.
- An `admin` permission is held for one process and one permission, and ends with the broker, not with the process.

Deliberately absent: a time limit on a question, a way to take back an `admin` permission that was held, a record of which administrator allowed it, and a decision for a client that the broker looks up itself. The identity comes from the caller.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| No prompter | The session manager has not registered, or its channel failed | A `user` permission that is undetermined is `DENIED` and nothing is recorded. Every process that asked is refused that permission for 60 seconds. | The session manager registers again. |
| The prompter does not answer | It never replies | The question stays open, and every request for the grant waits. | None in the broker. |
| No answer from `Authorization` | The session manager is not running, or a call fails | An `admin` permission that the client does not hold is `DENIED`, with no refusal for the next request. | The session manager starts. |
| An `admin` permission asked for a client without a process | `koid` is 0 | `DENIED`, with no question. | Ask with the process's identity. |
| The broker ends | A crash, or the provider channel closed | Holds, open questions, refusals, registrations and the lists are lost. Stored grants and numbers stay. The manifest has no `restart`, so nothing starts it again by itself. | A new start gets some registrations again, as [Running and restarting services](../../servicemgr/supervisor.md#the-broker-and-the-grants) says. |

## Security considerations

- The broker takes the client's identity from the caller of `Check` and `Request`, who must hold `system.permissions.read` or `system.permissions.request`. The broker lets a caller use a method only when `GrantSystem` or the broker's start registered the permission for its app ID, so a process cannot ask in another's name unless its app ID has one.
- A process cannot raise its own rights through a question: `Permissions.Ask` is for the caller's identity only, for `user` permissions only, and limited to ten calls a second for a user and app ID.
- An `admin` permission is held for the process that was allowed it, by kernel object ID, so a process that took the process ID of an ended one holds nothing.
- A portable app and a build never hold what a manifest or grant list registered, and a build's answers are held for its process only.
- A permission of the scope `system` is never asked: no user can allow it.
- The log shows each `ALLOWED` that comes only from an elevation, and, after the registrations are done, each first `ALLOWED` of a registered `admin` or `user` permission.

## Considerations

**An administrator is asked through a connection made for the question.** A session manager that was started again answers the next question, which a connection held open from before would not.

**A question is shared by the requests for one grant.** The user is asked once, and every request for the grant gets the answer.

**A build holds only for its process.** Its allowed answers end when the process ends, and its denials are not kept.

**A request runs as a task of its own.** A prompt may take long, and the connection must serve its other calls.
