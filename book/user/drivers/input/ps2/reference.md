---
title: PS/2 driver reference
description: The controller commands, timeouts and limits of the PS/2 driver. The Input protocol that its devices serve is described with the shared input code.
---

## Overview

This page lists the constants of the PS/2 driver and how it answers the calls of `mikros.driver.Driver`. The devices serve `mikros.input.Input` and `mikros.input.Device` through the shared input code, whose [cards](../../shared.md#input-devices) hold their operations. [The concept page](index.md) explains how the driver works.

## Types

### How the driver answers `mikros.driver.Driver`

| Method | Answer |
|---|---|
| `Start` | The start of the concept page, once. A second `Start` gets `BAD_STATE`. |
| `Stop` | `OK`, then the process exits with code 0. |
| `Reconnect` | `OK` after a start, `BAD_STATE` before; the bus channel is replaced and not used. |
| `PrepareShutdown`, `ResetChild`, `ConnectChild` | `NOT_SUPPORTED`. |

### Limits and constants

| Name | Value | Meaning |
|---|---|---|
| Command port offset | 4 | From the data port, when one resource covers both. |
| `FLUSH_MAX` | 64 bytes | The most bytes flushed from the output buffer at the setup. |
| `ACK_TIMEOUT`, `CONTROLLER_TIMEOUT` | 100 ms | How long a device has to acknowledge a command and the controller to answer. |
| `RESET_TIMEOUT` | 1 s | How long a reset device has to answer. |
| `DRAIN_MAX` | 256 bytes | The most bytes read for one interrupt. |
| `REDRAIN_ROUNDS`, `REDRAIN_PAUSE` | 64 rounds, 1 ms | After which the driver lets the other tasks run. |
| Packet | 3 bytes standard, 4 wheel and five-button | |
| `PAUSE_REST` | 7 | Bytes after `0xE1`. |
| Fake shifts | `0x12`, `0x59` | After `0xE0`. |
| Interrupts | edge triggered, active high | |

### Controller commands

| Command | Value |
|---|---|
| `READ_CONFIG`, `WRITE_CONFIG` | `0x20`, `0x60` |
| `DISABLE_SECOND`, `ENABLE_SECOND`, `TEST_SECOND` | `0xA7`, `0xA8`, `0xA9` |
| `SELF_TEST` (answers `0x55`) | `0xAA` |
| `TEST_FIRST` (answers `0x00`) | `0xAB` |
| `DISABLE_FIRST`, `ENABLE_FIRST` | `0xAD`, `0xAE` |
| `TO_SECOND` | `0xD4` |

Configuration byte bits: first port interrupt 0, second port interrupt 1, first clock off 4, second clock off 5, translation 6. Status bits: output buffer full 0, input buffer full 1, output byte from the second port 5.

### Device commands

| Command | Value |
|---|---|
| `RESET` (answers `0xAA`) | `0xFF` |
| `ACK`, `RESEND` | `0xFA`, `0xFE` |
| Keyboard `SET_LEDS`, `SCAN_CODE_SET` | `0xED`, `0xF0` (with set 2) |
| Mouse `SET_SAMPLE_RATE`, `GET_ID`, `ENABLE_REPORTING` | `0xF3`, `0xF2`, `0xF4` |

Mouse IDs: standard 0, wheel 3, five-button 4. First byte bits: buttons 0 to 2, always one 3, X sign 4, Y sign 5.
