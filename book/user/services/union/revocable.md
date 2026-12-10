---
title: Union revocable views
description: A revocable view forwards every call to one directory, and a key revokes every connection reached through it. This page covers domains, call order and the calls that differ.
---

## Overview

A revocable view is a connection that the union service makes for a directory that a client gave, and that forwards each call to that directory. Every connection that is reached through it, by `Open`, `Clone` or `Restrict`, belongs to the same domain, which a key names. `Union.Revoke` with the key closes every connection of the domain, and revokes the shared memory objects that were handed out through it. The process manager uses this for the folders that it shows for a permission grant, and revokes the key when the grant is revoked, as [Permissions in the process manager](../../processmgr/permissions.md) describes.

The page depends on [The union service](index.md), which makes the views, and on the server of the directory, which answers the forwarded calls. The service protocol is on [The union reference](reference.md), and the plain views are on [Union view operations](view-operations.md).

## Model

A domain holds a flag that it is revoked, a flag that its revocation failed, the wakers of the connections that wait for it, and the revocation controls of its shared memory objects. The service keeps the domains in one table by key, shared by every `Union` connection of the process. A connection of a revocable view holds its domain, its connection to the backing node, and rights. The rights apply only to `Open` and `Clone`, which need every bit they ask for; the other calls are forwarded to the backing connection, which has its own rights.

A key gets its domain at the first `CreateRevocable` that names it. A key whose domain was revoked, without a failure, gets a new domain at the next `CreateRevocable`, and the table then holds the new one. A key whose revocation failed is closed for good: `CreateRevocable` and `Revoke` give `IO`. Domains are never removed from the table, and the wakers and controls of a domain are kept until the domain is revoked.

## Operations

A revocable connection forwards a call by making the same call on its backing connection and returning the reply, with `IO` when the call itself failed. It does not check the rights of a forwarded call, and the union service reads no access list.

### `Open`

```text
Open(path: string<4096>, flags: OpenFlags, mode: u32, rights: Rights, node: server_end<Node>) -> (type: NodeType, redirect: string<4096>?) error Error
```

Ordinal 20.

| Field | Value |
|---|---|
| Access | The connection must hold every bit of `rights`, else `ACCESS_DENIED`. Policy file: `data-dependent:mikros_acl::permits`. |
| Effects | A new connection to the backing node is made with `Open` on the backing connection, with the same path, flags, mode and rights, and a new connection of the domain serves `node`, forwarding to it. When the reply is a redirect, nothing is served and `node` is closed. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | `rights` has a bit that the connection lacks. Or the domain was revoked while the backing node answered. | Nothing is served. |
| The backing node's error, `IO` | The backing node refuses, or its channel failed. | Nothing is served. |

### `Clone`

```text
Clone(node: server_end<Node>, rights: Rights) -> () error Error
```

Ordinal 3. The same steps with `Clone` on the backing connection: `ACCESS_DENIED` for a bit that the connection lacks or for a domain that was revoked meanwhile, the backing node's error, and `IO`. Policy file: `data-dependent:mikros_acl::permits`.

### `Restrict`

```text
Restrict(user: u32, app: u32, pid: u32, koid: u64, admin: u32, portable_checksum: string<71>, node: server_end<Node>) -> () error Error
```

Ordinal 39. `Restrict` is called on the backing connection with the same subject, and a new connection of the domain with the same rights as this one serves `node`, forwarding to the restricted backing connection. Errors: the backing node's, for example `BAD_STATE` when the backing connection has a subject, `ACCESS_DENIED` for a domain that was revoked meanwhile, and `IO`. Policy file: `public`.

### `GetMemoryObject`

```text
GetMemoryObject(flags: MemoryFlags) -> (memory: handle<MemoryObject>) error Error
```

Ordinal 14.

| Field | Value |
|---|---|
| Access | None of its own. Policy file: `data-dependent:mikros_acl::permits`. |
| Effects | With `PRIVATE` the call is forwarded as it is, and the memory object that the backing node makes is its own copy, which a revocation leaves alone. Without `PRIVATE` the union service asks the backing node for a revocable memory object instead and hands out its handle, and keeps its control in the domain, where `Revoke` revokes it. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_SUPPORTED` | Without `PRIVATE`, the backing node does not hand out revocable memory objects. | Nothing changed. |
| `ACCESS_DENIED` | The domain was revoked while the backing node answered. | The control is used to revoke the memory object at once. |
| The backing node's error, `IO` | The backing node refuses, or its channel failed. | Nothing changed. |

### `GetRevocableMemoryObject`

```text
GetRevocableMemoryObject(flags: MemoryFlags) -> (memory: handle<MemoryObject>, control: client_end<MemoryRevocation>) error Error
```

Ordinal 33. Always `NOT_SUPPORTED`. A client gets a revocable memory object only through `GetMemoryObject`. Policy file: `data-dependent:mikros_acl::permits`.

### The calls that are forwarded

| Calls | Ordinals |
|---|---|
| `GetAttributes`, `SetAttributes`, `Sync`, `QueryFilesystem` | 1, 2, 4, 5 |
| `Read`, `Write`, `Append`, `Truncate`, `ReadNext`, `WriteNext`, `Seek` | 10, 11, 12, 13, 27, 28, 19 |
| `CloneRange`, `Lock`, `Unlock`, `ReadLink` | 15, 16, 17, 18 |
| `ReadDirectory`, `Unlink`, `GetToken`, `Rename`, `Link`, `Exchange`, `CreateSymlink` | 21, 22, 23, 24, 25, 40, 26 |
| `SetOwner`, `GetAcl`, `SetAcl`, `Access` | 36, 37, 38, 41 |
| `Watch`, `Unwatch`, `BindSocket`, `ConnectSocket` | 29, 30, 31, 32 |

The handles and endpoints of a forwarded call, such as a token, a watcher or a socket connection, go on to the backing node as they are.

## Behavior

A connection handles its calls one after the other, in the order they arrive, with two exceptions that are served while another call waits for the backing node: the calls that never wait, `GetAttributes`, `Access`, `QueryFilesystem` and `Clone`, and a `Lock` with `wait`, which may wait as long as another holder keeps its lock. A new call is read as soon as it arrives, whatever the one before is doing, until 64 calls have no reply: at that number the connection stops reading until one is answered.

```mermaid
sequenceDiagram
    participant P as Holder of the key
    participant U as Union service
    participant C as Connections of the domain
    participant B as Backing nodes
    P->>U: Revoke(key)
    alt no domain has the key
        U-->>P: NOT_FOUND
    else
        U->>C: mark revoked, wake every connection
        C->>C: end at their next step, calls in progress are dropped without a reply
        C->>B: the backing connections close
        loop each revocation control, one after the other
            U->>B: MemoryRevocation.Revoke
        end
        alt a control failed
            U-->>P: IO, and the key is closed for good
        else
            U-->>P: OK
        end
    end
```

A connection that sees the domain revoked closes its channel and its backing connection. A request that arrives in a revoked domain closes the connection without an answer, and a view whose domain is revoked before its task starts is closed at once. `Revoke` answers only after every control has answered, one at a time, and the `Union` connection that asked is not read meanwhile.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A call is dropped | The domain is revoked while the call waits for the backing node | The client sees its channel closed and gets no answer. | Make a new view. |
| A revocation fails | A control of a memory object does not answer `OK` | `Revoke` gives `IO`, and the key is closed for good. | Use another key. |
| Memory objects are not shared | The backing node has no revocable memory objects | `GetMemoryObject` without `PRIVATE` gives `NOT_SUPPORTED`. The file servers of the tree return `NOT_SUPPORTED` for the revocable call, so no control is ever kept. | `PRIVATE`. |
| The backing node ends | Its server closes the connection | Forwarded calls give `IO`. | Make a new view. |
| A key is used again | `CreateRevocable` with a key that was revoked | A new domain starts under the key. | None needed. |

## Security considerations

- A key is a number that the caller of `CreateRevocable` chooses, and the table is shared by every connection to the service. Any holder of the permission `system.unions.create` can revoke any key, and can make views in the domain of a key that another holder made, so that a later `Revoke` closes them too.
- A revoked domain gives no new access: `Open`, `Clone` and `Restrict` check the domain after the backing node answered, and refuse with `ACCESS_DENIED`, and a connection that sees the revocation closes.
- The `rights` of the view limit only what `Open` and `Clone` can ask for. A call that is forwarded is limited by the rights of the backing connection and by what its server checks.
- A private memory object is not revoked: it is a copy that the backing node made for the client.

## Considerations

**Calls that never wait are served while another waits.** The code comment says that a connection serves them as they arrive while another call waits for its backing connection, and that a lock that waits does not hold up the calls after it, `Unlock` included, because the holder may keep its lock as long as it likes.

**A private memory object is not revoked.** The comment of the code says that the backing node's own copy is left alone by a revocation.
