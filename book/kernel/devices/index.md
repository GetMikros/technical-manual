---
title: Devices
description: The kernel gives a driver rights to device memory, I/O ports, interrupts and DMA through resources and a few objects. This page explains resource kinds, interrupt routing and pinning for DMA.
---

## Overview

The kernel drives only the hardware that it needs itself: the interrupt controllers, the timers, the serial port, the framebuffer console and the IOMMUs. Other devices are driven by processes, and the kernel gives such a process the right to the device's resources and a few objects through which the hardware reaches it. A resource is a right to a range of one kind: device memory, I/O ports, interrupt lines, requester IDs for DMA, and a few facilities that are not ranges. An interrupt object signals a process when a device raises an interrupt. A bus transaction initiator (BTI) names a device to the IOMMU, and a pinned memory table (PMT) keeps pages reachable by that device.

This chapter depends on the [objects and handles](../objects/index.md) that carry the rights, on the budgets that pay for the objects, on the [memory objects](../memory-objects/index.md) that DMA reaches, and on the interrupt controllers of [Interrupts, time and processors](../processors/index.md). The calls are in the [reference](reference.md), and the IOMMUs are in [IOMMUs and DMA isolation](iommu.md).

## Model

### Resources

A resource is an object with a kind, a range, and options. The kernel creates one resource at start-up, the root, and gives it to the initial process. The root has the kind `ROOT` and grants every range of every other kind. A process with the right `MANAGE` on a resource makes a smaller resource with `resource_create`, and can give that to another process.

| Kind | Range | What it grants |
|---|---|---|
| `ROOT` | All | Every range of every kind. |
| `MMIO` | Physical addresses | Memory objects for device memory, with `mem_create_physical`. |
| `IOPORT` | I/O ports, up to `0x10000` | Access to ports for a process, with `process_ioports_enable`. |
| `IRQ` | Global system interrupt numbers | An interrupt object for a line, with `interrupt_create`. |
| `DMA` | None | Contiguous and pinned memory objects. |
| `PRIORITY` | Priorities, below 32 | A thread priority, as [Scheduler](../processes/scheduler.md) says. |
| `MSI` | None | Message-signaled interrupt objects, with `interrupt_create_msi`. |
| `POLICY` | None | A policy for a process, with `process_set_policy`, which also takes the root. |
| `BTI` | Requester IDs | A bus transaction initiator for a device, with `bti_create`. |
| `DIAG` | None | The diagnostic snapshot, in a diagnostic build only. |
| `FIRMWARE` | None | The firmware variable calls. These accept only a resource of exactly this kind, not the root. |

A kind with no range is created with a base and a size of 0. A resource is made from a parent of the same kind, or from the root, and its range has to lie in the parent's. Two resources of one kind conflict when their ranges overlap, unless both were made with the option `SHARED`, or the one that exists is the parent or an ancestor of the parent of the new one. Priorities never conflict. A call that uses a resource checks that the resource is the root, or has the kind and covers the range that the call names.

### What the kernel reserves

The kernel keeps some ranges for itself, and `resource_create` refuses a range of a kind that overlaps one of them with `ACCESS_DENIED`. The reserved I/O ports are those of the legacy interrupt controllers, `0x20` to `0x21` and `0xA0` to `0xA1`; of the timer, `0x40` to `0x43` and `0x61`; of the PCI configuration mechanism, `0xCF8` and `0xCFC` to `0xCFF`; the debug serial port `0x3F8` to `0x3FF` when it is present; and the port of the power management timer when it has one and the kernel uses it. The reserved memory is every range of the boot memory map whose kind is not device memory, which leaves the kinds `Mmio`, `FirmwareRuntimeMmio`, `Framebuffer`, `Reserved`, `AcpiReclaimable` and `AcpiNvs` open, and the register windows that the kernel itself uses: those of the I/O APICs, of the local APIC in xAPIC mode, of the HPET, of the power management timer when it is in memory and the kernel uses it, and of the IOMMUs. The kernel reserves the power management timer only when it first uses it, to measure a frequency or as the clock, so it is not reserved when the clock comes from the TSC or the HPET with a frequency from CPUID or the HPET. A range that a resource already grants is not taken back when the kernel reserves it later.

`resource_create` refuses a reserved range whatever the parent is, the root included. The calls that use a resource directly, such as `mem_create_physical` and `process_ioports_enable`, do not look at the reserved ranges: the root passes their check for any range, so the holder of the root can still create a memory object over any physical range or enable a reserved port.

### Interrupts

An interrupt object stands for one source: an interrupt line, named by its global system interrupt number, or a message-signaled interrupt, which a device raises by writing a message. The kernel gives each object one of the 192 device vectors, 48 to 239, in the first free slot, and the slot is the object's until it is destroyed. A line can have only one object, and the kernel uses the number of the line as the input of the I/O APIC that has it: it does not read the interrupt source overrides of the ACPI tables.

All device interrupts go to the boot processor. For a line, the kernel writes the redirection entry in the I/O APIC, masked first and then unmasked with the vector, the trigger mode and the polarity that the options say. Without remapping the destination is the boot processor's APIC ID in the top byte of the entry, and `interrupt_create` does not check that it fits in 8 bits, while `interrupt_create_msi` refuses an ID above `0xFF` when interrupts are not remapped. For message-signaled interrupts, `interrupt_create_msi` makes up to 32 objects at once, for the device of a BTI, and returns the address and the data that the device has to write for each. With VT-d interrupt remapping the message names the entry of the object's vector, and the entry accepts the interrupt only from the device's requester ID. With AMD-Vi the vector selects the entry in the device's own table.

When an interrupt arrives, the kernel masks the line of an object that has one, signals end of interrupt, and sets the signal `SIGNALED` on the object. A message or a line that fires again while the signal is set does not set it twice. A process waits for the signal with the calls of [Waiting](../waiting/index.md), and calls `interrupt_ack` when it has served the device, which clears the signal and unmasks the line. A message-signaled object has no line to mask. When the object is destroyed, the kernel masks its line, blocks its remapping entry and frees its vector.

### DMA

A device that does DMA reaches memory by physical addresses, so the kernel keeps its reach to what a process has pinned for it. A BTI is the right to pin memory for one device, named by its requester ID, which is the PCI segment, bus, device and function. `bti_pin` takes a contiguous or pinned memory object and a range of it, and tells the IOMMU that the device may read, write or both the frames of the range, at their physical addresses. It returns a PMT that keeps the pin. `pmt_unpin` takes the device's access away, waits until the IOMMU no longer uses it, and closes the PMT.

A PMT that is closed without `pmt_unpin` leaves the pin in place, because the device may still be using the pages. The pin goes to a quarantine, with the charge of the PMT, until `bti_release_quarantine` on a BTI of the same device takes it back. A pin whose release the IOMMU does not confirm is never taken back: the kernel logs `iommu: device 0xNNNN keeps M pages forever` and the name of the error, and keeps the pin and its memory, so that the device cannot reach pages that were given out again. When the quarantine has no room for a pin, the kernel keeps the pin and its charge for good as well. A device that has an alias is pinned under its alias too, and a pin is mapped, synced and taken back under both IDs.

Without an IOMMU, nothing restricts a device: a pin does nothing and a BTI is created for any requester ID that a resource grants.

### The ACPI tables

The kernel reads these tables, each checked for its signature, its length and its checksum. An error in the MADT, the MCFG, the DMAR or the IVRS is a panic at start-up. An error in the HPET or FACP table is logged as a warning, and the table counts as absent.

| Table | What the kernel reads |
|---|---|
| `APIC`, the MADT | The processors, the I/O APICs and their interrupt number bases, and the local APIC inputs that are NMI inputs. |
| `MCFG` | The ranges of PCI configuration space, to find devices and the IOMMUs' functions. |
| `DMAR` | The Intel IOMMU units, the devices each one covers, the I/O APICs' requester IDs and the memory that the firmware reserves for devices. |
| `IVRS` | The AMD IOMMU units, the devices each covers, the I/O APICs and the memory reserved for devices. |
| `HPET` | The address of the HPET. |
| `FACP`, the FADT | The address of the power management timer. |

## Behavior

### An interrupt

```mermaid
flowchart TD
    A["interrupt_create with a resource that grants the line"] --> B["Object in a free vector slot, line routed and unmasked"]
    B --> C["The device raises the line"]
    C --> D["Vector 48 to 239: mask the line, end of interrupt, set SIGNALED"]
    D --> E["The driver's wait returns"]
    E --> F["Serve the device, interrupt_ack"]
    F --> G["Clear SIGNALED, unmask the line"]
    G --> C
    B -. "no vector is free, the line has an object, no I/O APIC has it" .-> X["NO_RESOURCES, ALREADY_EXISTS, NOT_FOUND"]
```

### Pinning memory for a device

```mermaid
flowchart TD
    A["bti_pin: the object is contiguous or pinned memory, the range is whole pages in it"] --> B["Charge the PMT to the caller's budget"]
    B --> C["Tell the IOMMU to map each frame for the device, one by one"]
    C -- "a map fails" --> U["Unmap the frames mapped, wait for the IOMMU, return the error"]
    C --> D["Wait until the IOMMU has taken the mappings"]
    D -- "fails" --> U
    D --> E["The device reaches the frames: return the PMT"]
    E --> F{"How does it end?"}
    F -- "pmt_unpin" --> G["Take the mappings back, wait for the IOMMU, close the handle"]
    F -- "the handle closes" --> H["Quarantine: the pin stays until bti_release_quarantine"]
    G -- "the IOMMU does not confirm" --> K["The pin stays for ever"]
    H -- "released, not confirmed" --> K
```

## Implementation

A resource is the object `Resource` in the core, with the list of all live resources under the lock `RESOURCE_LIVE`. The architecture layer has the reserved ranges, in `reserved`, the interrupt objects and their slots in `interrupt`, the I/O APICs in `apic`, and the BTI and PMT objects in `bti`. The IOMMUs are in `iommu`, with a module for each kind of unit.

An interrupt object costs the size of its record in the budget of its creator, a BTI the size of its record, and a PMT the size of its record, the size of the record that it will have in the quarantine, and 8 bytes for each pinned page. Each handle that a call makes also costs the budget a handle slot, `SLOT_COST`, when the table has no free slot. A resource costs the size of its record and of its entry in the list of all resources.

## Invariants

- A global system interrupt number has at most one interrupt object, and a device vector belongs to at most one object.
- A pin holds the memory object that it pins, so the frames of a pin are not freed while the device can reach them.
- A device reaches a page only between the successful end of a `bti_pin` that included it and the confirmed end of the unpin or the release that took it back, or for ever.
- The reserved ranges are never granted by a resource that `resource_create` makes.

Deliberately absent: interrupt sharing between processes, an interrupt route to a processor other than the boot processor, and any way to turn the IOMMUs off after they are enabled.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| No vector is free | 192 interrupt objects exist | `interrupt_create` and `interrupt_create_msi` return `NO_RESOURCES`, and `interrupt_create_msi` makes none. | Close interrupt objects. |
| A line is in use | An object exists for the number | `interrupt_create` returns `ALREADY_EXISTS`. | Close the object. |
| A line is unknown | No I/O APIC has the number | `interrupt_create` returns `NOT_FOUND`. | Name another line. |
| Remapping has no source | Interrupts are remapped and the tables give no source for the I/O APIC, or no AMD-Vi unit covers it | `interrupt_create` returns `NOT_SUPPORTED`. | None. |
| A device is not covered | DMA is isolated and no IOMMU unit covers the device | `bti_create` returns `OUT_OF_RANGE`. | None. |
| The IOMMU does not confirm | A unit does not confirm that it has taken a mapping back | The pin stays, its memory stays, and the kernel logs a warning. | None. |
| Blocked DMA | A device reaches an address that no pin allows | The IOMMU blocks it and the kernel logs it, at most once a second for each device, while it tracks up to 16 devices. | Fix the driver. |

## Security considerations

- A driver can do only what its resources grant. Making a resource needs `MANAGE` on the parent, so a process can only hand on a part of what it has.
- A device behind an IOMMU reaches only the frames that a process pinned for it, and only with the rights that the pin names. With VT-d interrupt remapping, an entry accepts the interrupt only from the requester ID that it names.
- Without an IOMMU, or with a VT-d device that no unit covers, a device that does DMA can reach all memory. The word `dma=strict` on the command line makes the kernel stop at start-up when it cannot enable the IOMMUs that the tables describe, but not when there are none.
- The holder of the root resource can use any range directly, including the ranges that the kernel reserves, so the root is held only by the initial process and what it hands on. `resource_create` refuses reserved ranges even to the root.

## Considerations

**All device interrupts go to the boot processor.** The routing code writes the boot processor's APIC ID into every redirection entry and every message, and the kernel has no call that changes it.

**A pin that is not confirmed taken back is kept.** The alternative, to free the memory and reuse it, would let a device that still has access write into pages that belong to someone else, so the kernel keeps the pin and its memory and logs it. The charge of the PMT is released with the PMT, except for a pin in the quarantine whose release is not confirmed, and a pin that the quarantine had no room for, whose charges are kept.
