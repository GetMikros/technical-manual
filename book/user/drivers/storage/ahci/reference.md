---
title: AHCI driver reference
description: The limits, ATA commands, registers and answers of the AHCI driver. The Block protocol that it serves is described with the shared storage code.
---

## Overview

This page lists the limits and constants of the AHCI driver and how it answers the calls of `mikros.driver.Driver`. The driver serves `mikros.storage.Block` and `mikros.storage.BlockDevice` through the shared storage code, whose [cards](../../shared.md) hold their operations. [The concept page](index.md) explains how the driver works.

## Types

### How the driver answers `mikros.driver.Driver`

| Method | Answer |
|---|---|
| `Start` | The start of the concept page. |
| `Stop` | The disks with a volatile write cache are flushed and the ports stopped, then `OK`, then the process exits with code 0. |
| `ConnectChild` | `OK` and `Block` is served on the channel; `NOT_FOUND` for a device that is not a disk of the driver; `BAD_STATE` before `Start`. |
| `Reconnect` | `OK`, the bus channel is replaced; `BAD_STATE` before `Start`. |
| `ResetChild`, `PrepareShutdown` | `NOT_SUPPORTED`. |

### Limits and constants

| Name | Value | Meaning |
|---|---|---|
| Register BAR | 5 | The BAR of the HBA's registers (ABAR). |
| `HANDOFF_LIMIT` | 2 s | How long the firmware may take to hand the HBA over. |
| `RESET_LIMIT` | 1 s | How long the HBA may take to reset. |
| `STOP_LIMIT` | 500 ms | How long a port may take to stop. |
| `LINK_LIMIT` | 1 s | How long the driver waits for the ports' links. |
| `BUSY_LIMIT` | 1 s | How long a port's device may stay busy before the port is left stopped. |
| `STOP_CONFIRM` | 5 s | How long a port has to confirm that it stopped before the function is reset. |
| `WATCH_EVERY` | 1 s | How often a port's commands are checked for a timeout. |
| Command timeout | 30 s, 3 times | After which the commands fail instead of being issued again. |
| `PRD_MAX` | 264 | Physical region descriptor entries in one command table. |
| Command list | 1 KiB at offset 0 | Then the received FIS area at 1024, then the command tables at 2048. |
| Command sectors | 65536 | The most sectors one command moves. |
| Transfer | 263 pages | The most bytes a command table covers at an offset that is a multiple of 4. |
| TRIM range | 8 bytes; 0xFFFF sectors | One LBA range entry, and the most sectors in one. |
| Identify data | 512 bytes | |
| Device class | `storage:disk` | The hardware ID of a disk. |
| Service class | `storage` | The raw access service. |
| Signature | `0x00000101` | A SATA disk. |

### ATA commands

| Command | Value | Used for |
|---|---|---|
| `READ_DMA_EXT` | `0x25` | A read. |
| `WRITE_DMA_EXT` | `0x35` | A write. |
| `WRITE_DMA_FUA_EXT` | `0x3D` | A write with forced unit access. |
| `READ_FPDMA_QUEUED` | `0x60` | A queued read. |
| `WRITE_FPDMA_QUEUED` | `0x61` | A queued write; the device register bit 7 forces unit access. |
| `FLUSH_CACHE_EXT` | `0xEA` | A flush. |
| `IDENTIFY_DEVICE` | `0xEC` | The disk's data. |
| `DATA_SET_MANAGEMENT` | `0x06` with the TRIM bit | A discard. |
