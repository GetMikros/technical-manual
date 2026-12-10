---
title: The tmpfs reference
description: The protocols that tmpfs serves, the operations of Filesystem and TemporaryFilesystem, the Node operations on connection and node attributes, and the limits, constants and log lines of the service.
---

## Overview

tmpfs serves three protocols of the library `mikros.fs`: `Filesystem` and `TemporaryFilesystem` as service protocols, and `Node` on every connection that `GetRoot`, `Open`, `Clone` and `Restrict` make. It calls `Watcher.OnEvents` and `SocketListener.Accept` on the endpoints that clients give it, and it neither serves nor calls `MemoryRevocation`. How the service works is in [tmpfs](index.md).

The ordinal of an operation is the number after `@` in its MIDL file. The operations return a value of `mikros.fs.Error`, listed under [Types](#types), and not a `mikros.base.Status`. The row `Access` of a card gives the check that the code makes. The policy file of each protocol names an access for each method too, and where it differs from the code the card says what the code does. A request on a node that is no longer in the tree would give `NOT_FOUND`; a connection keeps its node in the tree, so no card lists it. A message that does not decode closes the connection, as [MIDL](../../midl/index.md) describes.

The cards of the `Node` operations are on [File operations](file-operations.md), [Directory operations](directory-operations.md), [Access control](access.md) and [Watchers](watchers.md); the cards below are the service protocols and the operations on a node's attributes and on the connection itself.

## Operations

### `Filesystem.GetRoot`

```text
GetRoot(node: server_end<Node>, rights: Rights) -> () error Error
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `node` is the server end of the new connection. `rights` is the rights of the connection, any bits: the service does not narrow them. |
| Access | The permission `system.filesystems.mount`, which [the service directory](../../servicemgr/directory.md#the-permission-check) checks when the client connects to `Filesystem`. tmpfs makes no check of its own and ignores the identity that `Provider.Connect` carries. Policy file: `permission:system.filesystems.mount`. |
| Blocks | No. |
| Effects | A task serves `node` as a connection to the root directory, with no subject, no `APPEND` and case-sensitive names. Several connections to the root can exist. |

The reply is always `OK`.

### `Filesystem.QueryFilesystem`

```text
QueryFilesystem() -> (info: FilesystemInfo) error Error
```

Ordinal 2.

| Field | Value |
|---|---|
| Access | As `GetRoot`. Policy file: `permission:system.filesystems.mount`. |
| Effects | None. `info` has the type `tmpfs`, the block size 4096, the total and free bytes 0, `read_only` false, and an empty label and id. |

The reply is always `OK`.

### `TemporaryFilesystem.SetBudget`

```text
SetBudget(path: string<1024>, budget: handle<Budget>) -> () error Error
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `path` is relative to the root: at most 1024 bytes, a message with more does not decode. A final `/` is dropped, and `.` as a component or as the whole path names the directory from which it starts, so `.` is the root. A link whose relative target stays inside the tree is followed, also as the last component. `budget` is a handle of the type `Budget`, which the message checks: another type, or a handle that cannot be inspected, does not decode and closes the connection. |
| Access | The permission `system.filesystems.mount`, checked by the service directory when the client connects to `TemporaryFilesystem`. Policy file: `permission:system.filesystems.mount`. The handle needs the right `WRITE`, the right that `mem_create_charged` needs. |
| Blocks | No. |
| Effects | The budget is kept for the directory. A budget that the directory had is closed. Memory objects that files below it get from then on are charged to it, as [Memory and budgets](memory.md#budgets) describes. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The handle lacks `WRITE`, which is checked first. Or the path has a `..` component. | Nothing changed. The handle is closed. |
| `INVALID` | The path is empty, starts with `/`, or has an empty component. | Nothing changed. |
| `NAME_TOO_LONG` | A component is longer than 255 bytes. | Nothing changed. |
| `LOOP` | The resolution follows more than 40 links. | Nothing changed. |
| `NOT_FOUND` | A component does not exist, or a link leads out of the tree. | Nothing changed. |
| `NOT_DIRECTORY` | A component that is followed by another is not a directory, or the path ends at a file, a socket or a link whose target is one. | Nothing changed. |

### `Node.GetAttributes`

```text
GetAttributes() -> (attributes: Attributes) error Error
```

Ordinal 1.

| Field | Value |
|---|---|
| Access | None: the connection needs no right. Policy file: `public`. |
| Effects | None. `type` is the kind of the node. `mode` and `owner` are as stored. `size` is the file's size, the length in bytes of a link's target, and 0 for a directory and a socket. `allocated` is the bytes of the file's memory object, its size rounded up to 4096 and at least 4096, or 0 while the file has none. `links` is 2 plus the subdirectories for a directory, and the names of the node otherwise. `inode` is the node's number, 1 for the root. The four times are as the node holds them. |

The reply is always `OK`.

### `Node.SetAttributes`

```text
SetAttributes(mask: AttributeMask, mode: u32, accessed: UtcTime, modified: UtcTime) -> () error Error
```

Ordinal 2.

| Field | Value |
|---|---|
| Parameters | With `MODE` in `mask`, the node's mode becomes `mode` with only the bits `0o7777`. With `ACCESSED` and `MODIFIED` the times become `accessed` and `modified`, as given. Other bits of `mask` are ignored. |
| Access | `WRITE` on the connection, and the node's access list for the subject, as [Access control](access.md#the-access-list-check) describes. Policy file: `data-dependent:mikros_acl::permits`. |
| Effects | The `changed` time becomes now, also when `mask` is empty. A watch gets an `ATTRIBUTES` event. An extended access list is not rewritten: a new mode does not change it. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The connection lacks `WRITE`, or the access list refuses the subject. | Nothing changed. |

### `Node.Clone`

```text
Clone(node: server_end<Node>, rights: Rights) -> () error Error
```

Ordinal 3.

| Field | Value |
|---|---|
| Parameters | `rights` is the rights of the new connection. |
| Access | The connection must hold every bit of `rights`. The node's access list is not consulted. Policy file: `data-dependent:mikros_acl::permits`. |
| Effects | A task serves `node` as a connection to the same node with `rights`, the same subject, the same `APPEND` setting and the same case setting. Its offset is 0, its lock owner is new and it has no watches. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | `rights` has a bit that the connection lacks. | Nothing changed. |

### `Node.Sync`

```text
Sync() -> () error Error
```

Ordinal 4. No access check; policy file: `public`. The reply is always `OK`.

### `Node.QueryFilesystem`

```text
QueryFilesystem() -> (info: FilesystemInfo) error Error
```

Ordinal 5. No access check; policy file: `public`. The reply is the `info` of `Filesystem.QueryFilesystem` and is always `OK`.

## The Node operations on other pages

| Operation | Ordinal | Page |
|---|---|---|
| `Read`, `Write`, `Append`, `Truncate`, `ReadNext`, `WriteNext`, `Seek` | 10, 11, 12, 13, 27, 28, 19 | [File operations](file-operations.md) |
| `GetMemoryObject`, `GetRevocableMemoryObject`, `CloneRange`, `Lock`, `Unlock` | 14, 33, 15, 16, 17 | [File operations](file-operations.md) |
| `Open`, `ReadDirectory`, `Unlink`, `GetToken`, `Rename`, `Link`, `Exchange` | 20, 21, 22, 23, 24, 25, 40 | [Directory operations](directory-operations.md) |
| `CreateSymlink`, `ReadLink`, `BindSocket`, `ConnectSocket` | 26, 18, 31, 32 | [Directory operations](directory-operations.md) |
| `SetOwner`, `GetAcl`, `SetAcl`, `Access`, `Restrict` | 36, 37, 38, 41, 39 | [Access control](access.md) |
| `Watch`, `Unwatch`, and the events `Watcher.OnEvents` | 29, 30 | [Watchers](watchers.md) |

## Types

### Errors

`mikros.fs.Error` is an `i32` enumeration.

| Value | Name | Value | Name | Value | Name |
|---|---|---|---|---|---|
| 1 | `NOT_FOUND` | 8 | `ACCESS_DENIED` | 15 | `BUSY` |
| 2 | `EXISTS` | 9 | `INVALID` | 16 | `TOO_BIG` |
| 3 | `NOT_DIRECTORY` | 10 | `NAME_TOO_LONG` | 17 | `WOULD_BLOCK` |
| 4 | `IS_DIRECTORY` | 11 | `CROSS_DEVICE` | 18 | `REFUSED` |
| 5 | `NOT_EMPTY` | 12 | `LOOP` | 19 | `BAD_STATE` |
| 6 | `NO_SPACE` | 13 | `IO` | | |
| 7 | `READ_ONLY` | 14 | `NOT_SUPPORTED` | | |

tmpfs never returns `READ_ONLY`.

### Bit sets and enumerations

| Type | Values |
|---|---|
| `Rights` (`u32`) | `READ` 0x1, `WRITE` 0x2, `EXECUTE` 0x4. |
| `OpenFlags` (`u32`) | `CREATE` 0x1, `EXCLUSIVE` 0x2, `TRUNCATE` 0x4, `DIRECTORY` 0x8, `APPEND` 0x10, `NO_FOLLOW` 0x20, `CASE_INSENSITIVE` 0x40. |
| `AttributeMask` (`u32`) | `MODE` 0x1, `ACCESSED` 0x2, `MODIFIED` 0x4. |
| `MemoryFlags` (`u32`) | `WRITE` 0x1, `EXECUTE` 0x2, `PRIVATE` 0x4. |
| `NodeType` (`u32`) | `FILE` 1, `DIRECTORY` 2, `SYMLINK` 3, `SOCKET` 4. |
| `LockKind`, `SeekOrigin` (`u32`) | `SHARED` 1, `EXCLUSIVE` 2. `START` 0, `CURRENT` 1, `END` 2. |
| `SocketType` (`u32`) | `STREAM` 1, `DATAGRAM` 2, `SEQPACKET` 3. |
| `WatchMask` (`u32`) | `CREATED` 0x1, `REMOVED` 0x2, `MODIFIED` 0x4, `ATTRIBUTES` 0x8, `MOVED` 0x10, `SELF` 0x20. |
| `WatchKind` (`u32`) | `CREATED` 1, `REMOVED` 2, `MODIFIED` 3, `ATTRIBUTES` 4, `MOVED_FROM` 5, `MOVED_TO` 6, `SELF_REMOVED` 7, `SELF_MOVED` 8, `OVERFLOW` 9. |
| `AclTag` (`u32`) | `OWNER` 1, `USER` 2, `GROUP` 3, `APP` 4, `MASK` 5, `OTHER` 6. |

`Attributes` has `type`, `mode` (`u32`), `owner` (`u32`), `size`, `allocated`, `links` and `inode` (`u64`), and `created`, `modified`, `accessed` and `changed` (`i64`, nanoseconds since 1970 in UTC, 0 while unknown). `DirEntry` has `name` (`string<255>`), `type`, `inode` and `attributes`, which is absent unless the call asks for it. `FilesystemInfo` has `type` (`string<32>`), `block_size` (`u32`), `total_bytes`, `free_bytes` (`u64`), `read_only` (`bool`), `label` and `id` (`string<64>`). `AclEntry` has `tag`, `id` and `rights`.

### Limits and constants

| Name | Value | Meaning |
|---|---|---|
| `NAME_MAX` | 255 bytes | The longest name of an entry, and the longest path component. A longer one gives `NAME_TOO_LONG` where tmpfs checks it, and a name argument with more bytes does not decode. A name that is empty, `.` or `..`, or holds `/` or NUL, gives `INVALID`. |
| `LINKS_MAX` | 40 | Links that one resolution follows. The next gives `LOOP`. |
| Path | 4096 bytes | The bound of the `Open` path and of a link's target in `CreateSymlink` and `ReadLink`. |
| `READ_MAX` | 32768 bytes | The most that one read or write moves: the bound of the vector in each message. |
| `ENTRIES_MAX` | 64 | Entries in one `ReadDirectory` reply. |
| Events | 64 | The bound of the events in one `OnEvents` message. tmpfs sends one or two. |
| Access list | 64 entries | The bound of `SetAcl` and `GetAcl`. |
| `MODE_BITS` | `0o7777` | The bits of a mode that tmpfs keeps. |
| Page | 4096 bytes | The unit of a file's memory object. |
| Largest end of a file | `i64::MAX` | A write whose end, or a truncation to a size, is above it gives `TOO_BIG`. |
| `OUTSTANDING_MAX` | 64 | Two-way requests of one connection that have no reply, after which the server stops reading the channel. A connection that has 64 waiting `Lock` calls is not read again until one of them is answered. |
| Nodes, names, connections, watches, locks, tokens | none | Nothing counts them. |

The rights of a memory object that `GetMemoryObject` hands out are `DUPLICATE`, `TRANSFER`, `MAP` and `INSPECT`, with `READ`, `WRITE` and `EXECUTE` added as [File operations](file-operations.md#getmemoryobject) says. A token has `DUPLICATE`, `TRANSFER` and `INSPECT`.

### Log lines

The lines go to the kernel log, with the level and the text.

| Level | Text | When |
|---|---|---|
| Warning | `tmpfs: the time service cannot be reached; times stay 0` | The connection to `mikros.time.Clock` fails. |
| Error | `tmpfs: waiting for an object failed: {status}` | Registering the wait for `UNREFERENCED` on a paged object fails. |
| Error | `tmpfs: dropping pages failed: {status}` | Discarding the pages of a paged object that gets smaller fails. |
| Error | `tmpfs: resizing a paged object failed: {status}` | Setting the size of a paged object fails. |
| Error | `tmpfs: lending pages failed: {status}` | Lending the file's pages for a page request fails. |

The exit code is -1 when the executor cannot be made, the startup transfer fails, the startup handles have no `Provider` channel, or the `Provider` channel closes.
