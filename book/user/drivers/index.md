---
title: Drivers
description: The sixteen drivers of the system, the device that each binds to, the chain from the root devices to the leaves, and the pages that describe each driver and the code that drivers share.
---

## Overview

A driver is a program that the [device manager](../services/devicemgr/index.md) starts for one device, and that serves what the device offers: a bus for its children, a disk, a file system, a keyboard, a display, a clock. The system has sixteen drivers, all under `user/drivers`, each a package with `kind = "driver"`, `image = "boot"` and `runtime = "rt"` in its metadata and a `driver.yaml`. They are built on `mikros-rt` without the standard library, and installed as `system/drivers/system.driver.<name>/<name>` with their `driver.yaml`.

This page lists them and shows how a root device leads to each. The rules that the device manager applies when it binds a driver, the `needs` keys and the `match` keys are in [the manifests chapter](../manifests/reference.md) and in [Devices and binding](../services/devicemgr/devices.md); the calls between a driver and the device manager are in [The driver channel](../services/devicemgr/driver-channel.md). The pages here describe what each driver does.

## Model

### The drivers

| Driver | Area | Matches | Kind | Needs | What it does |
|---|---|---|---|---|---|
| [acpi](platform/acpi/index.md) | Platform | `platform:acpi` | normal | `bus`, `ioports` | Runs ACPICA, adds the namespace's devices, routes interrupts, powers off, restarts. |
| [pcibus](platform/pcibus/index.md) | Platform | `platform:pci-host-ecam` | normal | `bus`, `dma` | Finds the PCI functions, claims their BARs, serves their configuration, interrupts and reset. |
| [xhci](platform/xhci/index.md) | Platform | `pci:c0c0330` | normal | `dma` | The USB host: enumerates devices and serves their interfaces. |
| [rtc](platform/rtc/index.md) | Platform | `acpi:pnp0b00`, `acpi:pnp0b01`, `acpi:pnp0b02` | normal | `ioports` | The CMOS real-time clock. |
| [ahci](storage/ahci/index.md) | Storage | `pci:c010601` | normal | `dma` | SATA disks. |
| [nvme](storage/nvme/index.md) | Storage | `pci:c010802` | normal | `dma` | NVMe namespaces. |
| [virtioblk](storage/virtioblk/index.md) | Storage | `pci:v1af4d1042` | normal | `dma` | A virtio block disk. |
| [usbstorage](storage/usbstorage/index.md) | Storage | `usb:c08s06p50` | normal | `dma` | USB mass storage disks. |
| [partition](storage/partition/index.md) | Storage | `storage:disk` | normal | none | The partitions of a disk. |
| [btrfs](filesystems/btrfs/index.md) | File systems | `gpt:fa730af6-8ba3-42d9-b155-466909d08135`, `fs:btrfs` | normal | none | The root file system. |
| [fat](filesystems/fat/index.md) | File systems | `gpt:c12a7328-f81f-11d2-ba4b-00a0c93ec93b`, `fs:fat` | normal | none | FAT volumes and the EFI system partition. |
| [exfat](filesystems/exfat/index.md) | File systems | `fs:exfat` | normal | none | exFAT volumes. |
| [ps2](input/ps2/index.md) | Input | `acpi:i8042` | normal | `ioports` | The PS/2 keyboard and mouse. |
| [usbhid](input/usbhid/index.md) | Input | `usb:c03` | normal | none | USB keyboards, mice and pointers. |
| [basicgraphics](display/basicgraphics/index.md) | Display | `platform:boot-framebuffer`, `display:boot-framebuffer`, `platform:basic-render` | fallback | none | The boot framebuffer and a software render device. |
| [virtiogpu](display/virtiogpu/index.md) | Display | `pci:v1af4d1050` | normal | `dma` | A virtio GPU display. |

No `driver.yaml` of these sets `boot` or `priority`; every driver is in the boot image by its package metadata, as [the manifests chapter](../manifests/index.md) says. Each of the seven drivers that needs `dma` is started only when an IOMMU isolates DMA.

### From the root to the leaves

The device manager adds the root devices `platform:acpi`, one `platform:pci-host-ecam` for each ECAM range of the MCFG, and the framebuffer and render devices. Every other device is added by a driver as a child of its own device, with the hardware IDs that name what it is.

```mermaid
flowchart TD
    R["Root devices"] --> A["acpi: platform:acpi"]
    R --> P["pcibus: platform:pci-host-ecam"]
    R --> F["basicgraphics: platform:boot-framebuffer, platform:basic-render"]
    A --> PS["ps2: acpi:i8042"]
    A --> RT["rtc: acpi:pnp0b0x"]
    P --> X["xhci: pci:c0c0330"]
    P --> H["ahci, nvme, virtioblk: pci:c010601, pci:c010802, pci:v1af4d1042"]
    P --> G["virtiogpu: pci:v1af4d1050"]
    X --> UH["usbhid: usb:c03"]
    X --> US["usbstorage: usb:c08s06p50"]
    US --> D["storage:disk"]
    H --> D
    D --> PT["partition: storage:disk"]
    PT --> FS["btrfs, fat, exfat: gpt:..., fs:..."]
```

### The hardware IDs

| Prefix | Added by | Form |
|---|---|---|
| `platform:` | The device manager | `platform:acpi`, `platform:pci-host-ecam`, `platform:boot-framebuffer`, `platform:basic-render` |
| `display:` | The device manager | `display:boot-framebuffer` |
| `acpi:` | The ACPI server | `acpi:` and the lowercase `_HID` or `_CID`, or `acpi:i8042` |
| `pci:` | The PCI bus driver | `pci:v<vendor>d<device>sv<subsystem vendor>sd<subsystem>r<revision>`, then shorter forms, then `pci:c<class><subclass><prog-if>` and `pci:c<class><subclass>` |
| `usb:` | The xHCI driver | `usb:v<vendor>p<product>i<interface>`, `usb:v<vendor>p<product>`, `usb:c<class>s<subclass>p<protocol>`, `usb:c<class>s<subclass>`, `usb:c<class>` |
| `storage:` | The disk drivers and the partition driver | `storage:disk`, `storage:partition` |
| `gpt:`, `mbr:` | The partition driver | `gpt:<type GUID>`, `mbr:<type>` |
| `fs:` | The partition driver | `fs:btrfs`, `fs:exfat`, `fs:ntfs`, `fs:fat`, `fs:ext` |

### What drivers share

- The libraries that several drivers use are on [Shared driver code](shared.md): the block protocols and pinned memory of the storage drivers, the virtio transport, and the input devices.
- The display drivers share the GPU device library and the protocols of `mikros.gpu`, on [the display drivers page](display/index.md).
- The FAT and exFAT drivers share one file server, on [the file system drivers page](filesystems/index.md).
- Every driver answers `mikros.driver.Driver` and keeps its own channel to the device manager. The `Start` of each is described on its page; a start that finds the device in the wrong state, or is a second start, answers `BAD_STATE`. The drivers answer `PrepareShutdown` with `NOT_SUPPORTED`, except the ACPI server.

## Invariants

- A driver serves only the device it was started for, and the children it added.
- A driver that needs `dma` is not started without an IOMMU that isolates DMA.
- Every driver of the table is in the boot image, so that the devices of the machine work before the root file system is available.

Deliberately absent: drivers outside the boot image in this table (the install service can add drivers of installed packages, which are described with the install service), network, audio and graphics drivers other than the two above, and a driver for the PCI-to-PCI bridges.
