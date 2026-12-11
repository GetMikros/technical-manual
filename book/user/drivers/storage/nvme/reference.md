---
title: NVMe driver reference
description: The limits, opcodes and registers of the NVMe driver. The Block protocol that it serves is described with the shared storage code.
---

## Overview

This page lists the limits and constants of the NVMe driver and how it answers the calls of `mikros.driver.Driver`. The driver serves `mikros.storage.Block` and `mikros.storage.BlockDevice` through the shared storage code, whose [cards](../../shared.md) hold their operations. [The concept page](index.md) explains how the driver works.

## Types

### How the driver answers `mikros.driver.Driver`

| Method | Answer |
|---|---|
| `Start` | The start of the concept page. |
| `Stop` | A normal shutdown of the controller, then `OK`, then the process exits with code 0. |
| `ConnectChild` | `OK` and `Block` is served on the channel; `NOT_FOUND` for a device that is not a namespace of the driver; `BAD_STATE` before `Start`. |
| `Reconnect` | `OK`, the bus channel is replaced; `BAD_STATE` before `Start`. |
| `ResetChild`, `PrepareShutdown` | `NOT_SUPPORTED`. |

### Limits and constants

| Name | Value | Meaning |
|---|---|---|
| Register BAR | 0 | |
| `ADMIN_ENTRIES` | 32 | The admin queues' entries. |
| `IO_ENTRIES_MAX` | 1024 | The most I/O queue entries; also bounded by `CAP.MQES + 1`. |
| I/O queue | ID 1 | The one I/O queue pair. |
| Submission entry | 64 bytes | `CC.IOSQES` is 6. |
| Completion entry | 16 bytes | `CC.IOCQES` is 4. |
| `COMMAND_LIMIT` | 30 s | How long a command may take before it is aborted. |
| `WATCH_PERIOD` | 1 s | How often the driver looks for such commands. |
| `STOP_CONFIRM` | 5 s | How long the controller has to confirm that it stopped before its commands fail. |
| `TRANSFER_MAX` | 2 MiB | The largest transfer, which one PRP list page always covers. |
| Commands per request | 65536 blocks | The most blocks one Read or Write takes. |
| Dataset Management | 256 ranges; 4294967295 blocks each | |
| Identify | 1024 namespace IDs at a time | |
| Block sizes | 512 or 4096 bytes, no metadata | |
| Device class | `storage:disk` | The hardware ID of a namespace. |
| Service class | `storage` | The raw access service. |

### Opcodes

| Opcode | Value | Used for |
|---|---|---|
| Admin `CREATE_IO_SQ` | `0x01` | The I/O submission queue. |
| Admin `CREATE_IO_CQ` | `0x05` | The I/O completion queue. |
| Admin `IDENTIFY` | `0x06` | CNS 0 namespace, 1 controller, 2 active namespace list. |
| Admin `ABORT` | `0x08` | A command that took too long. |
| Admin `SET_FEATURES` | `0x09` | Feature `0x07`, the number of queues. |
| I/O `FLUSH` | `0x00` | A flush. |
| I/O `WRITE` | `0x01` | A write; bit 30 of dword 12 is Force Unit Access. |
| I/O `READ` | `0x02` | A read. |
| I/O `DATASET_MANAGEMENT` | `0x09` | A discard, with the deallocate attribute, bit 2. |
