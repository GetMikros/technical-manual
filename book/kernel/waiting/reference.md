---
title: Waiting reference
description: The operations that wait for signals, queue and read port packets, wait on memory with futexes and read the clock, with the packet layout, the limits and the clock page.
---

## Overview

The operations that wait: `object_wait_one`, which blocks for the signals of an object, `object_wait_async` and the calls on ports, which report signals as packets, the futex calls, which wait on a word of memory, and `clock_get_monotonic`. The syscalls are declared in `kernel/syscalls.yaml` with the rights of each handle argument. Before a handler runs, the generated dispatch checks the handle arguments, as [Objects and handles](../objects/reference.md#overview) says, and a dispatch error leaves everything unchanged. How waiting works is in [Waiting](index.md). The operations on events, timers and timelines are in [Events, timers and timelines](timers.md#operations), and those on streams in [Streams](streams.md#operations).

A call that writes an output first makes the memory writable, which can wait for a pager and can fail, as [Syscall interface](../syscalls/index.md#the-checks-of-the-dispatch) says. The tables below name that failure for the calls whose output it concerns, and a call that says it does not block can still wait for that reason.

Every deadline is an absolute time on the monotonic clock, in nanoseconds, as `clock_get_monotonic` gives it. The value `i64::MAX` is no deadline. A wait that has to end because of its deadline checks the deadline last, after the conditions that make it succeed or fail for another reason.

## Operations

### `object_wait_one`

```text
object_wait_one(
    handle: Handle,
    signals: u32,
    deadline: i64,
    observed: *mut u32,
) -> Status
```

Syscall number 47.

| Field | Value |
|---|---|
| Parameters | `signals` is a set of signals, as [Signals](../objects/reference.md#signals) lists them. A set of 0 never matches, so the wait lasts until the deadline or an error. `deadline` is absolute. `observed` receives the signals of the object. |
| Rights | `WAIT` on `handle`, which may be of any type, checked by the dispatch. |
| Blocks | Until a signal of the set is set on the object, the handle leaves the handle table, a signal that runs an action or an exit request interrupts the wait, the thread is dead, or the deadline passes. A suspension ends the sleep, and the call runs again when the thread is resumed. |
| Effects | On success `observed` receives the whole signal word of the object when the wait ended, not only the signals of the set. On every error from the wait, the call writes the signals that the object has then, so the caller can see the state. A timeline has no signals, so a wait on a timeline ends only with `CANCELED`, `INTERRUPTED` or `TIMED_OUT`. The wait costs a record of kernel memory in the caller's budget for as long as it lasts. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `observed` is not in the user address range. | Nothing changed. |
| `NO_RESOURCES` or `NO_MEMORY` | The record of the wait cannot be charged or allocated, or the thread cannot record its deadline when it goes to sleep. | `observed` is written. |
| `CANCELED` | The handle left the handle table during the wait. | `observed` is written. |
| `INTERRUPTED` | A signal that runs an action, or an exit request, ended the wait. | `observed` is written. |
| `TIMED_OUT` | The deadline passed, or the thread is dead. | `observed` is written. |
| `INVALID_ARGS`, `ACCESS_DENIED`, `NO_RESOURCES` or `NO_MEMORY` | `observed` cannot be made writable after the wait, as the overview says. | The result of the wait is lost. |

### `object_wait_async`

```text
object_wait_async(
    object: Handle,
    port: Handle,
    key: u64,
    signals: u32,
    options: u32,
) -> Status
```

Syscall number 55.

| Field | Value |
|---|---|
| Parameters | `key` is a number that goes into every packet that the wait queues. `signals` is a set of signals. `options` is 0 or `EDGE`. |
| Rights | `WAIT` on `object`, which may be of any type, and `WRITE` on `port`, which must be a port, checked by the dispatch. |
| Blocks | No. |
| Effects | A registration of the wait is added to the port. Without `EDGE` the wait is one-shot: when a signal of the set is set on the object, or one is set already, a packet is queued on the port, and the wait ends. With `EDGE` the wait stays: a packet is queued at once when a signal of the set is set already, and then each time a signal of the set becomes set that was clear at the last look. A registration queues at most one packet until the port's reader has taken it, and an edge that arrives meanwhile is lost: the signals are not queued separately. The registration costs `REGISTRATION_COST` in the caller's budget until it ends. It ends when it fires, for a one-shot wait, when `port_cancel` removes it, when the handle `object` leaves the handle table, when the process ends, and, for an `EDGE` wait, at the next edge after its port is gone. A mask of 0 never fires. The packets that a registration has queued stay in the port when it ends, except when `port_cancel` removes them. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `options` has a bit other than `EDGE`. | Nothing changed. |
| `NO_RESOURCES` | The port has `REGISTRATIONS_MAX` registrations, or the charge exceeds a limit of the caller's budget. | Nothing changed. |
| `NO_MEMORY` | The kernel cannot allocate the registration. | Nothing changed. |

### `port_create`

```text
port_create(options: u32, out: *mut Handle) -> Status
```

Syscall number 54.

| Field | Value |
|---|---|
| Parameters | `options` must be 0. `out` receives the handle. |
| Rights | No handle argument. |
| Blocks | Only to make `out` writable. |
| Effects | A port with no packet. The port is charged to the caller's budget. The handle has the default rights of a port. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `options` is not 0, or `out` is not in the user address range. | Nothing changed. |
| `ACCESS_DENIED` | `out` is in a memory object that is sealed or revoked. | Nothing changed. |
| `NO_RESOURCES` or `NO_MEMORY` | The port or the handle cannot be charged or allocated. | Nothing changed. |

### `port_wait`

```text
port_wait(port: Handle, deadline: i64, out: *mut u8) -> Status
```

Syscall number 56.

| Field | Value |
|---|---|
| Parameters | `deadline` is absolute. `out` receives one packet of `PACKET_SIZE` bytes. |
| Rights | `READ` on `port`, checked by the dispatch. |
| Blocks | Until a packet is queued, the port handle is closed, a signal that runs an action or an exit request interrupts the wait, the thread is dead, or the deadline passes. A suspension ends the sleep, and the call runs again when the thread is resumed. |
| Effects | The oldest packet leaves the queue and is written to `out`. The packet leaves the queue only after `out` has been made writable, so a failure does not lose it, and when another thread takes the packet meanwhile, the call waits again. The port has the signal `READABLE` while a packet is queued. The wait costs a record of kernel memory, and the record that tells the wait that its handle closed, in the caller's budget while it lasts. The handle of the port is looked at before the queue, so a closed handle gives `CANCELED` even when a packet is queued. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `out` is not in the user address range of `PACKET_SIZE` bytes. | Nothing changed. |
| `NO_RESOURCES` or `NO_MEMORY` | The records of the wait cannot be charged or allocated, or the thread cannot record its deadline when it goes to sleep. | Nothing changed. |
| `CANCELED` | The handle of the port was closed, even with a packet queued. | No packet is taken. |
| `INTERRUPTED` | A signal that runs an action, or an exit request, ended the wait. | No packet is taken. |
| `TIMED_OUT` | The deadline passed, or the thread is dead. | No packet is taken. |
| `INVALID_ARGS`, `ACCESS_DENIED`, `NO_RESOURCES` or `NO_MEMORY` | `out` cannot be made writable once a packet is queued, as the overview says. | The packet stays queued. |

### `port_queue`

```text
port_queue(port: Handle, packet: *const u8) -> Status
```

Syscall number 57.

| Field | Value |
|---|---|
| Parameters | `packet` points to a packet of `PACKET_SIZE` bytes. |
| Rights | `WRITE` on `port`, checked by the dispatch. |
| Blocks | No. |
| Effects | The packet is queued, with its kind set to `USER` and its status set to 0. The key and the payload stay as the caller wrote them. The packet is charged `USER_COST` to the caller's budget until it is read. Threads in `port_wait` wake, and the port gets `READABLE`. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `packet` cannot be read. | Nothing changed. |
| `SHOULD_WAIT` | `USER_MAX` packets that were not made by a registration are queued, the page requests of the kernel among them. | Nothing changed. |
| `NO_RESOURCES` or `NO_MEMORY` | The packet cannot be charged or allocated. | Nothing changed. |

### `port_cancel`

```text
port_cancel(port: Handle, object: Handle, key: u64) -> Status
```

Syscall number 58.

| Field | Value |
|---|---|
| Parameters | `object` is the handle that `object_wait_async` was given, and `key` is its key. The handle may be of any type and needs no right. |
| Rights | `WRITE` on `port`, checked by the dispatch. |
| Blocks | No. |
| Effects | Every registration of the calling process on `port` that was made through the handle value `object` with `key` is removed, with its packet if the packet is queued and not read. `READABLE` is cleared when the queue becomes empty. |

The call succeeds when nothing matches. `object` has no exception for an invalid handle, so a handle that was closed gives `BAD_HANDLE`. Closing the handle of the object has already removed its registrations, but not their queued packets, and with the handle closed `port_cancel` can no longer name them.

### `futex_wait`

```text
futex_wait(addr: *const u32, expected: u32, deadline: i64) -> Status
```

Syscall number 66.

| Field | Value |
|---|---|
| Parameters | `addr` is the address of a 32-bit word, a multiple of 4, in a region that is mapped readable. `expected` is the value to wait on. `deadline` is absolute. |
| Rights | No handle argument. |
| Blocks | Until `futex_wake` wakes the thread, a signal that runs an action or an exit request interrupts the wait, the thread is dead, or the deadline passes. A suspension ends the sleep, and the call runs again when the thread is resumed. |
| Effects | The thread is entered in the list of waiters before the word is read, so a wake that follows a change of the word is not lost. When the word is not `expected`, the entry is removed and the call returns at once. The key of the wait is the memory object under `addr` and the offset in it, so threads of different processes that map the same object at different addresses wait on the same word. The wait costs a record of kernel memory in the caller's budget while it lasts. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `addr` is not a multiple of 4, is not in a region that is readable, or cannot be read. | Nothing changed. |
| `NO_RESOURCES` or `NO_MEMORY` | The record of the wait cannot be charged or allocated, or the thread cannot record its deadline when it goes to sleep. | Nothing changed. |
| `BAD_STATE` | The word does not hold `expected` when it is read, and no wake arrived meanwhile. | Nothing changed. |
| `INTERRUPTED` | A signal that runs an action, or an exit request, ended the wait. | Nothing changed. |
| `TIMED_OUT` | The deadline passed, or the thread is dead. | Nothing changed. |

A wake that arrives together with the end of the wait counts: the call returns success in that case, whatever else ended the wait, including a word that did not hold `expected`. The key needs a region that is mapped readable.

### `futex_wake`

```text
futex_wake(addr: *const u32, count: u32, woken: *mut u32) -> Status
```

Syscall number 67.

| Field | Value |
|---|---|
| Parameters | `addr` is as for `futex_wait`. `count` is the most threads to wake, and 0 wakes none. `woken` receives the number that were woken. |
| Rights | No handle argument. |
| Blocks | Only to make `woken` writable. |
| Effects | The threads that wait on the word are woken, the oldest first, up to `count`. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `woken` is not in the user address range or cannot be made writable, or `addr` is not a multiple of 4 or not in a readable region. | Nothing changed. |
| `ACCESS_DENIED`, `NO_RESOURCES` or `NO_MEMORY` | `woken` cannot be made writable, as the overview says. | Nothing changed. |

### `clock_get_monotonic`

```text
clock_get_monotonic(out: *mut i64) -> Status
```

Syscall number 40.

| Field | Value |
|---|---|
| Parameters | `out` receives the time in nanoseconds. |
| Rights | No handle argument. |
| Blocks | Only to make `out` writable. |
| Effects | Nothing changes. The time is 0 before the kernel has set the clock up, and then runs from there without going back. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `out` is not in the user address range or cannot be made writable. | Nothing is written. |
| `ACCESS_DENIED`, `NO_RESOURCES` or `NO_MEMORY` | `out` cannot be made writable, as the overview says. | Nothing is written. |

## Types

### Ports and packets

A packet is 48 bytes, in the byte order of the machine, which is little-endian on x86-64.

| Offset | Size | Field |
|---|---|---|
| `0x00` | 8 | The key: that of the wait for a packet of a registration, and the caller's for a user packet. |
| `0x08` | 4 | The kind. |
| `0x0C` | 4 | The status, a signed integer, 0 for every packet that the kernel makes. |
| `0x10` | 32 | The payload. |

| Value | Kind | Queued by | Payload |
|---|---|---|---|
| 1 | `SIGNAL` | A registration of `object_wait_async` | The set of signals of the wait, a `u32` at `0x10`, and the signals of the object when the packet was made, a `u32` at `0x14`. |
| 2 | `USER` | `port_queue` | What the caller wrote. |
| 3 | `PAGER` | A page request of a paged memory object | As [Pager](../memory-objects/reference.md#pager-types) lists it. |
| 4 | `TIMELINE` | A registration of `timeline_wait_async` | The value of the timeline, a `u64` at `0x10`. |

The option `EDGE` of `object_wait_async` is `1 << 0`.

### Limits and costs

| Name | Value | Meaning |
|---|---|---|
| `PACKET_SIZE` | 48 bytes | The size of a packet. |
| `USER_MAX` | 4096 packets | The most packets that no registration made that `port_queue` lets a port hold. The page requests of the kernel count as such packets, and the kernel does not refuse one for that. |
| `REGISTRATIONS_MAX` | 65536 | The most registrations of one port. |
| `REGISTRATION_COST` | The size of a registration plus the size of a charged packet | The kernel memory that a registration costs the caller's budget while the registration exists. The packet of a registration has no charge of its own, and stays in the queue after a one-shot registration has fired and the registration is released. A registration that fired is released when the kernel next removes ended registrations, which is when a registration is added, a handle leaves the table or `port_cancel` runs. |
| `USER_COST` | The size of a charged packet | The kernel memory that a queued user packet costs the budget of its sender until it is read. |
| Deadline | `i64`, nanoseconds | An absolute time on the monotonic clock. `i64::MAX` is no deadline. |

### The clock page

The page that the initial process receives with its startup handles holds the data to compute the monotonic clock from the processor's time stamp counter. It is `0x28` bytes at the start of the page and does not change after boot.

| Offset | Size | Field |
|---|---|---|
| `0x00` | 4 | Sequence, always 0 |
| `0x04` | 4 | 1 |
| `0x08` | 4 | 1 when the clock comes from the time stamp counter, otherwise 0 |
| `0x0C` | 4 | Zero |
| `0x10` | 4 | The multiplier that scales counter ticks to nanoseconds |
| `0x14` | 4 | The shift that goes with the multiplier |
| `0x18` | 8 | The counter value at the start of the clock |
| `0x20` | 8 | The nanoseconds at the start of the counter value, 0 |

The fields from `0x10` are 0 when the clock does not come from the time stamp counter. With the counter as the source, the time in nanoseconds is the counter value minus the value at `0x18`, multiplied by the multiplier and shifted right by the shift, computed in 128 bits and cut at `i64::MAX`, plus the value at `0x20`. The page is a memory object that the process can map and read but not write, and no budget is charged for it.
