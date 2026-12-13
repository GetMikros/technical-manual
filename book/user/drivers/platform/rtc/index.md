---
title: Real-time clock driver
description: The CMOS real-time clock driver reads and sets the PC's clock through its index and data ports and serves it as mikros.time.Rtc, which only the time service uses.
---

## Overview

The `rtc` driver drives the ACPI devices `PNP0B00`, `PNP0B01` and `PNP0B02`, the CMOS real-time clock of the PC. It takes the clock's index and data ports from the device's `IOPORT` resource, decodes and encodes the clock's date and time registers in the format that status register B says, and publishes the service class `rtc`, which serves `mikros.time.Rtc` through the service directory. The [time service](../../../services/timesvc/index.md) is its client and decides whether the clock keeps UTC or local time. The [reference](reference.md) has the cards.

The driver is a child of the [ACPI server](../acpi/index.md), which adds the device and, when the FADT names a century register, gives it the property `century`.

## Model

### The device and the manifest

| Key | Value | Effect |
|---|---|---|
| `match` | `acpi:pnp0b00`, `acpi:pnp0b01`, `acpi:pnp0b02` | Any one of the three hardware IDs binds the driver. |
| `kind` | `normal` | A normal driver. |
| `needs` | `ioports` | The right to enable I/O ports. |
| `permissions`, `namespace` | none | The driver asks nothing of the broker and has no namespace of its own. |

The package is `image = "boot"`, built on `mikros-rt` without the standard library, and it uses the `mikros-tz` library for the calendar. Only the module `cmos`, with its tests, is built for the host.

### The clock

The clock has two ports, an index port and a data port, the first two ports of the device's `IOPORT` resource. A register is read by writing its index to the index port and reading the data port. The registers that the driver uses:

| Register | Index | Holds |
|---|---|---|
| Seconds | `0x00` | 0 to 59 |
| Minutes | `0x02` | 0 to 59 |
| Hours | `0x04` | 0 to 23, or 1 to 12 with bit 7 set for the afternoon |
| Weekday | `0x06` | 1 for Sunday to 7, written, never read |
| Day | `0x07` | 1 to 31 |
| Month | `0x08` | 1 to 12 |
| Year | `0x09` | 0 to 99 |
| Status A | `0x0A` | Bit 7: an update is in progress |
| Status B | `0x0B` | Bit 7: updates are stopped while the time is set; bit 2: values are binary, not binary-coded decimal; bit 1: the hours are 24-hour |
| Century | the `century` property | The century, when the FADT names a register |

Status register B tells the format at each read. Binary-coded decimal values with a digit above 9 are invalid.

A time is whole seconds since 1970-01-01T00:00:00 of whatever standard the clock keeps. The driver converts nothing: whether the clock keeps UTC or local time is the time service's knowledge. Without a century register the clock holds the years 2000 to 2099; with one, the years 0 to 9999.

### The property `century`

The ACPI server gives the devices `PNP0B00` to `PNP0B02` the property `century` with the index of the FADT's century register, as `0x` and lowercase hexadecimal digits, when the FADT names one. `Start` reads it the same way: `0x`, at least one digit, only `0` to `9` and `a` to `f`, and a value that fits in a byte. A property in any other form fails `Start` with `INVALID_ARGS`.

## Behavior

### Start

`Start` finds the first resource of the device that is an I/O port range with at least 2 ports and a base below `0xFFFF`. Without one it logs `rtc: the device has no I/O ports` and fails with `INVALID_ARGS`. It enables the two ports for the process, asks the device manager to publish the service class `rtc` with a `Provider` endpoint, and serves that endpoint. A second `Start` gets `BAD_STATE`.

The service directory connects clients to the protocol `device.rtc`; a connection for any other protocol is closed. Every connection shares one clock and serves `Get` and `Set`.

### Reading the time

```mermaid
flowchart TD
    A["Get"] --> B["Read status B, take the format"]
    B --> C{"Update in progress?"}
    C -- "for more than 10 ms" --> X1["IO"]
    C -- "no" --> D["Read the registers"]
    D --> E{"Same as the read before?"}
    E -- "no, and fewer than 100 reads" --> C
    E -- "no, after 100 reads" --> X1
    E -- "yes" --> F{"Valid date and time?"}
    F -- "no" --> X1
    F -- "yes" --> G["Seconds times 10^9 nanoseconds"]
```

A read waits until status register A says no update is in progress, for at most 10 ms by the clock of the process, spinning. It reads the registers and reads them again after the next update-free moment, until two reads in a row agree, at most 100 reads. The registers are then decoded: the 12-hour format maps 12 to 0 and adds 12 for the afternoon bit, and a value is invalid when a digit is above 9 in decimal format, seconds or minutes are above 59, hours above 23, the month is outside 1 to 12, the day is 0 or above the days of that month and year, or the year or century is above 99. The reply is the whole seconds times a billion, as nanoseconds; an overflow is `IO`.

### Setting the time

`Set` reads status register B, drops the sub-second part of the time, and encodes the seconds in the clock's format: the weekday from the date, the hours in 12-hour format with the afternoon bit when the clock uses it, and the century when there is a register. A time that the clock cannot hold, outside the years 2000 to 2099 without a century register or 0 to 9999 with one, fails with `OUT_OF_RANGE` and writes nothing. Otherwise the driver sets bit 7 of status B to stop updates, writes seconds, minutes, hours, weekday, day, month and year in that order, then the century, and clears bit 7 again. Updates run again as soon as bit 7 is clear, so the clock starts counting from the written time.

### Ending

`Stop` replies and the process exits with code 0. `Reconnect` replaces the bus channel that the driver holds, which it does not use, and replies `OK` after a start and `BAD_STATE` before. `PrepareShutdown`, `ResetChild` and `ConnectChild` fail with `NOT_SUPPORTED`. A close of the driver channel ends the process with code -1.

## Implementation

The package has `cmos` (the registers and the pure encoding and decoding, with host tests), and, on Mikros only, `driver` with `clock` (the ports) and the server. The server keeps the device manager's client, since closing it would end the driver's place with the device manager.

## Invariants

- The driver reads a time only when two reads in a row agree and no update was in progress before each.
- The driver sets the time only with updates stopped, and always starts them again.
- The time of the driver is in the standard that the clock keeps; the driver never converts.

Deliberately absent: alarms and the periodic interrupt of the clock, the weekday on reads, a century guess without a register, and conversion between UTC and local time.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| No ports | The device has no I/O resource of 2 or more ports | `Start` fails with `INVALID_ARGS`. | None. |
| Bad `century` | The property is not `0x` and lowercase hexadecimal | `Start` fails with `INVALID_ARGS`. | None. |
| The update never ends | Status A keeps bit 7 set for more than 10 ms | `Get` fails with `IO`. | None. |
| The registers are invalid | A register holds no valid date or time, or reads keep changing for 100 reads | `Get` fails with `IO`. | Set the time with `Set`. |
| The time does not fit | The date is outside the years the clock holds | `Set` fails with `OUT_OF_RANGE` and nothing is written. | None. |

## Security considerations

- The driver serves `Get` and `Set` to every connection that the directory makes, with no permission of its own. The only client in the system is the time service, which asks the broker before it sets the time; a process that connects to `device.rtc` directly could set the clock.
- The driver can write only the two ports of the clock that its resource covers.
