---
title: The time reference
description: The operations and event of mikros.time.Clock, the calls to the real-time clock, the layout of the time page, the files of the root file system that the time service reads, and its limits.
---

## Overview

The time service serves one protocol, `mikros.time.Clock`, with six operations and one event, and calls `mikros.time.Rtc` on a real-time clock driver. `SetUtc`, `SetTimezone` and `Watch` return a value of `mikros.base.Status`; the other operations have no error clause. A message that does not decode closes the channel, as [MIDL](../../midl/index.md) describes. The service ignores the instance names and the other protocols of `Provider.Connect`, and closes those connections.

The ordinal of an operation is the number after `@` in its MIDL file. The row `Access` of a card gives the check that the code makes. The policy file names `admin.time.set` for `SetUtc` and `SetTimezone`; the code asks the broker for it at the call, as [The time service](index.md#security-considerations) says. A time is a `UtcTime`, a signed 64-bit count of nanoseconds since 1970-01-01T00:00:00 UTC.

## Operations

### `Clock.GetUtc`

```text
GetUtc() -> (utc: UtcTime)
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | None. |
| Access | None: the manifest names no permission for `Clock`. Policy file: `public`. |
| Blocks | No. |
| Effects | Nothing changes. `utc` is the monotonic clock now plus the offset of the page, with a saturating sum. |

The method has no error.

### `Clock.GetTimePage`

```text
GetTimePage() -> (page: handle<MemoryObject, DUPLICATE | TRANSFER | READ | MAP | INSPECT>)
```

Ordinal 2.

| Field | Value |
|---|---|
| Parameters | None. |
| Access | None. Policy file: `public`. |
| Blocks | No. |
| Effects | A new handle of the time page, a duplicate with `DUPLICATE`, `TRANSFER`, `READ`, `MAP` and `INSPECT` and no `WRITE`. The layout is in [Types](#the-time-page). |

The method has no error clause. When the kernel cannot duplicate the handle, the service sends no reply and ends the connection, so the client sees its channel close.

### `Clock.SetUtc`

```text
SetUtc(utc: UtcTime) -> () error Status
```

Ordinal 3.

| Field | Value |
|---|---|
| Parameters | `utc` is the time to set. It is not checked: a negative or very large value is set, with saturating arithmetic. |
| Access | The service calls `Broker.Request` for the identity of the connection, with the permission `admin.time.set` and the reason `set the time`, as [the broker reference](../permbroker/reference.md) describes. Only the decision `ALLOWED` passes. Without a broker connection, which the service makes once at start, every call fails. Policy file: `permission:admin.time.set`. |
| Blocks | While the broker answers, which may take a user or an administrator and has no limit of time, and while the real-time clock replies to the write, when there is one. Only this connection waits. |
| Effects | The service remembers that the time was set since boot, so that the real-time clock and the root file system no longer change the offset. It writes the offset `utc` minus the monotonic time now into the page, sends `OnTimeChanged` to every watcher, and writes the real-time clock when one is connected, in seconds times 10^9, as local time of the system zone when the clock keeps local time. A failed write is logged and does not change the reply. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | There is no broker connection, the call to the broker fails, or its decision is not `ALLOWED`. | Nothing changed. |

### `Clock.GetTimezone`

```text
GetTimezone() -> (name: string<64>)
```

Ordinal 4.

| Field | Value |
|---|---|
| Parameters | None. |
| Access | None. Policy file: `public`. |
| Blocks | No. |
| Effects | Nothing changes. `name` is the system zone: `UTC` until the root file system is read, and when it names none, and then the name that the link `config/localtime` gave or that `SetTimezone` set. |

The method has no error clause. A name of more than 64 bytes, which a link that another process made can give, cannot be encoded: nothing is sent and the call stays unanswered.

### `Clock.SetTimezone`

```text
SetTimezone(name: string<64>) -> () error Status
```

Ordinal 5.

| Field | Value |
|---|---|
| Parameters | `name` is a zone of `system/share/zoneinfo/` of the root file system, such as `Europe/Berlin`. It has parts separated by `/`, each of at least one ASCII letter, digit, `_`, `-`, `+` or `.`, and no part is `.` or `..`. A longer name than 64 bytes is not valid for the encoding. |
| Access | `Broker.Request` for `admin.time.set`, as `SetUtc`, with the reason `set the time zone to <name>`. Policy file: `permission:admin.time.set`. |
| Blocks | As `SetUtc`, and while the root file system answers. |
| Effects | Reads the zone's file, removes the link `config/localtime`, makes it again with the target `/system/share/zoneinfo/<name>`, takes the zone, sends `OnTimeChanged` and, when the clock keeps local time, writes the real-time clock as local time of the new zone. UTC and the offset of the page do not change. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | As for `SetUtc`. | Nothing changed. |
| `BAD_STATE` | The root file system has not been connected: the instance `root` was not published, or the connection or `GetRoot` failed. | Nothing changed. |
| `NOT_FOUND` | `name` is not of the form above, or the file `system/share/zoneinfo/<name>` cannot be opened or read, which includes a lost connection to the root file system. | Nothing changed. |
| `IO` | The file is not a TZif file that `mikros-tz` reads, the folder `config` cannot be opened, or the link cannot be made. | The zone in memory is unchanged. After the last failure the link `config/localtime` is gone. |

The checks run in this order: the permission, the connection to the root file system, the name and the file, the folder `config`, the link.

### `Clock.Watch`

```text
Watch() -> () error Status
```

Ordinal 6.

| Field | Value |
|---|---|
| Parameters | None. |
| Access | None. Policy file: `public`. |
| Blocks | No. |
| Effects | The connection is added to the list that receives `OnTimeChanged`, by a weak reference. A second call adds it again, and the connection then gets two events for each change. The list has no limit. A connection that closes, or whose event cannot be sent, is dropped at the next change. |

The method always replies `OK`.

### `Clock.OnTimeChanged`

```text
event OnTimeChanged()
```

Ordinal 7. It has no fields. The service sends it to every connection that called `Watch`, after each of these changes: `SetUtc`; the first reading of the real-time clock that sets the offset; the root file system, when it moves the offset because the clock keeps local time; and `SetTimezone`. A send that fails drops the connection from the list.

## Types

### The time page

One memory object of 4096 bytes. The values are little-endian, and the fields are naturally aligned and read and written as atomic values.

| Offset | Size | Field | Meaning |
|---|---|---|---|
| `0x00` | 4 | sequence | Incremented before and after each change of the offset, so it is odd while the service changes it. It starts at 0. |
| `0x04` | 4 | version | 1. |
| `0x08` | 8 | offset | A signed number of nanoseconds. UTC is the monotonic clock plus this offset. |

The rest of the page is zero. The service writes the offset with a release fence between the sequence and the value. A reader reads the sequence, the offset and the sequence again, and repeats while the first is odd or the two differ.

### The calls to the real-time clock

The service connects to the first instance of `device.rtc` that it sees, under that instance's name, and calls `mikros.time.Rtc` on it. It ignores the status of an error beyond logging it.

| Call | Ordinal | Used for |
|---|---|---|
| `Rtc.Get() -> (utc: UtcTime) error Status` | 1 | The reading when the clock is published. Only whole seconds count: the service divides the value by 10^9 and rounds down. |
| `Rtc.Set(utc: UtcTime) -> () error Status` | 2 | Writing the clock after `SetUtc`, and after `SetTimezone` when the clock keeps local time. The value is seconds times 10^9. |

### Files of the root file system

The service connects to the instance `root` of `device.filesystem`, calls `Filesystem.GetRoot` with `READ` and `WRITE`, and opens each file with the rights `READ` and `WRITE`.

| Path | Use |
|---|---|
| `config/time.yaml` | The key `rtc`: `local` says that the real-time clock keeps local time. Any other value, a missing key or a missing file says UTC, and a file that does not parse is logged and counts as UTC. Read once. |
| `config/localtime` | A link. Its target holds `system/share/zoneinfo/` followed by the zone name; everything after the last occurrence is the name. Read once at start, and replaced by `SetTimezone`. |
| `system/share/zoneinfo/<name>` | The zone's TZif file, version 2 or later, read when the zone is read or set. |

A file is read in chunks of 32768 bytes until the server returns none, with no limit on its size.

### Limits and constants

| Name | Value | Meaning |
|---|---|---|
| Time page | 4096 bytes | The size of the page. |
| `NANOS_PER_SECOND` | 10^9 | The factor between seconds and a `UtcTime`. |
| Boot time offset in the platform information | `0x60` | A signed 64-bit count of seconds, valid when bit 1 of the flags at `0x04` is set, as the [startup message](../../../kernel/startup/reference.md#the-startup-message) lays out. |
| Zone name | 64 bytes | The bound of `name` in `SetTimezone` and `GetTimezone`. |
| Read chunk | 32768 bytes | The size of one read of a file. |
| Reason | `set the time`, or `set the time zone to <name>` | The text that the broker shows. |
| Watching connections | No limit | The list of `Watch`. |

### Startup handles and services used

| Item | What it is |
|---|---|
| `PROVIDER`, id 0 | The channel of `Provider.Connect`. |
| `USER`, id 5 | `platform_info`, read once for the boot time. |
| `mikros.permissions.Broker` | Connected once at start, without an instance name. |
| `device.filesystem` instance `root` | The root file system, found by `Directory.Watch` and `Directory.List`. |
| `device.rtc`, the first instance | The real-time clock. |

### Log lines

| Severity | Text | Cause |
|---|---|---|
| Warning | `time: the boot time is not known, so UTC starts at 0 at boot` | No valid boot time in the platform information. |
| Warning | `time: watching <protocol> failed` | `Directory.Watch` failed for `device.filesystem` or `device.rtc`. |
| Error | `time: connecting to the root file system failed` | The directory refused the connection to the instance `root`. |
| Error | `time: connecting to the real-time clock failed` | The directory refused the connection to the instance. |
| Warning | `time: reading the real-time clock failed` | `Rtc.Get` failed. |
| Info | `time: UTC set from the real-time clock` | The offset was set from the clock. |
| Warning | `time: writing the real-time clock failed` | `Rtc.Set` failed. |
| Warning | `time: config/time.yaml is not valid YAML, so the clock keeps UTC` | The file does not parse. |
| Warning | `time: config/localtime names no zone that can be read: <target>` | The link names a zone that cannot be read. |
