---
title: Union view operations
description: The Node calls that a connection to a directory of a union view answers, each with its rights, its steps across the layers and its errors, and the calls that a view refuses.
---

## Overview

A connection to a directory of a view serves the protocol `mikros.fs.Node`. It answers the calls on directories and refuses the calls on contents, because a file is opened in its own layer and never served by the union service. This page has a card for each call. How the layers, the whiteouts and the copy-up work is in [The union service](index.md), and the connections of a revocable view, which forward their calls, are on [Union revocable views](revocable.md). [The union reference](reference.md) has the limits and the error values, which are those of `mikros.fs.Error`, listed with [The tmpfs reference](../tmpfs/reference.md).

## Operations

A connection holds its directory and its rights, which are the rights it was opened with, narrowed by the view's. It answers one call at a time. A call that changes the view first needs `WRITE` on the connection, which gives `ACCESS_DENIED` without it, and then a writable first layer, which gives `READ_ONLY` without one; the cards call this the change check. Where a card says the layer's error, the error of the layer's server is returned as it came, and `IO` stands for a call that failed because a layer's channel closed. A change never checks an access list: the layers do.

### `GetAttributes`

```text
GetAttributes() -> (attributes: Attributes) error Error
```

Ordinal 1. No rights are checked; policy file: `public`. The reply is the first layer's attributes of this directory. Errors: the layer's, and `IO`.

### `Clone`

```text
Clone(node: server_end<Node>, rights: Rights) -> () error Error
```

Ordinal 3. The connection must hold every bit of `rights`, else `ACCESS_DENIED`. A task serves `node` as a connection to the same directory with `rights`. Policy file: `data-dependent:mikros_acl::permits`.

### `Sync`

```text
Sync() -> () error Error
```

Ordinal 4. Always `OK`; policy file: `public`.

### `QueryFilesystem`

```text
QueryFilesystem() -> (info: FilesystemInfo) error Error
```

Ordinal 5. No rights are checked; policy file: `public`. The reply is the first layer's `FilesystemInfo` with `read_only` set to true when the first layer is not writable. Errors: the layer's, and `IO`.

### `ReadDirectory`

```text
ReadDirectory(cookie: u64, attributes: bool) -> (entries: vector<DirEntry, 64>, next: u64) error Error
```

Ordinal 21.

| Field | Value |
|---|---|
| Parameters | `cookie` is an index into the merged list, 0 at first and then the `next` of the last reply. A cookie past the end gives an empty reply. |
| Access | `READ` on the connection. Policy file: `data-dependent:mikros_acl::permits`. |
| Effects | None. The list is built again from the layers for each call, as [The union service](index.md#listing) says, so entries that come or go between calls shift the later positions. At most 64 entries are returned, and `next` is the index after the last. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The connection lacks `READ`. | Nothing changed. |
| The layer's error, `IO` | A layer cannot list its directory. | Nothing changed. |

### `Open`

```text
Open(path: string<4096>, flags: OpenFlags, mode: u32, rights: Rights, node: server_end<Node>) -> (type: NodeType, redirect: string<4096>?) error Error
```

Ordinal 20.

| Field | Value |
|---|---|
| Parameters | `path` is resolved over the view as [Opening](index.md#opening) says: no empty component, no `..`, at most 255 bytes a component, one final `/` dropped and meaning a directory. Links are followed as far as their relative targets stay at or below this directory, at most 40, and any other link ends the walk in a redirect. `CASE_INSENSITIVE` does not change the view's own lookups. |
| Access | The connection must hold every bit of `rights`. A call that changes needs a writable first layer: `WRITE` in `rights`, or `CREATE`, `TRUNCATE` or `APPEND` in `flags`. Policy file: `data-dependent:mikros_acl::permits`. |
| Effects | A directory is served as a connection of the view with `rights`. Another kind of node is opened in the layer that holds it, or in the writable layer after a copy-up when the call changes, and `node` goes to that layer's server with `flags`, `mode` and `rights`, so the reply's `type` is the node's kind. A missing name with `CREATE` is made in the writable layer: a directory, which gets `mode`, with `DIRECTORY`, and a file otherwise, by the writable layer's own `Open` with the same flags. A redirect gives `type` `SYMLINK` and the path, and closes `node`. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | `rights` has a bit that the connection lacks. | Nothing changed. |
| `READ_ONLY` | The call changes and the first layer is not writable. | Nothing changed. |
| `INVALID`, `ACCESS_DENIED`, `NAME_TOO_LONG` | The path is empty, starts with `/`, or has an empty component; has a `..`; or has a component over 255 bytes. | Nothing changed. |
| `NOT_FOUND` | A component is missing before the last, or the last is missing and `CREATE` is not set. | Nothing changed. |
| `NOT_DIRECTORY` | A component that another follows is not a directory, or the node is not a directory and `DIRECTORY` is set or the path ends in `/`. | Nothing changed. |
| `LOOP` | More than 40 links are followed. | Nothing changed. |
| `EXISTS` | The node exists and `CREATE` and `EXCLUSIVE` are set. | Nothing changed. |
| `IS_DIRECTORY` | The node is a directory and `TRUNCATE` is set. | Nothing changed. |
| `INVALID` | `CREATE` makes a name that starts with `.wh.` or holds NUL. | Nothing changed. |
| The layer's error, `IO`, `NOT_SUPPORTED` | A layer refuses its part, or a socket of a lower layer would be copied up. | A directory chain, a whiteout removed or a partial copy-up may remain. |

### `SetAttributes`

```text
SetAttributes(mask: AttributeMask, mode: u32, accessed: UtcTime, modified: UtcTime) -> () error Error
```

Ordinal 2. The change check, then this directory is made in the writable layer if it is not there, and the call is made on it. Errors: `ACCESS_DENIED`, `READ_ONLY`, the layer's error and `IO`. Policy file: `data-dependent:mikros_acl::permits`.

### `SetOwner`

```text
SetOwner(owner: u32) -> () error Error
```

Ordinal 36. As `SetAttributes`, with the call `SetOwner` on the directory in the writable layer.

### `SetAcl`

```text
SetAcl(default: bool, entries: vector<AclEntry, 64>) -> () error Error
```

Ordinal 38. As `SetAttributes`, with `SetAcl` on the directory in the writable layer. The layer decides whether the list is valid and whether the subject may set it. Policy file: `data-dependent:mikros_acl::midl::may_manage`.

### `GetAcl`

```text
GetAcl(default: bool) -> (entries: vector<AclEntry, 64>) error Error
```

Ordinal 37. No rights are checked; policy file: `public`. The reply is the first layer's list for this directory. Errors: the layer's, and `IO`.

### `Access`

```text
Access() -> (rights: Rights) error Error
```

Ordinal 41. No rights are checked; policy file: `public`. The reply is the rights that the first layer's connection to this directory allows, kept to those of this connection. Errors: the layer's, and `IO`.

### `Unlink`

```text
Unlink(name: string<255>, directory: bool) -> () error Error
```

Ordinal 22.

| Field | Value |
|---|---|
| Access | The change check. Policy file: `data-dependent:mikros_acl::permits`. |
| Effects | The directory is first made in the writable layer if it is not there. An entry of the writable layer is removed, and a whiteout of the name is made there when a lower layer still shows it. An entry that only a lower layer holds gets the whiteout alone. A directory is emptied of its whiteouts and marker in the writable layer, and then removed. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED`, `READ_ONLY` | The change check fails. | Nothing changed. |
| `NOT_FOUND` | No layer shows the name, which includes any name that starts with `.wh.`. | The directory may have been made in the writable layer. |
| `IS_DIRECTORY`, `NOT_DIRECTORY` | `directory` is false and the entry is a directory, or it is true and the entry is not. | As above. |
| `NOT_EMPTY` | The directory shows entries in the view. | As above. |
| The layer's error, `IO` | A layer refuses. | A partial removal may remain. |

### `GetToken`

```text
GetToken() -> (token: Token) error Error
```

Ordinal 23. `WRITE` on the connection, else `ACCESS_DENIED`; the writable layer is not needed. The reply is a new event handle with `DUPLICATE`, `TRANSFER` and `INSPECT`, which the view records as the name of this directory for good. `IO` when the kernel cannot make it. Policy file: `public`.

### `Rename`

```text
Rename(name: string<255>, target: Token, new_name: string<255>) -> () error Error
```

Ordinal 24.

| Field | Value |
|---|---|
| Parameters | `target` is a token of a directory of this view, from the same view and not from a view made by `Restrict`. |
| Access | The change check. Policy file: `data-dependent:mikros_acl::permits`. |
| Effects | A directory `name` must be held by the writable layer alone. A file or link of a lower layer is copied up first. The entry is then renamed in the writable layer to `new_name` in the target directory, which is made there if needed and loses a whiteout of `new_name`. A whiteout of `name` is made when a lower layer still shows it. An entry of the writable layer with the name `new_name` is replaced by the layer's own rename. An entry of a lower layer with that name is hidden without an error. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED`, `READ_ONLY` | The change check fails. | Nothing changed. |
| `CROSS_DEVICE` | `target` is not a token of this view, or `name` is a directory that a lower layer holds too. | Nothing changed. |
| `INVALID` | `new_name` is empty, `.`, `..`, starts with `.wh.`, or holds `/` or NUL. | Nothing changed. |
| `NOT_FOUND` | No layer shows `name`. | Nothing changed. |
| The layer's error, `IO`, `NOT_SUPPORTED` | The writable layer refuses, or a socket of a lower layer would be copied up. | A copy-up, a made directory or a removed whiteout of `new_name` may remain. |

### `Link`

```text
Link(name: string<255>, target: Token, new_name: string<255>) -> () error Error
```

Ordinal 25.

| Field | Value |
|---|---|
| Access | The change check. Policy file: `data-dependent:mikros_acl::permits`. |
| Effects | The file or link `name` is copied up if a lower layer holds it, and then linked in the writable layer as `new_name` in the target directory, after a whiteout of `new_name` is removed there. A name that a lower layer holds and the writable layer does not is not found to exist: the link hides it. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED`, `READ_ONLY`, `CROSS_DEVICE`, `INVALID`, `NOT_FOUND` | As `Rename`. | Nothing changed. |
| `IS_DIRECTORY` | `name` is a directory. | Nothing changed. |
| The layer's error, `IO`, `NOT_SUPPORTED` | The writable layer refuses, for example with `EXISTS` for a name that it holds, or a socket would be copied up. | As `Rename`. |

### `CreateSymlink`

```text
CreateSymlink(name: string<255>, target: string<4096>) -> () error Error
```

Ordinal 26. The change check, then `name` must be valid and show nowhere in the view, then the directory is made in the writable layer, a whiteout of `name` is removed there, and the layer's `CreateSymlink` is called. Errors: `ACCESS_DENIED`, `READ_ONLY`, `INVALID` for a name that is empty, `.`, `..`, starts with `.wh.` or holds `/` or NUL, `EXISTS` when any layer shows the name, and the layer's errors, `IO`. Policy file: `data-dependent:mikros_acl::permits`.

### `BindSocket`

```text
BindSocket(name: string<255>, mode: u32, listener: client_end<SocketListener>) -> () error Error
```

Ordinal 31. As `CreateSymlink`, with the layer's `BindSocket`. The listener is closed on an error. Policy file: `data-dependent:mikros_acl::permits`.

### `ConnectSocket`

```text
ConnectSocket(name: string<255>, type: SocketType, connection: handle<Channel>) -> () error Error
```

Ordinal 32. The change check, with `WRITE` needed, and then the name is looked up in the view. A socket in the first layer gets the call, made on the directory in the writable layer, and the layer's answer is returned. Errors: `ACCESS_DENIED`, `READ_ONLY`, `NOT_FOUND` for a missing name, `NOT_SUPPORTED` for a socket of a lower layer, `INVALID` for another kind, and the layer's errors, `IO`. `connection` is closed on every error. Policy file: `data-dependent:mikros_acl::permits`.

### `Restrict`

```text
Restrict(user: u32, app: u32, pid: u32, koid: u64, admin: u32, portable_checksum: string<71>, node: server_end<Node>) -> () error Error
```

Ordinal 39.

| Field | Value |
|---|---|
| Access | None, only that the view is not bound. Policy file: `public`. |
| Effects | Every layer's root is restricted to the subject with `Restrict` on the connection that the layer was given. A new view with those roots, the same layers' writability and rights, and a flag that it is bound is made, and its directory of the same path is served on `node` with this connection's rights. The new view has its own tokens. |

| Error | Returned when | State after |
|---|---|---|
| `BAD_STATE` | The view is bound already, or a layer's connection has a subject already. | Layers that were restricted before the failure are dropped. |
| `NOT_FOUND` | The path of this directory is not in the new view. | As above. |
| The layer's error, `IO` | A layer refuses `Restrict`. | As above. |

### `Exchange`

```text
Exchange(name: string<255>, target: Token, other_name: string<255>) -> () error Error
```

Ordinal 40. After the change check, always `NOT_SUPPORTED`. Errors: `ACCESS_DENIED`, `READ_ONLY`, `NOT_SUPPORTED`. Policy file: `data-dependent:mikros_acl::permits`.

### The calls that a view refuses

A directory of a view has no content and no watches. The calls below check no rights and change nothing.

| Call | Ordinal | Reply |
|---|---|---|
| `Read`, `ReadNext` | 10, 27 | `IS_DIRECTORY` |
| `Write`, `Append`, `WriteNext`, `Truncate` | 11, 12, 28, 13 | `IS_DIRECTORY` |
| `GetMemoryObject`, `GetRevocableMemoryObject`, `CloneRange` | 14, 33, 15 | `IS_DIRECTORY` |
| `Lock`, `Unlock` | 16, 17 | `IS_DIRECTORY` |
| `Seek`, `ReadLink` | 19, 18 | `INVALID` |
| `Watch`, `Unwatch` | 29, 30 | `NOT_SUPPORTED` |
