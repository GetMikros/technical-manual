---
title: NVMe driver
description: The NVMe driver brings up an NVMe controller with one admin and one I/O queue pair, and serves each active namespace with 512- or 4096-byte blocks as a block device with a raw access service.
---

## Overview

The NVMe driver drives a PCI function of class `010802`, an NVM Express controller. `Start` brings the controller up with one admin queue pair and one I/O queue pair, identifies it and its active namespaces, and adds each namespace that has 512- or 4096-byte blocks and no metadata as a child device `disk-<nsid>` with the hardware ID `storage:disk`. It serves `mikros.storage.Block` for a namespace on the bus channel that `ConnectChild` gives, and publishes the namespace's raw access service of the class `storage`. The [partition driver](../partition/index.md) is the usual client.

It depends on the [PCI bus driver](../../platform/pcibus/index.md) for the controller's BAR 0, its interrupts and DMA, on the [device manager](../../../services/devicemgr/index.md) for devices and the `DMA` resource, and on the [shared storage code](../../shared.md) for the `Block` protocol. The [reference](reference.md) has its limits.

## Model

### The device and the manifest

| Key | Value | Effect |
|---|---|---|
| `match` | `pci:c010802` | A PCI function of class 01, subclass 08, programming interface 02. |
| `kind` | `normal` | A normal driver. |
| `needs` | `dma` | Granted only when DMA is isolated. |

`Start` needs the bus channel and a `DMA` resource, or it fails with `INVALID_ARGS`. The package is `image = "boot"`, built on `mikros-rt` without the standard library, with the module `command` (the submission queue entries, which the host tests check) and, on Mikros only, `driver` with `controller`, `queue`, `regs` and `namespace`.

### Namespaces

A namespace is an active namespace that `Identify` lists, 1024 identifiers at a time. Its data size is the size of the current LBA format and its block count the namespace size. A namespace whose data size is not 512 or 4096, or that has metadata bytes, is skipped and logged as `nvme: skipping namespace N: ...`.

A namespace's `BlockInfo`: `FUA` always, `FLUSH` when the controller has a volatile write cache, `DISCARD` when it supports Dataset Management. The model and serial number are the controller's, from Identify Controller. `max_transfer_blocks` is the controller's largest transfer divided by the block size, at least 1 and at most 65536, and the largest transfer is the smaller of 2 MiB and the controller's `MDTS` limit, which counts in units of the smallest memory page size (an `MDTS` of 0 sets no limit of its own). The device added for a namespace has the name `disk-<nsid>`, the ID `storage:disk` and the properties `serial`, `removable` (`false`) and `location`, `nvme-<nsid>`.

## Behavior

### Start

```mermaid
flowchart TD
    A["Start with the bus channel and the DMA resource"] --> B["Map BAR 0, bus mastering, the BTI"]
    B --> C["Disable the controller"]
    C -- "times out" --> X1["INTERNAL"]
    C --> D["Admin queue pair of 32 entries, I/O queue pair"]
    D --> E["Take the interrupts, enable the controller"]
    E -- "times out" --> X1
    E --> F["Identify the controller"]
    F --> G["Create the I/O completion queue, then submission queue"]
    G --> H["Identify the active namespaces"]
    H --> I["Reply OK"]
    I --> J["Add the devices, publish the raw access service"]
```

The controller is disabled by clearing `CC.EN` and waiting for `CSTS.RDY` to clear, for at most the time that `CAP.TO` gives. The admin queue pair has 32 entries, and the I/O pair the controller's largest queue (`CAP.MQES` plus 1) or 1024 entries, whichever is less. The driver asks for one I/O queue with Set Features and creates the completion queue and then the submission queue. Submission entries are 64 bytes, completion entries 16 bytes; at most one entry fewer than the queue size is in flight, so the submission queue never fills, and a phase tag tells new completions from old ones. The `CC` register selects the NVM command set and 4 KiB pages. The driver enables the controller and waits for `CSTS.RDY`.

The interrupts: one per completion queue through `EnableMsi`, the I/O queue sharing the admin queue's when there is only one, or else the INTx event. A message-signaled interrupt is acknowledged before the completion queues are processed, and the INTx event after.

`Start` replies when the namespaces are identified, and a task adds the devices and publishes the services, as for the [AHCI driver](../ahci/index.md). A `ConnectChild` waits until the devices are added.

### Reading, writing and the rest

A read or write is one Read or Write command with the physical region page (PRP) entries of the buffer: the first entry at the offset in the first page, the second entry the next page when two pages are touched, and a PRP list in a page of the driver's for more. A write with `fua` sets the Force Unit Access bit. The offset in the buffer must be a multiple of 4. Flush is the Flush command, and Discard is Dataset Management with the deallocate attribute, up to 256 ranges of up to `0xFFFFFFFF` blocks in each command, as many commands as the ranges need. A command that fails is `INTERNAL`, whatever the status that the controller gave.

### Timeouts and reset

The driver looks for commands in flight for longer than 30 s once a second. It sends an Abort command for each one, and resets the controller when the Abort fails, does not report the command aborted, does not complete in 30 s itself, or the command has not completed 30 s after it was aborted.

A reset disables the controller, waiting at most 5 s; if it does not stop, the driver counts the reset as unconfirmed, as the AHCI driver does, and asks the device manager to reset the function. It then fails every command in flight, enables the controller again and creates the I/O queues again. A controller whose I/O queues cannot be brought back is marked as failed, and every later transfer fails with `INTERNAL`.

### Ending

`Stop` asks the controller for a normal shutdown through `CC.SHN` and waits until `CSTS.SHST` says it is complete, replies and exits with code 0. `Reconnect` replaces the bus channel and replies `BAD_STATE` before a start. `ResetChild` and `PrepareShutdown` fail with `NOT_SUPPORTED`; `ConnectChild` fails with `BAD_STATE` before a start and `NOT_FOUND` for a device that is not a namespace of the driver.

## Invariants

- At most one entry fewer than a queue holds is in flight, so the queue never fills.
- A command ID is free again only when its completion was taken.
- Memory that was pinned for the controller before an unconfirmed reset is never reused.

Deliberately absent: more than one I/O queue pair, namespaces with metadata or other block sizes, namespace management, and the other NVM commands.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| `Start` fails | No bus channel or no `DMA` resource | `INVALID_ARGS`. | None. |
| The controller does not come up | It does not disable or enable in time, or a queue cannot be created | `INTERNAL`. | None. |
| A namespace is skipped | A block size other than 512 and 4096, or metadata | Logged; no device. | None. |
| A command is too slow | It takes 30 s | An Abort is sent; the controller is reset if that fails. | The caller repeats. |
| The controller fails | A reset cannot bring the I/O queues back | Every transfer fails with `INTERNAL`. | None. |

## Security considerations

- The controller reads and writes only the pages that the driver pinned for it with the function's bus transaction initiator, and the driver needs `dma`.
- Writable access to a namespace is limited as [the shared storage code](../../shared.md) says.
