---
title: Partition driver reference
description: The limits, table constants and file system signatures of the partition driver. The Block protocol that it serves is described with the shared storage code.
---

## Overview

This page lists the limits and constants of the partition driver and how it answers the calls of `mikros.driver.Driver`. The driver serves `mikros.storage.Block` and `mikros.storage.BlockDevice` for each partition through the forwarding of its link to the disk; their operations are on the [shared storage code](../../shared.md) page. [The concept page](index.md) explains how the driver works.

## Types

### How the driver answers `mikros.driver.Driver`

| Method | Answer |
|---|---|
| `Start` | The start of the concept page. |
| `Stop` | After 10 ms, `OK`, then the process exits with code 0. |
| `ConnectChild` | `OK` and `Block` is served for the partition; `NOT_FOUND` for a device that is not one of its partitions. |
| `Reconnect` | `OK`, and the link continues on the new channel. |
| `ResetChild`, `PrepareShutdown` | `NOT_SUPPORTED`. |

### Limits and constants

| Name | Value | Meaning |
|---|---|---|
| GPT signature | `EFI PART` | At the start of a header. |
| Header | at least 92 bytes, at most the block size | The header size field. |
| Entry | at least 128 bytes, a multiple of 8 | |
| Name | 36 UTF-16 code units, at offset 56 | |
| `ENTRIES_MAX` | 1 MiB | The largest entry array that is read. |
| `LOGICALS_MAX` | 128 | The most extended boot records followed. |
| Boot record | signature at 440, entries at 446, `0x55 0xAA` at the end | |
| Protective type | `0xEE` | The entry of a GPT disk's protective MBR. |
| Extended types | `0x05`, `0x0F`, `0x85` | |
| Hidden types | `0x11`, `0x14`, `0x16`, `0x1B`, `0x1C`, `0x1E` | `no_automount` is `true`. |
| `NO_AUTOMOUNT` | GPT attribute bit 63 | |
| `PROBE_BYTES` | 128 KiB | How far into a partition the signatures lie. |
| `BUFFERS_MAX` | 64 MiB | The buffers of a connection that is not a bus channel. |
| `RECONNECT_LIMIT` | 10 s | How long requests wait for a new channel. |
| `SETTLE_NS` | 10 ms | How long a stopping driver lets replies go. |
| Device names | `part-<n>` | |
| Device classes | `gpt:`, `mbr:`, `fs:` and `storage:partition` | The hardware IDs. |
| Service class | `storage` | The raw access service of each partition. |

### File system signatures

| ID | Signature |
|---|---|
| `fs:btrfs` | `_BHRfS_M` at `0x10040`; the UUID is at `0x10020`. |
| `fs:exfat` | The OEM name `EXFAT   ` at 3; the volume serial number at 100. |
| `fs:ntfs` | The OEM name `NTFS    ` at 3; the serial number at `0x48`. |
| `fs:fat` | A boot sector that the FAT layout reader accepts for the partition's size; the serial number at 67 for FAT32 and 39 otherwise. |
| `fs:ext` | `0x53 0xEF` at 1080; the UUID at `0x468`. |
