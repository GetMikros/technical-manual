---
title: xHCI driver reference
description: The cards of the mikros.usb.Interface protocol that the xHCI driver serves to each interface's driver, with its types and the limits, completion codes and descriptors that the driver uses.
---

## Overview

This page lists the operations of `mikros.usb.Interface`, which the driver of an interface gets as its bus channel, and the types and limits of the xHCI driver. [The concept page](index.md) explains how the driver works.

The protocol is served on the channel that `ConnectChild` gives the class driver for one interface device. Its errors are the values of `mikros.base.Status`. Every method is `public` in the policy, because only the interface's driver holds the channel. A request whose `deadline` is a monotonic time that has passed fails at once with `TIMED_OUT`, and `i64::MAX` means no deadline.

## Operations

### `GetInfo`

| Part | Value |
|---|---|
| Ordinal | 1 |
| Request | none |
| Reply | `info`: `vendor_id` u16, `product_id` u16, `device_version` u16, `speed` (`LOW` 1, `FULL` 2, `HIGH` 3, `SUPER` 4, `SUPER_PLUS` 5), `number` u8, `class` u8, `subclass` u8, `protocol` u8, `endpoints`: up to 30 of `address` u8, `attributes` u8, `max_packet_size` u16, `interval` u8, and the strings `manufacturer`, `product`, `serial`, each up to 128 bytes |
| Errors | none |

`class`, `subclass` and `protocol` are those of the interface's current alternate setting, and `endpoints` are its endpoints. A string that the device does not have is empty.

### `GetConfigurationDescriptor`

| Part | Value |
|---|---|
| Ordinal | 2 |
| Request | none |
| Reply | `data`: the configuration descriptor with all its descriptors, as the device gave it, up to 4096 bytes |
| Errors | none |

### `ControlTransfer`

| Part | Value |
|---|---|
| Ordinal | 3 |
| Request | `setup`: `request_type` u8, `request` u8, `value` u16, `index` u16, `length` u16; `data` up to 4096 bytes; `deadline` |
| Reply | `data`, up to the bytes received |

| Error | Condition | State |
|---|---|---|
| `ACCESS_DENIED` | A standard `SET_ADDRESS` or `SET_CONFIGURATION`; or an interface request (recipient 1) whose `index` is not the interface's number; or an endpoint request (recipient 2) whose endpoint other than 0 is not one of the interface's. | Nothing enqueued. |
| `INVALID_ARGS` | An IN request (`request_type` bit 7 set) with data; an OUT request whose data is not `length` bytes; or `length` above 4096. | Nothing enqueued. |
| `PEER_CLOSED` | The device is gone. | The transfer is not enqueued, or fails. |
| `TIMED_OUT` | The transfer is not complete at the deadline. | It is taken off the ring. |
| `BAD_STATE`, `INTERNAL` | The endpoint stalled (`BAD_STATE`) or reported a babble, a transaction error or another code (`INTERNAL`). | The endpoint is recovered. |
| `NO_RESOURCES` | The ring cannot hold the transfer, or no page is free for the data. | Nothing enqueued. |

The reply holds up to `length` bytes, the bytes of the data stage that the device sent: for a short packet of the data stage, the bytes before the short packet.

### `InterruptTransfer`

| Part | Value |
|---|---|
| Ordinal | 4 |
| Request | `endpoint` u8, `data` up to 1024 bytes, `length` u32, `deadline` |
| Reply | `data`, the bytes received for an IN endpoint, empty for OUT |

| Error | Condition | State |
|---|---|---|
| `INVALID_ARGS` | The interface's current alternate setting has no interrupt endpoint with that address; or an IN endpoint with data in the request or `length` above 1024. | Nothing enqueued. |
| `PEER_CLOSED` | The endpoint is not configured, or the device is gone. | Nothing enqueued, or the transfer fails. |
| `TIMED_OUT`, `BAD_STATE`, `INTERNAL`, `NO_RESOURCES` | As for `ControlTransfer`. | As there. |

`length` is the bytes to receive for an IN endpoint and is ignored for an OUT endpoint, which sends `data`.

### `BulkTransfer`

| Part | Value |
|---|---|
| Ordinal | 5 |
| Request | `endpoint` u8, `buffer` memory object, `offset` u64, `length` u32, `deadline` |
| Reply | `actual` u32, the bytes transferred |

| Error | Condition | State |
|---|---|---|
| `INVALID_ARGS` | The interface's current alternate setting has no bulk endpoint with that address. | Nothing enqueued. |
| `OUT_OF_RANGE` | `offset + length` overflows. | Nothing enqueued. |
| The kernel's status | The pages of the buffer cannot be pinned or looked up. | Nothing enqueued. |
| `PEER_CLOSED`, `TIMED_OUT`, `BAD_STATE`, `INTERNAL`, `NO_RESOURCES` | As for `ControlTransfer`. | As there. |

The pages that hold `[offset, offset + length)` are pinned for the controller, read-only for an OUT endpoint and write-only for an IN endpoint, and unpinned when the transfer ends. A short packet ends an IN transfer with `actual` below `length`.

### `SetAlternateSetting`

| Part | Value |
|---|---|
| Ordinal | 6 |
| Request | `alternate` u8 |
| Reply | none |

| Error | Condition | State |
|---|---|---|
| `INVALID_ARGS` | The interface has no such alternate setting. | Nothing changed. |
| Other | The endpoints could not be configured, or `SET_INTERFACE` failed. | The endpoints may already be configured for the new setting. |

The endpoints of the current setting, other than isochronous ones, are dropped and those of the new one added with a Configure Endpoint command, and then `SET_INTERFACE` is sent.

### `ClearHalt`

| Part | Value |
|---|---|
| Ordinal | 7 |
| Request | `endpoint` u8 |
| Reply | none |

| Error | Condition | State |
|---|---|---|
| `INVALID_ARGS` | The interface's current alternate setting has no endpoint with that address. | Nothing changed. |
| Other | `CLEAR_FEATURE` or the reconfiguration failed. | Partly done. |

The driver waits until the endpoint is not recovering, sends `CLEAR_FEATURE(ENDPOINT_HALT)` and reconfigures the endpoint, which resets its data toggle.

## Types

### How the driver answers `mikros.driver.Driver`

| Method | Answer |
|---|---|
| `Start` | The start of the concept page, once. A second `Start` gets `BAD_STATE`. |
| `Stop` | The controller is halted, then `OK`, then the process exits with code 0. |
| `ConnectChild` | `OK` and `Interface` is served; `NOT_FOUND` for an interface device that is not added within 5 s; `BAD_STATE` before `Start`. |
| `ResetChild` | The reset of the concept page; `BAD_STATE` before `Start`. |
| `Reconnect` | `OK` and the bus channel is replaced; `BAD_STATE` before `Start`. |
| `PrepareShutdown` | `NOT_SUPPORTED`. |

### Limits and constants

| Name | Value | Meaning |
|---|---|---|
| Command limit | 5 s | The wait for a command's completion. |
| Core request limit | 5 s | The deadline of the driver's own control requests: descriptors, strings, configuration. |
| Port reset limit | 500 ms | The wait for a reset of a port or a hub port. |
| State limit | 1 s | The waits for halt, reset and the firmware's release. |
| Route string tiers | 5 | The hub tiers below the root hub; a hub port above 15 is not enumerated either. |
| Configuration descriptor | 4096 bytes | The most that is read and given. |
| Control data | 4096 bytes (one page) | The most of a control transfer's data stage. |
| Interrupt data | 1024 bytes | The most of an interrupt transfer. |
| Endpoints in `GetInfo` | 30 | |
| Ring segment | 4096 bytes, 256 TRBs, one a link | |
| Ring segments | command ring 1, bulk endpoint 16, other endpoints 1 | |
| Error count | 3 | The error count that endpoints start with. |
| Resource kind | `DMA` 4 | What `Start` needs. |
| Language | `0x0409` | The string language read when the device lists it. |
| Standard requests | `GET_DESCRIPTOR` 6, `SET_CONFIGURATION` 9, `SET_INTERFACE` 11, `CLEAR_FEATURE` 1, `SET_ADDRESS` 5 | |
| Completion codes of transfers | success 1, babble 3, transaction 4, stall 6, short packet 13, stopped 26, stopped with length 27, stopped with short packet 28 | Other codes are `INTERNAL`. |
