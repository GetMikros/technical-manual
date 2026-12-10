---
title: Devices and binding
description: The device record of the device manager, the root devices it adds from the platform information and the ACPI tables, how a driver is bound to a device, and which memory a driver may map.
---

## Overview

The device manager keeps every device in one list, in the order the devices were added. This page describes the record of a device, the four kinds of root device that the device manager adds itself and the tables it reads for them, the rules by which a driver is bound to a device, and the checks that decide which resources a driver may ask for.

A device that a driver adds is described in [The driver channel](driver-channel.md#devicemanageradddevice). How a bound driver is started and kept running is in [Supervising drivers](supervision.md). The driver manifest keys and the function `choose` are in [Manifests](../../manifests/index.md#drivers) and the [manifests reference](../../manifests/reference.md#the-driver-manifest).

## Model

### The device record

| Field | Meaning |
|---|---|
| `id` | A number from 1, given in the order of addition and never reused in a boot. |
| `name` | At most 64 bytes. A root device has the name that the device manager gives it. Any other device has the name that its parent's driver gave. |
| `hardware_ids` | At most 16 strings of at most 128 bytes, from the most specific to the least. A driver is chosen by them. |
| `properties` | At most 32 pairs of strings, a key of at most 64 bytes and a value of at most 256. The device manager adds some of its own: `cache`, `boot_esp`, `system` and `live`, which [the storage page](storage.md) describes, and the framebuffer's. |
| `parent` | The ID of the device whose driver added it. None for a root device. |
| `resources` | At most 16 resource handles that the adder gave. The device manager keeps them for the life of the device. |
| `driver` | The name of the bound driver, from `Manager.drivers`. |
| `failed` | Set when the device was left without a driver for good. |
| `pid`, `client` | The process ID of the running driver and the client of its `Driver` channel. They are set between the spawn and the end of the process. |
| `removing` | Set when the removal began. The driver is not started again. |
| `starts` | How many times the driver was started. |
| `kept` | The start of the parent's driver that the device waits to be added again by. |
| `taken_over` | Set while its fallback driver is stopped for a normal driver. |
| `stopped` | Set when an eject stopped the driver, which then stays stopped until a mount. |

The bounds of the first five rows are those of the interface. The device manager adds to the properties and the hardware IDs of some devices after the driver gave them, and does not check the bounds again, as [Failure modes](#failure-modes) says.

### Root devices

The device manager adds these devices, in this order, and no other device is without a parent.

| Name | Hardware ID | Properties | Resources | Added when |
|---|---|---|---|---|
| `boot-framebuffer` | `platform:boot-framebuffer` | `size`, `width`, `height`, `stride`, `format` in decimal, and `red_mask`, `green_mask`, `blue_mask`, `reserved_mask` as `0x` and lowercase hexadecimal | None | See [The boot framebuffer](boot-framebuffer.md). |
| `pci-host-<segment>`, the segment in decimal | `platform:pci-host-ecam` | `segment`, `bus_start` and `bus_end` in decimal, `ecam_base` as `0x` hexadecimal, `dma_isolated` as `true` or `false` | One `MMIO` resource made with `SHARED` from the root resource, covering the configuration space of the buses: from `ecam_base` plus `bus_start` times 1 MiB, for `bus_end - bus_start + 1` times 1 MiB bytes | For each MCFG entry whose first bus is not after its last, and whose resource the kernel grants. A refusal is logged as "no resource for ECAM at {base}: {status}" and gives no device. |
| `acpi` | `platform:acpi` | `rsdp`, the physical address of the ACPI root table as `0x` hexadecimal | None | The platform information names a root table. |
| `basic-render` | `platform:basic-render` | None | None | Always. |

Two MCFG entries with the same segment give two devices with the same name.

### Reading the ACPI tables

The device manager reads the tables from physical memory. For each read it makes a memory object over the pages from the root resource, maps it read-only into its own process, copies the bytes and unmaps it again. A read that fails gives no table.

1. The ACPI root table pointer at the address of the platform information. It needs the signature `RSD PTR ` and a checksum of its first 20 bytes that sums to zero. A pointer of revision 2 or later with a non-zero extended table address leads to the XSDT, and every other pointer to the RSDT.
2. A table is read in two steps, the header of 36 bytes for its length, then all of it. The length must be at least 36 and the bytes must sum to zero.
3. The tables `MCFG`, `HPET` and `APIC`, each the first entry of the root table that has that signature and passes the check of step 2.

The `MCFG` table gives the host bridges above, from its entries of 16 bytes that follow the 8 reserved bytes after the header. The device manager also builds the list of device memory that ACPI names, which [What a driver may map](#what-a-driver-may-map) uses: the configuration space of each MCFG entry, as above; the page that holds the base address of the `HPET`; and the pages that hold the address of each I/O APIC and the local APIC address of the `APIC` table, or its override. A table that cannot be read leaves its part out, and a missing `MCFG` table logs "no MCFG table, so no PCI".

From the memory map of the platform information the device manager makes three lists of ranges, sorted, with ranges that touch merged. A map that cannot be read gives empty lists.

| List | Memory kinds | Used for |
|---|---|---|
| Firmware memory | `AcpiNvs`, `Reserved` | The resources given to the ACPI driver at shutdown. |
| Reserved memory | `Reserved`, `FirmwareRuntimeMmio` | The check of `MMIO` requests. |
| ACPI memory | `AcpiReclaimable`, `AcpiNvs` | The check of `MMIO` requests. |

The device memory list is the fourth, from the tables above, and is the exception in the check of `MMIO` requests.

### Binding a driver

The drivers are the valid manifests of the folders of `/system/drivers`, an entry of the device manager's namespace with `rx`. Every directory that the listing of `/system/drivers` shows is a candidate. A failure to list is logged and gives no drivers, except `NOT_FOUND`, which gives none without a line. The manifest of a folder is its file `driver.yaml`, read up to the YAML limit of 16 MiB and checked by `parse_driver` with the folder's name. A manifest that cannot be read or is invalid is logged with its path and, for an invalid one, the line and column, and the driver is left out. A key that the manifest does not know is logged as a warning and the manifest is kept. The drivers are sorted by name.

The device manager binds a driver to a device with `choose`, over the drivers known now and the hardware IDs of the device. It logs "bound driver {name} to device {id}, {device name}, as {matched ID}" or "no driver for device {id}, {name}", and a warning that names the other drivers that matched the same ID. Binding happens at these points, and only for a device that has no driver and has not failed.

| Point | Devices |
|---|---|
| Start-up, once the root devices were added | Every root device. |
| `AddDevice` | The new device. |
| The root drivers arrived | Every device without a driver and not failed, which includes those that matched none before. |
| The boot framebuffer's fallback | The device that is added then. |

A device keeps the driver that was bound. The binding changes only when a normal driver takes over from a fallback driver: when the root file system's drivers arrive through `mikros.driver.RootDrivers`, each device whose running driver is a fallback driver and that `choose` now gives a normal driver, gets that driver, after the devices below it are removed and its fallback driver is stopped. [Supervising drivers](supervision.md#taking-over-a-device) has the steps.

`RootAvailable` reads the manifests of the root's drivers as above, from the folder it was given. A driver whose name is known is not used: the line is "the root's driver {name} is not used, as the boot image has one of that name". The rest are added to the list, which is sorted again, and the line "read {n} more driver manifests from the root file system" says how many. Nothing is read again after that, and a second call is refused.

### What a driver may map

A driver gets resources in two ways: the device manager gives it copies of the resources of its device in `Start`, and it asks for more with `RequestResource` if its manifest lists `bus`.

`Start` carries a duplicate, with the same rights, of each resource of the device. It leaves out the resources of kind `IOPORT` unless the manifest lists `ioports`, and it adds a new `DMA` resource when the manifest lists `dma`. A resource whose kind cannot be read, or that cannot be duplicated, ends the start with a line. [The driver channel](driver-channel.md#devicemanagerrequestresource) has the checks of `RequestResource`. For a request of kind `MMIO`, the device manager asks `may_map` first.

| Driver | Memory refused |
|---|---|
| The driver named `acpi` | None by the device manager. |
| Any other | A range that overlaps ACPI memory. A range that overlaps reserved memory, unless one device memory range holds the whole request. |

What the kernel refuses itself, and the pages it keeps for the kernel's own devices, is in [Devices](../../../kernel/devices/index.md#what-the-kernel-reserves). The resource that the device manager makes for a request is a child of the root resource, with `SHARED` when the driver asked for it.

## Implementation

The list is a vector of `Device`, searched by ID. The IDs of its children are found by a scan of the whole list, and so is every other lookup. The device manager has no index and no limit on the size of the list.

## Invariants

- IDs ascend in the order of the list and are never reused.
- A device that is removed is taken out of the list after its driver was stopped and the devices below it were removed.
- A device with `failed` has no driver, and no point of the table above binds one to it.
- The root devices keep their order: the framebuffer's device when it is added at start, then the host bridges, `acpi`, `basic-render`.

Deliberately absent: a check that a name is not empty, a resource limit for the whole list, and a lookup by hardware ID for anything but the framebuffer's device.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A table is unusable | The pointer or a table fails its signature, its length or its checksum, or the pages cannot be mapped | The part that depends on it is left out: no host bridge and the line "no MCFG table, so no PCI" for `MCFG`, no device memory for `HPET` or `APIC`. | None until the next boot. |
| No driver matches | No manifest lists a hardware ID of the device | The line "no driver for device". The device has no driver and is bound again when the root drivers arrive. | Install a driver. |
| A driver's manifest is left out | Unreadable, invalid or too long | The driver is never bound. | Correct the manifest. |
| The properties or hardware IDs outgrow the interface | A driver gives 32 properties and the device manager adds `cache`, `boot_esp` or the framebuffer's, or a driver gives 16 hardware IDs and the device manager adds `display:boot-framebuffer` | The `Start` call cannot be encoded, nothing is sent, and the supervisor takes it as a driver that closed its channel before replying. | None. |

## Security considerations

- The device manager takes a hardware ID as a string with the form of one. It does not prove what a device is, so the choice of which device has the boot framebuffer follows the position of the device in the tree, as [The boot framebuffer](boot-framebuffer.md) says.
- A driver that asks for `MMIO` cannot map the ACPI tables, and reaches reserved memory only within the ranges that ACPI names. The kernel, not the device manager, refuses what the kernel keeps for itself.
- Only a driver named `acpi` may map the ACPI memory. An installed driver has the package ID for its name, which has two parts at least, so it cannot take that name.
- The resources of a device go only to its own driver, as duplicates, and the `IOPORT` ones only to a driver that lists `ioports`.
