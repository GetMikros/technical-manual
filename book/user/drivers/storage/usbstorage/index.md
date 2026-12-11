---
title: USB storage driver
description: The USB storage driver speaks SCSI over the Bulk-Only Transport on a mass storage interface, and serves each direct-access logical unit as a removable block device with a raw access service.
---

## Overview

The USB storage driver drives a USB interface with class 08, subclass 06 and protocol 50: mass storage, SCSI transparent command set, Bulk-Only Transport. `Start` takes the interface's bulk IN and bulk OUT endpoints from its `mikros.usb.Interface` bus channel and reads the number of logical units. Each unit is probed in a task of its own; a unit that is a direct-access disk is added, once it is ready, as a child device `disk-<lun>` with the hardware ID `storage:disk`, marked removable, whose `mikros.storage.Block` connections the driver serves, and its raw access service is published with the class `storage`. The [partition driver](../partition/index.md) is the usual client.

The driver depends on the [xHCI driver](../../platform/xhci/index.md), which serves the interface, on the [device manager](../../../services/devicemgr/index.md) for the devices and the `DMA` resource, and on the [shared storage code](../../shared.md). The [reference](reference.md) has its limits.

## Model

### The device and the manifest

| Key | Value | Effect |
|---|---|---|
| `match` | `usb:c08s06p50` | A mass storage interface with the SCSI command set on the Bulk-Only Transport. |
| `kind` | `normal` | A normal driver. |
| `needs` | `dma` | Granted only when DMA is isolated. |

`Start` needs the bus channel, a `DMA` resource, and a bulk IN and a bulk OUT endpoint in the interface's description, or it fails with `INVALID_ARGS`; it fails with `PEER_CLOSED` when the host process does not answer. The package is `image = "boot"`, built on `mikros-rt` without the standard library, with the modules `bot` (the transport), `unit` (a logical unit and its SCSI commands) and `lock`.

### Units

A unit is a logical unit number from 0 to the count that Get Max LUN reports plus 1, or 1 unit when the device stalls the request. The driver probes a unit with INQUIRY (36 bytes): a unit whose peripheral device type is not direct access (0) is ignored. It then sends TEST UNIT READY every 100 ms until the unit is ready, reads the capacity with READ CAPACITY (16) and, when that fails, READ CAPACITY (10), and reads the mode parameter header with MODE SENSE (6) for the write protect bit. A unit whose block size is not a power of two of at least 512 is ignored.

The unit's `BlockInfo`: flags `REMOVABLE` and `FLUSH`, and `READ_ONLY` when the unit is write protected; `max_transfer_blocks` is 1 MiB divided by the block size; the model is the INQUIRY vendor and product strings; the serial number is the interface's. There is no `DISCARD` and no `FUA`. The device added has the name `disk-<lun>`, the ID `storage:disk` and the properties `serial` and `removable` (`true`), with no `location`.

The disk has no bus transaction initiator. Its `Block` buffers are pinned memory objects, and each transfer hands the buffer's memory object to the xHCI driver, which pins the pages for the controller.

## Behavior

### Commands

The Bulk-Only Transport sends one command at a time, ordered by a lock: a command block wrapper (31 bytes, signature `USBC`), the data stage on the bulk endpoint if there is one, and a command status wrapper (13 bytes, signature `USBS`). The wrappers and the driver's own data use a page of pinned memory: the wrapper at offset 0, the status at 64 and data from offset 1024, at most 3072 bytes.

| Operation | Command |
|---|---|
| Read | READ (10), or READ (16) when the last block is above `0xFFFFFFFF`. |
| Write | WRITE (10), or WRITE (16) likewise. |
| Flush, and a write with `fua` | SYNCHRONIZE CACHE (10); a unit that answers with the sense key illegal request has nothing to write back, which counts as success. |
| Discard | `NOT_SUPPORTED`. |

A read or write must move exactly the bytes asked for, or it fails with `INTERNAL`.

A command that fails, with a status wrapper that says so, has its sense data read with REQUEST SENSE, and fails with the sense key. A unit attention (key 6) sends the command again, up to 3 times. A command may take at most 20 s.

### Errors and recovery

- A stalled data stage has the endpoint's halt cleared. An invalid status wrapper, or a transfer that fails, leads to the reset recovery: a Bulk-Only Mass Storage Reset and clearing the halts of both bulk endpoints.
- A transfer that timed out is sent again, up to 2 times; after that the reset recovery follows and the command fails with `INTERNAL`.
- A command whose interface channel closed without a reply, as when the xHCI driver ended, waits up to 15 s for a new channel from `Reconnect` and goes again on it, up to 3 channels, because the device manager keeps a restarted driver's children for 10 s. A device that is gone fails its commands at once with `PEER_CLOSED`.

### Serving

`ConnectChild` waits up to 5 s for the disk of the device, polling every 10 ms, because the device manager may ask before the driver has the ID from `AddDevice`; it replies `NOT_FOUND` after the wait. It then serves `Block` on the channel.

`Stop` replies and the process exits with code 0. `Reconnect` replaces the interface channel and replies `BAD_STATE` before a start. A second `Start` gets `BAD_STATE`. `ResetChild` and `PrepareShutdown` fail with `NOT_SUPPORTED`.

## Invariants

- One command is on the bulk endpoints at a time.
- A command that goes again after a new channel, a unit attention or a resend is the same command, with the same data.

Deliberately absent: other transports and command sets, discard and forced unit access as commands, a bus transaction initiator, and logical units that are not direct access disks.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| `Start` fails | No bus channel, no `DMA` resource, or no bulk endpoints | `INVALID_ARGS`. | None. |
| A unit is not added | It is not a disk, has an unusable block size, or a probe fails | It is ignored, or logged as `usb-storage: unit N failed`. | None. |
| A command fails | The device reports an error | The sense key as the status, `INTERNAL` otherwise. | The caller repeats. |
| The device goes | It is unplugged | `PEER_CLOSED` at once. | None. |
| The host process ends | The xHCI driver restarts | The command waits for a new channel, up to 15 s. | `Reconnect` brings it. |

## Security considerations

- The driver's buffers are pinned memory objects that it hands to the xHCI driver with each transfer, which pins only the pages of that transfer.
- A write-protected unit is read-only through the shared code, whatever the connection asks.
