---
title: File system drivers and the FAT server
description: The file system drivers serve the partitions that the partition driver finds. This page describes the file server that the FAT and exFAT drivers share, with its mount, nodes, data, names and times.
---

## Overview

A file system driver binds to a partition device that the [partition driver](../storage/partition/index.md) adds, mounts the file system on it through the partition's `mikros.storage.Block` channel, and publishes the mounted file system as a service of the class `filesystem` that serves `mikros.fs.Filesystem` and, through it, `mikros.fs.Node`. There are three: the [btrfs driver](btrfs/index.md) for the root file system, and the [FAT driver](fat/index.md) and the [exFAT driver](exfat/index.md), which serve the EFI system partition and removable disks. The device manager's volume handling connects the file system to the places where programs find it.

The FAT and exFAT drivers are 180 lines each: both are the `Format` of one file server, the library `mikros-fatserver`, over the volume libraries `mikros-fat` and `mikros-exfat`. This page describes that server once. It depends on the [device manager](../../services/devicemgr/index.md) for the partition's properties and the published service, on the [time service](../../services/timesvc/index.md) for the time, and on the zone files under `/system/share/zoneinfo` that the drivers' manifests give them read-only. The cards of the `Node` methods that the other file system servers define are on the pages of the [tmpfs service](../../services/tmpfs/index.md); this page says where the FAT server differs.

## Model

### The drivers

| Driver | Matches | Serves |
|---|---|---|
| FAT | `gpt:c12a7328-f81f-11d2-ba4b-00a0c93ec93b` (the EFI system partition) and `fs:fat` | FAT12, FAT16 and FAT32 |
| exFAT | `fs:exfat` | exFAT |
| btrfs | `gpt:fa730af6-8ba3-42d9-b155-466909d08135` and `fs:btrfs` | btrfs |

All three are `normal` drivers in the boot image. The FAT and exFAT manifests give a read-only namespace entry `/system/share/zoneinfo`, from which they read the time zone rules.

### The partition's properties

The server reads these properties of its device: `cache`, which, when it is `quick-disconnect`, has every change made durable when its call returns; `boot_esp`, which, when it is `true`, lets a FAT volume that was not cleanly unmounted be mounted writable after it is healed; and `partition_guid`, which becomes the `id` that `QueryFilesystem` reports (empty when there is none). It ignores the resources of `Start`.

### The mount

`Start` needs the partition's `Block` channel as the bus channel, or fails with `INVALID_ARGS`. The channel's disk is read through one buffer of 256 KiB that the server maps and cuts into slots, one for each request in flight; the block size must divide 256 KiB, or `Start` fails with `NO_RESOURCES`, and one request moves the smaller of the disk's `max_transfer_blocks` and the buffer. The partition's size is its block count times its block size. The mount is writable unless the disk reports `READ_ONLY`.

| Mount | FAT | exFAT |
|---|---|---|
| Normal, with `cache` not `quick-disconnect` | The boot sector is parsed. The volume is dirty when the clean bit of FAT entry 1 is clear (FAT12 has no such bit and is always clean). It is writable only when it is clean or `boot_esp` heals it. A writable mount clears the clean bit and flushes. | The main boot region, else its backup, is read; the volume is dirty when the volume-dirty bit is set. It is writable only when it is clean and the main region was used, and a writable mount sets the bit and flushes. It has no heal. |
| `quick-disconnect` | Changes are bracketed so that the volume is clean between them. | The same. |

The up-case table of an exFAT volume is read and its checksum checked, and the allocation bitmap of its active FAT. A volume that holds no valid file system fails `Start` with `NOT_SUPPORTED`; any other failure is `INTERNAL`. After the reply the server publishes the service class `filesystem`; a failed `PublishService` is ignored. A provider then serves the protocol `device.filesystem`.

### What is served

`GetRoot` gives the root directory as a node connection with the rights asked; asking for `WRITE` on a read-only volume fails with `READ_ONLY`. `QueryFilesystem` reports:

| Field | Value |
|---|---|
| `type` | `fat12`, `fat16`, `fat32` or `exfat` |
| `block_size` | The cluster size |
| total and free bytes | The data clusters, and the free ones, times the cluster size (not the reserved, FAT and root areas) |
| `read_only` | Whether the volume is mounted read-only |
| label | The volume label: the root directory's label entry, then, for FAT, the boot sector's; none for exFAT without one |
| `id` | The partition's `partition_guid` |

The policy needs `system.filesystems.mount` for `GetRoot` and `QueryFilesystem`. The connection's rights apply to every node: a method that reads needs `READ`, one that writes needs `WRITE` and a writable volume, and `Open` and `Clone` may only narrow the rights.

There is no stored owner, mode or access list. Every node's owner is 0 and its mode `0o755` for directories and the root and `0o644` for files, and `GetAcl` synthesizes entries from the mode. `SetOwner` and `SetAcl` fail with `NOT_SUPPORTED` after the rights check, and so does a `SetAttributes` that sets the mode. The connections to one entry share a target, by directory and slot; an entry that was removed gives `NOT_FOUND`.

### The `Node` methods

All 35 methods are served by the same code for both formats; only the largest file, the attributes, the names and the lookup differ.

| Supported | Notes |
|---|---|
| `GetAttributes`, `SetAttributes`, `Clone`, `Sync`, `QueryFilesystem`, `Access`, `GetAcl`, `Restrict` | `SetAttributes` sets times and the size; a mode fails with `NOT_SUPPORTED`, and so does any change to the root. `Restrict` keeps the rights and binds the connection; a bound connection gets `BAD_STATE`. |
| `Read`, `ReadNext`, `Write`, `WriteNext`, `Append`, `Truncate`, `Seek` | At most 32768 bytes for each read. A write past the largest file gives `TOO_BIG`, except `Append` and an append-mode `WriteNext`, which give `NO_SPACE`. A file operation on a directory gives `IS_DIRECTORY`. |
| `Open`, `ReadDirectory`, `Unlink`, `GetToken`, `Rename` | A token names a directory of this server, and a token from another server gives `CROSS_DEVICE`. `Open` with create-exclusive on a name that exists gives `EXISTS`. A name component longer than 255 bytes, or one with `/`, fails; `..` gives `ACCESS_DENIED`. |
| `Lock`, `Unlock` | Byte-range locks: shared needs `READ`, exclusive needs `WRITE`; a lock that cannot be taken at once and is not waited for gives `WOULD_BLOCK`. |
| `GetMemoryObject` | As below. Executable memory needs `EXECUTE`. |

Not supported, with `NOT_SUPPORTED`: `CloneRange`, `Link`, `CreateSymlink`, `Watch`, `Unwatch`, `BindSocket`, `ConnectSocket` and `GetRevocableMemoryObject`; `SetOwner`, `SetAcl` and `Exchange` give it after their rights and read-only checks. `ReadLink` gives `INVALID`.

`ReadDirectory` pages 64 entries at most, with a cookie that is the position in the directory as a `u32`; a larger cookie returns no entries and no error.

### Data

Reads go cluster by cluster straight from the disk for whole sectors, and through a bounce read otherwise; exFAT reads through the valid data length and fills the rest with zeros. There is no cache of file data. Metadata goes through a cache of 256 sectors, which is cleared when full, and every sector written reaches the device at once. A partial block write is a read-modify-write. A write that extends a file zero-fills the gap on disk, on both formats. FAT writes the clusters first, then the entry, then the zeros, then the data; exFAT resizes first.

When a change is durable depends on the mode: in the normal mode, `Sync`, the end of a change in the quick mode, and unmount; there is no flush after each change. `Sync` also writes the information sector of a FAT volume. The dirty mark is set at the mount, in the normal mode, and cleared at unmount. A volume whose channel closes for good, or whose server fails after the mount, is left marked in use.

The largest file is 4 GiB minus 1 byte on FAT (the size is a `u32`) and, with no cap of its own, only the heap and the bitmap on exFAT.

### Memory objects

`GetMemoryObject` with `PRIVATE` gives a copy-on-write clone of a copy of the whole file. Without it, the object is paged: sized to the file rounded up to 4096 bytes at first use, with its pages supplied from the file and the bytes past the end zero. A change by the server evicts the pages. The length of the object is not updated when the file's size changes. A mapping that is writable without `PRIVATE` gives `NOT_SUPPORTED`. While a mapping that can execute exists, writes and truncates give `BUSY`.

### Names

Both formats accept long names of at most 255 UTF-16 code units. A name is valid when it is not empty, not `.` or `..`, has no trailing dot or space, no control character and none of `"*/:<>?\|`.

| | FAT | exFAT |
|---|---|---|
| Long name entries | 13 units each, linked by a checksum; the reader accepts at most 20 | 15 units each; a set is 2 plus the name entries |
| Short names | Uppercase 8.3, with `$%'-_@~`!(){}^#&` allowed and others turned to `_`; a lossy or taken short name gets a tail `~n`, n from 1 to 999999 | None |
| Lookup | Case-insensitive, by the Unicode uppercase of each character, on the long name and the short name | By the volume's up-case table, unit by unit, with equal length; units the table does not map are themselves; a hash of the name is stored |
| Display | The flags of the entry give lower case for a short name; non-ASCII bytes show as U+FFFD | |

### Times

| | FAT | exFAT |
|---|---|---|
| Stored | Date and time in 2-second steps, creation also in hundredths up to 199; access is a date only, read as midnight; all local time, no offset | A timestamp with a 10 ms increment and, when the high bit is set, a UTC offset in 15-minute steps; access is a full stamp |
| Reading | Local time converted to UTC with the zone rules | A valid offset gives UTC from it; otherwise the zone rules |
| Writing | The local time of the zone | The offset is stored only when it is a whole step within 64 steps either way |

A modification zeroes the hundredths. The zone rules come from the zone file that the time service names, read from `/system/share/zoneinfo`, at most 1 MiB, and cached by name; an unknown zone gives UTC. Each conversion asks the time service for the zone, with a deadline of 1 s. A time that occurs twice takes the earlier offset, and a time in a gap the offset before it. The range is 1980 to 2107. The server's clock is read once at `Start` from the time page, and is 0 without one, which stamps 1980-01-01. A write sets the modification time and the archive attribute; a read changes no time.

## Behavior

### Failure and recovery

| Failure | Effect |
|---|---|
| The disk's channel closes | Requests wait up to 10 s for a new channel from `Reconnect`; a new disk must have the old block size and count, model and serial number. After that, or after `Stop`, they fail with `IO`. |
| The channel closes for good | The driver ends without unmounting; a writable normal-mode volume stays marked in use until a later mount. |
| A volume is dirty | FAT mounts read-only, or healed when `boot_esp` is true; exFAT mounts read-only. |
| `Stop` | The volume is unmounted: FAT writes the information sector, flushes, clears the dirty mark and flushes; exFAT flushes, clears the mark and flushes. An error is logged. |

The errors of the volume libraries map to `mikros.fs.Error` one to one: `IO`, `INVALID`, `NOT_FOUND`, `EXISTS`, `NOT_DIRECTORY`, `IS_DIRECTORY`, `NOT_EMPTY`, `NO_SPACE`, `READ_ONLY` and `NAME_TOO_LONG`. In the quick mode, an end of a change that fails fails the call even when the change worked.

## Invariants

- A file system is mounted writable only when it was clean, or healed on the EFI system partition.
- Every node connection has at most the rights of the connection it was opened from.
- No file data is cached by the server: a read sees what the device holds, apart from the pages of memory objects.

Deliberately absent: access control lists and owners, symbolic links and hard links, watches, sockets, and revocable memory objects.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| `Start` fails | No bus channel, no buffer, or no valid file system | `INVALID_ARGS`, `NO_RESOURCES`, `NOT_SUPPORTED` or `INTERNAL`. | None. |
| The volume is read-only | It is dirty, or the disk is read-only | Writes fail with `READ_ONLY`. | Check the volume with another system. |
| The disk does not answer | The partition driver restarted | `IO` after 10 s. | None. |

## Limits and constants

| Name | Value | Meaning |
|---|---|---|
| `BUFFER` | 256 KiB | The buffer that the disk calls use. |
| `RECONNECT_LIMIT` | 10 s | How long requests wait for a new channel. |
| `READ_MAX` | 32768 bytes | The most of one read. |
| `ENTRIES_MAX` | 64 | The most entries of one directory read. |
| `NAME_MAX` | 255 bytes | A component of a path. |
| Path | 4096 bytes | The path of `Open`. |
| `CALL_NS` | 1 s | The deadline of a time zone call. |
| `ZONE_MAX` | 1 MiB | The largest zone file. |
| `PAGE` | 4096 | The page of memory objects. |
| FAT sector size | 512, 1024, 2048 or 4096 | |
| FAT cluster | at most 64 KiB; 128 sectors | FAT12 below 4085 clusters, FAT16 below 65525, FAT32 above; at most `0x0FFF_FFF5` |
| FAT file | `0xFFFF_FFFF` bytes | |
| FAT disk cache | 256 sectors | |
| exFAT sector shift | 9 to 12 | Cluster at most 2^25 bytes; clusters at most `0xFFFF_FFF5`; 1 or 2 FATs |
| exFAT directory | 256 MiB | `DIR_MAX` |
| exFAT up-case table | 65536 entries | |

## Security considerations

- Only a holder of `system.filesystems.mount` reaches the root; every node's rights are the connection's, and a connection can only give narrower ones.
- A volume that was not cleanly unmounted is not written on, unless it is the EFI system partition, which the boot manager may leave dirty.
- Zone files are read only from the read-only namespace entry, and a zone name that is not valid gives UTC.
