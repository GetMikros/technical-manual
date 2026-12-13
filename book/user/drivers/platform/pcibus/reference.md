---
title: PCI bus driver reference
description: The cards of the mikros.pci.Device protocol that the PCI bus driver serves, its types, the access rules of configuration space, and the limits, resource kinds and capability IDs that it uses.
---

## Overview

This page lists the operations of `mikros.pci.Device`, which the driver of each function gets as its bus channel, and the types, limits and constants of the PCI bus driver. [The concept page](index.md) explains how the driver works.

The protocol is served on the channel that `ConnectChild` gives the driver for one function, so every method acts on that function. Its errors are the values of `mikros.base.Status`. Every method is `public` in the policy, because only the function's driver holds the channel.

## Operations

### `GetInfo`

| Part | Value |
|---|---|
| Ordinal | 1 |
| Request | none |
| Reply | `info`: `segment` u16, `bus` u8, `device` u8, `function` u8, `vendor_id` u16, `device_id` u16, `subsystem_vendor_id` u16, `subsystem_id` u16, `revision` u8, `class` u8, `subclass` u8, `prog_if` u8, `interrupt_pin` u8 |
| Errors | none |

The values are those that the driver read from the header when it found the function.

### `ReadConfig`

| Part | Value |
|---|---|
| Ordinal | 2 |
| Request | `offset` u16, `width` u8 |
| Reply | `value` u32 |

| Error | Condition | State |
|---|---|---|
| `INVALID_ARGS` | `width` is not 1, 2 or 4, `offset` is not a multiple of `width`, or `offset + width` is above 4096. | Nothing changed. |

### `WriteConfig`

| Part | Value |
|---|---|
| Ordinal | 3 |
| Request | `offset` u16, `width` u8, `value` u32 |
| Reply | none |

| Error | Condition | State |
|---|---|---|
| `INVALID_ARGS` | The same conditions as `ReadConfig`. | Nothing written. |
| `ACCESS_DENIED` | Every other call: no register is writable by a driver, and the bus driver keeps them all. | Nothing written. |

### `GetBar`

| Part | Value |
|---|---|
| Ordinal | 4 |
| Request | `index` u8 |
| Reply | `bar`: `index` u8, `kind` (`MMIO` 1, `IO` 2), `prefetchable` bool, `base` u64, `size` u64, `resource` handle |

| Error | Condition | State |
|---|---|---|
| `NOT_FOUND` | The function has no implemented BAR with that index. | Nothing changed. |
| `ACCESS_DENIED` | The BAR has no resource: its claim was refused, or another function's BAR shares a page with it. | Nothing changed. |
| Other | The resource cannot be duplicated. | Nothing changed. |

`resource` is a copy of the resource that covers the BAR, with the rights of the original. For memory BARs of one function that share pages it is the same shared resource. `base` and `size` are the BAR's, not the resource's.

### `SetBusMaster`

| Part | Value |
|---|---|
| Ordinal | 5 |
| Request | `enabled` bool |
| Reply | none |

| Error | Condition | State |
|---|---|---|
| `ACCESS_DENIED` | `enabled` is true and the driver's manifest does not need `dma`. | Nothing changed. |

Sets or clears the bus master bit of the command register. Clearing is always allowed.

### `GetInterrupt`

| Part | Value |
|---|---|
| Ordinal | 6 |
| Request | none |
| Reply | `event` handle, with `DUPLICATE`, `TRANSFER`, `WAIT` and `INSPECT` |

| Error | Condition | State |
|---|---|---|
| `BAD_STATE` | Message-signaled interrupts are enabled. | Nothing changed. |
| `NOT_SUPPORTED` | The interrupt pin is 0, or without an ACPI server the `Interrupt Line` register is `0xFF`. | Nothing changed. |
| The ACPI server's status, `PEER_CLOSED` | The route could not be found. | Nothing changed. |
| The device manager's status | The `IRQ` resource of the GSI was refused. | Nothing changed. |

The event is signaled when the function raises INTx. It stays signaled until `AckInterrupt`.

### `AckInterrupt`

| Part | Value |
|---|---|
| Ordinal | 7 |
| Request | none |
| Reply | none |

| Error | Condition | State |
|---|---|---|
| `BAD_STATE` | No INTx event was made for the function. | Nothing changed. |

Clears the event and the `Interrupt Disable` bit of the command register.

### `EnableMsi`

| Part | Value |
|---|---|
| Ordinal | 8 |
| Request | `count` u32 |
| Reply | `interrupts`: up to 32 handles, with `TRANSFER`, `WAIT`, `WRITE` and `INSPECT` |

| Error | Condition | State |
|---|---|---|
| `BAD_STATE` | Message-signaled interrupts are already enabled. | Nothing changed. |
| `NOT_SUPPORTED` | The function has neither MSI-X nor MSI. | Nothing changed. |
| `INVALID_ARGS` | `count` is 0. | Nothing changed. |
| The BTI's status | The function has no BTI. | Nothing changed. |
| The device manager's or the kernel's status | The `MSI` resource or the interrupts could not be made, or the MSI-X table could not be mapped. | The state of an earlier step stays: the capability is not enabled. |

With MSI-X, the number is the least of `count`, the capability's table size and 32, and the vectors are written to the first entries of the table with the mask bit clear. With MSI the number is 1 whatever `count` is. Legacy INTx is disabled while message-signaled interrupts are on.

### `DisableMsi`

| Part | Value |
|---|---|
| Ordinal | 9 |
| Request | none |
| Reply | none |

| Error | Condition | State |
|---|---|---|
| `BAD_STATE` | Message-signaled interrupts are not enabled. | Nothing changed. |

### `GetBti`

| Part | Value |
|---|---|
| Ordinal | 10 |
| Request | none |
| Reply | `bti` handle |

| Error | Condition | State |
|---|---|---|
| `ACCESS_DENIED` | The driver's manifest does not need `dma`. | Nothing changed. |
| The BTI's status | The function has no BTI: the host bridge's `BTI` resource was refused, or the BTI could not be made. | Nothing changed. |

## Types

### How the driver answers `mikros.driver.Driver`

| Method | Answer |
|---|---|
| `Start` | The start of the concept page, once. |
| `Stop` | `OK`, then the process exits with code 0. |
| `ConnectChild` | `OK` and `Device` is served on the channel; `NOT_FOUND` for a device the driver did not add. `BAD_STATE` before `Start`. |
| `ResetChild` | The reset of the concept page. |
| `Reconnect`, `PrepareShutdown` | `NOT_SUPPORTED`. |

### Resource kinds that the driver asks for

| Kind | Name | For |
|---|---|---|
| 1 | `MMIO` | A memory BAR's pages. |
| 2 | `IOPORT` | An I/O BAR's ports. |
| 3 | `IRQ` | An INTx line, shared. |
| 6 | `MSI` | The right to create message-signaled interrupts, once. |
| 8 | `BTI` | The requester IDs of the buses, once. |

### Limits and constants

| Name | Value | Meaning |
|---|---|---|
| Configuration space | 4096 bytes | The most that a function's space reaches; a bus is 1 MiB. |
| Access width | 1, 2 or 4 bytes | Aligned to the width. |
| BARs | 6 | Registers of a type 0 header; a 64-bit BAR takes two. |
| `MSI_MAX` | 32 | The most interrupts that one `EnableMsi` creates. |
| Capabilities | 48 | The most entries followed in the capability list. |
| Extended capabilities | 96 | The most entries followed, starting at `0x100`. |
| Reset wait | 100 ms, then up to 1 s | Checked every 10 ms. |
| Power cycle | 10 ms in D3hot | |
| Secondary bus reset | 2 ms | |
| Not-ready vendor ID | `0x0001` | What a function answers with while it is not ready. |
| Hardware IDs | 5 | From `pci:v..d..sv..sd..r..` to `pci:c....`. |
| Capability IDs | `0x01` PM, `0x05` MSI, `0x10` PCI Express, `0x11` MSI-X, `0x13` Advanced Features | |
| Access Control Services | extended `0x000D`, controls source validation, P2P request redirect, P2P completion redirect and upstream forwarding | Set on root ports and switch downstream ports when DMA is isolated. |
