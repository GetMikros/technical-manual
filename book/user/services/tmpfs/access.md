---
title: tmpfs access control
description: How a tmpfs connection gets a subject, how access lists decide a call, how owners, lists and default lists are set and inherited, and the cards of the operations that read and change them.
---

## Overview

A connection of tmpfs has rights and, optionally, a subject: the user, app and process that it acts for. The rights bound what the connection can ask for. The subject decides what a node's access list allows, and only a node that has an extended list is ever refused to a subject. This page describes both checks and the cards of `SetOwner`, `GetAcl`, `SetAcl`, `Access` and `Restrict`. The check itself is the crate `mikros-acl`, which tmpfs uses with its `midl` feature.

The page depends on the permission broker, which `SetAcl` asks when a subject changes the lists of another user's node, and on the service directory, through which tmpfs reaches the broker. [The tmpfs reference](reference.md) has the types and the error values, and [File operations](file-operations.md) and [Directory operations](directory-operations.md) name the check of each call in its card.

## Model

### Rights and subjects

`Filesystem.GetRoot` serves a connection with the rights that were asked for and no subject. A connection with no subject passes every access list. `Restrict` makes a connection to the same node for a subject, and then every call that checks a list is judged for that subject. A subject has a user (`u32`), an app number (`u32`, 0 for no app), a process ID, the kernel object ID of the process, the `admin` value, and the portable checksum of the process, at most 71 bytes. tmpfs does not check who a subject is: any connection that has none can bind a new one to any values.

A call fails with `ACCESS_DENIED` when the connection lacks the right the call needs. Most calls that read or change a node then check the node's list, and the card of each call says whether it does.

### The access list check

`permits` answers true, with nothing else looked at, when the connection has no subject, when its user is 0, and when the node has no extended list. A list is extended when it has an entry other than `OWNER`, `GROUP` and `OTHER`. The mode of a node is never looked at: a node without an extended list is open to every subject whose connection has the right.

For an extended list, a subject gets the rights of the `OTHER` entry, those of the `OWNER` entry when its user is the node's owner, those of a `USER` entry with its user, and those of an `APP` entry with its app number, the last two cut by the `MASK` entry. The `GROUP` entry is never used. A call is allowed when the rights it needs are all granted.

A list is valid when it has exactly one `OWNER`, one `GROUP` and one `OTHER` entry, each with id 0, `USER` and `APP` entries whose ids differ within their tag, one `MASK` entry with id 0 exactly when there is a `USER` or `APP` entry, and only the bits of `READ`, `WRITE` and `EXECUTE` in the rights. `SetAcl` stores the list in the order of the tags as the type lists them, and by id within a tag.

### Modes and lists

A node keeps its mode and, apart from it, an access list when the list is extended. The mode does not decide any call. Setting a list sets the mode's permission bits: the owner's from `OWNER`, the group's from `MASK`, or from `GROUP` when there is no `MASK`, and the others' from `OTHER`, and the bits above `0o777` stay. `SetAttributes` with a mode changes the mode and leaves the list as it was, so the two can differ afterwards.

### Default lists

A directory can hold a default list. A node that `Open` with `CREATE`, `CreateSymlink` or `BindSocket` makes in such a directory gets its permission bits from the list, as if the list had been set, in place of those it asked for. It gets the list as its access list when the list is extended, and a new directory gets it as its default list too. A directory without a default list gives the new node the mode that was asked for and no lists.

## Operations

### `SetOwner`

```text
SetOwner(owner: u32) -> () error Error
```

Ordinal 36.

| Field | Value |
|---|---|
| Access | `WRITE` on the connection, and then a connection with a subject needs the user 0. The access list is not consulted. Policy file: `data-dependent:mikros_acl::permits`. |
| Effects | The node's owner becomes `owner`, its `changed` time becomes now, and watchers get `ATTRIBUTES`. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The connection lacks `WRITE`, or it has a subject whose user is not 0. | Nothing changed. |

### `GetAcl`

```text
GetAcl(default: bool) -> (entries: vector<AclEntry, 64>) error Error
```

Ordinal 37.

| Field | Value |
|---|---|
| Access | None. Policy file: `public`. |
| Effects | None. With `default` false, `entries` is the node's extended list, or else the three entries of its mode, `OWNER`, `GROUP` and `OTHER` with id 0. With `default` true, it is the directory's default list, or empty when it has none. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_DIRECTORY` | `default` is true and the node is not a directory. | Nothing changed. |

### `SetAcl`

```text
SetAcl(default: bool, entries: vector<AclEntry, 64>) -> () error Error
```

Ordinal 38.

| Field | Value |
|---|---|
| Parameters | With `default` false, `entries` is the node's list. With `default` true it is the directory's default list, and an empty `entries` removes it. |
| Access | `WRITE` on the connection. A subject whose user is neither 0 nor the node's owner also needs the broker to allow the permission `admin.acls.manage`, asked for with `Request`. Policy file: `data-dependent:mikros_acl::midl::may_manage`. |
| Blocks | While the broker is asked, which can last as long as a prompt to a user. The request is answered inside the connection's loop, so the connection's later calls are not read until it is. |
| Effects | With `default` false, the mode's permission bits are set from the list, and the list is stored when it is extended and removed when it is not. With `default` true, the default list is stored, extended or not. The `changed` time becomes now and watchers get `ATTRIBUTES`. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The connection lacks `WRITE`. Or the subject needs `admin.acls.manage` and the broker does not allow it, or cannot be reached. | Nothing changed. |
| `NOT_DIRECTORY` | `default` is true and the node is not a directory. | Nothing changed. |
| `INVALID` | An entry has an unknown tag, or the entries are not a valid list, which includes an empty `entries` with `default` false. | Nothing changed. |

### `Access`

```text
Access() -> (rights: Rights) error Error
```

Ordinal 41.

| Field | Value |
|---|---|
| Access | None. Policy file: `public`. |
| Effects | None. `rights` has each of `READ`, `WRITE` and `EXECUTE` that the connection holds and the node's list allows to its subject. |

The reply is always `OK`.

### `Restrict`

```text
Restrict(user: u32, app: u32, pid: u32, koid: u64, admin: u32, portable_checksum: string<71>, node: server_end<Node>) -> () error Error
```

Ordinal 39.

| Field | Value |
|---|---|
| Parameters | The values make the subject. `portable_checksum` is at most 71 bytes, as the message bounds it. |
| Access | None, only that the connection has no subject. Policy file: `public`. |
| Effects | A task serves `node` as a connection to the same node, with the same rights, the same `APPEND` and case settings, and the new subject. Its offset is 0 and its lock owner is new. |

| Error | Returned when | State after |
|---|---|---|
| `BAD_STATE` | The connection has a subject already. | Nothing changed. `node` is closed. |

## Behavior

`SetAcl` asks the broker through two connections that tmpfs makes for the call, one to `mikros.permissions.Broker` and one to `mikros.permissions.AppNumbers`, with its own directory connection. A failure of either, or of a call, counts as a refusal. For a subject with an app number the app ID comes from `AppNumbers.AppId`. `Broker.Request` then gets the identity of the subject, the permission and the reason `change who may use a file or folder of another user`, and only the decision `ALLOWED` lets the call go on. The broker's own check is described in [the permission broker](../permbroker/index.md).

```mermaid
sequenceDiagram
    participant C as Client
    participant T as tmpfs
    participant D as Service directory
    participant B as Broker
    C->>T: SetAcl
    alt no WRITE on the connection
        T-->>C: ACCESS_DENIED
    else default is set and the node is not a directory
        T-->>C: NOT_DIRECTORY
    else the list is not valid
        T-->>C: INVALID
    else the subject is the owner, user 0 or none
        T->>T: store the list
        T-->>C: OK
    else another user's node
        T->>D: Connect Broker and AppNumbers
        T->>B: Request admin.acls.manage
        alt allowed
            T->>T: store the list
            T-->>C: OK
        else refused, a failed connection or call
            T-->>C: ACCESS_DENIED
        end
    end
```

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| `SetAcl` is refused | The subject is another user's and the broker refuses, does not answer, or cannot be connected | `ACCESS_DENIED`, nothing changed | Ask as the owner or as user 0, or get the permission granted. |
| A connection stops answering | `SetAcl` waits for a user to answer the broker's prompt | The connection's later calls wait. Other connections go on. | The user answers, or the client closes the connection. |
| The mode and the list differ | `SetAttributes` changes the mode of a node with an extended list | `GetAcl` shows the old list. Calls are judged by the list. | `SetAcl` again. |

## Security considerations

- The mode bits decide nothing. A node without an extended list is open to every connection that has the right, and the subject only matters for the nodes whose list has a `USER`, `APP`, `MASK` entry. A subject whose user is 0 passes every list.
- A connection without a subject can bind any subject, `admin` included. The process manager is the holder of such connections, and tmpfs relies on it to bind each process to the identity of that process.
- `SetOwner` is refused to every subject but user 0, but a subject that has `WRITE` and a node's list that allows it can still change the mode with `SetAttributes`.
- `Open` does not look at the list of the node it opens, so the check falls to each later call.
