---
title: btrfs driver reference
description: The cards of the mikros.fs.btrfs.Subvolumes protocol, the mapping of the shim's errors to mikros.fs.Error, and the limits and constants of the btrfs driver.
---

## Overview

This page lists the five operations of `mikros.fs.btrfs.Subvolumes`, how the errors of the shim become `mikros.fs.Error`, and the limits of the driver. [The concept page](index.md) explains how the driver works, and [the nodes page](nodes.md) the `Node` methods.

The protocol is served on connections that the service directory makes to the protocol `device.subvolumes` of the class `subvolumes`, which only callers with `system.subvolumes.manage` reach; every method names that permission in its policy, and the driver does not check it itself. Its errors are the values of `mikros.fs.Error`.

## Operations

Paths are at most 1024 bytes, relative to the top-level subvolume, with no leading `/` and no empty, `.` or `..` component; each component has at most 255 bytes. The booted `system` entry cannot be named. A path that breaks a rule fails with `INVALID` or `NAME_TOO_LONG`. A call that changes the file system fails with `READ_ONLY` on a read-only file system, and is durable when it returns in the quick mode.

### `Create`

| Part | Value |
|---|---|
| Ordinal | 1 |
| Request | `path` string<1024> |
| Reply | none |

Makes a subvolume at `path`. Errors: those of the shim, such as `EXISTS` and `NOT_FOUND` for a missing parent. The creation is announced to the watchers of the directory as `CREATED`.

### `Snapshot`

| Part | Value |
|---|---|
| Ordinal | 2 |
| Request | `source` string<1024>, `path` string<1024>, `read_only` bool |
| Reply | none |

Makes a snapshot of the subvolume at `source` at `path`, read-only when `read_only` is true. Errors: `NOT_FOUND` for a source that does not exist, `EXISTS`, and the shim's.

### `Delete`

| Part | Value |
|---|---|
| Ordinal | 3 |
| Request | `path` string<1024> |
| Reply | none |

Deletes the subvolume at `path`. The driver forgets the subvolume's device afterwards, so that its nodes are not found again. There is no check against deleting the subvolume of the version that is booted or `@system/current`.

### `SetReadOnly`

| Part | Value |
|---|---|
| Ordinal | 4 |
| Request | `path` string<1024>, `read_only` bool |
| Reply | none |

| Error | Condition |
|---|---|
| `BUSY` | Making a subvolume writable while a file of it is pinned by a copy of a memory object. |
| `INVALID` | The path is not that of a subvolume's root. |

### `List`

| Part | Value |
|---|---|
| Ordinal | 5 |
| Request | `cursor` u64 |
| Reply | `subvolumes`: up to 32 of `path` string<1024>, `id` u64, `read_only` bool; `next` u64 |

Lists the subvolumes whose ID is above `cursor`, in the order of their IDs, up to 32. `next` is the ID of the last one given, or the cursor when none; the end of the list is an empty page. A removed subvolume is left out. The path is converted to UTF-8 with replacement. The list does not leave out `@system` or its versions; the `system` alias is not a subvolume and is not listed. `List` needs no writable file system.

## Types

### How the driver answers `mikros.driver.Driver`

| Method | Answer |
|---|---|
| `Start` | The start of the concept page, once. A second `Start` gets `BAD_STATE`. |
| `Stop` | The file system is written out, then `OK`, then the process exits with code 0. |
| `Reconnect` | The partition's new channel as the concept page says; `BAD_STATE` before `Start`. |
| `ResetChild`, `ConnectChild`, `PrepareShutdown` | `NOT_SUPPORTED`. |

### Errors of the shim

The shim's errors are Linux error numbers, which the driver maps:

| Error number | `mikros.fs.Error` |
|---|---|
| 2 | `NOT_FOUND` |
| 17 | `EXISTS` |
| 20 | `NOT_DIRECTORY` |
| 21 | `IS_DIRECTORY` |
| 39 | `NOT_EMPTY` |
| 28, 122 | `NO_SPACE` |
| 30 | `READ_ONLY` |
| 1, 13 | `ACCESS_DENIED` |
| 22 | `INVALID` |
| 36 | `NAME_TOO_LONG` |
| 18 | `CROSS_DEVICE` |
| 40 | `LOOP` |
| 95, 25, 38 | `NOT_SUPPORTED` |
| 16, 26 | `BUSY` |
| 27 | `TOO_BIG` |
| 11 | `WOULD_BLOCK` |
| any other | `IO` |

A failure to read or write the disk is reported to the shim as an I/O error. A request for a thread of the pool that is refused makes the call run on the executor's thread.

### Limits and constants

| Name | Value | Meaning |
|---|---|---|
| `HARVEST_PERIOD` | 5 s | How often mapped writes are marked dirty. |
| `RECONNECT_LIMIT` | 10 s | How long requests wait for a new channel. |
| `SLOTS`, `SLOT_MAX` | 16, 1 MiB | The disk's slots. |
| Block size | at most 4096 bytes, a power of two | |
| Memory of the shim | a quarter of the machine's, at least 64 MiB | |
| `READ_MAX` | 32768 bytes | One read or write. |
| `ENTRIES_MAX` | 64 | One page of `ReadDirectory`. |
| `LINKS_MAX` | 40 | Symbolic links followed by an open. |
| `NAME_MAX`, `TARGET_MAX` | 255, 4096 bytes | A name, and a link target. |
| `MODE_BITS` | `0o7777` | What `SetAttributes` keeps of the mode. |
| `VALUE_MAX` | 1024 bytes | The most of an access list's attribute. |
| `LIST_MAX` | 32 | One page of `List`. |
| `PATH_MAX` | 1024 bytes | A subvolume path. |
| Superblock | `0x10000`, 4096 bytes; magic at `0x40`, label at `0x12B` | Read for the label, at most 64 of 256 bytes. |
| Subvolume root | inode 256 | What a version directory must be. |
| `WINDOW` | 16 pages | The window of a file's paged memory object. |
| `STACK_SIZE` | 1 MiB | A thread of the host layer's pool. |
| Watch events | 64 | One message of events. |
