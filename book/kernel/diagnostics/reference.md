---
title: Diagnostics reference
description: Six calls write and read the kernel log, release the console and take the diagnostic snapshot. This page lists them with the record layout, severities, limits and snapshot records.
---

## Overview

The calls of the log: `log_write`, `log_read`, `log_reader_create`, `log_reader_read` and `log_console_release`, and in a diagnostic kernel `diag_snapshot`. [Diagnostics](index.md) explains the log, the console and the panic report. Before a handler runs, the generated dispatch checks each handle argument, as [Objects and handles](../objects/reference.md#overview) says, and fails with `BAD_HANDLE` for a handle that is not valid, `WRONG_TYPE` for an object of another type and `ACCESS_DENIED` for a missing right, which the tables below do not repeat. A call that writes its output makes it writable first, which can wait for a pager and can fail, as [Syscall interface](../syscalls/index.md#the-checks-of-the-dispatch) says. The rows `ACCESS_DENIED, NO_RESOURCES or NO_MEMORY` below name that failure.

## Operations

### `log_write`

```text
log_write(log: Handle, severity: u32, message: *const u8, len: u64) -> Status
```

Syscall number 38.

| Field | Value |
|---|---|
| Parameters | `severity` is 0 to 3, as [Severities](#severities-and-sources) lists. `message` points at `len` bytes of UTF-8 text, and `len` is at most `MESSAGE_MAX`. |
| Rights | `WRITE` on `log`, which must be a log object. |
| Blocks | It can wait for a pager when a page of `message` has to be supplied. It can also spin while the serial port sends, up to 100,000 reads of the port's status for a byte, and while it writes out the lines, including those that other callers appended. |
| Effects | A record with the source `User` and the koid of the calling process is appended, and the records that were not written out are written out. Nothing is charged, and no signal is set except the `READABLE` of the readers. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `severity` is above 3, `len` is above `MESSAGE_MAX`, or the bytes are not UTF-8. | Nothing changed. |
| `INVALID_ARGS` | `message` cannot be read. | Nothing changed. |

### `log_read`

```text
log_read(log: Handle, after: u64, out: *mut u8) -> Status
```

Syscall number 39.

| Field | Value |
|---|---|
| Parameters | `after` is a sequence number. `out` receives one record of `RECORD_SIZE` bytes. |
| Rights | `READ` on `log`. |
| Blocks | Only to make `out` writable. The call does not wait for a record. |
| Effects | `out` receives the first record with a sequence number above `after` that is still in the ring and is written. A record that was replaced or dropped is skipped without notice. The call keeps no position. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `out` is not in the user address range for `RECORD_SIZE` bytes. | Nothing changed. |
| `ACCESS_DENIED`, `NO_RESOURCES` or `NO_MEMORY` | `out` cannot be made writable. | Nothing changed. |
| `SHOULD_WAIT` | No such record is written: none after `after` is in the ring, `after` is at or beyond the newest, or the first one is still being written. | Nothing written. |

### `log_reader_create`

```text
log_reader_create(log: Handle, after: u64, out: *mut Handle) -> Status
```

Syscall number 59.

| Field | Value |
|---|---|
| Parameters | `after` is the sequence number that the reader starts after. It is not checked against the newest record. `out` receives the handle. |
| Rights | `READ` on `log`. |
| Blocks | Only to make `out` writable. |
| Effects | A log reader whose position is `after`, charged its record and its entry in the list of readers to the caller's budget until it is destroyed. The handle has `DUPLICATE`, `TRANSFER`, `READ`, `WAIT` and `INSPECT`. The reader has `READABLE` at once when a record after `after` is in the ring. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `out` is not in the user address range. | Nothing changed. |
| `NO_MEMORY` or `NO_RESOURCES` | The kernel cannot make room for the reader, or its cost exceeds a limit of the caller's budget. | Nothing changed. |
| `ACCESS_DENIED`, `NO_RESOURCES` or `NO_MEMORY` | `out` cannot be made writable, or the handle cannot be inserted. | Nothing changed. The reader is destroyed and its charge released. |

### `log_reader_read`

```text
log_reader_read(reader: Handle, out: *mut u8) -> Status
```

Syscall number 60.

| Field | Value |
|---|---|
| Parameters | `out` receives one record of `RECORD_SIZE` bytes. |
| Rights | `READ` on `reader`, which must be a log reader. |
| Blocks | Only to make `out` writable. |
| Effects | `out` receives the first record after the reader's position that is in the ring and is written, and the position becomes its sequence number. `READABLE` is set again if another record follows. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `out` is not in the user address range for `RECORD_SIZE` bytes. | Nothing changed. |
| `ACCESS_DENIED`, `NO_RESOURCES` or `NO_MEMORY` | `out` cannot be made writable. | Nothing changed. |
| `SHOULD_WAIT` | No record after the position is written. | The position is unchanged and nothing is written. |

### `log_console_release`

```text
log_console_release(log: Handle) -> Status
```

Syscall number 42.

| Field | Value |
|---|---|
| Parameters | None. |
| Rights | `MANAGE` on `log`. |
| Blocks | Until the line that the console is drawing has been drawn, by yielding. It must not be called from an interrupt handler. |
| Effects | The kernel draws no more log lines on the framebuffer. The serial port is not affected. The call can be repeated. The kernel still draws a panic report. |

The call has no error of its own.

### `diag_snapshot`

```text
diag_snapshot(resource: Handle, buffer: *mut u8, size: u64, actual: *mut u64) -> Status
```

Syscall number 112. Only a diagnostic kernel has this call.

| Field | Value |
|---|---|
| Parameters | `buffer` receives the text of the snapshot, `size` is its capacity, and `actual` receives the size of the text. |
| Rights | `MANAGE` on `resource`, which must grant `DIAG`: the root, or a `DIAG` resource. |
| Blocks | Only to make `buffer` and `actual` writable. |
| Effects | The text of the snapshot, described under [The snapshot](#the-snapshot), is written. When `size` is less than the text, only `actual` is written. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | `resource` does not grant `DIAG`. | Nothing changed. |
| `NO_MEMORY` | The kernel cannot build the text. | Nothing changed. |
| `INVALID_ARGS` | `actual` is not in the user address range, or `size` is enough and `buffer` is not in it for the whole text. | Nothing changed. |
| `BUFFER_TOO_SMALL` | `size` is less than the text. | `actual` receives the size of the text. |
| `ACCESS_DENIED`, `NO_RESOURCES` or `NO_MEMORY` | `buffer` or `actual` cannot be made writable. | Nothing changed. |

## Types

### The log record

A record is `RECORD_SIZE` bytes, with every field little-endian.

| Offset | Size | Field |
|---|---|---|
| `0x00` | 8 | The sequence number, from 1. |
| `0x08` | 8 | The timestamp, a signed integer: nanoseconds on the monotonic clock when the record was written. |
| `0x10` | 8 | The koid of the process that wrote it, or 0 for the kernel. |
| `0x18` | 1 | The severity. |
| `0x19` | 1 | The source. |
| `0x1A` | 2 | The length of the message, in bytes. |
| `0x1C` | 4 | 0. |
| `0x20` | 256 | The message, padded with zeros. |

### Severities and sources

| Value | Severity | Level letter in a line |
|---|---|---|
| 0 | `Debug` | `D` |
| 1 | `Info` | `I` |
| 2 | `Warning` | `W` |
| 3 | `Error` | `E` |

The source is 0 for `Kernel` and 1 for `User`.

### Limits

| Name | Value | Meaning |
|---|---|---|
| Slots | 256 | The records that the ring holds. |
| `RECORD_SIZE` | 288 bytes | The size of a record. |
| `MESSAGE_MAX` | 256 bytes | The longest message. |
| Line length | 320 bytes | The longest text line, without its line break. |
| Writer period | 50 ms | The longest that the log writer sleeps without a wake-up. |
| Panic wait | 50,000,000 turns | The turns of a loop that the panicking processor waits for the others to stop. |
| Panic title | 120 bytes | The longest title. |

### The snapshot

The text of `diag_snapshot` has one record on each line, with fields separated by tabs, and the first field names the record. The common records are:

| Record | Fields |
|---|---|
| `U` | The uptime in nanoseconds. |
| `O` | An object type and the number of live objects of it, one line for each type. |
| `B` | The bytes of kernel memory and the pages charged to the root budget and below. |
| `C` | A processor, the thread it runs, which is 0 for the idle loop, and the nanoseconds that the processor has idled. One line for each processor. |
| `P` | The koid, threads, handles, mapped bytes and name of a process. One line for each process. |
| `T` | The koid, process, state, the koid of the object it waits on or `futex` or 0, processor, run time in nanoseconds and name of a thread. One line for each thread. |

The records come in this order: `U`, `O`, `B` and `C`, then the records of the x86-64 kernel, then `P` and `T`. `T` has the threads of processes only, so kernel threads, such as the log writer, are not in it. The x86-64 kernel adds the records `K` with the build ID; `H` with a block size and the number of blocks in use for each class of the heap, and `H pages` with the count of whole-page blocks; `F` with the total, free and pinned frames; `D` with the used and total bytes of the kernel's dynamic region; `S` with a processor and whether a shootdown waits on it; and `I` with a device, a domain and the pages pinned for each IOMMU domain. The records `H`, `F`, `D` and `I` are left out when they need a lock that is held and the text is for a panic report. Control characters in names become spaces.
