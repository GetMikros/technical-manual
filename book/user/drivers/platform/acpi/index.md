---
title: ACPI server
description: The ACPI server runs ACPICA on the firmware's tables, adds the namespace's devices, routes PCI interrupt pins, powers the machine off and restarts it, and reports the power button.
---

## Overview

The ACPI server is the driver of the `platform:acpi` device, which the device manager adds from the RSDP that the bootloader found. It starts ACPICA, the open ACPI interpreter, on the firmware's tables and gives it an operating system layer made of the runtime's threads, futexes and clock and of resources from the device manager. It then adds the devices that the namespace describes, with their hardware IDs and resources, as children of its own device, and publishes the `acpi` service class.

The service serves `mikros.acpi.Acpi`: the route of a PCI interrupt pin, power-off, restart, and the event of the power button. The server depends on the [device manager](../../../services/devicemgr/index.md) for every resource, on the [permission broker](../../../services/permbroker/index.md) for the permission to power the machine off, and on the [service directory](../../../servicemgr/directory.md) to reach the broker. Its protocol cards are in the [reference](reference.md).

## Model

### The device and the manifest

The device manager adds the root device `acpi` with the hardware ID `platform:acpi` and the property `rsdp`, the physical address of the RSDP as `0x` and lowercase hexadecimal digits. The server starts for that device only.

| Key | Value | Effect |
|---|---|---|
| `match` | `platform:acpi` | The one device that the server drives. |
| `kind` | `normal` | A normal driver, not a fallback. |
| `needs` | `bus`, `ioports` | The device manager gives the channel for the device's children and the right to enable I/O ports. The `dma` need is not asked. |
| `permissions` | `system.permissions.read`, `system.permissions.request` | The server asks the broker whether a client may power off or restart. |

The package is `image = "boot"`, built on `mikros-rt` without the standard library, and its license is MPL-2.0. ACPICA is not part of the package: `cargo xtask acpica` builds a static library from a [pinned release](../../../ports/hardware.md#acpica), with the glue of the package in `glue/` written in C under the BSD-3-Clause license, and the package's build script links it.

### What the server owns

| State | Owner | Lifetime |
|---|---|---|
| The tables and the namespace | ACPICA, inside the process | The process. |
| The resources that ACPICA's layer obtained (mapped memory, enabled ports) | The layer | Never given back, except mappings that nothing else uses. |
| The children it added, as device IDs, and the channels that `ConnectChild` gave it | The server's `Started` record | The process. |
| The broker connection | The `Acpi` record, shared by all connections | The process. |
| The connections of the service, as weak references | The `Acpi` record | Until a send of `OnPowerButton` finds one closed. |

### The threads

ACPICA is started and called on the thread of the server's executor. The layer starts three more threads, each with a stack of 256 KiB, and caps the threads that it starts at 8: two that run the work that `AcpiOsExecute` queues (one for notifications and one for the other work, so that a notification handler that waits cannot hold up the general purpose events), and one that waits for the system control interrupt. `AcpiOsGetThreadId` tells the threads apart by the stack that holds the stack pointer: the executor's thread has the ID 1 and a started thread has its slot plus 2.

### Resources

Every range of memory or ports that ACPICA touches comes from `DeviceManager.RequestResource`, always asked for shared with other drivers.

- **Memory.** A request maps the pages that cover the range, uncached. A mapping that covers a later request serves it too, so the tables, which are mapped again and again, cost one request. Memory inside a firmware memory resource that `PrepareShutdown` gave is mapped through that resource without a request.
- **Ports.** The ports of a request are enabled for the process once, and a range that an earlier request holds is not asked for again.
- **Refusals.** A range that the device manager refused is remembered and not asked for again. The first refusal is logged, and an access to such a range fails.
- **Operation regions.** The glue's handlers of the `SystemMemory` and `SystemIO` regions ask for the resource of each access before they make it. A refused resource fails the access with `AE_ACCESS` and logs the region once; the report that ACPICA makes of that failure is not logged again. `PCI_Config` regions use ACPICA's own handler.
- **PCI configuration space.** It is reached through the ECAM ranges of the MCFG, read once, and mapped one bus at a time, 1 MiB, the first time a function of the bus is used. A function's space is 4096 bytes, and an access must lie in it and be aligned to its width.

## Behavior

### Start

```mermaid
flowchart TD
    A["Driver.Start with the device, resources and the manager"] --> B{"Property rsdp valid?"}
    B -- "no" --> X1["INVALID_ARGS, logged"]
    B -- "yes" --> C["Install the layer, start its threads"]
    C -- "a thread does not start" --> X2["NO_RESOURCES"]
    C --> D["Find the tables, parse the FADT"]
    D -- "fails" --> X3["The status of ACPICA, mapped"]
    D --> E["Hold the power registers, read the ECAM ranges and the SCI"]
    E --> F["Enable ACPI mode and the SCI, initialize the namespace"]
    F -- "fails" --> X3
    F --> G["Tell the firmware that I/O APICs route interrupts"]
    G --> H["Connect to the broker, watch the power button"]
    H --> I["Add the devices of the namespace"]
    I --> J["Publish the acpi service class"]
    J -- "refused" --> X4["INTERNAL"]
    J --> K["Reply OK, serve connections"]
```

The server runs these steps in the call of `Start`, and replies when the last is done. `Start` is accepted once: the directory handle that it needs is taken, so a second `Start` gets `BAD_STATE`. The statuses of ACPICA map to the base statuses by this table: `AE_NOT_FOUND` and `AE_NOT_EXIST` to `NOT_FOUND`, `AE_BAD_PARAMETER` to `INVALID_ARGS`, `AE_NO_MEMORY` to `NO_MEMORY`, `AE_SUPPORT` to `NOT_SUPPORTED`, `AE_TIME` to `TIMED_OUT`, and every other to `IO`.

The steps of ACPICA's start, in order:

1. The glue finds the firmware's tables from the RSDP and parses the FADT.
2. The server obtains and keeps the resources of the registers that power-off and restart write: the PM1a and PM1b control registers, the reset register, the PM1a and PM1b event blocks and the GPE0 and GPE1 blocks, in I/O ports or in memory as the FADT says, and the reset control port `0xCF9`. One that cannot be had is logged and skipped.
3. The ECAM ranges are read from the MCFG, and none are kept without one.
4. The number, GSI, trigger mode and polarity of the system control interrupt (SCI) are read from the FADT. The GSI of an ISA interrupt number comes from the MADT's interrupt source overrides, and the SCI is level triggered and active low unless one says otherwise.
5. ACPI mode and the SCI are enabled and the namespace's objects are initialized. A thread waits for the SCI and runs ACPICA's handler each time it comes. It looks every second whether the handler was removed.
6. The firmware is told, through `\_PIC`, that interrupts are routed through I/O APICs, when it has the method.

The broker is reached through the directory by the protocol `mikros.permissions.Broker`. When it cannot be reached, no client may power off or restart. When the power button cannot be watched, the server logs a warning and goes on.

### The devices of the namespace

The glue walks the namespace and passes on each device whose `_STA` says present and enabled (a device with no `_STA` counts as present, enabled, shown and functioning) and that has a `_HID`, except PCI host bridges. The walk goes on below host bridges and below the objects of PCI functions, which have an `_ADR` and no `_HID`, so that the devices of an LPC bridge are found. A device keeps its `_HID` and at most 8 `_CID`, and at most 16 resources of its `_CRS`: I/O ports, memory ranges and interrupts, with the trigger mode, polarity and sharing of the interrupts.

The server adds each device with `DeviceManager.AddDevice`, with no time limit:

| Part | Value |
|---|---|
| Name | The last segment of the ACPI path, in lowercase, at most 64 bytes, cut at a character boundary. |
| Hardware IDs | `acpi:` and the `_HID` in lowercase, then each `_CID` the same way, at most 16 and 128 bytes each. |
| Properties | `path`, the ACPI path. For a CMOS clock, which has the ID `PNP0B00`, `PNP0B01` or `PNP0B02` as `_HID` or `_CID`, also `century` with the index of the FADT's century register as `0x` and hexadecimal digits, when the FADT names one. |
| Resources | One resource of the device manager for each `_CRS` resource, requested shared: kind 2 for I/O ports, 1 for memory, 3 for an interrupt. A refused one is logged and left out. |

The PS/2 keyboard and mouse are one device. The first device with `PNP0303` or `PNP030B` as `_HID` or `_CID` is the keyboard, and the first with `PNP0F03` or `PNP0F13` is the mouse. The server adds them as the device `i8042` with the single ID `acpi:i8042`, the path of the keyboard or, without one, of the mouse, and the resources of both. A second keyboard or mouse is added like any other device. A device that `AddDevice` refuses is logged and not added, and the server goes on.

The IDs of the added devices are the server's children. `ConnectChild` for one of them succeeds and keeps the channel, on which nothing is served, because the server has no bus protocol for its children; it fails with `NOT_FOUND` for any other device. `ResetChild` and `Reconnect` fail with `NOT_SUPPORTED`.

### The acpi service

The class `acpi` is published through `PublishService`, and the service directory connects clients to the protocol `device.acpi`. A connection for any other protocol is closed. Each connection hears of the power button from the start, with no permission.

When a connection opens, the server asks the broker once whether the client holds `admin.power.control`, with `Check`, and keeps the answer for the connection. A client that does not hold it is asked once with `Request`, with the reason `power off` or `restart`, at its first call of `PowerOff` or `Restart`, so that an administrator may allow it; a later call on that connection does not ask again, and fails with `ACCESS_DENIED` if the answer was no. [The reference](reference.md) has the cards.

### Powering off and restarting

```mermaid
flowchart TD
    A["PowerOff"] --> B{"Allowed?"}
    B -- "no" --> X1["ACCESS_DENIED"]
    B -- "yes" --> C{"S5 prepared?"}
    C -- "no" --> D["Evaluate _PTS"]
    D -- "fails" --> X2["The mapped status"]
    D --> E["Enter S5"]
    C -- "yes" --> E
    E -- "returns" --> X3["Logged, the mapped status"]
    R["Restart"] --> S{"Allowed?"}
    S -- "no" --> X1
    S -- "yes" --> T{"FADT has a reset register?"}
    T -- "yes" --> U["Write it, wait 1 s when the write worked"]
    T -- "no" --> V["Write 0x06 to port 0xCF9, wait 1 s"]
    U --> V
    V --> X4["Returns IO: the machine did not reset"]
```

Entering S5 does not return when it works. The preparation, which evaluates `\_PTS`, runs at most once: `PrepareShutdown` runs it, with `power_off` set, while resources can still be had, and `PowerOff` then only enters S5. When the preparation failed, `PowerOff` does not run it again.

`PrepareShutdown` is called on the server by the device manager before it exits, with the firmware memory resources of the machine. It keeps the memory resources among them, so that the methods that run at power-off and restart can map their memory, holds the I/O ports of every `SystemIO` operation region in the namespace and the memory of every `SystemMemory` one, except those held already, and logs how many it held, how many were refused and how many firmware ranges it kept. It then replies `OK`, whatever the preparation of S5 returned; a failed preparation is logged. A restart of the machine does not need the preparation.

### The power button

The glue watches the fixed power button event and the notifications of power button devices. A press runs a function on a thread of the layer that signals an event, and a task of the server sends `OnPowerButton` to every connection, forgets the connections whose send failed, and logs `acpi: the power button was pressed`.

### Ending

`Stop` replies and ends the process with exit code 0. When the `Driver` channel closes after a successful start, as it does when the device manager exits at shutdown, the server goes on serving its connections for ever, so that the service manager's connection works until the machine is powered off or restarted. A close before `Start` ends the process with exit code -1, the same as an executor or startup transfer that fails.

## Implementation

The package has the modules `acpica` (the layer, in submodules `osl`, `threads`, `sync`, `physical`, `ports`, `pci`, `interrupts`, `regions`, `devices`, `route` and `power`), `devices` (what is added), `host` (what the server gives the layer) and `service` (the `Acpi` protocol and the power button), and the C files `devices.c`, `ecam.c`, `power.c`, `regions.c`, `resources.c`, `route.c`, `sci.c` and `start.c` in `glue/`. Only the `acpica` and `service` modules contain `unsafe` code.

The layer's functions are the `AcpiOs` functions of ACPICA: `AcpiOsAllocate` puts a 16-byte header with the block's size before each block, locks and mutexes are one kind of lock on futexes, semaphores are counted, the table and predefined overrides are always empty, `AcpiOsStall` spins, `AcpiOsSleep` sleeps the thread, and a fatal AML operation or a breakpoint is logged. A call to the device manager takes a lock on the manager's client, so that one call is made at a time from any thread.

ACPICA writes its output through the layer, which collects it and logs each line when it ends or reaches 512 bytes. A line that starts with `ACPI Error`, `ACPI Exception` or `Firmware Error` is logged as an error, one that starts with `ACPI Warning` or `Firmware Warning` as a warning, and any other as information; each line starts with `acpi: `.

The routing of a PCI interrupt pin finds the bridge above the device by the `_ADR` and the secondary bus numbers in the bridges' configuration space, up to 32 bridges deep and with at most 16 PCI root bridges in a segment, and uses the `_PRT` of the nearest bridge that has one. A link device's current resource gives the interrupt.

## Invariants

- ACPICA is called only from the executor's thread or from a thread that the layer started.
- Every range of memory or ports that ACPICA uses comes from a resource of the device manager, and a range that was refused is never mapped.
- `PowerOff` and `Restart` run only for a connection that the broker allowed.
- The server never gives a resource back to the device manager, except the mappings that nothing else uses.

Deliberately absent: a bus protocol for the devices that the server adds, a reset of a child, a reconnection after a restart of the server's parent, and sleep states other than S5.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| No `rsdp` | The property is missing or is not `0x` and lowercase hexadecimal digits | `Start` fails with `INVALID_ARGS`, logged. | None. |
| ACPICA does not start | A step of the start fails: tables, the SCI, enabling ACPI mode, or `\_PIC` | `Start` fails with the mapped status, logged as `acpi: starting ACPICA failed: 0x...`. | None. |
| A resource is refused | The device manager refuses a range that ACPICA needs | The access fails, the range is logged once and not asked for again. A refused resource of a device is left out of the device. | None. |
| The broker cannot be reached | It is not running when the server starts | No client may power off or restart, and `PowerOff` and `Restart` fail with `ACCESS_DENIED`. | Restart the server. |
| The power button is not watched | The glue cannot install the event | A warning is logged and no `OnPowerButton` is sent. | None. |
| Entering S5 returns | The firmware did not power the machine off | The error is logged and `PowerOff` replies with the mapped status. | None. |
| A restart does not happen | Neither the reset register nor port `0xCF9` reset the machine | `Restart` replies `IO` after one or two seconds. | None. |
| A device cannot be added | `AddDevice` refuses it | It is logged and left out. | None. |
| The device manager's channel closes before `Start` | The device manager ends | The process exits with -1. | None. |

## Security considerations

- The server is a driver of the boot image with the right to enable I/O ports and to ask for any resource that the device manager grants. It asks for each range shared, so it does not take a range from the driver that owns it.
- Powering off and restarting need `admin.power.control`, checked once for each connection and asked for once with `Request`. `GetPciRoute` is public, and gives only what the tables say.
- The server serves its connections after the device manager has exited, so a client of the service does not depend on the device manager at that point.
- Firmware code runs in the server: an AML method can read and write the ranges that the server obtained. The server cannot tell what a method does with them.
