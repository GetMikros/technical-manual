---
title: USB storage driver reference
description: The SCSI commands, wrappers and limits of the USB storage driver. The Block protocol that it serves is described with the shared storage code.
---

## Overview

This page lists the constants of the USB storage driver and how it answers the calls of `mikros.driver.Driver`. The driver serves `mikros.storage.Block` and `mikros.storage.BlockDevice` through the shared storage code, whose [cards](../../shared.md) hold their operations. [The concept page](index.md) explains how the driver works.

## Types

### How the driver answers `mikros.driver.Driver`

| Method | Answer |
|---|---|
| `Start` | The start of the concept page, once. A second `Start` gets `BAD_STATE`. |
| `Stop` | `OK`, then the process exits with code 0. |
| `ConnectChild` | `OK` and `Block` is served; `NOT_FOUND` for a device that is not a disk of the driver, after up to 5 s. |
| `Reconnect` | `OK`, the interface channel is replaced; `BAD_STATE` before `Start`. |
| `ResetChild`, `PrepareShutdown` | `NOT_SUPPORTED`. |

### Limits and constants

| Name | Value | Meaning |
|---|---|---|
| `CBW_SIGNATURE`, `CBW_SIZE` | `0x43425355`, 31 bytes | The command block wrapper. |
| `CSW_SIGNATURE`, `CSW_SIZE` | `0x53425355`, 13 bytes | The command status wrapper. |
| Page layout | wrapper 0, status 64, data 1024 | In the driver's pinned page. |
| `DATA_MAX` | 3072 bytes | The driver's own data. |
| `COMMAND_LIMIT` | 20 s | How long a command may take. |
| `RECONNECT_LIMIT` | 15 s | How long a command waits for a new channel. |
| `CHANNELS_MAX` | 3 | How many channels a command goes on. |
| `RESENDS_MAX` | 2 | How often a timed out command is sent again. |
| `ATTENTIONS_MAX` | 3 | How often a command goes again after a unit attention. |
| `READY_PERIOD` | 100 ms | How often TEST UNIT READY is sent. |
| `TRANSFER_MAX` | 1 MiB | The largest transfer. |
| `CONNECT_LIMIT` | 5 s | How long `ConnectChild` waits for a disk. |
| Class requests | `MASS_STORAGE_RESET` `0xFF`, `GET_MAX_LUN` `0xFE` | |
| Device class | `storage:disk` | The hardware ID of a unit. |
| Service class | `storage` | The raw access service. |

### SCSI commands

| Command | Value |
|---|---|
| `TEST_UNIT_READY` | `0x00` |
| `REQUEST_SENSE` | `0x03` |
| `INQUIRY` | `0x12` |
| `MODE_SENSE_6` | `0x1A` |
| `READ_CAPACITY_10` | `0x25` |
| `READ_10` / `WRITE_10` | `0x28` / `0x2A` |
| `SYNCHRONIZE_CACHE_10` | `0x35` |
| `READ_16` / `WRITE_16` | `0x88` / `0x8A` |
| `SERVICE_ACTION_IN_16`, `READ_CAPACITY_16` | `0x9E`, service action `0x10` |

Sense keys: illegal request `0x5`, unit attention `0x6`.
