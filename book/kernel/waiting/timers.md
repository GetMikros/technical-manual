---
title: Events, timers and timelines
description: The objects that threads wait on without a resource behind them, events that a process sets, timers that fire at a time, and timelines that count up, with the operations on them.
---

## Overview

Three small objects exist to be waited on. An event is a set of flags that processes set and clear. A timer sets a flag at a time that its owner chooses. A timeline is a number that only grows, and a thread can wait until it has reached a value. All three are waited on with the calls of [Waiting](index.md): `object_wait_one` for a signal of an event or a timer, `object_wait_async` to get the signal as a packet on a port, and `timeline_wait` and `timeline_wait_async` for a timeline.

## Model

### Events

An event has the signals `SIGNALED` and the eight user signals `USER0` to `USER7`. All are clear at first. The holder of the right `SIGNAL` sets and clears them with `object_signal`, which is described with [objects](../objects/reference.md#object_signal). An event has no other operation, and nothing in the kernel sets its signals.

### Timers

A timer fires once. `timer_set` gives it an absolute deadline on the monotonic clock. When the clock reaches the deadline, the timer gets the signal `SIGNALED`. `timer_set` clears the signal and cancels an earlier deadline first, so a timer that is set again fires only for the new deadline, and a deadline that has passed already sets the signal at once. The deadline `i64::MAX` never fires. `timer_cancel` cancels the deadline and clears the signal.

The deadline is armed on the processor that handles the call. That processor's timer interrupt fires the expired timers, in batches of 8, after it has let go of its scheduler lock, and a timer whose deadline was replaced meanwhile does not fire. A timer has no period and no slack: a program that wants a periodic timer sets it again.

### Timelines

A timeline holds a 64-bit number that starts at the value that `timeline_create` gives it. `timeline_signal` raises it. A value below the value that the call reads is refused, and the same value is accepted. The timeline has no signals of its own: a thread waits with `timeline_wait` until the value is at least the one that it names, or asks with `timeline_wait_async` for a packet on a port when the value gets there. A timeline is a counter that the holder of `SIGNAL` advances, and the holder of `WAIT` waits on, so a producer can announce progress without telling each consumer.

## Operations

### `event_create`

```text
event_create(options: u32, out: *mut Handle) -> Status
```

Syscall number 49.

| Field | Value |
|---|---|
| Parameters | `options` must be 0. `out` receives the handle. |
| Rights | No handle argument. |
| Blocks | No. |
| Effects | An event with no signal set, charged to the caller's budget. The handle has `DUPLICATE`, `TRANSFER`, `WAIT`, `SIGNAL` and `INSPECT`. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `options` is not 0, or `out` is not in writable user memory. | Nothing changed. |
| `NO_RESOURCES` or `NO_MEMORY` | The event, the output or the handle cannot be charged or allocated. | Nothing changed. |

### `timer_create`

```text
timer_create(options: u32, out: *mut Handle) -> Status
```

Syscall number 50.

| Field | Value |
|---|---|
| Parameters | `options` must be 0. `out` receives the handle. |
| Rights | No handle argument. |
| Blocks | No. |
| Effects | A timer with no deadline and no signal, charged to the caller's budget. The handle has `DUPLICATE`, `TRANSFER`, `WRITE`, `WAIT` and `INSPECT`. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `options` is not 0, or `out` is not in writable user memory. | Nothing changed. |
| `NO_RESOURCES` or `NO_MEMORY` | The timer, the output or the handle cannot be charged or allocated. | Nothing changed. |

### `timer_set`

```text
timer_set(timer: Handle, deadline: i64) -> Status
```

Syscall number 51.

| Field | Value |
|---|---|
| Parameters | `deadline` is an absolute time on the monotonic clock. |
| Rights | `WRITE` on `timer`, checked by the dispatch. |
| Blocks | No. |
| Effects | The earlier deadline is cancelled, then `SIGNALED` is cleared. When `deadline` is not after the clock, `SIGNALED` is set at once. Otherwise the timer fires at the deadline, once, and `SIGNALED` is set then. A deadline of `i64::MAX` is accepted and never fires. The timer's record includes room for its deadline in the list of the processor, which is charged when the timer is made. |

| Error | Returned when | State after |
|---|---|---|
| `NO_MEMORY` | The kernel cannot make room for the deadline in the list of the processor. | The timer has no deadline and `SIGNALED` is clear. |

### `timer_cancel`

```text
timer_cancel(timer: Handle) -> Status
```

Syscall number 52.

| Field | Value |
|---|---|
| Parameters | None beyond the handle. |
| Rights | `WRITE` on `timer`, checked by the dispatch. |
| Blocks | No. |
| Effects | The deadline is cancelled, so that it cannot fire even when it was about to, and `SIGNALED` is cleared. |

The call has no error.

### `timeline_create`

```text
timeline_create(
    initial: u64,
    options: u32,
    out: *mut Handle,
) -> Status
```

Syscall number 68.

| Field | Value |
|---|---|
| Parameters | `initial` is the first value. `options` must be 0. `out` receives the handle. |
| Rights | No handle argument. |
| Blocks | No. |
| Effects | A timeline with the value `initial`, charged to the caller's budget. The handle has `DUPLICATE`, `TRANSFER`, `READ`, `WAIT`, `SIGNAL` and `INSPECT`. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `options` is not 0, or `out` is not in writable user memory. | Nothing changed. |
| `NO_RESOURCES` or `NO_MEMORY` | The timeline, the output or the handle cannot be charged or allocated. | Nothing changed. |

### `timeline_signal`

```text
timeline_signal(timeline: Handle, value: u64) -> Status
```

Syscall number 69.

| Field | Value |
|---|---|
| Parameters | `value` is the new value. |
| Rights | `SIGNAL` on `timeline`, checked by the dispatch. |
| Blocks | No. |
| Effects | The value becomes `value`. Threads in `timeline_wait` whose value is now reached wake, and the registrations of `timeline_wait_async` whose value is reached queue their packets and end. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `value` is below the current value. | Nothing changed. |

### `timeline_get`

```text
timeline_get(timeline: Handle, out: *mut u64) -> Status
```

Syscall number 70.

| Field | Value |
|---|---|
| Parameters | `out` receives the current value. |
| Rights | `READ` on `timeline`, checked by the dispatch. |
| Blocks | No. |
| Effects | Nothing changes. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `out` is not in writable user memory. | Nothing is written. |
| `NO_RESOURCES` or `NO_MEMORY` | The kernel cannot charge or allocate the output. | Nothing is written. |

### `timeline_wait`

```text
timeline_wait(
    timeline: Handle,
    value: u64,
    deadline: i64,
) -> Status
```

Syscall number 71.

| Field | Value |
|---|---|
| Parameters | `value` is the value to wait for. `deadline` is absolute. |
| Rights | `WAIT` on `timeline`, checked by the dispatch. |
| Blocks | Until the value of the timeline is at least `value`, the handle is closed, a signal interrupts the wait, the thread is dead, or the deadline passes. A suspension ends the wait too, and the call runs again when the thread has been resumed. |
| Effects | Nothing changes. The records of the wait are charged to the caller's budget and entered before the value is looked at, so a call whose value is reached already can still fail for lack of resources. A handle that was closed gives `CANCELED` also when the value is reached. |

| Error | Returned when | State after |
|---|---|---|
| `NO_RESOURCES` or `NO_MEMORY` | The records of the wait cannot be charged or allocated. | Nothing changed. |
| `CANCELED` | The handle was closed during the wait. | Nothing changed. |
| `INTERRUPTED` | A signal that runs an action ended the wait, or the thread is asked to end. | Nothing changed. |
| `TIMED_OUT` | The deadline passed, or the thread is dead. | Nothing changed. |

### `timeline_wait_async`

```text
timeline_wait_async(
    timeline: Handle,
    port: Handle,
    key: u64,
    value: u64,
) -> Status
```

Syscall number 72.

| Field | Value |
|---|---|
| Parameters | `key` goes into the packet. `value` is the value to wait for. |
| Rights | `WAIT` on `timeline` and `WRITE` on `port`, which must be a port, checked by the dispatch. |
| Blocks | No. |
| Effects | The registration is reserved first: its room on the port and its charge. When the timeline has `value` already, a packet of the kind `TIMELINE`, with the key, a status of 0 and the current value as an 8-byte payload at offset `0x10`, is queued at once, and the reservation is released. Otherwise a registration is added, and it queues the packet, carrying the value that the timeline has then, when `timeline_signal` reaches `value`, and ends. The charge of `REGISTRATION_COST` to the caller's budget is released when the kernel next removes ended registrations, which happens when a registration is made or cancelled or a handle is closed. A registration also ends, without a packet, when the timeline's handle is closed. When the last handle of the port is gone by the time that the value is reached, no packet is queued. A signal that reaches `value` between the call's look at the value and the registration of the wait can be missed. |

| Error | Returned when | State after |
|---|---|---|
| `NO_RESOURCES` | The port has `REGISTRATIONS_MAX` registrations, or the charge exceeds a limit of the caller's budget. This is checked also when the value is reached already. | Nothing changed. |
| `NO_MEMORY` | The kernel cannot allocate the registration. | Nothing changed. |

## Behavior

### A timer's life

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Armed: timer_set with a deadline in the future
    Idle --> Signaled: timer_set with a deadline that has passed
    Idle --> Idle: timer_cancel
    Armed --> Signaled: the clock reaches the deadline
    Armed --> Signaled: timer_set with a deadline that has passed
    Armed --> Armed: timer_set with another deadline
    Armed --> Idle: timer_cancel
    Signaled --> Idle: timer_cancel
    Signaled --> Signaled: timer_set with a deadline that has passed
    Signaled --> Armed: timer_set with a deadline in the future
```

A timer that fires is `SIGNALED` until the next `timer_set` or `timer_cancel` clears it. A timer set to `i64::MAX` is in the state Armed and never fires.

### Waiting for a timeline

A thread that waits for a value is woken by `timeline_signal` when the value is reached, with the value that the timeline has then, and checks it again, so a value that went past the one waited for is not a problem. A registration on a port whose threshold is reached gets its packet in the same call that raised the value, and its packet carries the value that the timeline had then, which may be higher than the threshold.

## Invariants

- `timeline_signal` refuses a value below the value that it reads.
- A timer fires at most once for each deadline that was set, and never for a deadline that was replaced or cancelled.
- A wait that a timer's signal ends sees the signal set, because the signal is set before the waiters are told.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A timer cannot be armed | The kernel cannot make room in the processor's list | `timer_set` returns `NO_MEMORY` and leaves the timer idle. | Call `timer_set` again. |
| A timeline value goes down | `timeline_signal` with a value below the current | `INVALID_ARGS`. | Use a value that is not lower. |
| Two signals race | Two threads call `timeline_signal` at once | The check and the store are not one step, so the later store can lower the value that the earlier one set. | Let one thread signal a timeline. |
| A timeline is never reached | No one signals the value | `timeline_wait` ends only by its deadline, its handle's closing, or an interruption. | Use a deadline. |

## Security considerations

- Only a holder of `SIGNAL` can set the signals of an event or raise a timeline, and only a holder of `WRITE` can set a timer, so a waiter can trust that these come from a process that holds the matching right. `object_signal` on any object but an event is refused with `WRONG_TYPE`.
- User space sets signals only on an event, `SIGNALED` and the user signals. The kernel sets every other signal.
- Each wait and each registration costs the budget of its owner, so a process cannot make the kernel hold unbounded waiters.
