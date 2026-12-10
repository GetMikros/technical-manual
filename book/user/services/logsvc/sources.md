---
title: Log service sources
description: How records reach the log service from the kernel log, from Writer clients and from the output and error streams of processes, how stream lines are cut, and how records are copied into the kernel log.
---

## Overview

Four sources add records to the log service. The kernel log is read by a task of the service. Clients of `mikros.log.Writer` send records. The service manager adds the output and error streams of services through `mikros.log.Sources`, and the process manager those of other processes through `mikros.log.ProcessSources`. Each line of a stream becomes a record. Every record that does not come from the kernel log is also copied into the kernel log. [Log service](index.md) describes the service, [Log service records](records.md) the store that the records go into, and the [reference](reference.md) the methods.

## Model

| Source | Arrives as | Process ID | App ID | Severity | Copied into the kernel log |
|---|---|---|---|---|---|
| The kernel log | Records read from the `log_manage` handle | 0 | `kernel` | That of the kernel's record | No |
| `Writer` | `Write(severity, message)` | That of the connection's identity | That of the connection's identity | The value written | Yes |
| `Sources` | Two streams of `Add` | The `pid` of `Add` | The `app_id` of `Add` | `INFO` for the output, `ERROR` for the error | Yes |
| `ProcessSources` | Up to two streams of `Add` | The `pid` of `Add` | The `app_id` of `Add` | As `Sources` | Yes |

## Behavior

### The kernel log

The kernel task makes a log reader on `log_manage` with `log_reader_create` from position 0, which starts at the oldest record that the kernel's ring still holds ([Diagnostics](../../../kernel/diagnostics/index.md#readers)). It reads one record at a time with `log_reader_read`. When there is none (`SHOULD_WAIT`), it waits for `READABLE` on the reader. Any other error is logged as `log: reading the kernel log failed` with the status, and the task ends for good.

The service reads these fields of the record ([layout](../../../kernel/diagnostics/reference.md#the-log-record)): the timestamp, the koid of the writing process, the severity, the length, and the message, at most 256 bytes. It does not read the source byte. It skips a record whose koid is that of the log service's own process, which keeps the copies of the next section out. The koid is read once, at start, from the process handle, and counts as 0 when it cannot be read, which is the koid that the kernel's own records carry. Every other record is added with the process ID 0, the app ID `kernel`, the kernel's timestamp and severity, and the message with invalid UTF-8 replaced.

A record that another process wrote straight to the kernel log, which any holder of a log handle with `WRITE` can do, is therefore stored as a record of `kernel` with the process ID 0.

The ring holds 256 records. When the task falls behind by more, the kernel's records between are gone, and nothing in the log shows it.

### The kernel copy

`add_copied` is how every record of the other three sources is stored. Before it stores the record, it writes the message to the kernel log with `log_write`: the severity cut to at most 3, the message cut to 256 bytes at a character boundary, and an error of the call ignored. The kernel writes it out like any record ([Diagnostics](../../../kernel/diagnostics/index.md)), with the koid of the log service. Without the `log_manage` handle there is no copy. Then the record is stored with the time `clock_get_monotonic` gives, a `utc` of 0, and the pid and app ID of its source.

### Writer

`Writer.Write` has no reply. The service reads requests on a connection until the first error, and for each makes a record with the pid and app ID of the `ClientIdentity` that came with the connection, the severity as the number it was sent as, and the message. The pid and app ID are those that the service directory bound to the calling process, not anything in the message. A `Write` whose message is longer than 1024 bytes or is not UTF-8 cannot be decoded, and the runtime closes the connection.

A severity above 3 is kept as it is in the store, written as `E` in the files and copied into the kernel log as 3.

### The streams

`Sources.Add` and `ProcessSources.Add` start one task for each stream, which reads it until it ends, and then reply with success at once. Nothing is checked: the streams may be any handles that `stream_read` takes, the pid and app ID are the caller's words, and the number of tasks is not limited. `ProcessSources` is served only when the app ID of the connection's identity is `system.processmgr`. For any other client the service drops the connection without a reply. In `ProcessSources.Add` each stream may be absent, and an `Add` with neither starts nothing and replies success.

A stream task reads up to 4096 bytes at a time with `stream_read`. When the call says `SHOULD_WAIT`, it waits for `READABLE` or `PEER_CLOSED`. Any other status ends the task, `PEER_CLOSED` among them, which the call returns once the queue is empty and the writer is gone ([Streams](../../../kernel/waiting/streams.md)). The bytes after the last line feed then count as a line too.

Each line becomes a record by `add_copied`, with the severity 1 (`INFO`) for the output and 3 (`ERROR`) for the error, and its bytes converted to text with each invalid sequence replaced by U+FFFD. The rules for lines:

| Rule | Behavior |
|---|---|
| End of a line | A line feed. It is not part of the message. A carriage return stays in it. |
| Empty line | A record with an empty message. |
| Longest line | 1024 bytes, `MESSAGE_MAX`. A longer line is cut, and the rest goes on as the next line. |
| The cut | After the last character that is whole in the first 1024 bytes, where the bytes are UTF-8. A character that is not whole at the end starts the next line. Bytes that are not UTF-8 are cut at 1024. |
| A line of exactly 1024 bytes, or a multiple of it | The cut leaves nothing, so the line feed that follows makes one more record with an empty message. |
| The two streams of one `Add` | Read by two tasks. Their records are in the order in which the service handles the lines. |

### Lines that are not UTF-8

The cut is made on the bytes, before they are converted. Each invalid byte becomes the three bytes of U+FFFD, so a line of 1024 invalid bytes becomes a message of 3072 bytes. The store does not check the length. A message over 1024 bytes cannot be encoded in the `Record` of a reply or an event, and the encoding fails with the service ignoring the failure. The effects are in [Log service records](records.md#readers): a `Read` or `OwnReader.Read` whose window holds the record is not answered, and a follower ends. The file line and the kernel copy are made as usual, the kernel copy cut at 256 bytes.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The kernel task ends | An error of the reader other than `SHOULD_WAIT`, or the wait fails | No more kernel records. | None. |
| Kernel records are lost | The service reads fewer than the kernel writes, so the ring wraps | The records are gone with no sign. | None. |
| A stream's task ends | `stream_read` fails, or the wait is canceled | The partial line is added and no more lines come from that stream. | None. |
| The kernel copy fails | `log_write` returns an error | The record is stored, and not copied. | None. |
| A connection to `ProcessSources` of another app | The identity is not `system.processmgr` | The connection is closed, with no reply. | None. |
