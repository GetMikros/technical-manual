---
title: Devices reference
description: Eight calls make resources, interrupt objects, bus transaction initiators and pins. This page lists each with its errors, and the kinds, options, limits, costs and message layouts they use.
---

## Overview

The calls that give a process access to devices: `resource_create`, `interrupt_create`, `interrupt_create_msi`, `interrupt_ack`, `bti_create`, `bti_pin`, `pmt_unpin` and `bti_release_quarantine`. [Devices](index.md) explains how they fit together. Before a handler runs, the generated dispatch checks each handle argument, as [Objects and handles](../objects/reference.md#overview) says. A call that writes its output makes it writable first, which can wait for a pager and can fail, as [Syscall interface](../syscalls/index.md#the-checks-of-the-dispatch) says. The tables below name that failure only where it needs a row of its own, as the row `ACCESS_DENIED, NO_RESOURCES or NO_MEMORY` for `out`.

A resource handle needs `MANAGE` for every call here. Every call that makes a handle also charges the caller's budget a handle slot, `SLOT_COST`, when the handle table has no free slot, as [Objects and handles](../objects/reference.md#handles) says, besides the cost of the object. The calls that make an object give its handle the default rights of its type: `DUPLICATE`, `TRANSFER`, `MANAGE` and `INSPECT` for a resource and a BTI, `DUPLICATE`, `TRANSFER`, `WRITE`, `WAIT` and `INSPECT` for an interrupt object, and `MANAGE` and `INSPECT` only for a PMT.

## Operations

### `resource_create`

```text
resource_create(
    parent: Handle,
    kind: u32,
    base: u64,
    size: u64,
    options: u32,
    out: *mut Handle,
) -> Status
```

Syscall number 43.

| Field | Value |
|---|---|
| Parameters | `kind` is a kind from 1 to 10, as [Resource kinds](#resource-kinds) lists. `base` and `size` give the range, and are both 0 for a kind with no range. `options` is 0 or `SHARED`. `out` receives the handle. |
| Rights | `MANAGE` on `parent`, which must be a resource. |
| Blocks | Only to make `out` writable. |
| Effects | A resource with the kind, range and options, whose parent is `parent`. It costs the size of its record and of its entry in the list of all resources, charged to the caller's budget until the resource is destroyed. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `out` is not in the user address range; or `kind` is not from 1 to 10; or `parent` is neither the root nor of the same kind; or the size is 0 for a kind with a range, or `base` or `size` is not 0 for a kind with none; or `options` has a bit other than `SHARED`. | Nothing changed. |
| `OUT_OF_RANGE` | `base + size` overflows; or a `PRIORITY` range ends above 32; or an `IOPORT` range ends above `0x10000`; or `parent` is not the root and the range is not inside its range. | Nothing changed. |
| `NOT_SUPPORTED` | `kind` is `DIAG` and the kernel is not a diagnostic build. | Nothing changed. |
| `ACCESS_DENIED` | The range of a kind with a range overlaps a range that the kernel reserves. | Nothing changed. |
| `ALREADY_EXISTS` | A live resource of the same kind overlaps the range, except a `PRIORITY` one, unless both are `SHARED` or the live one is `parent` or its ancestor. | Nothing changed. |
| `NO_MEMORY` or `NO_RESOURCES` | The kernel cannot make room for the resource, or its cost exceeds a limit of the caller's budget. | Nothing changed. |
| `ACCESS_DENIED`, `NO_RESOURCES` or `NO_MEMORY` | `out` cannot be made writable, or the handle cannot be inserted. | Nothing changed; the new resource is destroyed and its charge released. |

### `interrupt_create`

```text
interrupt_create(
    resource: Handle,
    irq: u32,
    options: u32,
    out: *mut Handle,
) -> Status
```

Syscall number 95.

| Field | Value |
|---|---|
| Parameters | `irq` is the global system interrupt number, which the kernel uses as the input number of the I/O APIC that has it. `options` has the bits `LEVEL` and `ACTIVE_LOW`, as [Interrupt options](#interrupt-options) says. `out` receives the handle. |
| Rights | `MANAGE` on `resource`, which must grant `IRQ` for the number, so be the root or an `IRQ` resource that covers it. |
| Blocks | Only to make `out` writable. |
| Effects | An interrupt object with the first free device vector. The line is routed to the boot processor with that vector and unmasked. The object costs the size of its record in the caller's budget until it is destroyed. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | `resource` does not grant `IRQ` for `irq`. This is checked before the other arguments. | Nothing changed. |
| `INVALID_ARGS` | `out` is not in the user address range, or `options` has a bit other than `LEVEL` and `ACTIVE_LOW`. | Nothing changed. |
| `NO_RESOURCES` | The cost exceeds a limit of the caller's budget, or no device vector is free. | Nothing changed. |
| `ALREADY_EXISTS` | An interrupt object exists for `irq`. | Nothing changed. |
| `NOT_FOUND` | No I/O APIC handles `irq`. | Nothing changed. |

The checks come in this order: the budget, an existing object for `irq`, a free vector, and last the I/O APIC, so an unknown line with no free vector or no budget gives `NO_RESOURCES`, and one with an existing object cannot give `NOT_FOUND`.
| `NOT_SUPPORTED` | Interrupts are remapped and the ACPI tables give no requester ID for the I/O APIC, or, with AMD-Vi remapping, no unit covers it. | Nothing changed, except that on VT-d a failure of a remapping entry in a later unit can leave entries that earlier units already took. |
| `ACCESS_DENIED`, `NO_RESOURCES` or `NO_MEMORY` | `out` cannot be made writable, or the handle cannot be inserted. | Nothing changed. |

### `interrupt_create_msi`

```text
interrupt_create_msi(
    resource: Handle,
    bti: Handle,
    count: u32,
    options: u32,
    out: *mut Handle,
    messages: *mut u8,
) -> Status
```

Syscall number 97.

| Field | Value |
|---|---|
| Parameters | `count` is the number of interrupt objects, from 1 to `MSI_MAX`. `options` must be 0. `out` receives `count` handles, 4 bytes each. `messages` receives `count` records of 16 bytes, as [Message records](#message-records) lists. |
| Rights | `MANAGE` on `resource`, which must grant `MSI`, so be the root or an `MSI` resource. `MANAGE` on `bti`, whose requester ID is the source of the messages. |
| Blocks | Only to make `out` and `messages` writable. |
| Effects | `count` interrupt objects, each in a free device vector, with no line. With VT-d remapping each vector's remapping entry accepts messages from the BTI's requester ID, and with AMD-Vi remapping the entry is in that device's table. The objects cost the size of their records, `count` times, in the caller's budget. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | `resource` does not grant `MSI`. | Nothing changed. |
| `INVALID_ARGS` | `options` is not 0, `count` is 0 or above `MSI_MAX`, or `out` or `messages` is not in the user address range. | Nothing changed. |
| `ACCESS_DENIED`, `NO_RESOURCES` or `NO_MEMORY` | `out` or `messages` cannot be made writable. | Nothing changed. |
| `NOT_SUPPORTED` | Interrupts are not remapped and the boot processor's APIC ID is above `0xFF`; or, with AMD-Vi remapping, no unit covers the device. | Nothing changed. |
| `NO_RESOURCES` | The cost exceeds a limit of the caller's budget, or fewer than `count` device vectors are free. | Nothing changed. |
| `NO_MEMORY` | The kernel cannot allocate the objects. | Nothing changed. |
| Any error of the IOMMU or of the handle table | A remapping entry cannot be set, or the handles cannot be inserted. | Nothing changed. The objects that were made are destroyed. |

### `interrupt_ack`

```text
interrupt_ack(interrupt: Handle) -> Status
```

Syscall number 96.

| Field | Value |
|---|---|
| Parameters | None. |
| Rights | `WRITE` on `interrupt`, which must be an interrupt object. |
| Blocks | No. |
| Effects | The signal `SIGNALED` is cleared, and the line of the object, if it has one, is unmasked. It does not look whether the line is asserted. |

The call has no error of its own.

### `bti_create`

```text
bti_create(
    resource: Handle,
    requester_id: u64,
    options: u32,
    out: *mut Handle,
) -> Status
```

Syscall number 103.

| Field | Value |
|---|---|
| Parameters | `requester_id` names the device: the PCI segment in the bits 16 and above, and the bus, device and function in the low 16 bits. `options` must be 0. |
| Rights | `MANAGE` on `resource`, which must grant `BTI` for `requester_id`, so be the root or a `BTI` resource that covers it. |
| Blocks | Only to make `out` writable. |
| Effects | A BTI for the device, which costs the size of its record in the caller's budget until it is destroyed. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | `resource` does not grant `BTI` for `requester_id`. | Nothing changed. |
| `INVALID_ARGS` | `options` is not 0, or `out` is not in the user address range. | Nothing changed. |
| `OUT_OF_RANGE` | DMA is isolated and no IOMMU unit covers the device. | Nothing changed. |
| `NO_RESOURCES` or `NO_MEMORY` | The cost exceeds a limit of the caller's budget, or the object cannot be allocated. | Nothing changed. |
| `ACCESS_DENIED`, `NO_RESOURCES` or `NO_MEMORY` | `out` cannot be made writable, or the handle cannot be inserted. | Nothing changed. |

### `bti_pin`

```text
bti_pin(
    bti: Handle,
    mem: Handle,
    offset: u64,
    size: u64,
    options: u32,
    out: *mut Handle,
) -> Status
```

Syscall number 104.

| Field | Value |
|---|---|
| Parameters | `offset` and `size` are in bytes, multiples of the page size, and `size` is not 0. `options` is `DEVICE_READ`, `DEVICE_WRITE` or both, as [Pin options](#pin-options) says. `out` receives the handle of the PMT. |
| Rights | `MANAGE` on `bti`, and `MANAGE` on `mem`, which must be a memory object. |
| Blocks | Only to make `out` writable, and while the IOMMU takes the mappings. The call has a preemption point every 512 pages, so other threads can run while it maps a large range. |
| Effects | The device may read, write or both the frames of the range, at their physical addresses. The PMT keeps the pin and holds the memory object. The PMT costs, in the caller's budget, the size of its record, the size of its record in the quarantine and 8 bytes for each page, until it is destroyed. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `out` is not in the user address range; or `options` is not `DEVICE_READ`, `DEVICE_WRITE` or both; or `offset` or `size` is not a multiple of the page size, or `size` is 0, or the range is not in the object. | Nothing changed. |
| `WRONG_TYPE` | `mem` is not a contiguous or pinned memory object. | Nothing changed. |
| `NO_MEMORY` or `NO_RESOURCES` | The kernel cannot allocate the list of frames or the PMT, or the cost exceeds a limit of the caller's budget. | Nothing changed. |
| The error of the IOMMU | A mapping cannot be made or the IOMMU does not take the mappings. | The mappings made are taken back, and the PMT is destroyed with its charge released. When the IOMMU does not confirm that it has taken them back, the pin is kept for ever. |
| `ACCESS_DENIED`, `NO_RESOURCES` or `NO_MEMORY` | `out` cannot be made writable, or the handle cannot be inserted. | As for an error of the IOMMU. |

### `pmt_unpin`

```text
pmt_unpin(pmt: Handle) -> Status
```

Syscall number 105.

| Field | Value |
|---|---|
| Parameters | None. |
| Rights | `MANAGE` on `pmt`, which must be a PMT. |
| Blocks | While the IOMMU takes the mappings back, with a preemption point every 512 pages, and until the IOMMU confirms. |
| Effects | The device's access to the frames is taken away, the IOMMU is made to confirm it, and the handle is closed. The PMT's charge is released when the PMT is destroyed. |

| Error | Returned when | State after |
|---|---|---|
| The error of the IOMMU | The IOMMU does not confirm that it has taken the mappings back. | The pin stays for ever and the handle stays open. A second call returns success and closes it, but the pages stay reachable for the device. |

### `bti_release_quarantine`

```text
bti_release_quarantine(bti: Handle) -> Status
```

Syscall number 106.

| Field | Value |
|---|---|
| Parameters | None. |
| Rights | `MANAGE` on `bti`, which must be a BTI. |
| Blocks | While the IOMMU takes the mappings back. |
| Effects | Every pin of a PMT of the device that was closed without `pmt_unpin` is taken back, whoever made it, and its charge is released. The quarantine is by requester ID, not by BTI. |

| Error | Returned when | State after |
|---|---|---|
| The error of the IOMMU | An IOMMU does not confirm that it has taken a pin back. The call tries every pin and returns the first error. | The pins that were not confirmed stay for ever, with their charges. |

## Types

### Resource kinds

| Value | Name | Range |
|---|---|---|
| 0 | `ROOT` | Made only by the kernel, at start-up. Not a kind of `resource_create`. |
| 1 | `MMIO` | Physical addresses, in bytes. |
| 2 | `IOPORT` | I/O ports, up to `0x10000`. |
| 3 | `IRQ` | Global system interrupt numbers. |
| 4 | `DMA` | None. |
| 5 | `PRIORITY` | Priorities, below 32. |
| 6 | `MSI` | None. |
| 7 | `POLICY` | None. |
| 8 | `BTI` | Requester IDs. |
| 9 | `DIAG` | None, and only in a diagnostic build. |
| 10 | `FIRMWARE` | None. |

The option `SHARED` of `resource_create` is `1 << 0`. A resource with it may overlap other resources of its kind that have it.

The information record of a resource, topic 5 of `object_get_info`, is `0x18` bytes, little-endian: the kind, a `u32`, at `0x00`; the options, a `u32`, at `0x04`; the base, a `u64`, at `0x08`; and the size, a `u64`, at `0x10`.

### Interrupt options

| Name | Value | Meaning |
|---|---|---|
| `LEVEL` | `1 << 0` | The line is level triggered. Without it, it is edge triggered. |
| `ACTIVE_LOW` | `1 << 1` | The line is active low. Without it, it is active high. |

The device vectors are 48 to 239, 192 of them, and an object's vector is 48 plus the index of its slot. The signal of an interrupt object is `SIGNALED`.

### Message records

`interrupt_create_msi` writes one 16-byte record for each object, in the order of the handles, little-endian: the address, a `u64`, at `0x00`; the data, a `u32`, at `0x08`; and 4 bytes of 0 at `0x0C`. The device writes the data to the address to raise the interrupt.

| Remapping | Address | Data |
|---|---|---|
| VT-d | `0xFEE0_0000`, with the low 15 bits of the index in the bits 5 to 19, bit 4 set, and bit 15 of the index in bit 2. The index is the vector minus 48. | 0 |
| AMD-Vi, or none | `0xFEE0_0000` plus the boot processor's APIC ID shifted left by 12. | The vector |

### Pin options

| Name | Value | Meaning |
|---|---|---|
| `DEVICE_READ` | `1 << 0` | The device may read the pages. |
| `DEVICE_WRITE` | `1 << 1` | The device may write the pages. |

### Limits

| Name | Value | Meaning |
|---|---|---|
| `MSI_MAX` | 32 | The most interrupt objects that one `interrupt_create_msi` makes. |
| Device vectors | 192 | The most interrupt objects that exist. |
| Fault log interval | 1 second | The most often that blocked DMA of one device is logged. |
