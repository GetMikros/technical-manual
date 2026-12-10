---
title: Terminal service reference
description: Every method of the terminal service's three protocols with its access check, blocking and errors, the layouts of the window size and the attributes, and the limits and constants.
---

## Overview

The terminal service serves `mikros.terminal.Factory` (1 method), `Master` (1 method) and `Terminal` (14 methods). [Terminal service](index.md) describes the service, [Terminal line discipline](line-discipline.md) the attributes and what they do, and [Terminal job control](job-control.md) the checks of callers and the signals.

The ordinal of a method is the number after `@` in its MIDL file, and the errors are values of `mikros.base.Status`. Every `Terminal` request names its terminal with `terminal`, a token, and the service finds the terminal by the koid of that handle. A token that no terminal has gives `BAD_HANDLE` in every method, and the tables below do not repeat it. A handle that is not an event with the rights `DUPLICATE`, `TRANSFER` and `INSPECT` cannot be decoded, and the runtime closes the connection. The row `Access` says what the code checks. A connection serves one request at a time, in the order it received them.

## Operations

### `Factory.Open`

```text
Open(size: WindowSize) -> (master: handle<Stream>, master_control: client_end<Master>, terminal: Token) error Status
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `size` is the window size of the new terminal, taken as given. The reply holds the master stream, the connection for `Master`, and the token of the terminal. |
| Access | Any process that can connect. The identity of the connection is not read. |
| Blocks | No. |
| Effects | A terminal is made with the default attributes, no session, the smallest number that no open terminal has, and four tasks. The service keeps one end of a new stream, as the terminal's master side, and returns the other. The token is a duplicate of an event that the service keeps, with `DUPLICATE`, `TRANSFER` and `INSPECT`. |

| Error | Returned when | State after |
|---|---|---|
| `NO_RESOURCES` | The stream, the event, the token or the channel of `Master` cannot be made. | No terminal is registered. |

### `Master.SetWindowSize`

```text
SetWindowSize(size: WindowSize) -> () error Status
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `size` is the new window size. |
| Access | The holder of the `master_control` connection that `Open` returned. |
| Blocks | No. |
| Effects | As `Terminal.SetWindowSize`: the size is stored, and a size that differs from the old one makes the terminal send `SIGWINCH` to its foreground group. |

The reply is always `OK`. The service reads requests on the connection until it closes.

### `Terminal.GetAttributes`

```text
GetAttributes(terminal: Token) -> (attributes: Attributes) error Status
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | None besides the token. |
| Access | Any holder of the token. |
| Blocks | No. |
| Effects | None. The reply holds the attributes as they are. |

### `Terminal.SetAttributes`

```text
SetAttributes(terminal: Token, attributes: Attributes, when: When) -> () error Status
```

Ordinal 2.

| Field | Value |
|---|---|
| Parameters | `attributes` replaces all attributes, whatever its values. `when` is `NOW`, `DRAIN` or `FLUSH`. |
| Access | Any holder of the token. The caller's process group is not looked at. |
| Blocks | With `DRAIN` and `FLUSH`, until the output queued for the master has been written to its stream, or the terminal hangs up. There is no deadline. |
| Effects | The attributes are replaced after the wait. With `FLUSH` the queued input is dropped too, after the wait and before the replacement. Switching `ICANON` moves queued input as [Terminal line discipline](line-discipline.md#changes-of-mode) says. The readiness events and the waiting calls are updated. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `when` is not one of the three values. | Unchanged. |

### `Terminal.GetWindowSize`

```text
GetWindowSize(terminal: Token) -> (size: WindowSize) error Status
```

Ordinal 3.

| Field | Value |
|---|---|
| Parameters | None besides the token. |
| Access | Any holder of the token. |
| Blocks | No. |
| Effects | None. The reply holds the window size as it is. |

### `Terminal.SetWindowSize`

```text
SetWindowSize(terminal: Token, size: WindowSize) -> () error Status
```

Ordinal 4.

| Field | Value |
|---|---|
| Parameters | `size` is the new window size. |
| Access | Any holder of the token. The caller's group is not looked at. |
| Blocks | No. |
| Effects | The size is stored, and a size that differs makes the terminal send `SIGWINCH` to its foreground group, if it has one. |

### `Terminal.GetForeground`

```text
GetForeground(terminal: Token) -> (pgid: u32) error Status
```

Ordinal 5.

| Field | Value |
|---|---|
| Parameters | None besides the token. |
| Access | Any holder of the token. |
| Blocks | No. |
| Effects | None. `pgid` is the foreground group, or 0 when there is none. |

### `Terminal.SetForeground`

```text
SetForeground(terminal: Token, pgid: u32) -> () error Status
```

Ordinal 6.

| Field | Value |
|---|---|
| Parameters | `pgid` is the process group to put in the foreground. |
| Access | A caller whose process, found by the process ID of the connection's identity, is in the session that the terminal controls, and `pgid` is a group of that session ([Terminal job control](job-control.md#the-foreground-group)). |
| Blocks | On the calls to the process manager. |
| Effects | The foreground group is stored, and the waiting `Read` and `Write` calls check again. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The process manager does not know the caller, the terminal has no session, or it has another session than the caller, or no process of the caller's session is in `pgid`. | Unchanged. |
| `PEER_CLOSED` | The call to the process manager fails. | Unchanged. |

### `Terminal.MakeControlling`

```text
MakeControlling(terminal: Token) -> () error Status
```

Ordinal 7.

| Field | Value |
|---|---|
| Parameters | None. |
| Access | The caller is the leader of its session (its process ID is its session ID), no terminal of the service is the controlling terminal of that session, and this terminal has no session or has this one. |
| Blocks | On the call to the process manager. |
| Effects | The terminal stores the caller's session, the caller's koid and the caller's process group as the foreground group. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The process manager does not know the caller, or a condition of `Access` does not hold. | Unchanged. |
| `PEER_CLOSED` | The call to the process manager fails. | Unchanged. |

### `Terminal.Drain`

```text
Drain(terminal: Token) -> () error Status
```

Ordinal 8.

| Field | Value |
|---|---|
| Parameters | None besides the token. |
| Access | Any holder of the token. |
| Blocks | Until no output is queued for the master stream, or the terminal hangs up. There is no deadline. Output that the master has not read from the stream yet does not count. |
| Effects | None. |

### `Terminal.Flush`

```text
Flush(terminal: Token, queues: Queue) -> () error Status
```

Ordinal 9.

| Field | Value |
|---|---|
| Parameters | `queues` is a set of the bits `INPUT` and `OUTPUT`. The service looks at these two bits only. |
| Access | Any holder of the token. |
| Blocks | No. |
| Effects | `INPUT` empties the line being edited, the completed lines and the raw queue. `OUTPUT` empties the output queued for the master, and not what is already in the stream. The readiness events are updated. |

### `Terminal.SendBreak`

```text
SendBreak(terminal: Token) -> () error Status
```

Ordinal 10.

| Field | Value |
|---|---|
| Parameters | None besides the token. |
| Access | Any holder of the token. |
| Blocks | No. |
| Effects | None. The reply is `OK` once the token is found. |

### `Terminal.Read`

```text
Read(terminal: Token, count: u32, deadline: MonotonicTime) -> (data: vector<u8, 32768>) error Status
```

Ordinal 11.

| Field | Value |
|---|---|
| Parameters | `count` is the most bytes to return, at most `TRANSFER_MAX`. `deadline` is an absolute time on the monotonic clock. A deadline that has passed when the call arrives makes the call non-blocking. |
| Access | A caller outside the terminal's session, or in its foreground group, or any caller of a terminal with no session. Another caller of the session gets `SIGTTIN` for its group and `INTERRUPTED` ([Terminal job control](job-control.md#checks-of-a-caller)). The service asks the process manager about the caller only when the terminal has a session. |
| Blocks | Until the read conditions of [Terminal line discipline](line-discipline.md#reading) hold, the terminal hangs up, or the deadline passes. The check of the caller runs again after each wake-up. |
| Effects | The bytes are removed from the input queue. A `count` of 0 returns an empty reply at once, without the check of the caller. |

| Error | Returned when | State after |
|---|---|---|
| `OUT_OF_RANGE` | `count` is above `TRANSFER_MAX`. | Unchanged. |
| `ACCESS_DENIED` | The terminal has a session and the process manager does not know the caller. | Unchanged. |
| `PEER_CLOSED` | The terminal has a session and the call to the process manager fails. | Unchanged. |
| `INTERRUPTED` | The caller is in the terminal's session and outside its foreground group. | `SIGTTIN` has been sent to the caller's group. |
| `SHOULD_WAIT` | Nothing can be read and the deadline had passed when the call arrived. | Unchanged. |
| `TIMED_OUT` | Nothing could be read before the deadline. | Unchanged. |

An empty reply is not an error: it is the end of input, a hang-up with nothing queued, or the time of `VTIME` running out.

### `Terminal.Write`

```text
Write(terminal: Token, data: vector<u8, 32768>, deadline: MonotonicTime) -> (written: u32) error Status
```

Ordinal 12.

| Field | Value |
|---|---|
| Parameters | `data` is at most `TRANSFER_MAX` bytes. `deadline` as for `Read`. |
| Access | Any caller, unless `TOSTOP` is set and the caller is in the terminal's session and outside its foreground group, as for `Read` with `SIGTTOU`. |
| Blocks | While output is stopped by the stop character or the output queue holds `OUTPUT_MAX` bytes or more, until that ends, the terminal hangs up, or the deadline passes. |
| Effects | The data goes through output processing ([Terminal line discipline](line-discipline.md#output)), and is queued for the master, whole. `written` is the length of `data`, not of the processed bytes. A write that finds the queue below the limit is taken whole, so the queue can pass the limit. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | `TOSTOP` is set, the terminal has a session and the process manager does not know the caller. | Unchanged. |
| `PEER_CLOSED` | The terminal has hung up, or `TOSTOP` is set, the terminal has a session and the call to the process manager fails. | Unchanged. |
| `INTERRUPTED` | `TOSTOP` is set and the caller is in the terminal's session and outside its foreground group. | `SIGTTOU` has been sent to the caller's group. |
| `SHOULD_WAIT` | The write cannot be queued and the deadline had passed when the call arrived. | Unchanged. |
| `TIMED_OUT` | The write could not be queued before the deadline. | Unchanged. |

### `Terminal.GetReadiness`

```text
GetReadiness(terminal: Token) -> (event: handle<Event, WAIT | INSPECT | TRANSFER>) error Status
```

Ordinal 13.

| Field | Value |
|---|---|
| Parameters | None. |
| Access | Any holder of the token. |
| Blocks | No. |
| Effects | The first call of a connection for a terminal makes an event, which the connection keeps, and every call returns a duplicate of it with `TRANSFER`, `WAIT` and `INSPECT`. The service sets the signal `USER0` on the event while input is readable or the terminal has hung up, and `USER1` while a write would be accepted, and sets them anew at every change. Each call adds a weak reference to the terminal's list of events. |

| Error | Returned when | State after |
|---|---|---|
| `NO_RESOURCES` | The event or its duplicate cannot be made. | A later call tries again. |

### `Terminal.GetNumber`

```text
GetNumber(terminal: Token) -> (number: u32) error Status
```

Ordinal 14.

| Field | Value |
|---|---|
| Parameters | None besides the token. |
| Access | Any holder of the token. |
| Blocks | No. |
| Effects | None. `number` is the terminal's number: the smallest that no open terminal had when it was made. |

## Types

### `WindowSize`

| Field | Type | Meaning |
|---|---|---|
| `rows` | `u16` | Rows of text. |
| `columns` | `u16` | Columns of text. |
| `width` | `u16` | Width in pixels. |
| `height` | `u16` | Height in pixels. |

### `Attributes`

| Field | Type | Meaning |
|---|---|---|
| `input_flags` | `u32` | The input flags. |
| `output_flags` | `u32` | The output flags. |
| `control_flags` | `u32` | The control flags. |
| `local_flags` | `u32` | The local flags. |
| `control_chars` | `array<u8, 32>` | The control characters. |
| `input_speed` | `u32` | The input speed. |
| `output_speed` | `u32` | The output speed. |

The flags, the indexes of the control characters and the defaults are in [Terminal line discipline](line-discipline.md#the-attributes).

### `When` and `Queue`

| Name | Value | Meaning |
|---|---|---|
| `When.NOW` | 0 | Set the attributes at once. |
| `When.DRAIN` | 1 | Set them after the queued output was written. |
| `When.FLUSH` | 2 | Set them after the queued output was written, and drop the queued input. |
| `Queue.INPUT` | `0x1` | The input queues. |
| `Queue.OUTPUT` | `0x2` | The output queue. |

### Limits and constants

| Name | Value | Meaning |
|---|---|---|
| `TRANSFER_MAX` | 32768 bytes | The most bytes of one `Read` or `Write`, and the bound of `data`. |
| `INPUT_MAX` | 4096 bytes | The most that a line, or the raw input queue, holds. |
| `OUTPUT_MAX` | 65536 bytes | The queued output at which a `Write` waits. |
| `CHUNK` | 4096 bytes | What is read from the master stream at a time, and the most written to it at a time. |
| Token rights | `DUPLICATE`, `TRANSFER`, `INSPECT` | The rights of the token that `Open` returns. |
| Readiness rights | `TRANSFER`, `WAIT`, `INSPECT` | The rights of the event that `GetReadiness` returns. |
| `USER0`, `USER1` | `1 << 24`, `1 << 25` | The signals for readable and writable on a readiness event. |
| Tenth of a second | 100,000,000 ns | The unit of `VTIME`. |
| Signals | 1, 2, 3, 20, 21, 22, 28 | `SIGHUP`, `SIGINT`, `SIGQUIT`, `SIGTSTP`, `SIGTTIN`, `SIGTTOU`, `SIGWINCH`. |
