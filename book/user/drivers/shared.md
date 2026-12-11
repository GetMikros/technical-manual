---
title: Shared driver code
description: The code that several drivers share, with the cards of what it serves. The block protocols of the storage drivers, the virtio transport, and the input devices of the keyboard and mouse drivers.
---

## Overview

Some behavior belongs to more than one driver: it lives in libraries under `user/lib`, which each driver links. This page describes it once, with the cards of the protocols it serves, so that the pages of the drivers say only what is theirs. It covers the storage code (`mikros-storage`), the virtio transport (`mikros-virtio`) and the input devices (`mikros-evdev` and `mikros-inputdev`). The GPU device library and the FAT file server are described with their drivers, on [the display drivers page](display/index.md) and [the file system drivers page](filesystems/index.md).

The page depends on the [PCI bus driver](platform/pcibus/index.md), through which every PCI driver reaches its function, and on the [device manager](../services/devicemgr/index.md), which publishes the services.

## Storage code

### What the library gives a disk driver

A disk driver implements the trait `Disk` for each disk it drives: the `BlockInfo` it reports, the `DMA` resource and the bus transaction initiator (BTI) from which buffers are made and pinned, whether buffers must be below 4 GiB, and its transfers (reads and writes of the pages at physical addresses, a flush and a discard). It makes a `Writer` for the disk, and calls `serve_bus` for each bus channel that `ConnectChild` gives and `serve_provider` for the provider that it publishes with the class `storage`. The disk drivers are [AHCI](storage/ahci/index.md), [NVMe](storage/nvme/index.md), [virtio block](storage/virtioblk/index.md) and [USB storage](storage/usbstorage/index.md), and the [partition driver](storage/partition/index.md) forwards the same protocol for a partition.

A disk that has no BTI, as a USB storage disk, has buffers that are pinned memory objects made from the `DMA` resource, and its transfers move the data of the memory object instead of physical pages.

### Connections

| Kind | Made by | Writable | Buffers |
|---|---|---|---|
| Bus connection | `ConnectChild`, on the bus channel | Yes, unless the disk is read-only | No limit. May take the writable lock. |
| Raw connection | `BlockDevice.Open` on the raw access service | Only when opened with `writable` and the disk is not read-only | At most 64 MiB. Cannot take the writable lock. |

Each request of a connection runs as a task of its own, so that many may be outstanding. The buffers of a connection and its writable lock go when it closes.

### Writable access

A disk has two kinds of writable access: the writable lock of a bus connection, and one writable raw connection opened with `Open`. At most one raw connection is writable at a time, and none while a bus connection holds the lock; bus connections may hold the lock together, and a writable raw connection cannot open while any holds it. The lock is counted, so that the driver of a partition can take it for each of its partitions' connections.

### `Block`

All methods return `mikros.base.Status` errors. A method that makes a transfer is checked against the disk, the buffer and the connection before the disk driver is asked, as the errors say.

#### `GetInfo`

| Part | Value |
|---|---|
| Ordinal | 1 |
| Reply | `info`: `block_size` u32, `block_count` u64, `max_transfer_blocks` u32, `flags`, `model` (64 bytes), `serial` (64 bytes) |
| Errors | none |

The flags: `READ_ONLY` 1, `REMOVABLE` 2, `FLUSH` 4 (the disk has a volatile cache), `DISCARD` 8 and `FUA` 16 (forced unit access writes).

#### `CreateBuffer`

| Part | Value |
|---|---|
| Ordinal | 2 |
| Request | `size` u64 |
| Reply | `buffer` u32, `memory` handle |

| Error | Condition | State |
|---|---|---|
| `INVALID_ARGS` | `size` is 0. | Nothing changed. |
| `NO_RESOURCES` | `size` rounded up to a page overflows, or a raw connection's buffers would exceed 64 MiB, or pinning fails. | Nothing changed. |
| Other | The memory could not be made, pinned or duplicated. | Nothing changed. |

The size is rounded up to a page. The buffer is pinned memory that the disk reaches by DMA, below 4 GiB for a disk that cannot address more, and the handle is a duplicate with `DUPLICATE`, `TRANSFER`, `READ`, `WRITE`, `MAP` and `INSPECT`. Buffer IDs count up from 0 on the connection, wrapping at the end of `u32`.

#### `DestroyBuffer`

| Part | Value |
|---|---|
| Ordinal | 3 |
| Request | `buffer` u32 |
| Reply | none (a request with no reply) |

The buffer is unpinned and its memory freed when the last handle goes. An unknown ID is ignored. A buffer pinned before an unconfirmed reset of the device is closed into the quarantine and not unpinned.

#### `Read` and `Write`

| Part | Value |
|---|---|
| Ordinals | `Read` 4, `Write` 5 |
| Request | `buffer` u32, `offset` u64, `block` u64, `count` u32; `Write` also `fua` bool |
| Reply | none |

| Error | Condition | State |
|---|---|---|
| `INVALID_ARGS` | `count` is 0 or above `max_transfer_blocks`, `offset` is not a multiple of 4, or the buffer is not the connection's. | Nothing read or written. |
| `OUT_OF_RANGE` | The blocks are beyond the disk, or `offset` plus the bytes is beyond the buffer. | Nothing read or written. |
| `ACCESS_DENIED` | `Write` on a read-only connection or disk. | Nothing written. |
| The disk's status | The disk driver's transfer failed, typically `IO` or `INTERNAL`. | The blocks may be partly written. |

The data is moved between the disk and the buffer at `offset`: `count` blocks of `block_size` bytes. A write with `fua` is on stable storage when it completes, as the disk driver does it (with forced unit access, or followed by a flush).

#### `Flush`

| Part | Value |
|---|---|
| Ordinal | 6 |
| Errors | The disk's. |

Puts every completed write on stable storage.

#### `Discard`

| Part | Value |
|---|---|
| Ordinal | 7 |
| Request | `block` u64, `count` u64 |

| Error | Condition | State |
|---|---|---|
| `ACCESS_DENIED` | The connection or disk is read-only. | Nothing discarded. |
| `NOT_SUPPORTED` | The disk does not report `DISCARD`. | Nothing discarded. |
| `INVALID_ARGS` | `count` is 0. | Nothing discarded. |
| `OUT_OF_RANGE` | The blocks are beyond the disk. | Nothing discarded. |

#### `LockWritable` and `UnlockWritable`

| Part | Value |
|---|---|
| Ordinals | `LockWritable` 8, `UnlockWritable` 9 (no reply) |

| Error | Condition | State |
|---|---|---|
| `ACCESS_DENIED` | `LockWritable` on a raw connection. | Nothing changed. |
| `ALREADY_EXISTS` | A writable raw connection is open. | Nothing changed. |

A bus connection that holds the lock takes it again with `OK` and no second count. The lock ends with `UnlockWritable` or when the connection closes.

### `BlockDevice`

The raw access service: `device.storage`, of the service class `storage`, which a driver publishes for each disk and partition. A connection for any other protocol name is closed.

| Part | Value |
|---|---|
| `Open` ordinal | 1 |
| Request | `block` server end of `Block`, `writable` bool |
| Reply | none |

| Error | Condition | State |
|---|---|---|
| `ALREADY_EXISTS` | `writable` is true while another writable raw connection is open or a bus connection holds the lock. | Nothing changed. |

The server serves `Block` on the channel it was given. Each connection to the service may `Open` more than once.

### Disk properties

A controller driver adds a disk device with two properties: `serial`, the serial number from `BlockInfo`, and `removable`, `true` when the flags have `REMOVABLE`.

### Pinned memory

| Piece | What it is |
|---|---|
| `pinned(dma, bti, size)` | A pinned memory object of `size` bytes made from the `DMA` resource, pinned through the BTI for the device to read and write. With a `below_4g` option, the memory lies below 4 GiB. |
| `Contiguous` | Physically contiguous memory, from the `DMA` resource and pinned through the BTI, which the driver maps and the device reaches; with typed reads and writes of 8 to 64 bits, `physical(offset)` and `zero`. |
| `Mmio` | A range of a BAR mapped uncached into the driver, with 32- and 64-bit reads and writes. |
| `PciBus` | The driver's client of its function's `mikros.pci.Device` channel, which `Reconnect` replaces when the PCI bus driver restarts. |
| `Unconfirmed` and `Mark` | A count of the resets of a device whose stop it did not confirm, and a mark taken when memory is pinned. A driver that asks for its device's reset because the device did not confirm a stop counts the reset as the confirmation, but a device that ignored the stop may also ignore the reset and go on with its commands, so memory that was pinned before such a reset is closed into the quarantine rather than unpinned, and never reused; the bus driver releases the quarantine at the next reset of the device, once bus mastering is off. |

## Virtio transport

The library `mikros-virtio` is what the [virtio block driver](storage/virtioblk/index.md) and the [virtio GPU driver](display/virtiogpu/index.md) use to drive a modern virtio PCI device. A driver calls `Transport::start` with the function's bus channel, the `DMA` resource, the features it implements and the number of virtqueues.

### Initialization

1. The library finds the device's configuration structures through its virtio vendor-specific PCI capabilities, using the first capability of each type (the common configuration, the notifications, the ISR status and the device configuration), and maps them. A missing structure fails with `MissingStructure`.
2. It enables bus mastering and gets the function's BTI.
3. It resets the device, waiting at most 1 s; a device that does not finish fails with `ResetTimedOut`.
4. It sets `ACKNOWLEDGE` and `DRIVER`, negotiates the features, sets `FEATURES_OK` and checks that the device kept it (`FeaturesRefused` otherwise). `VERSION_1` (bit 32) must be offered (`NotModern` otherwise). The library accepts the features that both the device offers and the driver asks for, and never `ACCESS_PLATFORM` (bit 33) or `RING_PACKED` (bit 34).
5. It takes the interrupts: `EnableMsi` with one vector for configuration changes and one for each queue, the last shared by the remaining queues when there are fewer, or the INTx event when `EnableMsi` fails.
6. It sets up each queue: the device's maximum size, at most 256 and rounded down to a power of two, in one contiguous pinned memory object with the descriptor table, the available ring and the used ring (each aligned to 4 bytes); a queue of size 0 fails with `NoQueue`.
7. It sets `DRIVER_OK`. A step that fails after the reset sets `FAILED`.

### Queues

A split virtqueue takes a request as a chain of buffers, each a physical address, a length and whether the device writes it; `submit` puts the chain on the queue, notifies the device unless it asked for no notifications, waits for the device to return it and gives the number of bytes the device wrote. A request waits for free descriptors when there are too few. The descriptors of a request stay taken until its task has the length the device wrote, so that no other request reuses its head meanwhile, or until the device returns it if its task went.

### Other

`config_changes` and `config_changed` let a driver wait for the device's configuration changes; `read_config` reads the device configuration; `reconnect` replaces the bus channel, and the INTx task waits 10 ms after a failed acknowledgement for it; `stop` resets the device. A start that fails reports `Bus(status)` for a refusal of the bus driver, `Channel` for a failed channel, and `Kernel(status)` for a system call.

## Input devices

The library `mikros-inputdev`, with the event model of `mikros-evdev`, publishes the keyboards, mice and pointers of the [PS/2 driver](input/ps2/index.md) and the [USB HID driver](input/usbhid/index.md). A driver makes an `InputDevice` for each device with its description and a `Backend` that sets LEDs, publishes it with `PublishService` as the class `input`, and reports each group of events.

### Events

An event is the monotonic time at which the driver received the report, a type, a code and a value, as in the evdev model of Linux: types `EV_SYN`, `EV_KEY`, `EV_REL`, `EV_ABS` and `EV_LED`, keys numbered up to `KEY_MAX`, relative axes `REL_X`, `REL_Y`, `REL_WHEEL` and `REL_HWHEEL`, and LED codes. A group is the events of one report, ending with `SYN_REPORT`. The library keeps the state of the device as its events leave it: the keys held down, the LEDs lit and the values of the absolute axes.

A `Stream` sends groups to the reader, each group whole. A group that cannot be sent is lost, with the groups after it, until one can be sent again; before that one, the reader is sent `SYN_DROPPED` alone, and then reads `GetState` to find what the device holds now. A group is cut to 1024 events.

### `Input`

The service `device.input` of the class `input`; a connection for any other protocol name is closed.

| Part | Value |
|---|---|
| `Open` ordinal | 1 |
| Request | `device` server end of `Device`, `revoke` optional event with `WAIT` |
| Reply | none |
| Access | The policy names `mikros_inputdev::serve_input`: one reader at a time. |

| Error | Condition | State |
|---|---|---|
| `ALREADY_EXISTS` | A reader has the device open. | Nothing changed. |

The reader's place is taken before the connection is first served, so the next `Open` is refused. The connection ends when the reader closes it, or when the `revoke` event is signaled, and the place is free again.

### `Device`

| Method | Ordinal | Request | Reply | Errors |
|---|---|---|---|---|
| `GetInfo` | 1 | none | `info`: `name` (128 bytes), `bus` (`UNKNOWN` 0, `PS2` 1, `USB` 2, `VIRTUAL` 3, `BLUETOOTH` 4, `I2C` 5), `vendor` u16, `product` u16, `version` u16, `event_types` u32, `keys` (96 bytes of bitmap), `relative_axes` u16, up to 64 `absolute_axes` (`code`, `minimum`, `maximum`, `resolution`), `leds` u16 | none |
| `GetState` | 2 | none | `keys` (96 bytes), `leds` u16, up to 64 `absolute` (`code`, `value`) | none |
| `SetLeds` | 3 | `leds` u16 | none | `NOT_SUPPORTED` when the device has no LEDs; the backend's status |
| `OnEvents` | 4 | an event: up to 1024 `events` (`timestamp`, `type`, `code`, `value`) | | |
| `Rumble` | 5 | `strong` u16, `weak` u16, `duration` | none | `NOT_SUPPORTED`: no driver drives vibration motors |

`SetLeds` keeps only the bits of the LEDs that the device has, bit `n` standing for LED code `n`, and records them as the device's state when the backend succeeded.
