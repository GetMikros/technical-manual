---
title: Virtio block driver reference
description: The features, configuration fields, request types and limits of the virtio block driver. The Block protocol that it serves is described with the shared storage code.
---

## Overview

This page lists the constants of the virtio block driver and how it answers the calls of `mikros.driver.Driver`. The driver serves `mikros.storage.Block` and `mikros.storage.BlockDevice` through the shared storage code, whose [cards](../../shared.md) hold their operations. [The concept page](index.md) explains how the driver works.

## Types

### How the driver answers `mikros.driver.Driver`

| Method | Answer |
|---|---|
| `Start` | The start of the concept page. |
| `Stop` | The transport is stopped, then `OK`, then the process exits with code 0. |
| `ConnectChild` | `OK` and `Block` is served; `NOT_FOUND` for a device other than the disk's; `BAD_STATE` before `Start`. |
| `Reconnect` | `OK`, the bus channel is replaced; `BAD_STATE` before `Start`. |
| `ResetChild`, `PrepareShutdown` | `NOT_SUPPORTED`. |

### Limits and constants

| Name | Value | Meaning |
|---|---|---|
| Features | `SIZE_MAX` bit 1, `SEG_MAX` bit 2, `RO` bit 5, `BLK_SIZE` bit 6, `FLUSH` bit 9, `DISCARD` bit 13 | What the driver offers. |
| Request types | `T_IN` 0, `T_OUT` 1, `T_FLUSH` 4, `T_GET_ID` 8, `T_DISCARD` 11 | |
| Status | 0 success, 2 unsupported | Any other is a failure. |
| Sector | 512 bytes | The unit of the request's sector number. |
| Request queues | 1 | |
| `SLOTS_MAX` | 64 | The most requests in flight, one pinned page each. |
| Status byte | offset 16 in a slot | Set to `0xFF` before the request. |
| Payload | offset 64 in a slot, 4032 bytes | |
| Discard segment | 16 bytes | |
| Identifier | 20 bytes | |
| Configuration | capacity 0, `size_max` 8, `seg_max` 12, `blk_size` 20, `max_discard_sectors` 36, `max_discard_seg` 40 | Byte offsets in the device configuration. |
| Device class | `storage:disk` | The hardware ID of the disk. |
| Device name | `disk-0` | |
| Service class | `storage` | The raw access service. |
