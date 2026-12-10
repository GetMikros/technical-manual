---
title: Install service package folder
description: How Open checks a package file for the process manager and serves its files as a read-only folder that programs run from, with their memory objects and the Node calls it answers.
---

## Overview

`Open` takes a package file that the process manager holds, checks it, and serves the files inside the package as a folder on a connection that the process manager gives, without writing anything to a disk. The process manager starts a portable app from such a folder. This page covers how the folder looks, how its files are read and mapped, and the answer of each `Node` call. The card of `Open` is in the [reference](reference.md), and what the process manager does with the folder is in [Namespaces of a process](../../processmgr/namespaces.md#portable-apps-and-builds).

## Model

### What the folder holds

The folder is built from the index of the package, which `Open` has checked. A path of the index is an entry of the folder, and a folder that only the paths below it name is a folder too, so the root and every folder on the way to a file exist. The entries of a folder are the names directly below it, sorted by name. Each has the type that the index gives it, folder, file or link, and a name that has files below it is a folder.

| Entry | Type | Mode | Size |
|---|---|---|---|
| A folder | `DIRECTORY` | `0o555` | 0 |
| A file with the executable flag | `FILE` | `0o555` | The file's size |
| Any other file | `FILE` | `0o444` | The file's size |
| A link | `SYMLINK` | `0o777` | The size of its target |

The owner is 0, the number of links 1, the allocated size is the size, and the times are 0. The inode is the position of the entry in the index plus 2, and 1 for the root and for a folder that the index does not list.

### Connections

The folder given to the process manager has the rights `READ` and `EXECUTE`. A connection has a path in the package and its rights, which are never more than `READ` and `EXECUTE`, and every connection is served by a thread of its own. The connections share the index, the connection to the package file, which is read one call at a time, and the memory object of the package file, asked for once. A connection to a file or a link answers the calls on it, and a connection to a folder answers `Open` and `ReadDirectory`.

## Behavior

### Opening a package

```mermaid
flowchart TD
    A["Open(package, server)"] --> B{"caller is system.processmgr"}
    B -- "no" --> E1["ACCESS_DENIED"]
    B --> C["check the package, as Inspect does"]
    C -- "fails" --> E2["IO or INVALID_ARGS, server is closed"]
    C --> D{"manifest at most 32768 bytes"}
    D -- "no" --> E3["INVALID_ARGS, server is closed"]
    D --> F["serve the root of the package on server"]
    F --> G["reply with the manifest"]
```

The checks are those of [Install service installing and updating](installing.md#what-is-checked-of-a-package). Nothing of the package is installed, recorded or written, and the root file system is not used. The index is checked once. The files are read from the process manager's file at each call, so a change of that file after `Open` is served as it is.

### Reading files

A file that is not compressed is read from its place in the package file, with no check against its `sha256`. A file that is compressed is read whole, decompressed and checked against its `sha256` at each `Read`, and the call returns the part that was asked for. A link's target is read whole and checked.

A memory object of a file is made at `GetMemoryObject`. When the file is not compressed, its data starts on a page of the package file, and when the package file gives a memory object, the result is a clone of the pages of the package file for the file's range, so that the pages are not copied. The package file's own memory object is asked for when first needed, with the execute right and, when the file does not give that, without it, and it is kept. A memory object that is asked for with the execute right is a clone only when the package file's one has it. Otherwise, and for every compressed file, and when the clone fails, the service makes a new memory object, writes the contents into it, decompressed and checked, and sets its size to the file's size.

A clone covers the file's range rounded up to whole pages, at least one page, and its size is not set to the file's size. The handle that the caller gets has the rights to duplicate, transfer, map and inspect, to read when the connection holds `READ`, and to execute when the call asks for it.

## The Node calls

The calls with their own answers:

| Call | Answer |
|---|---|
| `GetAttributes` (1) | The attributes of the table above. |
| `Clone` (3) | A new connection to the same path with the rights asked for, when the connection holds them, else `ACCESS_DENIED`. |
| `Restrict` (39) | A new connection to the same path with the same rights, whatever the subject: every process sees the same files. |
| `Sync` (4) | `OK`. |
| `QueryFilesystem` (5) | The type `package`, block size 4096, no space counted, `read_only` true, no label and no ID. |
| `Access` (41) | The rights of the connection. |
| `Seek` (19) | On a file: the position, from the start, the cursor or the end, which is any value that is not negative, even past the end. Else `INVALID`. An origin that is not one of the three is `INVALID`. |
| `ReadLink` (18) | The target of a link, checked, `IO` when it cannot be read or is not UTF-8, and `INVALID` for anything else. |

`Open`, `ReadDirectory`, `Read`, `ReadNext` and `GetMemoryObject` have their own rules:

### `Open`

```text
Open(path: string<4096>, flags: OpenFlags, mode: u32, rights: Rights, node: server_end<Node>) -> (type: NodeType, redirect: string<4096>?) error Error
```

Ordinal 20. `path` is taken from the connection's folder, with `.` and empty components dropped and `..` going up; a path that goes above the root of the package is `NOT_FOUND`. `CREATE`, `TRUNCATE` and `APPEND` are refused, `DIRECTORY` and `NO_FOLLOW` are read, and `mode` and the other flags are ignored.

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | `flags` has `CREATE`, `TRUNCATE` or `APPEND`, or `rights` is not within `READ` and `EXECUTE` and the connection's rights, and `rights` does not have `WRITE`. | Nothing changed. |
| `READ_ONLY` | The same, and `rights` has `WRITE`. | Nothing changed. |
| `NOT_DIRECTORY` | The connection is on a file or a link, or `flags` has `DIRECTORY` and the path is not a folder. | Nothing changed. |
| `NOT_FOUND` | The path is not in the package. | Nothing changed. |
| `IO` | The target of a link cannot be read or is not UTF-8. | Nothing changed. |

A link that is opened without `NO_FOLLOW` is not followed: the reply has the type `SYMLINK` and the target of the link in `redirect`, and no connection is made. With `NO_FOLLOW`, a connection to the link is made. Any other success makes a connection on `node`.

### `ReadDirectory`

```text
ReadDirectory(cookie: u64, attributes: bool) -> (entries: vector<DirEntry, 64>, next: u64) error Error
```

Ordinal 21. On a file, `NOT_DIRECTORY`, and without `READ`, `ACCESS_DENIED`. The entries are sorted by name, from the position `cookie`, at most 32 (`ENTRIES_MAX`) in a reply, with the inode `position + 2` and no attributes whatever `attributes` says. `next` is `cookie` plus the number of entries, and an empty reply ends the listing.

### `Read` and `ReadNext`

```text
Read(offset: u64, count: u32) -> (data: vector<u8, 32768>) error Error
ReadNext(count: u32) -> (data: vector<u8, 32768>) error Error
```

Ordinals 10 and 27. Only a file can be read: a folder and a link give `IS_DIRECTORY`. The reply has at most `count` bytes, at most 32768 and at most what is left of the file, and nothing when `offset` is at or past the end. `ReadNext` reads at the cursor of the connection and moves it by the bytes returned. A read that the package file cannot serve is `IO`.

### `GetMemoryObject`

```text
GetMemoryObject(flags: MemoryFlags) -> (memory: handle<MemoryObject>) error Error
```

Ordinal 14. The memory object is described under [Reading files](#reading-files).

| Error | Returned when | State after |
|---|---|---|
| `IS_DIRECTORY` | The connection is not on a file. | Nothing changed. |
| `ACCESS_DENIED` | The connection holds neither `READ` nor `EXECUTE`, `flags` has `WRITE`, or `flags` has `EXECUTE` and the connection does not hold it. | Nothing changed. |
| `NO_SPACE` | A new memory object cannot be made. | Nothing changed. |
| `IO` | The contents cannot be read or checked, or the rights of the handle cannot be set. | Nothing changed. |

### The other calls

| Call | Answer |
|---|---|
| `Write` (11), `WriteNext` (28), `Append` (12), `Truncate` (13), `SetOwner` (36), `SetAcl` (38), `SetAttributes` (2), `CloneRange` (15), `Unlink` (22), `GetToken` (23), `Rename` (24), `Link` (25), `CreateSymlink` (26), `BindSocket` (31), `ConnectSocket` (32), `Exchange` (40) | `READ_ONLY` when the connection holds `WRITE`, and else `ACCESS_DENIED`. A connection never holds `WRITE`, so it is always `ACCESS_DENIED`. |
| `GetAcl` (37), `Lock` (16), `Unlock` (17), `Watch` (29), `Unwatch` (30), `GetRevocableMemoryObject` (33) | `NOT_SUPPORTED`. |

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The package is refused | It breaks a rule, or its manifest is over 32768 bytes | `server` is closed and the call returns the error. | Repair the package. |
| The package file fails | Its file server fails, or the file is cut | A read or a memory object that needs the file returns `IO`. | None by the service. |
| The package file changes | Its holder writes to it after the check | The folder serves the new bytes. An uncompressed file is returned as stored, with no check against the index. | None by the service. |

## Performance

A `Read` of a file that is not compressed makes one read from the package file. A `Read` of a compressed file decompresses the whole file, whatever the part it asks for. A memory object of an uncompressed file is a clone of the pages of the package file, with no copy. Every call on the package file waits for the one before it.
