---
title: AHCI driver
description: The AHCI driver takes a SATA host controller over from firmware, starts its ports, identifies the SATA disks on them, and serves each disk as a block device with a raw access service.
---

## Overview

The AHCI driver drives a PCI function of class `010601`, an AHCI SATA host bus adapter (HBA). `Start` takes the HBA over from firmware, resets it, sets up and starts each port that it implements, and identifies the SATA disks on the ports. It adds each disk with 48-bit addressing as a child device `disk-<port>` with the hardware ID `storage:disk`, serves `mikros.storage.Block` for it on the bus channel that `ConnectChild` gives, and publishes its raw access service of the class `storage`. The [partition driver](../partition/index.md) is the usual client of a disk's `Block`.

The driver depends on the [PCI bus driver](../../platform/pcibus/index.md) for the HBA's register BAR, its interrupt and DMA, on the [device manager](../../../services/devicemgr/index.md) for the devices it adds and the `DMA` resource, and on the [shared storage code](../../shared.md) for the `Block` protocol, the pinned memory and the raw access service. The [reference](reference.md) has its limits.

## Model

### The device and the manifest

| Key | Value | Effect |
|---|---|---|
| `match` | `pci:c010601` | A PCI function of class 01, subclass 06, programming interface 01. |
| `kind` | `normal` | A normal driver. |
| `needs` | `dma` | Granted only when DMA is isolated. |

`Start` needs the bus channel and a `DMA` resource (kind 4), or it fails with `INVALID_ARGS`. The package is `image = "boot"`, built on `mikros-rt` without the standard library, with the module `ata` (the ATA commands and the identify data, which the host tests check) and, on Mikros only, `driver` with `hba`, `port` and `disk`.

### Disks

A disk is a SATA device on a port, with the signature `0x00000101`, a connection established and the active power state. A disk is used only when IDENTIFY DEVICE reports 48-bit addressing and a logical sector size that is a power of two of at least 512 bytes. A disk that fails either is skipped. The block size is the logical sector size and the block count the number of sectors.

The disk's `BlockInfo` has the flags `FLUSH` when the disk has a volatile write cache, `DISCARD` when it supports TRIM, and `FUA` when it supports forced unit access. `max_transfer_blocks` is the least of 65536 sectors and what one command table describes: 263 pages of data, as a command table has 264 physical region descriptor (PRD) entries and a transfer that is not page aligned touches one more page than its length fills. `READ_ONLY` and `REMOVABLE` are never set. The model and serial number are the IDENTIFY DEVICE strings, with the bytes of each word swapped back and the trailing spaces removed.

The device added for a disk has the name `disk-<port>`, the ID `storage:disk` and the properties `serial`, `removable` (`false`) and `location`, `sata-<port>`.

## Behavior

### Start

```mermaid
flowchart TD
    A["Start with the bus channel and the DMA resource"] --> B["Map BAR 5, bus mastering, the BTI"]
    B --> C["Take the HBA over from firmware"]
    C --> D["Reset the HBA"]
    D -- "times out" --> X1["INTERNAL"]
    D --> E["Set up each implemented port"]
    E -- "times out" --> X1
    E --> F["Wait for the links, start the ports"]
    F --> G["One MSI, or the INTx event; the timeout watch"]
    G --> H["Enable interrupts, identify each disk"]
    H --> I["Reply OK"]
    I --> J["Add the devices, publish the raw access service"]
```

The take-over uses BIOS/OS handoff when the HBA supports it (`CAP2.BOH`): the driver sets `BOHC.OOS` and waits at most 2 s for the firmware to stop using the HBA, and goes on if it does not. The reset sets `GHC.AE`, then `GHC.HR`, waits at most 1 s, and sets `GHC.AE` again. The buffers of the driver are below 4 GiB when the HBA lacks 64-bit addressing.

For each port of the `PI` register, the driver gives the port memory for its command list (1 KiB), received FIS area and command tables, stops it, programs the base addresses, clears its errors and interrupts, enables FIS reception and the interrupts that it handles, and powers it up when the HBA has staggered spin-up. It then waits at most 1 s for all ports to have a connection, and starts each port once its device is not busy; a port whose device stays busy for 1 s is left stopped. The driver takes one message-signaled interrupt, or else the INTx event, and each interrupt looks at the ports that `IS` names: it clears `PxIS` and then the port's bit of `IS`, completes the commands that are done, and recovers a port that reported an error. The identify is a page of data read with IDENTIFY DEVICE on each port that has a disk. With native command queuing in both the HBA and the disk, reads and writes are queued, with the queue depth that the disk reports.

`Start` replies when the identify is done. A task then adds the device of each disk with `AddDevice`, publishes a provider of the class `storage` for each and serves it, and keeps the device manager's channel open for as long as the driver runs. A `ConnectChild` for a disk waits until the devices are added.

### Reading and writing

A read or write of `count` sectors from `block` becomes one command: READ DMA EXT or WRITE DMA EXT, or READ FPDMA QUEUED and WRITE FPDMA QUEUED when queued. A write with `fua` uses WRITE DMA FUA EXT, or the FUA bit of the queued write, when the disk supports it, and is otherwise followed by a FLUSH CACHE EXT. The command table describes the buffer's pages, at most 264 PRD entries; the offset in the buffer must be even and the length a multiple of the sector size. `Flush` is FLUSH CACHE EXT. `Discard` sends DATA SET MANAGEMENT with the TRIM bit, with as many commands as the LBA ranges need: a range has at most `0xFFFF` sectors, and a page of ranges holds 8 bytes each.

### Errors and recovery

A port that reports a fatal error (task file, host bus or interface) fails its outstanding commands and is recovered: it is stopped, reset with COMRESET through `PxSCTL`, and set up and started again.

The driver watches each port once a second. A command that has not completed in 30 s makes the driver reset the port and issue the outstanding commands again, and once the same command has taken that long three times, fail all the port's commands and reset the port.

When a port does not confirm that it stopped within 5 s, the driver asks the device manager to reset the function, which counts as the confirmation. It then counts the reset as unconfirmed: the memory that was pinned for the disk before is not unpinned but closed into the quarantine, so that a controller that ignored the stop cannot write to memory that was reused, and the port's command memory is replaced with new memory.

### Ending

`Stop` flushes each disk that has a volatile write cache with FLUSH CACHE EXT, waiting for it, stops every port, replies and exits with code 0. `Reconnect` replaces the bus channel and replies `BAD_STATE` before a start. `ResetChild` and `PrepareShutdown` fail with `NOT_SUPPORTED`; `ConnectChild` fails with `BAD_STATE` before a start and `NOT_FOUND` for a device that is not a disk of the driver.

## Invariants

- The driver issues a command only on a port that is started, and a non-queued command has the port to itself.
- Memory that was pinned for a disk before an unconfirmed reset is never reused.
- A disk is served only after its device was added, and every disk with 48-bit addressing has a device.

Deliberately absent: ATAPI devices and port multipliers (a port that is not a SATA disk is ignored), 28-bit addressing, hot plug, and partial reads of the identify data.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| `Start` fails | No bus channel or no `DMA` resource | `INVALID_ARGS`. | None. |
| The HBA does not come up | The reset or a port's setup times out | `INTERNAL`. | None. |
| A disk is not used | It has no 48-bit addressing, or a sector size that is not a power of two of 512 or more | No device is added for it. | None. |
| A command errors | The port reports a fatal error | The port's commands fail, and the port is reset and started again. | The caller repeats. |
| A command is too slow | It takes 30 s | The port is reset and the commands are issued again; the third time, they fail. | The caller repeats. |
| A port does not stop | It does not clear `ST` in 5 s | The function is reset, memory is replaced and quarantined. | None. |

## Security considerations

- The HBA reads and writes only memory that the driver pinned for it with the function's bus transaction initiator, and the driver needs `dma`, so it runs only when an IOMMU isolates DMA.
- The driver serves `Block` only on the channels that the device manager gives and on the raw access service, whose connections the directory makes; writable access is limited as [the shared storage code](../../shared.md) says.
