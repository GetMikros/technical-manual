---
title: exFAT driver
description: The exFAT driver serves exFAT volumes with the file server that it shares with the FAT driver, over the volume logic of the exFAT library, with long timestamps that carry a UTC offset.
---

## Overview

The exFAT driver binds to a partition whose first bytes show exFAT (`fs:exfat`) and serves it as a file system. Its code is 177 lines: the type `ExFat` implements the `Format` of the shared file server over the library `mikros-exfat`, which uses `mikros-fat` for names, and `main` runs the server. Everything the server does is on the [file system drivers page](../index.md). This page says what is the exFAT driver's own.

## Model

### The manifest

| Key | Value | Effect |
|---|---|---|
| `match` | `fs:exfat` | A partition with an exFAT boot sector. |
| `kind` | `normal` | A normal driver. |
| `namespace` | `/system/share/zoneinfo`, `r` | The zone files for local time. |

The package is `image = "boot"`, built on `mikros-rt` without the standard library. It does not match the EFI system partition.

### What is exFAT's

- **The mount.** The main boot region is read, else its backup. The volume is dirty when the volume-dirty bit of the boot sector is set; a dirty volume, and one read from the backup region, mounts read-only. There is no healing: the driver ignores `boot_esp`. A writable normal-mode mount sets the bit and flushes; the bit is set in the main region only.
- **The up-case table.** Read at the mount, with its checksum checked. A table of length zero passes the checksum and becomes the identity map.
- **The type.** `QueryFilesystem` reports `exfat`. The sector shift is 9 to 12, the cluster at most 2^25 bytes with at most `0xFFFF_FFF5` clusters, and the number of FATs 1 or 2.
- **The file size.** No limit of its own: the server's `FILE_MAX` is `u64::MAX`, so only the heap and the allocation bitmap bound a file. A directory may take at most 256 MiB.
- **Names.** 15 units in each name entry, up to 255 units, looked up by the up-case table.
- **Times.** With the UTC offset, as the server's table says.
- **The label.** From the root directory's label entry only.
- **Free space.** From the allocation bitmap, which is kept in memory and written back in blocks of 512 bytes as it changes; it cannot fail.
- **The percent in use.** Written to the boot sector at unmount.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A volume is read-only | The volume-dirty bit is set, or the main boot region was not valid | Writes fail with `READ_ONLY`. | Check the volume with another system. |

The other failures of the server apply.

## Security considerations

- A volume whose boot sector says it was not cleanly unmounted is never written on.
