---
title: Real-time clock driver reference
description: The cards of the mikros.time.Rtc protocol that the real-time clock driver serves, with the registers, the formats and the limits that the driver uses.
---

## Overview

This page lists the two operations of `mikros.time.Rtc` and the limits of the real-time clock driver. [The concept page](index.md) explains how the driver works.

The protocol is served on connections that the service directory makes to the protocol `device.rtc` of the service class `rtc`. Its errors are the values of `mikros.base.Status`. Both methods are `public` in the policy, because only the time service connects.

## Operations

### `Get`

Reads the clock.

| Part | Value |
|---|---|
| Ordinal | 1 |
| Request | none |
| Reply | `utc`: `UtcTime`, an i64 in nanoseconds since 1970-01-01T00:00:00, in whole seconds, of whatever standard the clock keeps |

| Error | Condition | State |
|---|---|---|
| `IO` | The clock's update stays in progress for more than 10 ms, two reads in a row do not agree in 100 reads, the registers hold no valid date and time, or the seconds times a billion overflow. | Nothing changed. |

### `Set`

Sets the clock.

| Part | Value |
|---|---|
| Ordinal | 2 |
| Request | `utc`: `UtcTime`, in nanoseconds; the sub-second part is dropped |
| Reply | none |

| Error | Condition | State |
|---|---|---|
| `OUT_OF_RANGE` | The time is outside the years 2000 to 2099, or, when the FADT names a century register, outside the years 0 to 9999. | Nothing written. |

There is no other error, and no check of whether the writes took effect.

## Types

### How the driver answers `mikros.driver.Driver`

| Method | Answer |
|---|---|
| `Start` | The start of the concept page, once. A second `Start` gets `BAD_STATE`. |
| `Stop` | `OK`, then the process exits with code 0. |
| `Reconnect` | `OK` after a start, `BAD_STATE` before. The bus channel is replaced and not used. |
| `PrepareShutdown`, `ResetChild`, `ConnectChild` | `NOT_SUPPORTED`. |

### Limits and constants

| Name | Value | Meaning |
|---|---|---|
| Ports | 2 | The index port at the base of the resource, then the data port. |
| `UPDATE_LIMIT` | 10 ms | How long an update may stay in progress. |
| `READS_MAX` | 100 | How many reads may disagree with the one before them. |
| Service class | `rtc` | Published with `PublishService`. |
| Protocol | `device.rtc` | What the service directory connects clients to. |
| Property | `century` | The register index, `0x` and lowercase hexadecimal digits. |
| Registers | `0x00` seconds, `0x02` minutes, `0x04` hours, `0x06` weekday, `0x07` day, `0x08` month, `0x09` year, `0x0A` status A, `0x0B` status B | Bit 7 of A: update in progress; bits of B: 7 stop updates, 2 binary, 1 24-hour. |
| Hours, 12-hour format | bit 7 set for the afternoon | 12 is read as 0. |
