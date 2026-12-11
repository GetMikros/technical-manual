---
title: ACPI server reference
description: The cards of the Acpi protocol that the ACPI server serves, the constants and limits of the server, and the hardware IDs, properties and resources of the devices that it adds.
---

## Overview

This page lists the operations of `mikros.acpi.Acpi`, the limits of the ACPI server, and what a device that it adds looks like. [The concept page](index.md) explains how the server works.

The protocol is served on connections that the service directory makes to the protocol `device.acpi` of the service class `acpi`. Its errors are the values of `mikros.base.Status`. The server also answers the calls of `mikros.driver.Driver`, which [the device manager's page](../../../services/devicemgr/driver-channel.md) lists; the table of this page says how it answers each.

## Operations

### `GetPciRoute`

Gives the interrupt that the firmware wires an interrupt pin of a PCI device to.

| Part | Value |
|---|---|
| Ordinal | 1 |
| Request | `segment` u16, `bus` u8, `device` u8, `pin` u8 |
| Reply | `route`: `gsi` u32, `level` bool, `active_low` bool |
| Access | `public` |

| Error | Condition | State |
|---|---|---|
| `INVALID_ARGS` | `pin` is below 1 or above 4, or `device` is above 31. | Nothing changed. |
| `NOT_FOUND` | No PCI root bridge of the segment leads to the bus, or no routing table has an entry for the device and pin. | Nothing changed. |
| `NO_MEMORY`, `NOT_SUPPORTED`, `TIMED_OUT`, `IO` | ACPICA failed to read a routing table or a link device, mapped as the concept page lists. | Nothing changed. |

The pin is 1 for INTA to 4 for INTD. The server looks for the routing table of the bridge that holds the bus, and when that bridge has none, goes up to the bridge above it with the pin that the device's pin is wired to there, until a bridge has a table or the root bridge has none. `level` and `active_low` are the trigger mode and polarity of the entry, or of the link device's current resource.

### `PowerOff`

Enters sleep state S5. It does not return when it works.

| Part | Value |
|---|---|
| Ordinal | 2 |
| Request | none |
| Reply | none |
| Access | `permission:admin.power.control`, as the connection's check at open, or, once for the connection, the answer to `Broker.Request` with the reason `power off` |

| Error | Condition | State |
|---|---|---|
| `ACCESS_DENIED` | The connection does not hold the permission, the broker could not be reached, or it said no when asked. | Nothing changed. |
| The mapped status | The preparation of S5 or entering it failed, or entering it returned. | The server logs `acpi: entering S5 failed: 0x...`. The preparation runs again at the next call unless `PrepareShutdown` ran it. |

### `Restart`

Resets the machine. It does not return when it works.

| Part | Value |
|---|---|
| Ordinal | 3 |
| Request | none |
| Reply | none |
| Access | `permission:admin.power.control`, as for `PowerOff`, with the reason `restart` |

| Error | Condition | State |
|---|---|---|
| `ACCESS_DENIED` | As for `PowerOff`. | Nothing changed. |
| `IO` | The machine did not reset a second after the FADT's reset register was written, if it has one, and a second after port `0xCF9` was written with `0x06`. | The server logs `acpi: restarting failed: 0x...`. |

A connection that was refused once is not asked again: the first call of `PowerOff` or `Restart` that finds the connection without the permission asks, and the answer holds for both methods on that connection.

### `OnPowerButton`

An event that the server sends to every connection when the power button is pressed.

| Part | Value |
|---|---|
| Ordinal | 4 |
| Fields | none |
| Access | Every connection receives it, from the moment it is made. |

The server sends it from a task that wakes when the glue signals the button, once for each press that it sees, and drops a connection from its list when a send fails.

## Types

### How the server answers `mikros.driver.Driver`

| Method | Answer |
|---|---|
| `Start` | The start of the concept page, once. A second `Start` gets `BAD_STATE`. |
| `Stop` | `OK`, then the process exits with code 0. |
| `ResetChild` | `NOT_SUPPORTED`. |
| `ConnectChild` | `OK` and the channel is kept, when the device is one the server added; `NOT_FOUND` otherwise. |
| `Reconnect` | `NOT_SUPPORTED`. |
| `PrepareShutdown` | `OK` after it kept the firmware memory resources, held the operation regions, and, when `power_off` is set, prepared S5. |

### Limits and constants

| Name | Value | Meaning |
|---|---|---|
| Layer threads | 3 started, at most 8, 256 KiB stack each | The two work queues and the SCI. |
| Block header | 16 bytes | Before each block of `AcpiOsAllocate`, holding its size. |
| Output line | 512 bytes | A line of ACPICA's output that is longer is logged in pieces. |
| ECAM bus | 1 MiB | The configuration space of a bus, mapped when first used. |
| ECAM function | 4096 bytes | The configuration space of a function. |
| Bridges deep | 32 | The most bridges from a PCI root bridge to a bus that the routing follows. |
| Root bridges | 16 | The most PCI root bridges of a segment that the routing finds. |
| `CIDS_MAX` | 8 | The most compatible IDs that the walk keeps for a device. |
| Resources | 16 | The most resources of a `_CRS` that the walk keeps, and that the server passes to `AddDevice`. |
| Name | 64 bytes | The longest device name. |
| Hardware ID | 128 bytes, at most 16 IDs | The limits of `AddDevice`. |
| `RESET_CONTROL` | `0xCF9`, value `0x06` | The port and value of the second reset. |
| `RESET_WAIT` | 1 s | How long the server waits after a reset before it goes on. |
| SCI check | 1 s | How often the SCI's thread looks whether its handler was removed. |
| Power registers | 7 | PM1a and PM1b control, the reset register, PM1a and PM1b event blocks, GPE0 and GPE1. |

### The status of ACPICA

| Value | Name | Mapped to |
|---|---|---|
| `0x0000` | `AE_OK` | success |
| `0x0001` | `AE_ERROR` | `IO` |
| `0x0004` | `AE_NO_MEMORY` | `NO_MEMORY` |
| `0x0005`, `0x0006` | `AE_NOT_FOUND`, `AE_NOT_EXIST` | `NOT_FOUND` |
| `0x000F` | `AE_SUPPORT` | `NOT_SUPPORTED` |
| `0x0011` | `AE_TIME` | `TIMED_OUT` |
| `0x1001` | `AE_BAD_PARAMETER` | `INVALID_ARGS` |
| other | | `IO` |

### The devices that the server adds

| Part | Value |
|---|---|
| Hardware IDs | `acpi:` and the lowercase `_HID`, then `acpi:` and each lowercase `_CID`. |
| Name | The last segment of the ACPI path, in lowercase. |
| Property `path` | The ACPI path. |
| Property `century` | `0x` and the index of the FADT's century register, on the devices with `PNP0B00`, `PNP0B01` or `PNP0B02` and only when the FADT names one. |
| Resources | Kind 2 (I/O ports), 1 (memory) or 3 (interrupt), shared, in the order of the `_CRS`. |
| `i8042` | One device `i8042`, ID `acpi:i8042`, that holds the first keyboard (`PNP0303`, `PNP030B`) and the first mouse (`PNP0F03`, `PNP0F13`) with the resources of both. |
