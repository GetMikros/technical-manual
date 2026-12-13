---
title: PCI bus driver
description: The PCI bus driver finds the functions behind a host bridge through ECAM, adds each as a device with its BARs and bus transaction initiator, and serves their configuration space, interrupts and reset.
---

## Overview

The PCI bus driver, `pcibus`, drives a `platform:pci-host-ecam` device, which the device manager adds for each ECAM range of the MCFG. It maps the range of the host bridge uncached, scans its buses for functions with a type 0 header, sizes and claims their BARs, makes a bus transaction initiator (BTI) for each, and adds each function as a child device named `pci-<segment>:<bus>:<device>.<function>`. For each child it serves `mikros.pci.Device` on the bus channel that `ConnectChild` gives it, so the driver of a function reaches its configuration space, BARs, interrupts and DMA only through this driver.

It depends on the [device manager](../../../services/devicemgr/index.md) for every resource and for the devices it adds, on the [ACPI server](../acpi/index.md) for the route of an interrupt pin, and on the service directory to find the ACPI server. The cards of `Device` are in the [reference](reference.md).

## Model

### The device and the manifest

| Key | Value | Effect |
|---|---|---|
| `match` | `platform:pci-host-ecam` | One device for each host bridge. |
| `kind` | `normal` | A normal driver. |
| `needs` | `bus`, `dma` | The channel for the children, and DMA, when the system isolates it. |
| `permissions` | `system.devices.manage` | The right to manage devices. |

The device carries the properties `segment`, `bus_start` and `bus_end` in decimal, `ecam_base` as `0x` and lowercase hexadecimal, and `dma_isolated` as `true` or `false`, which [the device manager's page](../../../services/devicemgr/devices.md) describes. `Start` gets one `MMIO` resource that covers the range. The package is `image = "boot"`, built on `mikros-rt` without the standard library, with the module `pci` that is also built for the host tests.

### Functions

A function is found by its address: bus, device and function. The scan reads the vendor ID of function 0 of each of the 32 devices of each bus in the range. A vendor ID of `0xFFFF` means no device. A device whose header type has the multi-function bit set has its 8 functions read, and any other only function 0. Only functions whose header layout is type 0 become devices: PCI-to-PCI bridges (type 1) are not devices of this driver.

Each device has:

- the name `pci-` and the segment, bus, device and function in lowercase hexadecimal, as `pci-0000:00:1f.2`;
- five hardware IDs, from the most specific to the least: `pci:v<vendor>d<device>sv<subsystem vendor>sd<subsystem>r<revision>`, the same without the revision, `pci:v<vendor>d<device>`, `pci:c<class><subclass><prog-if>` and `pci:c<class><subclass>`, all in lowercase hexadecimal with 4 digits for the IDs and 2 for the others;
- one property `bar<index>` with the size of each implemented BAR, as `0x` and hexadecimal, so that a device that the device manager keeps for a restarted driver does not have to be sized again;
- no resources. A driver gets the resources of its BARs from `GetBar`.

### BARs

Each BAR of a type 0 header is sized by writing all ones to it, reading it back and restoring it, with memory and I/O decoding off. A 64-bit memory BAR takes two registers and counts as one BAR. The lowest set address bit of the read-back value is the size. A BAR with size 0 is not implemented and is left out.

The driver claims what each BAR decodes from the device manager, exclusive:

| BAR | Claim |
|---|---|
| I/O | An `IOPORT` resource of exactly the BAR's range. |
| Memory | An `MMIO` resource of the pages that the BAR touches, its base rounded down to a page and its end rounded up. The memory BARs of one function that touch the same pages share one resource that covers the union. |
| Memory, shares a page with a BAR of another function | No resource: `GetBar` fails with `ACCESS_DENIED`. |

A claim that the device manager does not grant also leaves the BAR without a resource, with `ACCESS_DENIED`.

A function that the device manager kept for this restarted driver may have a driver that is using it, so its BARs are not written to size them. If the kept device's `bar` properties name exactly the BARs that the registers show as implemented, each with a valid size that its base is aligned to, the sizes are taken from them. The driver logs how many functions it took that way.

### DMA

The driver asks the device manager once for a `BTI` resource that covers the requester IDs of the host bridge's buses: segment, then the bus range, as `segment << 16 | bus << 8` and a count of the buses times 256. For each function it makes a BTI from that resource with the function's requester ID, `segment << 16 | bus << 8 | device << 3 | function`. The function's driver gets it with `GetBti`, when its manifest needs `dma`. A function whose BTI could not be made reports the status that failed.

When the host bridge says that DMA is isolated, the driver first enables Access Control Services on every PCI Express root port and switch downstream port in the bus range that has the capability, with source validation, peer-to-peer request and completion redirect and upstream forwarding, so that requests between the devices below one switch go up to the IOMMU, and logs how many ports it set up.

## Behavior

### Start

```mermaid
flowchart TD
    A["Driver.Start with the device, the MMIO resource, the manager"] --> B{"Properties and MMIO valid?"}
    B -- "no" --> X1["INVALID_ARGS"]
    B -- "yes" --> C["Map the ECAM range uncached"]
    C -- "fails" --> X2["The kernel's status"]
    C --> D["Ask for the BTI resource of the buses"]
    D --> E["Enable ACS, when DMA is isolated"]
    E --> F["Scan the buses, size or take the BARs"]
    F --> G["Claim the BARs, make the BTIs"]
    G --> H["AddDevice for each function"]
    H --> I["Reply OK"]
```

`Start` replies only when every function found has been added, so the device manager knows which functions there are; the device manager answers `AddDevice` on another channel meanwhile. A second `Start` gets `BAD_STATE`, as the directory handle is taken the first time. A `BTI` request that the device manager refuses does not fail the start: the functions get no BTI, with that status. A function that `AddDevice` refuses is left out and the driver goes on.

### Serving a function

`ConnectChild(device, bus, dma)` finds the function of the device ID, waiting while the scan is not finished, and replies `OK`, or `NOT_FOUND` when the driver added no such device. It then serves `Device` on the channel `bus`, without waiting for the driver's replies. The driver sets the I/O and memory decoding bits of the function's command register when it begins to serve. When the channel closes, the driver disables the function's message-signaled interrupts if they are enabled, clears the I/O, memory and bus master bits, and releases the quarantine of the function's BTI.

### Interrupts

A function with an interrupt pin has INTx. `GetInterrupt` returns an event, with `WAIT` and no `SIGNAL`, that the line signals for this function:

1. The driver finds the route of the pin. When the directory lists an instance of `device.acpi`, it asks the ACPI server with `GetPciRoute(segment, bus, device, pin)`. Without one, the route is the global system interrupt in the function's `Interrupt Line` register, level triggered and active low, and a register of `0xFF` means no interrupt.
2. It asks the device manager for an `IRQ` resource of that GSI, shared, and makes an interrupt object with the route's trigger mode and polarity. Lines are kept by GSI, and every function on one shares it.
3. A task waits for the line. Each time it is raised, for each function on it whose `Interrupt Status` bit is set, the driver sets the `Interrupt Disable` bit of the command register and signals the function's event, and then acknowledges the line.
4. `AckInterrupt` clears the event and clears `Interrupt Disable`, so that the function can raise INTx again.

The route is found anew on each `GetInterrupt`. If it changed, the function leaves its old line and joins the new one.

`EnableMsi(count)` uses the MSI-X capability when the function has one, and otherwise the MSI capability. It fails with `NOT_SUPPORTED` without either and with `INVALID_ARGS` for a count of 0. With MSI-X it creates the lesser of `count`, the table size of the capability and 32 interrupts; with MSI, one. It needs the function's BTI. The driver asks the device manager once for an `MSI` resource and makes the interrupts, writes each message into the function (the entries of the MSI-X table, mapped from the BAR the table lives in, or the MSI address and data registers, with the multiple message field 0), enables the capability, sets `Interrupt Disable` and returns the interrupts, with `WAIT`, `WRITE` and `INSPECT`. While message-signaled interrupts are on, `GetInterrupt` and `EnableMsi` fail with `BAD_STATE`, and so does `DisableMsi` while they are off. `DisableMsi` clears the capability's enable bit, clears `Interrupt Disable`, unmaps the table and closes the driver's handles.

### Reset

`ResetChild(device)` resets a function before its driver is started again. It clears the I/O, memory and bus master bits, saves the six BAR registers and the `Interrupt Line` register, and resets with the first method that applies:

| Order | Method | Applies when |
|---|---|---|
| 1 | Function level reset through the PCI Express capability | The device capabilities report FLR. |
| 2 | Function level reset through the Advanced Features capability | Its capabilities byte reports FLR. |
| 3 | A power cycle through D3hot back to D0, with a wait of 10 ms | The power management capability does not set `No_Soft_Reset`. |
| 4 | A reset of the secondary bus of the bridge above | The function is the only one on its bus and a bridge on an earlier bus in the range has that bus as its secondary bus. The reset is held 2 ms. |

It waits 100 ms and then up to 1 s more, checking every 10 ms, until the vendor ID is not `0x0001`, which is what a function answers with while it is not ready. It then restores the BARs and the interrupt line and sets the command register without bus mastering. The quarantine of the function's BTI is released whatever the result. It fails with `NOT_SUPPORTED` when no method applies, `TIMED_OUT` when the function does not come back, and `NOT_FOUND` for a device the driver did not add; the BARs are not restored after a failure.

## Implementation

The package has the module `pci` (header decoding, scan, BAR sizing and claims, capabilities, Access Control Services, reset methods; it reads configuration space through a trait that the host tests implement over memory) and, on Mikros only, `driver` with `bus` (finding and adding), `device` (serving `Device`), `ecam`, `interrupts` and `reset`. A configuration access of 1, 2 or 4 bytes is at `bus_start`-relative `1 MiB * bus + 32 KiB * device + 4 KiB * function + offset`.

The capability lists are followed up to 48 entries and the extended list up to 96, and a list that loops or points below its start is not followed any further.

## Invariants

- A function has a device only if its header layout is type 0.
- A BAR's resource covers the BAR; no two functions get a resource that covers the same page.
- A driver never writes configuration space: `WriteConfig` is refused.
- A function does not decode memory or I/O before its driver is served, and does not after its channel closes.
- Bus mastering is on only for a driver whose manifest needs `dma`.

Deliberately absent: PCI-to-PCI bridges as devices, writes to configuration space by drivers, hot plug, BAR assignment (the firmware's addresses are used), and a new bus channel after a restart (`Reconnect` and `PrepareShutdown` fail with `NOT_SUPPORTED`).

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| `Start` fails | A property of the device is missing or out of range, or there is no `MMIO` resource | `INVALID_ARGS`. | None. |
| The ECAM range cannot be mapped | The resource or the kernel refuses | `Start` fails with the status. | None. |
| No BTI resource | The device manager refuses it | Functions get no BTI; `GetBti`, `EnableMsi` fail with that status. | None. |
| A BAR has no resource | The claim was refused, or another function's BAR shares a page | `GetBar` fails with `ACCESS_DENIED` for that BAR. | None. |
| A function cannot be reset | No reset method, or it does not come back in time | `ResetChild` fails. The device manager accepts `NOT_SUPPORTED` at a restart and fails the child on any other error. | None. |
| The route of an interrupt is not found | No ACPI instance and no valid line, or the ACPI server finds no route | `GetInterrupt` fails with `NOT_SUPPORTED` or the ACPI server's status. | None. |

## Security considerations

- A function's driver reaches only its own function. `ReadConfig` returns any register of it, and `WriteConfig` always fails, so a driver cannot move BARs or change bus master or decoding bits except through `SetBusMaster`.
- `SetBusMaster(true)` and `GetBti` need a driver whose manifest asks for `dma`. The device manager grants `dma` only when DMA is isolated, so a driver cannot be a DMA master without an IOMMU. The driver also enables Access Control Services on bridge ports when it is.
- Each function's DMA goes through a BTI that is bound to its own requester ID. A reset or the end of the driver's channel releases the quarantine of the BTI, so memory that a stopped device could still write is not given back early.
- A function is exclusive to its driver: its BARs are claimed exclusive from the device manager, and a BAR that shares pages with another function's is not given at all.
