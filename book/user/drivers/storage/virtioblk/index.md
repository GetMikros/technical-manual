---
title: Virtio block driver
description: The virtio block driver runs a modern virtio-blk device with one request queue and serves its disk as a block device with a raw access service, with flush and discard when the device offers them.
---

## Overview

The virtio block driver drives a modern virtio-blk PCI device, vendor `1af4`, device `1042`. It initializes the device through the [virtio transport](../../shared.md#virtio-transport) with one request queue, reads the disk's capacity and limits from the device configuration, adds the disk as the child device `disk-0` with the hardware ID `storage:disk`, serves `mikros.storage.Block` for it on the bus channel that `ConnectChild` gives, and publishes the disk's raw access service of the class `storage`. The [partition driver](../partition/index.md) is the usual client.

It depends on the [PCI bus driver](../../platform/pcibus/index.md) for the device's capabilities, interrupts and DMA, on the [device manager](../../../services/devicemgr/index.md) for the device and the `DMA` resource, and on the [shared storage code](../../shared.md). The [reference](reference.md) has its limits.

## Model

### The device and the manifest

| Key | Value | Effect |
|---|---|---|
| `match` | `pci:v1af4d1042` | A virtio block device, in the modern PCI form. |
| `kind` | `normal` | A normal driver. |
| `needs` | `dma` | Granted only when DMA is isolated. |

`Start` needs the bus channel and a `DMA` resource, or it fails with `INVALID_ARGS`. The package is `image = "boot"`, built on `mikros-rt` without the standard library, with one module `disk` and the shared libraries `mikros-storage` and `mikros-virtio`.

### Features and configuration

The driver offers `SIZE_MAX`, `SEG_MAX`, `RO`, `BLK_SIZE`, `FLUSH` and `DISCARD`, besides the `VERSION_1` that the transport requires. What the configuration says:

| Field | Meaning |
|---|---|
| `capacity` (64 bits, at 0) | The number of 512-byte sectors. |
| `size_max` (at 8), with `SIZE_MAX` | The most bytes of one data descriptor, at most 4096. Without it, 4096. |
| `seg_max` (at 12), with `SEG_MAX` | The most data descriptors of a request. Without it, the queue size minus 2. |
| `blk_size` (at 20), with `BLK_SIZE` | The block size when it is a power of two of at least 512. Otherwise 512. |
| `max_discard_sectors` (at 36), `max_discard_seg` (at 40), with `DISCARD` | The limits of a discard; 0 is no limit, and the segments are also limited to what one slot's payload holds. |

The block count is the capacity in sectors times 512 divided by the block size. `READ_ONLY` is set when the device offers `RO`, `FLUSH` when it offers `FLUSH`, `DISCARD` when it offers `DISCARD`. `FUA` is never set, so a write with `fua` is followed by a flush (the shared code decides that), and the model is `virtio-blk`. The serial number comes from a `GET_ID` request at start, up to 20 bytes up to the first 0, and is empty when that request fails. `max_transfer_blocks` is the most blocks whose data fits, at any offset in a buffer, in `seg_max` descriptors of at most `size_max` bytes that do not cross a page.

The device added has the name `disk-0`, the ID `storage:disk` and the properties `serial` and `removable` (`false`), with no `location`.

## Behavior

### Start and serving

`Start` initializes the transport with one queue and reads the disk, replies, and a task adds the device and publishes the raw access service. A `ConnectChild` waits for the disk's device ID, and replies `NOT_FOUND` for any other device and `BAD_STATE` before a start.

### Requests

Each request uses one slot, a pinned page of the driver's holding the 16-byte header (type, a reserved word and the sector), the payload from offset 64 and the status byte at 16. There are at most 64 slots, and half the queue size when that is smaller (at least 1); a request waits for a free slot. A request is a chain: the header, the payload for the device to read (a discard's segments), the data descriptors, the bytes for the device to write (the identifier), and the status byte. The data descriptors are one for each part of a page, at most `size_max` bytes.

| Operation | Request type | Notes |
|---|---|---|
| Read | `T_IN` 0 | The sector is the block times the block size over 512. |
| Write | `T_OUT` 1 | |
| Flush | `T_FLUSH` 4 | Does nothing, successfully, when the device has no `FLUSH`. |
| Discard | `T_DISCARD` 11 | In as few requests as the limits allow; 16-byte segments (sector u64, sectors u32, flags u32). Stops at the first failure. |
| Identifier | `T_GET_ID` 8 | At start, 20 bytes. |

A status of 0 is success, 2 (unsupported) is `NOT_SUPPORTED`, and any other is `INTERNAL`.

### Ending

`Stop` stops the transport, which resets the device, replies and exits with code 0. `Reconnect` replaces the device's bus channel and replies `BAD_STATE` before a start. `ResetChild` and `PrepareShutdown` fail with `NOT_SUPPORTED`.

## Invariants

- A slot holds at most one request, and a request holds one slot until its status is read.
- The driver never accepts a feature that it does not implement.

Deliberately absent: more than one request queue, writeback cache control, zoned and secure erase commands, and a `location` for the disk.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| `Start` fails | No bus channel or no `DMA` resource | `INVALID_ARGS`. | None. |
| The device cannot be used | It is not modern, refuses the features, does not reset in time, or has no queue | `INTERNAL`, or the bus driver's status when it refused a request. | None. |
| A request fails | The device reports an error | `INTERNAL`, or `NOT_SUPPORTED` for an unsupported request. | The caller repeats. |

## Security considerations

- The device reaches only pages that the driver pinned for it with the function's bus transaction initiator, and the driver needs `dma`.
- A read-only device refuses writes through the shared code, whatever the connection asks.
