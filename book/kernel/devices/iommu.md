---
title: IOMMUs and DMA isolation
description: The kernel enables the Intel and AMD IOMMUs at start-up so that devices reach only pinned pages. This page explains translation, interrupt remapping, fault logging and a failure to enable them.
---

## Overview

An IOMMU sits between devices and memory. The kernel enables the IOMMUs of the machine at start-up, so that a device reaches only the pages that a process pinned for it, and, where every unit can, remaps the interrupts of devices so that each device can raise only its own. It supports the Intel VT-d units that the ACPI table `DMAR` lists and the AMD-Vi units that the table `IVRS` lists. When it cannot enable them, it logs that DMA is not isolated and goes on, or, with `dma=strict` on the command line, stops.

This page depends on the ACPI tables and the PCI configuration space that [Devices](index.md#the-acpi-tables) lists, and on the local APIC of [Interrupts, time and processors](../processors/index.md). The calls that use it, `bti_create`, `bti_pin`, `pmt_unpin`, `bti_release_quarantine` and `interrupt_create_msi`, are in the [reference](reference.md).

## Model

### Units and the devices they cover

A unit is one IOMMU with its register window, which the kernel reserves so that no resource grants it. The ACPI table says which devices each unit covers, as a list of devices or, for VT-d, as all the devices of a segment that no other unit covers, and, for the I/O APICs, which requester ID their interrupts carry. A device that no unit covers is unknown: while DMA is isolated, `bti_create` refuses it with `OUT_OF_RANGE`. That is the only thing that the kernel does about it. A VT-d device that no unit covers is behind no unit, so its DMA is not translated at all, and an AMD-Vi device that its units do not list is blocked, because the device table blocks every ID. A device that has an alias, another requester ID that its transactions carry, is mapped under both IDs.

The kernel chooses the kind of unit from the tables. With only a `DMAR` it uses VT-d, and with only an `IVRS` it uses AMD-Vi. With both, it uses AMD-Vi on an AMD or a Hygon processor and VT-d on any other. A table whose structures are malformed is read up to the first bad one, and structures of kinds that the kernel does not know are skipped, so a truncated table gives fewer units and no error. A table that lists no unit is enabled as it is, and the kernel then logs `DMA isolated by 0 VT-d units`, or the same for AMD-Vi, and counts DMA as isolated.

### Translation

With translation on, a device reaches no memory unless a page is mapped for it. A mapping gives the device the page at its own physical address, so a device address is a physical address, and gives it read, write or both. The kernel counts the pins of each page for reads and for writes, so that two pins of one page that differ in their access leave each the access it asked for. Mapping and unmapping change the unit's tables, and a unit takes the change only when the kernel invalidates and waits, which is what a `sync` does.

A VT-d unit has a root table, a context table for each bus that has a device mapped, made when the first page is mapped for it, and for each requester ID a domain of its own with second-level page tables, of 4 levels when the unit supports them and of 3 otherwise. It needs queued invalidation and one of the two table depths, or the kernel cannot use it. A page above the address width of the tables is refused with `OUT_OF_RANGE`. An AMD-Vi unit has a device table, 2 MiB, with a 32-byte entry for every device ID, each set at start-up to translate and to allow nothing, a command buffer for invalidations, and an event log. Its page tables have 4 levels.

The kernel also maps the memory that the firmware reserved for devices: for each reserved-memory structure of the `DMAR` table, for reading and writing, for the devices that the structure names as functions, and for each reserved-memory entry of the `IVRS` table, with the access that it gives, for the devices it names or for every function that the configuration space shows. A device that a `DMAR` structure names as a bridge gets no such mapping, and neither does an entry for all devices when there is no `MCFG` table.

### Interrupt remapping

Interrupts are remapped only when the conditions hold for every unit. For VT-d, the table `DMAR` has to say that remapping is supported and every unit must be able to do it, with 32-bit destination IDs when the local APIC is in x2APIC mode and every unit supports them, and otherwise 8-bit ones, which need a boot processor whose APIC ID is at most `0xFF`. For AMD-Vi, the only condition is that the boot processor's APIC ID is at most `0xFF`, and a unit that fails to set up stops the whole enabling. Without remapping, interrupts arrive in the compatibility format, and message-signaled ones need that same APIC ID. The kernel does not check the ID when it routes a line of an I/O APIC without remapping: the destination is the ID shifted into the top byte of the entry.

With VT-d, a remapping table of 256 entries has one entry for each device vector, indexed by the vector minus 48. An entry holds the vector, the boot processor as the destination, the trigger mode, and the requester ID of the source, which the unit checks. With AMD-Vi, each device has a table that its unit reaches through the device table, and the vector selects the entry. When the object that owned the vector is destroyed, the kernel clears its entry if the object has a recorded source, and if the unit does not confirm it, the entry stays and its vector reaches no object until it is given out again.

### Faults

A unit records the DMA that it blocked and raises a fault event on the vector 243, with the boot processor's APIC ID as the destination, which is cut to 8 bits when the ID does not fit: for VT-d through the unit's own registers, and for AMD-Vi through the MSI capability of the unit's PCI function, which the kernel points at that vector. The handler clears each recorded fault and logs it as `blocked DMA read from requester 0x... at 0x...`, or `write`, at most once a second for each requester ID. A fault within that second is cleared and not logged. The kernel remembers the last 16 requesters it logged, so with more than 16 the limit no longer holds for each. On AMD-Vi, an event that is not a blocked page access is logged as an `AMD-Vi: event` line, and an overflow of the event log is logged too.

## Behavior

```mermaid
flowchart TD
    A["Start-up: read the MCFG, DMAR and IVRS tables"] --> B{"Which tables?"}
    B -- "none" --> N["Log: no IOMMU, DMA is not isolated"]
    B -- "DMAR, or both on a processor that is not AMD" --> V["Set up every VT-d unit: root tables, queued invalidation"]
    B -- "IVRS, or both on an AMD processor" --> M["Set up every AMD-Vi unit: blocking device table, buffers, turn on"]
    V --> R["Map the memory the firmware reserved for devices"]
    M --> R
    R -- "VT-d" --> T["Turn translation on"]
    R -- "AMD-Vi" --> I["Remap interrupts if every unit can"]
    T --> I
    I --> F["Point the fault events at vector 243"]
    F --> D["Log: DMA isolated by N units, interrupts remapped or not"]
    V -- "a step fails" --> X{"dma=strict on the command line?"}
    M -- "a step fails" --> X
    R -- "a step fails" --> X
    T -- "a step fails" --> X
    I -- "a step fails" --> X
    X -- "yes" --> P["Panic: enabling the IOMMU failed"]
    X -- "no" --> L["Turn the units off, log an error: DMA is not isolated"]
```

A failure at any step turns the units that the kernel knows off again, which leaves DMA unrestricted, but the kernel ignores the result of turning a unit off, so a unit that does not answer stays on. An AMD-Vi unit that fails while it is being set up, after it was turned on, is not yet in the list of units, so it is not turned off, and its table, which blocks every device, stays in force while the kernel logs that DMA is not isolated. Without `dma=strict` the kernel then goes on, and `bti_pin` does nothing because DMA is not isolated. `dma=strict` has no effect when neither table exists: the kernel logs that there is no IOMMU and goes on.

## Implementation

The module `iommu` has the choice and the common calls, `map`, `unmap`, `sync`, `remap`, `unknown` and the fault handler, under one lock, `IOMMU`. A unit is a `vtd::Unit` or an `amdvi::Unit`, and each keeps its domains in maps whose nodes the caller claims in advance, though a claim that is short of nodes allocates from the heap while the lock is held, and the frames of the intermediate tables are allocated under the lock. PCI configuration space is reached through the ranges of the `MCFG` table, one 32-bit register at a time, for the IOMMUs' own functions and for finding the devices of a segment.

## Invariants

- After the IOMMUs are enabled, nothing turns them off.
- A device that has translation on reaches only pages that are mapped for it. A device that no VT-d unit covers has no translation.
- Mapping and unmapping are counted, so a page stays mapped for the access that a remaining pin names.
- A mapping that is taken back is not reported as done until the unit can no longer use it.
- Interrupts are remapped on every unit or on none.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| No IOMMU | Neither `DMAR` nor `IVRS` exists | The kernel logs `no IOMMU: DMA is not isolated`. A pin does nothing. | None. |
| Enabling fails | A unit lacks a required feature, does not finish a command, or the tables have a problem the kernel cannot use | Without `dma=strict`, every unit is turned off, the kernel logs an error and DMA is not isolated. With it, the kernel stops with `enabling the IOMMU failed` and the reason. | Use `dma=strict` to refuse to run unisolated. |
| Interrupts are not remapped | A unit cannot remap, or the boot processor's APIC ID is too large for the entries | DMA is still isolated. The log says `interrupts not remapped`. | None. |
| A table is damaged | The signature, length or checksum of a table is wrong | The kernel stops with a panic. A structure inside a table that is malformed is skipped without an error. | None. |
| A unit has no MSI | The function of an AMD-Vi unit has no MSI capability | The kernel logs `IOMMU ...: no MSI for its event log`, and its faults are not reported. | None. |
| The start-up does not end | The function of an AMD-Vi unit is in no range of the `MCFG` table, or its capability list has a cycle | The walk of the function's capability list has no bound, so the kernel hangs while it enables the units. | None. |

## Security considerations

- With translation on, a device reaches only pinned pages, and a pin holds its memory object, so the pages are not freed while the device can reach them.
- Blocked DMA is logged and does not stop the system. A device that keeps trying is logged once a second.
- With `dma=strict`, a machine whose IOMMUs cannot be enabled does not run. Without it, it runs and a device can reach all memory. A machine with no `DMAR` and no `IVRS` runs with either setting.
- On VT-d, a device that no unit covers can reach all memory, whatever the pins say.
- A pin that the unit does not confirm taken back is kept, with its memory, so that no page that a device can still reach is given to another process.
