---
title: USB HID driver reference
description: The class requests, usages and limits of the USB HID driver. The Input protocol that its devices serve is described with the shared input code.
---

## Overview

This page lists the constants of the USB HID driver and how it answers the calls of `mikros.driver.Driver`. The devices serve `mikros.input.Input` and `mikros.input.Device` through the shared input code, whose [cards](../../shared.md#input-devices) hold their operations. [The concept page](index.md) explains how the driver works.

## Types

### How the driver answers `mikros.driver.Driver`

| Method | Answer |
|---|---|
| `Start` | The start of the concept page, once. A second `Start` gets `BAD_STATE`. |
| `Stop` | `OK`, then the process exits with code 0. |
| `Reconnect` | `OK` and reading starts on the new channel; `BAD_STATE` before `Start`. |
| `PrepareShutdown`, `ResetChild`, `ConnectChild` | `NOT_SUPPORTED`. |

### Limits and constants

| Name | Value | Meaning |
|---|---|---|
| `CONTROL_LIMIT` | 1 s | How long a control request or an interrupt OUT transfer may take. |
| `TRANSFER_MAX` | 1024 bytes | The most an interrupt transfer carries. |
| Report | 8192 bits | The longest report that the parser accepts. |
| `STACK_MAX`, `NESTING_MAX` | 16, 64 | Pushes of the global state and nested collections. |
| Interrupt IN transfers | 2 | Queued at all times. |
| Boot subclass | 1 | Interfaces that get SET_PROTOCOL. |
| Device name | 128 bytes | The most that the name has. |
| Applications | keyboard `0x06`, mouse `0x02`, pointer `0x01` | Generic Desktop usages that become devices. |
| Usage pages | Generic Desktop `0x01`, Keyboard `0x07`, LED `0x08`, Button `0x09`, Consumer `0x0C` | |
| Axes | X `0x30`, Y `0x31`, wheel `0x38`, AC Pan `0x0238` (Consumer) | |
| Error roll over | usage `0x01` of the Keyboard page | |
| LEDs | usage 1 num lock, 2 caps lock, 3 scroll lock | |

### Class requests

| Request | Value | Used for |
|---|---|---|
| `GET_DESCRIPTOR` | `0x06` (type `0x22` report, `0x21` HID) | The report descriptor, from `request_type` `0x81`. |
| `SET_REPORT` | `0x09` (value: output report type 2 and the report ID) | The LEDs, from `request_type` `0x21`. |
| `SET_IDLE` | `0x0A`, duration 0 | Keyboards, so that reports come only on changes. |
| `SET_PROTOCOL` | `0x0B`, value 1 | The report protocol on boot interfaces. |
