---
title: btrfs nodes
description: How the btrfs driver serves the 35 methods of mikros.fs.Node, with the rights each needs and its rules for names, case, symbolic links, tokens, locks, watches and access lists.
---

## Overview

This page describes how the [btrfs driver](index.md) answers the methods of `mikros.fs.Node` on a node connection. The meaning of each method is that of the cards of the [tmpfs service](../../../services/tmpfs/index.md); this page says what is the btrfs driver's own.

In the table, R and W are the rights of the connection, and `wr` means that the file system is writable. A check of the node's access list for the connection's subject is called ACL: it is the connection's rights narrowed by the list. "Not busy" means that no mapping of the file can execute and the file is not being run; otherwise the call fails with `BUSY`. A method on the wrong kind of node fails with `IS_DIRECTORY` or `NOT_DIRECTORY`.

## Model

### Methods

| Method | Needs | Notes |
|---|---|---|
| `GetAttributes` | nothing | |
| `SetAttributes` | W, ACL, `wr` | Only the mode, masked to `0o7777`, the access time and the modification time; durable in the quick mode. |
| `Clone` | the rights asked within the connection's | No ACL check. |
| `Sync` | nothing | A commit of the whole file system on a file system with `@system`; the node's sync otherwise, after the harvest. |
| `QueryFilesystem` | nothing | |
| `Read`, `ReadNext` | R, ACL, a file | At most 32768 bytes; `ReadNext` uses and advances the connection's cursor. |
| `Write`, `WriteNext`, `Append` | W, ACL, `wr`, a file, not busy | `WriteNext` writes at the cursor, or at the end with `APPEND`; `Append` returns the offset it wrote at, and an empty `Append` returns 0. |
| `Truncate` | W, ACL, `wr`, a file, not busy | |
| `GetMemoryObject` | R or `EXECUTE` | `WRITE` needs the ACL, and `wr` unless `PRIVATE`; `EXECUTE` needs `EXECUTE`. |
| `CloneRange` | W, ACL, `wr`, a file, not busy | The source must be a connection of this server, or `CROSS_DEVICE`; it needs R and the ACL's read. The conditions of sharing the extents are the shim's. |
| `Lock` | R for shared, W for exclusive; a file | No ACL. |
| `Unlock` | a file | |
| `ReadLink` | R, ACL | A target of at most 4096 bytes. |
| `Seek` | a file | `START`, `CURRENT` or `END`; a negative result is `INVALID`. |
| `Open` | see below | |
| `ReadDirectory` | R, ACL, a directory | At most 64 entries; see below. |
| `Unlink` | W, ACL on the directory, `wr` | The `system` entry is refused. Announced as removed. |
| `GetToken` | W, a directory | No ACL, whatever the policy says. |
| `Rename`, `Exchange` | W, ACL on both directories, `wr` | Both are named by tokens. A token from another server is `CROSS_DEVICE`. `Exchange` needs both names to exist. |
| `Link` | W, ACL on both directories | The source must exist; a refusal for a directory is `ACCESS_DENIED`; a name that clashes under case folding is `EXISTS`. |
| `CreateSymlink` | W, ACL, `wr`, a directory | A target of 1 to 4096 bytes with no NUL; the mode is `0o777`. |
| `Watch`, `Unwatch` | R | No ACL. `Unwatch` by owner and cookie; `NOT_FOUND` when none. |
| `BindSocket`, `ConnectSocket` | | `NOT_SUPPORTED`. |
| `GetRevocableMemoryObject` | | `NOT_SUPPORTED`. |
| `SetOwner` | `wr` | A subject whose user is not 0 gets `ACCESS_DENIED`; the mode is kept. |
| `GetAcl`, `Access` | nothing | |
| `SetAcl` | `wr` | See the access lists. |
| `Restrict` | nothing | `BAD_STATE` when the connection already has a subject. |

### `Open`

`Open` needs the requested rights within the connection's, and the connection must be a directory. `WRITE` on a read-only file system fails with `READ_ONLY`.

- `CREATE` needs `wr`, W and the ACL on the parent, and the booted `system` name is refused. `CREATE` with `EXCLUSIVE` on an existing name fails with `EXISTS`, or `ACCESS_DENIED` for `system`.
- `DIRECTORY`, or a trailing `/` on a name that is not a directory, fails with `NOT_DIRECTORY`; opening a socket fails with `INVALID`.
- `TRUNCATE` on a regular file needs `wr`, W and the ACL, and not busy.
- `APPEND` and `CASE_INSENSITIVE` are set on the new connection.
- The result of an `Open` that creates or truncates is durable in the quick mode.

The rights are checked on each call, not at open.

### Names

A path is split into components: an empty path, a leading `/` or an empty component fails with `INVALID`, `..` with `ACCESS_DENIED`, a component of more than 255 bytes with `NAME_TOO_LONG`, and one trailing `/` is stripped. A name that is made, linked or renamed may not be empty, `.`, `..`, or contain `/` or NUL (`INVALID`), and has at most 255 bytes.

A connection opened with `CASE_INSENSITIVE` looks a name up by exact match first, and then by the first entry, in the order of `ReadDirectory`, that `mikros-casefold` finds equal; entries that are not valid UTF-8 are skipped. Making a name that equals an existing one under case folding is refused with `EXISTS`.

### Symbolic links

An open follows at most 40 links. A relative target that stays within the start is followed; an absolute one, or one that escapes, is returned as a redirect. `NO_FOLLOW` returns the link itself.

### `ReadDirectory`

The cookie is the shim's position in the directory; 0 starts. `.` and `..` are skipped. The order is the shim's, not sorted. At the root, the booted `system` entry is listed first and a real entry with that name is hidden. Names are converted to UTF-8 with replacement, so a name that was changed cannot be opened by that name. With attributes, an entry that was removed since the listing is dropped.

### Locks

Byte-range locks follow the semantics of POSIX record locks: a length of 0 means to the end of the file, an overflow is `INVALID`, the owner is the connection, locks conflict only between owners, and an owner's own locks are split and replaced. A lock that must wait runs on a task of its own, and any unlock on the node wakes the waiters; a downgrade by the owner does not.

### Watches

A watch has a mask of the bits `CREATED`, `REMOVED`, `MODIFIED`, `ATTRIBUTES`, `MOVED` and `SELF`. Events go to the watches on the node and on the directories that name it. A watcher that cannot take a message loses events, and gets `OVERFLOW` first. A move's cookie is never 0.

### Access lists

A node's lists are its extended attributes `system.posix_acl_access` and `system.posix_acl_default`, in the format of Linux, which each open node reads once. An access list of three entries is not kept, since its entries are those of the mode. A list that fails to decode is treated as absent; `GetAcl` synthesizes entries from the mode when there is none. `SetAcl` of a default list on a node that is not a directory fails with `NOT_DIRECTORY`, an empty default list removes the attribute, and a subject that is neither the owner nor the root needs `admin.acls.manage`, which the driver asks the broker for with the subject's app number, or `ACCESS_DENIED`. `Restrict` gives a connection a subject: the connection then has the rights that its subject's entry allows.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| `BUSY` | A file is mapped for execution or being run | `Write`, `Truncate` and `Open` with `TRUNCATE` fail. | Wait for the file to stop. |
| `OVERFLOW` | A watcher cannot take its events | Events are lost and the watcher is told. | Read the directory again. |
| `ACCESS_DENIED` | The ACL or the rights refuse the call, or the name is `system` or `..` | The call fails. | None. |
