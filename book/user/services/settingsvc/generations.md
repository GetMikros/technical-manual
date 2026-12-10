---
title: Settings service generations
description: How the settings service keeps its store in numbered generation files and a version file, the byte layout of both, how a start recovers, and how a write is made durable.
---

## Overview

The settings service keeps everything it must remember, the values of every layer and the schemas that were registered, in the folder `/system/state/settingsvc`. The whole store is written as one file for each change, a generation, and a change is answered only after its file is durable. The version of the catalog is in a second file beside them. The code is the modules `disk` (the folder), `codec` (the bytes of a generation) and `crc` (the checksum) of the `settingsvc` package. [Settings service](index.md) describes the service, [Settings service schemas](schemas.md) the schemas that the generations hold, and [Settings service catalog](catalog.md) the version.

## Model

### The files

| Name | Holds | Created | Deleted |
|---|---|---|---|
| `data.N` | Generation number `N`, in decimal: the whole store. | Written as `data.N.tmp` and renamed. | At each durable write, all but the two highest numbers. |
| `data.N.tmp` | A generation that is being written. | At the start of a write. | After a failed write, and at each start. |
| `data.N.bad` | A generation that failed verification at a start. | At a start, by renaming `data.N`. | At a start, all but the four highest numbers. |
| `catalog.version` | The version of the catalog, 12 bytes. | Written as `catalog.version.tmp` and renamed. | Never. |
| `catalog.version.tmp` | A version that is being written. | At the start of a write. | After a failed write, and at each start. |

A name that is none of these, including a `data.` name whose number does not parse as a 64-bit unsigned number, is left alone. `N` starts at 1 in an empty folder.

### What a generation holds

A generation is the whole `Store`: the version of the catalog, the system defaults, the values of the scope system, the values of each user by user ID, and the registered schemas with all their files, name and icon. The values and what they mean are in [Settings service values](values.md). Every durable change of any app or user writes a file of the size of the whole store.

## The generation format

All numbers are little-endian. A `bytes` item is a `u32` length and then that many bytes. A text is `bytes` that must be UTF-8 when read.

| Part | Layout |
|---|---|
| Header | 4 bytes `MSET`, a `u32` format version, a `u64` version of the catalog. The format written is 2. Formats 1 and 2 are read. |
| `values` | A `u32` count, then for each entry a text key and a value. The entries are in the order of the keys. |
| Body | `values` of the defaults, `values` of the system, a `u32` count of users and for each user (in the order of the IDs) a `u32` user ID and its `values`, then a `u32` count of schemas. |
| Schema | A text owner, a `u32` user ID, a `u32` count of files and for each file a text name and the `bytes` of its data (not checked as text), then, in format 2 only, a text name and a text icon. Format 1 has neither: both read as empty. |
| Checksum | A `u32`, the CRC-32C of every byte before it. |

| Value | Layout |
|---|---|
| `bool` | The tag 1 and one byte: 0 or 1 when written, and any non-zero byte reads as true. |
| `int` | The tag 2 and an `i64`. |
| `number` | The tag 3 and the 64 bits of an `f64`, as a `u64`. |
| `text` | The tag 4 and a text. |
| `list` | The tag 5, a `u32` count and that many texts. |

The checksum is CRC-32C (Castagnoli), the reflected polynomial `0x82F63B78`, started from all ones and complemented at the end, computed byte by byte from a table of 256 entries.

### How a generation is read

`decode` checks in this order and returns the first that fails.

| Result | When |
|---|---|
| `Short` | There are fewer than 20 bytes. |
| `Checksum` | The CRC-32C of all but the last four bytes is not the last four bytes. |
| `Header` | The first four bytes are not `MSET`, or the format is not 1 or 2. |
| `Content` | A length reaches past the end, a text is not UTF-8, a value has a tag other than 1 to 5, a count is larger than the bytes left could hold, or bytes are left after the last schema. |

A count is refused before anything is allocated when `count` times the least size of one item is more than the bytes left. The least sizes are 5 bytes for a value entry, 8 for a user, 12 for a schema, 8 for a file and 4 for a list item. A file that cannot be read counts as `Content`.

### The version file

| Offset | Size | Field |
|---|---|---|
| 0 | 8 | The version of the catalog, `u64`. |
| 8 | 4 | The CRC-32C of the first eight bytes, `u32`. |

A file of another size, or with a checksum that does not match, has no version.

## Behavior

### Opening the folder

`Disk::open` runs once, at the start, and returns the store, the version, whether the folder was fresh and the lines to log.

```mermaid
flowchart TD
    A["Disk::open"] --> B{"Folder made or found, and listed?"}
    B -- "no" --> X["Error: the service starts without a disk, see the service page"]
    B -- "yes" --> C["Delete catalog.version.tmp and every data.N.tmp"]
    C --> D["Read catalog.version: its number, or none when missing, short or the checksum fails"]
    D --> E["fresh: no data.N, no data.N.bad and no catalog.version file, whatever it holds"]
    E --> F["next = the highest number among data.N and data.N.bad, plus 1, or 1"]
    F --> G{"Any data.N left, highest first?"}
    G -- "none verifies" --> H["Empty store, log: no generation of the store verifies"]
    G -- "one decodes" --> I["That is the store; older files are not read"]
    G -- "one fails" --> J["Log: generation data.N is bad: reason; rename it to data.N.bad"]
    J --> G
    H --> K["Delete data.N.bad but the four highest numbers"]
    I --> K
```

The renames of this start count among the bad generations that the last step keeps four of. A rename that fails leaves `data.N` where it is, and it is not counted as bad. A generation that is older than the first one that decodes is not examined and stays until a write removes it. The version that the file gave is not changed by the generation that is taken: an older generation, or an empty store, does not lower it. The generation holds a version too, which a start does not use ([Settings service catalog](catalog.md#the-version)).

### Writing a generation

`Disk::write` is the whole procedure for one change. The engine calls it with the store as it will be, and keeps the old store when it fails.

```mermaid
flowchart TD
    A["Write store as data.N, N = next"] --> B["Create data.N.tmp and write the bytes"]
    B --> C["Sync the file"]
    C --> D["Rename it to data.N"]
    D --> E["Open the folder and sync it"]
    E --> F["next = N + 1; delete every data.M but the two highest"]
    B -- "an I/O error" --> G["Delete data.N.tmp, return the error"]
    C -- "an I/O error" --> G
    D -- "an I/O error" --> G
    E -- "an I/O error" --> G
```

A failed write returns `NO_SPACE` for the error kinds `StorageFull`, `QuotaExceeded` and `ReadOnlyFilesystem`, and `UNAVAILABLE` for any other. `next` is not changed, so the next write uses the same number and the rename replaces a file that is there. The sync of the folder comes after the rename. When it is the step that fails, `data.N` is already in the folder, the change was refused, and a later start takes `data.N` as the newest generation that verifies. The deletion of old generations ignores errors and does not touch `.bad` files.

The version file is written the same way (a `.tmp` file, a sync, a rename, a sync of the folder), with no deletion afterwards. A failure there returns the same two errors, with the same gap after the rename.

## Invariants

- A generation file is written once, under the name `data.N.tmp`, and gets its name by a rename. A start renames a generation that fails to `.bad` and never edits one.
- A change is answered with success only after its generation, and its folder entry, were synced.
- `next` is greater than the number of every `data.N` and `data.N.bad` that the start found.
- After a successful write the folder holds no `data.N` below the second highest number.

Deliberately absent: a limit on the size of a generation or of the number of its entries, a check of the free space before a write, a lock against a second process on the folder, and a repair of a generation.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A generation does not verify | Its bytes are damaged, or it is not a generation | The start logs it, renames it to `data.N.bad` and takes the next older one. The changes of the lost generation are lost. | None needed; the `.bad` files are kept for inspection, four at most. |
| No generation verifies | Every `data.N` is bad, or none exists | An empty store: every value is a default, and every registered schema is gone until its package registers it again. The log has "no generation of the store verifies: starting empty", also in a folder that is new. | Install the packages again. |
| The folder cannot be opened | It cannot be made, or listing it fails | [The service page](index.md#failure-modes) describes the service without a disk. | Restart the service. |
| A write fails | The disk is full or read-only, or any other I/O error | The change returns `NO_SPACE` or `UNAVAILABLE` and the store in memory is as before. After a failure of the last sync the file may be on disk. | Free space and repeat the change. |
| The version file is lost or does not verify | A missing file, a short one, a checksum that fails | The start takes the version by [the rule of the catalog page](catalog.md#the-version). | None. |
| A leftover `.tmp` file | The service ended in the middle of a write | Deleted at the next start. | None. |
