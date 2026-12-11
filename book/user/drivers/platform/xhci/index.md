---
title: xHCI driver
description: The xHCI driver is the USB host process of one xHCI controller. It enumerates devices and hubs, adds a device for each interface, and serves each interface's driver its transfers.
---

## Overview

The xHCI driver drives a PCI function of class `0c0330`, an xHCI USB controller. One process serves one controller. It takes the controller over from firmware, brings it up with a command ring and the event ring of interrupter 0, enumerates the devices on the root hub ports and on the hubs behind them, selects each device's first configuration, and adds a device for each interface of it, named `usb-<port>-<interface>`. The driver of an interface, such as the [mass storage driver](../../storage/usbstorage/index.md) or the [HID driver](../../input/usbhid/index.md), gets `mikros.usb.Interface` on the bus channel that `ConnectChild` gives it, and moves data only through its own interface's endpoints.

The driver depends on the [PCI bus driver](../pcibus/index.md) for the controller's BAR, interrupts and DMA, and on the [device manager](../../../services/devicemgr/index.md) for the devices it adds and for the `DMA` resource. The cards of `Interface` are in the [reference](reference.md).

## Model

### The device and the manifest

| Key | Value | Effect |
|---|---|---|
| `match` | `pci:c0c0330` | A PCI function with class 0c, subclass 03 and programming interface 30. |
| `kind` | `normal` | A normal driver. |
| `needs` | `dma` | Granted only when DMA is isolated. |

`Start` needs the bus channel and one resource of kind `DMA` (4); without either it fails with `INVALID_ARGS`. The package is `image = "boot"`, built on `mikros-rt` without the standard library, and uses the [shared storage code](../../shared.md) for the PCI bus, mapped registers, contiguous memory and the unconfirmed-stop marks.

### What the driver owns

| State | Owner | Lifetime |
|---|---|---|
| The registers, the device context base address array (DCBAA), the scratchpads, the command ring and the event ring | The controller | Until the process ends. |
| A slot for each attached device, with its input and device contexts, its default control endpoint and its other endpoints | The device | Until the device is detached or the driver ends. |
| The transfer ring of each endpoint and the transfers on it | The endpoint | Until the endpoint is dropped, the device is detached or reset. |
| A pool of zeroed pages for the data of control and interrupt transfers | The controller | The process. |
| The interface devices, by the device manager's ID | The USB core | Until the device is detached or replaced. |

All of this runs on the driver's one thread. A task waits for each transfer.

### Devices and interfaces

A device is addressed by the root hub port and a route string: 4 bits for the port of each hub below the root hub, up to 5 tiers. A device that is deeper, or on a hub port above 15, is not enumerated and is logged. Each interface device has the hardware IDs, in this order:

| ID | Holds |
|---|---|
| `usb:v<vendor>p<product>i<interface>` | Vendor, product and interface number, 4, 4 and 2 lowercase hexadecimal digits. |
| `usb:v<vendor>p<product>` | Vendor and product. |
| `usb:c<class>s<subclass>p<protocol>` | The interface's class, subclass and protocol, 2 digits each. |
| `usb:c<class>s<subclass>` | Class and subclass. |
| `usb:c<class>` | Class. |

Its name is `usb-` and the root hub port, then `.` and the hub port at each tier below, and `-` and the interface number, as `usb-2.3-0`. It has the property `location`: `usb-` and the root hub port, then `/usb-` and the hub port at each tier. Only alternate setting 0 of each interface gets a device, and hub interfaces get none: the driver handles hubs itself.

## Behavior

### Start

```mermaid
flowchart TD
    A["Start with the bus channel and the DMA resource"] --> B["Map BAR 0, enable bus mastering, get the BTI"]
    B --> C["Take the controller over from firmware"]
    C --> D["Halt and reset it"]
    D --> E["DCBAA, scratchpads, command ring, event ring"]
    E --> F["One MSI, or the INTx event"]
    F --> G["Run: interrupts on"]
    G --> H["Power the root hub ports, enumerate what is connected"]
    B -- "a request is refused" --> X1["The bus driver's status"]
    C -- "firmware keeps it" --> W["Warn, take it anyway"]
    D -- "fails" --> X2["INTERNAL"]
    F -- "fails" --> X3["The status"]
```

The take-over uses the USB legacy support capability when the controller has one: the driver sets the OS owned semaphore, waits for firmware to clear the BIOS owned one for at most 1 s, and disables the SMIs in any case. If the firmware did not let go, the driver logs `xhci: firmware kept the controller; taking it anyway` and goes on. Halting and resetting each wait at most 1 s and a failure is `INTERNAL`. The memory for the controller's structures is contiguous and zeroed, and, when the controller has no 64-bit addressing (`AC64` clear), below 4 GiB. A controller that needs scratchpad buffers gets one page for each, and the array of their addresses in the DCBAA's first entry.

The controller gets one interrupt: `EnableMsi(1)` of the bus channel, and, when that fails, the INTx event. Each interrupt acknowledges the line first, clears the interrupt pending bit of interrupter 0, processes every new event on the event ring, and moves the dequeue pointer past them. On a shared INTx line the handler acts only when `USBSTS.EINT` is set.

`Start` replies when the controller runs. A task then powers each root hub port that is not powered and looks at every port that already has a device. The ports that the supported protocol capabilities cover give each port's USB revision, 2 or 3, which the log lines name.

### Enumerating a device

A root hub port with a change (connection or reset) is handled by removing the device that was on it when the device is gone or connected again, and enumerating the one that is connected now. For a hub port the same happens on the status change that the hub reports.

1. The port is reset and the driver waits at most 500 ms for the reset to complete and the port to be enabled; the speed comes from the port status.
2. A slot is enabled and the device addressed with an Address Device command; a low- or full-speed device directly behind a high-speed hub gets that hub's transaction translator.
3. The driver reads the first 8 bytes of the device descriptor to set the default control endpoint's maximum packet size, then the whole descriptor, then the first configuration descriptor, at most 4096 bytes, each request limited to 5 s.
4. It reads the manufacturer, product and serial number strings in US English when the device lists it, and otherwise in the first language listed.
5. It configures the endpoints of alternate setting 0 of each interface, other than isochronous endpoints, and sends `SET_CONFIGURATION`.
6. For a hub it starts a task that handles the hub's ports; otherwise it adds the interface devices.

A device whose enumeration fails is logged with the status and its slot is disabled. A device is detached, with the devices behind a hub first, by failing every transfer with `PEER_CLOSED`, removing its interface devices and disabling its slot.

### Hubs

A hub's descriptor gives its port count, whether it has a transaction translator for each port, and the think time. The driver tells the controller that the device is a hub, gives a USB 3 hub its depth, powers its ports and starts at every port, then waits on the hub's status change endpoint with no deadline. A change is handled as at the root hub: the status and change bits are read, the changes cleared, and a connected port is reset, which takes at most 500 ms.

### Serving an interface

`ConnectChild(device, bus, dma)` finds the interface device, waiting for it at most 5 s because the device manager may ask before the driver has seen its own reply to `AddDevice`; it replies `OK` or `NOT_FOUND`, then serves `Interface` on the channel until it closes. Transfers are enqueued in the order the requests arrive, and each one is then awaited in a task of its own, so many may be outstanding.

| Transfer | Rules |
|---|---|
| Control | The default control endpoint of the device. A request that sets the address or the configuration, or that names another interface or an endpoint that is not the interface's (an endpoint other than 0), is refused with `ACCESS_DENIED`. The data stage is at most 4096 bytes: an IN request has no data, an OUT request has exactly `length` bytes. |
| Interrupt | An interrupt endpoint of the interface's current alternate setting. IN: `length` at most 1024 and no data; OUT: the data. |
| Bulk | A bulk endpoint of the current alternate setting, on the pages of a memory object. The pages are pinned for the controller with the BTI. A controller without 64-bit addressing and a buffer above 4 GiB go through a bounce buffer below it. |

A transfer that is not complete at its deadline is cancelled and fails with `TIMED_OUT`: the endpoint is stopped, the transfer's TD is taken off the ring, and the endpoint is started again. A stall is `BAD_STATE`, a babble or transaction error `INTERNAL`; the endpoint is halted and the driver resets it and moves its dequeue pointer past the transfer before new transfers are enqueued.

### Reset

`ResetChild(device)` resets the USB device of an interface device: it fails all transfers of the device's interfaces, resets its port, gives it its address again, and reads its descriptors. When the device and configuration descriptors are the same, the interface devices are kept and the configuration is applied again, with each interface back at alternate setting 0, and the call replies `OK`. When they differ, the driver removes the interface devices, enumerates the device as a new one, and the call fails with `NOT_FOUND`; the same status is the answer for an unknown interface.

### Ending

`Stop` halts the controller, replies, and the process ends with exit code 0. `Reconnect` replaces the bus channel of the PCI function. `PrepareShutdown` fails with `NOT_SUPPORTED`. A start of a started driver gets `BAD_STATE`.

## Implementation

The package has the modules `controller` (the bring-up, interrupts, commands and the event ring), `regs` (the capability, operational, runtime and port registers and the extended capabilities), `ring` (TRB rings of 4096-byte segments, each ending in a link TRB; the command ring has 1 segment, a bulk endpoint's transfer ring 16 and any other endpoint's 1), `device` (slots, contexts and endpoint configuration), `usb` (the core), `hub`, `descriptors`, `transfer` (the TDs of one endpoint) and `interface` (the protocol), and `wait` for waiting in one thread.

A command waits at most 5 s for its completion and fails with `TIMED_OUT`. When an endpoint does not confirm a stop, the driver asks the device manager to reset the controller, and the pages that a class driver pinned before are closed into the quarantine and not unpinned.

## Invariants

- A class driver reaches only the endpoints of its own interface, and the default control endpoint with requests that do not change the device's address or configuration or name another interface.
- Every transfer is completed exactly once: by its event, by its deadline, or by `PEER_CLOSED` when the device is gone.
- No TD is enqueued on an endpoint while it recovers from a halt.
- The controller never reaches memory that the driver did not pin or allocate for it.

Deliberately absent: isochronous transfers (their endpoints are not configured), more than 5 hub tiers, a protocol for USB class requests that cross interfaces, and suspend and resume.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| `Start` fails | No bus channel or no `DMA` resource | `INVALID_ARGS`. | None. |
| The controller does not come up | It does not halt or reset in 1 s | `INTERNAL`. | None. |
| A device is not enumerated | The port reset times out, a descriptor request fails, or the device is deeper than 5 tiers | The device is logged, its slot is disabled and no device is added. | Connect it again. |
| A command does not complete | The controller does not answer in 5 s | `TIMED_OUT` to the caller. | None. |
| A transfer stalls | The endpoint stalls | `BAD_STATE` for that transfer; the endpoint is recovered. | `ClearHalt`, as the class driver needs. |
| A transfer times out | The device does not answer by its deadline | `TIMED_OUT`; the transfer is taken off the ring. | None. |
| The device goes | It is unplugged | Pending transfers fail with `PEER_CLOSED` and the interface devices are removed. | Plug it in again. |

## Security considerations

- A class driver can send control requests on the device's default endpoint only for its own interface or the device; set-address and set-configuration requests, which would change what the host process knows about the device, are refused.
- A bulk transfer pins only the pages of the memory object that the class driver gives, with the controller's BTI, so the controller reaches no other memory. A buffer above 4 GiB for a controller without 64-bit addressing goes through a bounce buffer that the driver owns.
- The driver needs `dma`, so the device manager starts it only when an IOMMU isolates DMA.
