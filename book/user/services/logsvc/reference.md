---
title: Log service reference
description: Every method and event of the five protocols of the log service with its access and errors, the record type, the limits and constants, and the log lines of the service.
---

## Overview

The log service serves `mikros.log.Writer` (1 method), `Reader` (2 methods, 1 event), `OwnReader` (1 method), `Sources` (1 method) and `ProcessSources` (1 method) on the connections that the service manager forwards. [Log service](index.md) describes the service, [Log service records](records.md), [Log service sources](sources.md) and [Log service files](files.md) the parts.

The ordinal of a method is the number after `@` in the MIDL file. The row `Access` gives what the policy file declares and what the code checks: the service directory checks the permission that the manifest names, when a client connects, and the service checks the identity only where a card says so. None of these methods returns an error value of `mikros.base.Status` in the code. The calls with an `error` clause in MIDL always return success, and a request that cannot be decoded is a protocol error that closes the connection ([The MIDL runtime](../../runtime/index.md)).

## Operations

### `Writer.Write`

```text
Write(severity: Severity, message: string<1024>)
```

Ordinal 1. A one-way message: it has no reply.

| Field | Value |
|---|---|
| Parameters | `severity` is 0 to 3, or any other `u8`, which is kept. `message` is at most 1024 bytes of UTF-8. |
| Access | Public. The manifest names no permission, and the code reads the pid and app ID from the identity of the connection. |
| Blocks | No. |
| Effects | A record with the identity's pid and app ID, the time the service handled the message, and `utc` 0 is stored, and its message is copied into the kernel log ([Log service sources](sources.md#the-kernel-copy)). Every follower is woken. |

A message that is longer than 1024 bytes or not UTF-8 cannot be decoded, and the runtime closes the connection. The service reads requests until the first error.

### `Reader.Read`

```text
Read(after: u64, max: u32) -> (records: vector<Record, 32>)
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `after` is the sequence number after which records are taken. `max` is cut to 32, `BATCH`; 0 gives none. |
| Access | `admin.logs.read`, which the service directory checks at the connection. The policy file says `permission:admin.logs.read`. The service checks nothing. |
| Blocks | No. |
| Effects | None. The reply holds at most `max` records with a sequence number above `after`, oldest first. |

There is no error. A reply that holds a record whose message is over 1024 bytes is not sent ([Log service sources](sources.md#lines-that-are-not-utf-8)), and the call does not return until its caller's deadline, if it has one.

### `Reader.Follow`

```text
Follow() -> () error Status
```

Ordinal 2.

| Field | Value |
|---|---|
| Parameters | None. |
| Access | As `Read`. |
| Blocks | No. |
| Effects | The first call of a connection starts a task that sends `OnRecords` events for the records that arrive after the call. Any later call on the connection changes nothing. |

| Error | Returned when | State after |
|---|---|---|
| None | The reply is always `OK`. | As the effects say. |

### `Reader.OnRecords`

```text
event OnRecords(records: vector<Record, 32>)
```

Ordinal 3. Sent on a connection that called `Follow`, for the records after the position of the task, at most 32 in an event, oldest first. It is not acknowledged. The task ends when a send fails, with no notice to the client ([Log service records](records.md#following)).

### `OwnReader.Read`

```text
Read(after: u64, max: u32) -> (records: vector<Record, 32>)
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | As `Reader.Read`. |
| Access | Data-dependent. The manifest names no permission. The code keeps the records whose app ID is the app ID of the connection's identity, or the ID of a package that `Installer.List` shows with that app ID as its `owner`. The policy file says `data-dependent:logsvc::service::own::serve`. |
| Blocks | Yes, on the calls to the install service: a connection and one `List` call for each 64 packages. |
| Effects | None on the log. A connection to the install service is made for each call, which starts it when it is not running. |

There is no error. The filter is applied to the window of at most 32 records after `after`, so the reply can be empty while later records of the client exist ([Log service records](records.md#the-own-reader)).

### `Sources.Add`

```text
Add(pid: u32, app_id: string<128>, output: handle<Stream>, error: handle<Stream>) -> () error Status
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `pid` and `app_id` name the process that writes the streams, and the service takes them as given. `output` and `error` are the ends from which the service reads. |
| Access | `system.log_sources.create`, which the service directory checks at the connection. The service manager connects through the `Provider` channel, which has no check. The policy file says `permission:system.log_sources.create`. |
| Blocks | No. |
| Effects | A task for each stream reads it until it ends, and adds each line as a record with the severity `INFO` for `output` and `ERROR` for `error`. |

| Error | Returned when | State after |
|---|---|---|
| None | The reply is always `OK`. | Both tasks run. A handle that is not a stream cannot be decoded and closes the connection. A stream without `READ` ends its task at the first read. |

### `ProcessSources.Add`

```text
Add(pid: u32, app_id: string<128>, output: handle<Stream>?, error: handle<Stream>?) -> () error Status
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | As `Sources.Add`. Either stream may be absent. |
| Access | Data-dependent. The app ID of the connection's identity is `system.processmgr`, or the service drops the connection at once and no call is served. The policy file says `data-dependent:logsvc::service::sources::serve_process`. |
| Blocks | No. |
| Effects | As `Sources.Add`, for each stream that is present. |

| Error | Returned when | State after |
|---|---|---|
| None | The reply is always `OK`, for a client that passed the check. | As the effects say. |

## Types

### `Severity`

`Severity` is a `u8`. The decoder takes other values too, which the service keeps and passes on.

| Value | Name | Letter in a file line |
|---|---|---|
| 0 | `DEBUG` | `D` |
| 1 | `INFO` | `I` |
| 2 | `WARNING` | `W` |
| 3 | `ERROR` | `E` |
| 4 to 255 | Unknown | `E` |

### `Record`

| Field | Type | Meaning |
|---|---|---|
| `sequence` | `u64` | The number of the record, from 1. |
| `timestamp` | `i64` | Nanoseconds on the monotonic clock. |
| `utc` | `i64` | Nanoseconds since the epoch. Always 0. |
| `pid` | `u32` | The process ID, 0 for the kernel. |
| `app_id` | `string<128>` | The app ID, `kernel` for the kernel. |
| `severity` | `Severity` | The severity. |
| `message` | `string<1024>` | The message. |

### Limits and constants

| Name | Value | Meaning |
|---|---|---|
| `MEMORY` | 4 MiB (4,194,304 bytes) | The sum of the sizes of the records in memory. The latest record is kept above it. |
| `FIXED` | 48 bytes | What a record counts for besides its app ID and message. |
| `BATCH` | 32 records | The most records in a reply or an event, and the largest `max` that counts. |
| `MESSAGE_MAX` of the module `sources` | 1024 bytes | The longest message of a stream line, which is also the bound of the message in a `Record`. |
| `KERNEL_MESSAGE_MAX` of the module `log` | 256 bytes | The longest message that the service writes to the kernel log. |
| `MESSAGE_MAX` of the module `kernel` | 256 bytes | The longest message that the service reads from a kernel record. |
| `RECORD_SIZE` | 288 bytes | The size of a kernel log record as `log_reader_read` writes it. |
| Stream read | 4096 bytes | The buffer of one `stream_read`. |
| `KEPT` | 256 MiB | The total of the files of the root, above which the oldest are removed. |
| `APPEND_MAX` | 32768 bytes | The most bytes of one `Append`. |
| `ESP_EVERY` | 10 s | The wait between two writes of the EFI boot log. |
| `POLL`, `STEP` | 100 ms | The period of the stop task's look for `TERM`, and the step of the pause in the EFI task. |
| `FINISH_LIMIT` | 5 s | The longest the stop task waits for the files to be written out. |
| `CMDLINE_MAX` | 4096 bytes | The most that is read of the command line in `platform_info`. |
| Install service page | 64 packages | The size of a page of `Installer.List`. |

| Name | Value |
|---|---|
| App ID of the kernel's records | `kernel`, with the pid 0 |
| App ID of the only `ProcessSources` client | `system.processmgr` |
| `USER` ids of the boot handles | 2, `log_manage`; 5, `platform_info` |
| Instances of `device.filesystem` that the service uses | `root`, `esp` |
| Command-line word of a live system | `live` |

### The service's own log lines

The service writes them to the kernel log with the severity `Error`, and only when it has the `log_manage` handle.

| Line | When |
|---|---|
| `log: there is no log_manage handle` | The handle is missing at start. It is not written anywhere. |
| `log: reading the kernel log failed: ` and the status | The kernel reader fails. |
| `log: connecting to mikros.fs.Filesystem failed` | A live system cannot reach the temporary file system. |
| `log: watching device.filesystem failed`, `log: connecting to device.filesystem ` and the instance and ` failed` | The partitions cannot be reached. |
| `log: making `, `log: listing ` and the folder and ` failed`; `log: creating ` and `log: writing ` and the file and ` failed` | A step of the root files fails. |
| `log: making EFI/Mikros failed`, `log: creating EFI/Mikros/boot.log failed`, `log: writing EFI/Mikros/boot.log failed` | A step of the EFI boot log fails. |
