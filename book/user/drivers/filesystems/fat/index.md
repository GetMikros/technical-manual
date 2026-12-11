---
title: FAT driver
description: The FAT driver serves FAT12, FAT16 and FAT32 volumes, including the EFI system partition, with the file server that it shares with the exFAT driver, over the volume logic of the FAT library.
---

## Overview

The FAT driver binds to the EFI system partition, by its GPT type GUID `c12a7328-f81f-11d2-ba4b-00a0c93ec93b`, and to any other partition whose first bytes show FAT (`fs:fat`), and serves it as a file system. Its code is 186 lines: the type `Fat` implements the `Format` of the shared file server over the library `mikros-fat`, and `main` runs the server. Everything the server does is on the [file system drivers page](../index.md): the mount, the `Node` methods, data, names, times and failures. This page says what is the FAT driver's own.

## Model

### The manifest

| Key | Value | Effect |
|---|---|---|
| `match` | `gpt:c12a7328-f81f-11d2-ba4b-00a0c93ec93b`, `fs:fat` | The EFI system partition, and any partition with a FAT boot sector. |
| `kind` | `normal` | A normal driver. |
| `namespace` | `/system/share/zoneinfo`, `r` | The zone files for local time. |

The package is `image = "boot"`, built on `mikros-rt` without the standard library. The partition driver adds the devices that it binds to, as [its page](../../storage/partition/index.md) describes.

### What is FAT's

- **The mount.** With `boot_esp` set, the volume is mounted with healing: a volume that was not cleanly unmounted is mounted writable, and the server logs that it healed it when the mount found it dirty. Without it, a `quick-disconnect` mount brackets each change so that the volume is clean between changes, and the other mount sets the dirty mark and clears it at unmount.
- **The types.** The `type` that `QueryFilesystem` reports is `fat12`, `fat16` or `fat32`, from the number of data clusters: FAT12 below 4085, FAT16 below 65525, FAT32 above, with at most `0x0FFF_FFF5` clusters. The sector size is 512, 1024, 2048 or 4096 bytes and the cluster at most 64 KiB, at most 128 sectors.
- **The file size.** At most 4 GiB minus 1 byte (`FILE_MAX`). A file operation past it fails with `TOO_BIG`.
- **Names.** Long names with 8.3 short names, as the server's table says; the lookup is case-insensitive by the Unicode uppercase of each character.
- **Times.** All local time, with the date only for the access time.
- **The label.** From the root directory's label entry, else the boot sector's.
- **Free space.** Counted by reading the FAT, which can fail.
- **The information sector.** `Sync` and the unmount write the FAT32 information sector.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A volume is not mounted writable | The clean bit of FAT entry 1 is clear and `boot_esp` is not set | The volume is read-only. | Check the volume with another system. |
| A FAT12 volume | It has no clean bit | It is always taken as clean. | None. |

The other failures of the server apply.

## Security considerations

- The EFI system partition is the one volume that a dirty mark does not make read-only: the boot manager may leave it dirty, so the driver heals it and mounts it writable.
