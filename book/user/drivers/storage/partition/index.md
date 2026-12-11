---
title: Partition driver
description: The partition driver reads the GPT or MBR of each disk, adds a device for each partition with its table type and file system, and serves each partition's block device by forwarding to the disk.
---

## Overview

The partition driver drives each device with the hardware ID `storage:disk`, which the disk drivers ([AHCI](../ahci/index.md), [NVMe](../nvme/index.md), [virtio block](../virtioblk/index.md) and [USB storage](../usbstorage/index.md)) publish. `Start` reads the disk's partition table through the `mikros.storage.Block` channel that it gets as the bus channel: a GUID partition table, or else a master boot record with its extended boot records, or else a file system that starts at the first block of the disk. It adds a child device `part-<n>` for each partition, with hardware IDs for the table's type, the file system that its first bytes show and `storage:partition`. On the bus channel that `ConnectChild` gives, it serves `Block` for the partition by forwarding to the disk, and it publishes the partition's raw access service of the class `storage`. It never writes the table.

The file system drivers ([btrfs](../../filesystems/btrfs/index.md), [FAT](../../filesystems/fat/index.md) and [exFAT](../../filesystems/exfat/index.md)) and the device manager's volume handling bind to the devices it adds. The [reference](reference.md) has its limits.

## Model

### The device and the manifest

| Key | Value | Effect |
|---|---|---|
| `match` | `storage:disk` | Every disk that a disk driver publishes. |
| `kind` | `normal` | A normal driver. |
| `needs` | none | The driver reaches the disk only through its `Block` channel. |

`Start` needs the bus channel, which is the disk's `Block`, or it fails with `INVALID_ARGS`; it fails with `PEER_CLOSED` when the disk's channel fails. The package is `image = "boot"`, built on `mikros-rt` without the standard library, with the module `gpt` (the tables and file system signatures, which the host tests check) and, on Mikros only, `driver` with `table`, `link`, `partition`, `service` and `writers`. The FAT layout reader of the library `mikros-fat` recognizes FAT boot sectors.

### What a disk holds

The driver looks, in this order:

1. A GUID partition table: the primary header at LBA 1 when its signature, header size, CRC32, own LBA, entry size (at least 128 bytes and a multiple of 8) and entry array check, with the array's CRC32, and otherwise the backup header at the disk's last LBA when that checks. The log says which: `partition: <disk> has N partitions in its primary GPT` or a warning for the backup. The entry array read is at most 1 MiB. The disk GUID is read from the primary header or, when that is not valid, the backup header.
2. A file system on the whole disk, when LBA 0 is the boot sector of a FAT, exFAT or NTFS file system.
3. A master boot record at LBA 0 that is not a GPT's protective one: it ends in `0x55 0xAA`, no entry has the type `0xEE`, and each entry's boot indicator is `0x00` or `0x80`. Its entries 1 to 4 that have blocks and a type other than 0 and other than an extended type (`0x05`, `0x0F`, `0x85`) are partitions numbered by their entry; the extended partitions' logical partitions are found along the chain of extended boot records, numbered from 5, at most 128 records, ending at a record without a next one, one that is not a boot record, one that was met before, or one that cannot be read.
4. A file system at the start of the disk, as a single partition 0.
5. Nothing: no partitions.

A partition whose blocks do not lie on the disk is left out.

### Partition devices

Each partition has a device named `part-<n>`: `n` is the GPT entry's 1-based index, the MBR partition's number (1 to 4, or 5 and up for logical ones), or 0 for a file system on the whole disk. Its hardware IDs, in order:

| ID | When |
|---|---|
| `gpt:<type GUID>` or `mbr:<type>` | The partition's table type: the type GUID in lowercase with hyphens, or the MBR type in 2 lowercase hexadecimal digits. Not for a whole disk. |
| `fs:btrfs`, `fs:exfat`, `fs:ntfs`, `fs:fat` or `fs:ext` | The file system that the first bytes of the partition show, by signature, when one does. |
| `storage:partition` | Always. |

Its properties: `partition_guid` (the GPT partition GUID; the MBR disk signature as 8 hexadecimal digits, a hyphen and the partition number as two digits; for a whole disk the file system's identifier, and when the disk has a serial number, a hyphen and the CRC32 of it), `name` (the GPT name; empty for MBR and whole disks), `first_lba`, `last_lba` and `no_automount` (`true` when the GPT attributes' bit 63 is set, or the MBR type is hidden: `0x11`, `0x14`, `0x16`, `0x1B`, `0x1C` or `0x1E`).

The file systems are told by their signatures in the first 128 KiB of the partition, the first that matches: btrfs by its superblock at 64 KiB, exFAT and NTFS by the OEM name in the boot sector, FAT by a valid boot sector of the FAT layout reader, and ext by the superblock magic at 1 KiB. The identifier is the UUID, the volume serial number or, for NTFS, the serial number.

The `Block` that a partition serves is the disk's, with the partition's own block count and its `partition_guid` as its serial number, and only the flags `READ_ONLY`, `FLUSH`, `DISCARD` and `FUA` of the disk's.

## Behavior

### Start and serving

`Start` reads the table and the file systems, and replies. A task then adds the devices, `AddDevice` for each partition, and publishes and serves a raw access service for each, and a `ConnectChild` waits until the adding is over. A `ConnectChild` for a device that is not a partition of the driver fails with `NOT_FOUND`.

A connection to a partition serves each `Block` request by forwarding it to the disk: block numbers are moved by the partition's first block, and a request that reaches beyond the partition fails with `OUT_OF_RANGE`. The buffers are the disk's own, under numbers of the driver's. A connection other than a partition's bus channel may have buffers of at most 64 MiB.

### The link to the disk

The driver's channel to the disk may outlive the disk driver, which restarts: the disk's `Block` connection, the link, keeps the requests that had not completed. When the channel closes because the disk driver ended, they wait; `Reconnect` gives a new channel, on which the link makes the buffers again and takes the writable lock again if it was held, and then sends the waiting requests again one at a time, in the order in which they first came. When no channel comes within 10 s, or the driver stops, they fail with `IO`. A new channel's disk must be the old one: the same block size and count, model and serial number and, when the old one had a GPT, the same disk GUID; otherwise the requests fail with `IO` and none is sent.

A buffer that a client created before the disk driver restarted is the old disk's memory, which the client keeps. The link copies what is written from it into the new disk's buffer before each write, and what was read back into it after each read.

### Writable access

At most one writable connection opened with `Open` is open across all the partitions of a disk, and none while a partition's bus connection holds a writable lock. While any writable connection exists, the driver holds the disk's writable lock on its own bus connection to the disk, and gives it up when none remains. A writable `Open` that the shared rules refuse fails with `ALREADY_EXISTS`. Writes and discards on a read-only connection or disk fail with `ACCESS_DENIED`, as [the shared storage code](../../shared.md) says.

### Ending

`Stop` lets the replies of failed requests go for 10 ms, then replies and exits with code 0. `ResetChild` and `PrepareShutdown` fail with `NOT_SUPPORTED`.

## Invariants

- The driver never writes the partition table or any block outside the partitions.
- A partition's requests are numbered and sent to the disk in the order they came.
- A disk behind a new channel is the old disk, or the requests fail.
- A partition's block count is at most the disk's.

Deliberately absent: writing or repairing partition tables, partitions of other table kinds, and nested partitions inside an MBR partition.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| `Start` fails | No bus channel, or the disk's channel fails | `INVALID_ARGS` or `PEER_CLOSED`. | The device manager decides. |
| No partitions | No valid table and no file system at the start | No device is added. | None. |
| The primary table is bad | Header or entries do not check | The backup table is used, with a warning. | None. |
| The disk driver ends | Its channel closes | Requests wait up to 10 s for a new channel. | `Reconnect`. |
| No new channel comes | The disk driver does not return, or the disk is another | Requests fail with `IO`. | None. |

## Security considerations

- The driver reads the table through the disk's `Block` channel, and parses a copy of what it read, never the buffer, which the disk driver and the device may still write.
- A partition's connection cannot reach blocks outside it: every request is checked against the partition before it is moved.
- The driver needs nothing but the disk's channel: no DMA and no ports.
