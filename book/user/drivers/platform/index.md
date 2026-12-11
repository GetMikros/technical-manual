---
title: Platform and bus drivers
description: The drivers of the platform. The ACPI server and the PCI bus driver add the devices of the machine, the xHCI driver those of the USB bus, and the real-time clock driver is a leaf.
---

## Overview

Four drivers make the devices that other drivers bind to, and one of them is a device itself. The [ACPI server](acpi/index.md) adds the devices that the firmware describes in the ACPI namespace and serves power control. The [PCI bus driver](pcibus/index.md) adds the PCI functions behind each host bridge and serves their configuration space, interrupts and DMA. The [xHCI driver](xhci/index.md) adds the devices of the USB bus, as interfaces. The [real-time clock driver](rtc/index.md) is a leaf: it drives the CMOS clock that the ACPI server adds, for the time service.

Each of them is bound to a device by its hardware ID, as [the drivers page](../index.md) lists, and each has a concept page and a reference page.

## Model

| Driver | Parent device | Children | Serves |
|---|---|---|---|
| ACPI server | `platform:acpi` | The devices of the namespace | `mikros.acpi.Acpi` |
| PCI bus driver | `platform:pci-host-ecam` | One for each PCI function with a type 0 header | `mikros.pci.Device` for each function, on the channel of its driver |
| xHCI driver | `pci:c0c0330` | One for each interface of each USB device | `mikros.usb.Interface` for each interface, on the channel of its driver |
| Real-time clock driver | `acpi:pnp0b00` to `acpi:pnp0b02` | none | `mikros.time.Rtc` |

A bus driver gives the driver of each child a `bus` channel on which it serves a bus protocol: the PCI bus driver `mikros.pci.Device`, the xHCI driver `mikros.usb.Interface`. The ACPI server has no bus protocol for its children; it keeps the channels that `ConnectChild` gives and serves nothing on them.

## Invariants

- Each device that a bus driver adds is added with the hardware IDs and properties that name it, and nothing else about the device is known to the device manager.
- A bus driver serves a child's protocol only on the channel that `ConnectChild` gave for that child.
