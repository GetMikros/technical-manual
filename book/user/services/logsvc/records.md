---
title: Log service records
description: The store that keeps the records of the log service in memory, the sequence numbers and the limit, how Read, Follow and OwnReader take records from it, and the text line that the log files use.
---

## Overview

The log service keeps its records in one `Store`: a queue in memory, oldest first, with a sequence number for each record and a limit of 4 MiB. Readers ask for the records after a sequence number, and a follower is sent each new record as it arrives. The files of the service hold the same records as text lines. [Log service](index.md) describes the service, [Log service sources](sources.md) how records get in, [Log service files](files.md) where the lines go, and the [reference](reference.md) every method and limit.

## Model

### The store

A record is an `Entry` with these fields.

| Field | Type | Meaning |
|---|---|---|
| `sequence` | `u64` | The number of the record: 1 for the first, and one more than the record before it. |
| `timestamp` | `i64` | The time in nanoseconds on the monotonic clock. A `Writer` record and a stream line get the time at which the service handled them, a kernel record the time that the kernel gave it. |
| `utc` | `i64` | The time of day in nanoseconds since 1970-01-01T00:00:00Z. It is always 0 in the service. |
| `pid` | `u32` | The process ID. The kernel's records have 0. |
| `app_id` | text | The app ID. The kernel's records have `kernel`. |
| `severity` | `u8` | 0 for debug, 1 for info, 2 for warning, 3 for error. A `Writer` record may carry another value, which is kept. |
| `message` | text | The message. |

`Store` holds the entries in a queue, the sum of their sizes, its limit, and the sequence number of the latest record. The service makes it with the limit `MEMORY`, 4 MiB (4,194,304 bytes). An entry counts for `FIXED`, 48 bytes, plus the length of its app ID and its message. The count does not include the memory that the queue and the strings themselves take.

`push` gives the record the next sequence number, adds it at the end, and then drops records from the front while the sum is over the limit and more than one record is left. The latest record is kept even when it alone is over the limit. Sequence numbers are never reused, and the records are in the order in which the service handled them, which is not always the order of their timestamps: a kernel record that the service reads late has an older timestamp than the record before it.

`after(after, max)` returns at most `max` of the records whose sequence number is above `after`, oldest first.

| `after` | Result |
|---|---|
| Below the oldest record that is kept | The oldest records, from the oldest kept. Nothing says that records between were dropped. |
| Between the oldest and the latest | The records after it. |
| The latest, or above it, up to `u64::MAX` | None. |

`max` of 0 returns none.

### Waiting for records

`Log` keeps a list of wakers. Every `add` and the stop wake all of them, and each woken task looks again. `newer(after)` completes when the latest sequence number is above `after`, or when the service stops. Followers and the file tasks wait this way.

## Behavior

### Readers

`Reader.Read(after, max)` takes at most `max` records after `after`, with `max` cut to 32, `BATCH`, and replies with them. It has no error and no wait: a reader that has all records gets an empty reply, and asks again later or calls `Follow`. A reader keeps the sequence number of the last record it got and passes it as `after` in the next call.

A reply holds up to 32 records, and a record holds an app ID of at most 128 bytes and a message of at most 1024 bytes. A reply or an event that holds a record whose message is over 1024 bytes is not sent: the encoding fails and the service ignores the failure, so the caller waits for a reply that does not come. [Log service sources](sources.md#lines-that-are-not-utf-8) says how a message grows over its bound.

### Following

`Reader.Follow` starts a task on the first call of a connection, and replies at once. The task begins at the latest sequence number of that moment, so the events carry records that arrive after the call and none from before it. It waits for a newer record, takes up to 32 records after the last it sent, sends them as an `OnRecords` event and goes on. A burst of more than 32 records is sent as several events. When the records after its position were dropped before it looked, it starts at the oldest that is kept.

The task ends, with nothing sent to the client, when the send of an event fails: the queue of the channel to the client is full, or the connection is closed. It also ends once the service is stopping and no newer record is left. A later `Follow` on the connection replies `OK` and starts nothing, because the connection remembers that it has followed. `Read` goes on working on the same connection. Events and replies on one connection are independent.

### The own reader

`OwnReader.Read(after, max)` is `Reader.Read` with a filter. For each call the service does these steps.

1. It connects to `mikros.packages.Installer` through the duplicate of its directory handle and calls `List` page after page, from the empty name, 64 packages to a page, until a page is empty or a call fails. It keeps the `id` of each package whose `owner` is the app ID of the client. A connection to the install service starts it when it is not running ([Install service](../pkgsvc/index.md)). When it cannot connect, no package counts, and when a call fails, the packages read so far count.
2. It takes the window: at most `max` records, with `max` cut to 32, after `after`, as `Reader.Read` does.
3. It keeps the records of the window whose app ID is the client's app ID or the `id` of a package that it kept, and replies with them.

The filter works on the window, so a reply can hold fewer records than the window, and none while records of the client exist later in the log. The reply has no field for the sequence number that the window reached. A client that stops at an empty reply can miss records, and one that passes the sequence of its last record in `after` cannot move past an empty window.

## The line of a file

The files hold one line for each record, and `line` makes it. It ends with a line feed, and has these parts separated by single spaces.

| Part | Content |
|---|---|
| Time of day | `utc` as `YYYY-MM-DDTHH:MM:SS.nnnnnnnnnZ` in the proleptic Gregorian calendar with nine decimals, or `-` when `utc` is 0. The service never sets `utc`, so every line has `-`. |
| Monotonic time | Whole seconds, a point, and nine digits of nanoseconds. A negative time counts as 0. |
| Severity | `D`, `I`, `W` or `E`: 0, 1, 2, and 3 or any other value. |
| Process ID | In decimal. |
| App ID | As it is. |
| Message | The rest of the line, with every backslash written as two backslashes and every line feed as a backslash and `n`. Every other character, a carriage return and an escape included, is written as it is. |

```text
- 0.000000005 E 42 system.driver.nvme failed
2026-11-09T01:03:09.000000123Z 12.345678901 I 42 system.driver.nvme namespace 2 skipped
```

The first is the line for a record without a time of day. The second is what a record with `utc` 1794186189000000123 would give, which the service itself never makes.

## Invariants

- The records of a reply are in the order of their sequence numbers, and a sequence number is never reused.
- The records that the store keeps count for at most the limit, except while the latest record alone is over it.

Deliberately absent: a count of the dropped records, an error for a reader that fell behind, and a way to read the oldest record or the latest sequence number without a record to compare.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A reader falls behind | More than 4 MiB of records arrive after its `after` | The next `Read` starts at the oldest kept record. The records between are lost, with no sign. | Read more often, or follow. |
| A reply is never sent | A record in the window cannot be encoded | The caller waits. | The record leaves the window when 4 MiB of newer records push it out. |
| A follower ends | The send of an event fails | No more events, and no error. | Connect again and call `Follow`. |
| An empty `OwnReader` reply | None of the next 32 records is the client's | The client cannot tell it from the end of the log. | None. |
