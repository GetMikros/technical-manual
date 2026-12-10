---
title: The union reference
description: The operations of mikros.fs.Union, an index of the Node calls that union views answer, and the limits, constants and names that the union service uses.
---

## Overview

The union service serves one service protocol, `mikros.fs.Union`, with three operations, and `mikros.fs.Node` on the channels that it makes for views. It calls `Node` on the directories that clients give it, and `MemoryRevocation.Revoke` on the controls that a layer hands out; it serves neither `Watcher`, `SocketListener` nor `MemoryRevocation`. The operations return a value of `mikros.fs.Error`, whose values are listed with [The tmpfs reference](../tmpfs/reference.md), and not a `mikros.base.Status`. A message that does not decode closes the channel, as [MIDL](../../midl/index.md) describes.

The ordinal of an operation is the number after `@` in its MIDL file. The row `Access` of a card gives the check that the code makes. The policy file of each protocol names an access for each method too, and where it differs from the code the card says what the code does. How the service works is in [The union service](index.md).

## Operations

### `Union.Create`

```text
Create(layers: vector<Layer, 8>, rights: Rights, view: server_end<Node>) -> () error Error
```

Ordinal 1. A `Layer` is a `directory`, a `client_end<Node>`, and `writable`, a `bool`.

| Field | Value |
|---|---|
| Parameters | `layers` has one to eight layers, the first looked at first. Only the first may have `writable` true. `rights` is the most that any connection to the view can have. `view` is the server end of the connection to the root of the view, which is served with `rights`. |
| Access | The permission `system.unions.create`, which [the service directory](../../servicemgr/directory.md#the-permission-check) checks when the client connects to `Union`. The service makes no check of its own and ignores the identity that `Provider.Connect` carries. Policy file: `permission:system.unions.create`. |
| Blocks | No. |
| Effects | A view is made, and a task serves `view` as a connection to its root. The layer connections are not used yet: nothing checks that they are directories or that they work, and the first call that needs a layer finds out. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID` | `layers` is empty, or a layer after the first has `writable` true. | No view is made. The layer connections and `view` are closed. |

A message with more than eight layers is not valid: the client's encoder fails with `TooLong` before it sends, and a message that carries more is invalid for the server, which closes the channel of that `Union` connection.

### `Union.CreateRevocable`

```text
CreateRevocable(directory: client_end<Node>, rights: Rights, key: u64, view: server_end<Node>) -> () error Error
```

Ordinal 2.

| Field | Value |
|---|---|
| Parameters | `directory` is the connection that the view forwards to. `rights` is what an `Open` or `Clone` on the view may ask for. `key` names the domain that the view joins. `view` is the server end of the connection. |
| Access | The permission `system.unions.create`, as `Create`. Policy file: `permission:system.unions.create`. |
| Blocks | No. |
| Effects | The domain of `key` is found, or made when the key has none or its domain was revoked without failing, and a task serves `view` as a connection of that domain, as [Union revocable views](revocable.md) describes. The directory is not used yet. |

| Error | Returned when | State after |
|---|---|---|
| `IO` | The domain of `key` was revoked and its revocation failed. | No view is made. `directory` and `view` are closed. |

### `Union.Revoke`

```text
Revoke(key: u64) -> () error Error
```

Ordinal 3.

| Field | Value |
|---|---|
| Parameters | `key` is the key of a domain. |
| Access | The permission `system.unions.create`. Policy file: `permission:system.unions.create`. |
| Blocks | Yes, until every revocation control of the domain has answered, one after the other. The `Union` connection is not read meanwhile. |
| Effects | The domain is marked revoked, every connection of it closes at its next step, and each memory object that was shared through it is revoked. Revoking a domain again is `OK` unless its first revocation failed. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_FOUND` | No domain was ever made for `key`. | Nothing changed. |
| `IO` | A control of a memory object did not answer `OK`. | The domain is revoked and closed for good, and the other controls were revoked. |

## The Node operations on other pages

The cards of the `Node` calls of a plain view are on [Union view operations](view-operations.md): `GetAttributes` (1), `SetAttributes` (2), `Clone` (3), `Sync` (4), `QueryFilesystem` (5), `Open` (20), `ReadDirectory` (21), `Unlink` (22), `GetToken` (23), `Rename` (24), `Link` (25), `CreateSymlink` (26), `BindSocket` (31), `ConnectSocket` (32), `SetOwner` (36), `GetAcl` (37), `SetAcl` (38), `Restrict` (39), `Exchange` (40) and `Access` (41), and the table of the calls that a view refuses. The calls of a revocable view are on [Union revocable views](revocable.md).

## Types

### Limits and constants

| Name | Value | Meaning |
|---|---|---|
| Layers | 8 | The bound of `layers` in `Create`. |
| `ENTRIES_MAX` | 64 | Entries in one `ReadDirectory` reply. |
| `NAME_MAX` | 255 bytes | The longest path component of `Open`, and the longest name of a change. A longer path component gives `NAME_TOO_LONG`. |
| `LINKS_MAX` | 40 | Links that one `Open` follows. The next gives `LOOP`. |
| `CHUNK` | 32768 bytes | The bytes that one read or write moves when a file is copied up by reading and writing. |
| `WHITEOUT` | `.wh.` | The prefix of a name that hides a name in the later layers. |
| `OPAQUE` | `.wh..wh..opq` | The name of the marker that makes a directory hide the directories of its name in the later layers. |
| Mode of a whiteout or marker | `0o600` | The mode of the file that the service makes. |
| Mode of a directory made by a copy-up | The mode of the first lower layer's directory, else `0o755` | |
| Rights of its own opens | `READ` for a lookup, `READ` and `EXECUTE` for the directories of a view that has `EXECUTE`, `READ` and `WRITE` in the writable layer | |
| Token rights | `DUPLICATE`, `TRANSFER` and `INSPECT` | The rights of the handle that `GetToken` returns. |
| `OUTSTANDING_MAX` | 64 | Two-way requests of one connection that have no reply, after which the server stops reading the channel. |
| Domains, tokens, connections | none | Nothing counts them. |

The exit code is -1 when the executor cannot be made, the startup transfer fails, the startup handles have no `Provider` channel, or the `Provider` channel closes. The service writes no log line.
