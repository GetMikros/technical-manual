---
title: Scheduler
description: How the kernel chooses the thread to run on each processor, with the weighted fair queue, priorities, time slices, placement, stealing and affinity, and the operations that set them.
---

## Overview

Each processor has its own run queue and runs the thread that the queue picks. The queue is a weighted fair scheduler: a thread gets a share of the processor in proportion to its weight, which its priority gives, and no thread waits longer than a bound that grows with the number of threads. A thread that blocks leaves the queue, and a thread that wakes joins the queue of the processor that it last ran on, or of another that its affinity allows.

The scheduler depends on the clock and the timer of the [start-up](../startup/index.md#platform-setup) to end slices, and on the processors that the kernel started. It serves the threads of [processes](index.md) and the kernel's own threads. The [reference](reference.md#scheduler-constants) lists the constants.

## Model

### The run queue

A processor's queue holds the threads that can run and are not running, and the processor runs one of them at a time. The queue keeps a virtual time for the processor, which advances by the run time of its threads divided by the total weight of the runnable ones, and each thread has a virtual point that advances by its own run time divided by its weight. The lag of a thread is its weight times how far its virtual point is behind the virtual time: it is what the thread should have had minus what it had.

A thread is eligible while its lag is not negative. A thread asks for a request, a part of the scheduling period, and its virtual deadline is its virtual point plus its request divided by its weight. The queue picks the eligible thread with the earliest virtual deadline, and it runs for its request, or less when a queued thread's deadline in run time comes first. A thread that stops takes its lag with it, and a thread that starts again brings its lag back if it was not positive. A thread that has never run starts with a lag of zero.

### Deadlines in run time

A queued thread also has a deadline in run time: the longest that it waits for its next run, which is `SLICE_MAX` or one `PERIOD_PER_THREAD` for each runnable thread, whichever is longer. No slice runs past the earliest of these deadlines, and a thread whose deadline has come runs before the others, for at most `MIN_SLICE` when it is not eligible.

### Priorities and weights

A thread has a priority from 0 to `MAX_PRIORITY`, and a new thread has `DEFAULT_PRIORITY`. The weight of a priority is 1024 times 1.25 raised to the priority minus 16, rounded, so that each step of priority is a quarter more share. A priority above the default needs authority: the caller must name the root resource, or a resource of the kind priority whose range covers the value.

A change of priority takes effect from the next slice: a queued thread is queued again with its new weight, and a running thread gets the new weight for its next slice.

### Affinity and placement

A thread has an affinity mask over the processors, which allows all of them at first. A new thread is placed, before it is queued the first time, on the allowed processor with the least runnable weight, this processor first among equals. A processor that has nothing to run takes a queued thread that is not running from the processor with the longest queue, when the thread's affinity allows this one: it steals. A change of affinity moves a queued thread at once and a running thread when it next reaches a reschedule check. A thread that is blocked or asleep when its affinity changes moves when it is woken.

Each processor counts the threads that it owns from the moment that they are created and keeps room in its queue for all of them, so queueing a thread does not allocate.

### Kernel threads

The kernel has threads of its own, for example the one that draws the log on the console. They run in the same queues, with the same priority, and have no process.

## Operations

### `thread_sleep`

```text
thread_sleep(deadline: i64) -> Status
```

Syscall number 41.

| Field | Value |
|---|---|
| Parameters | `deadline` is an absolute time on the monotonic clock in nanoseconds. A time that has passed returns at once. |
| Rights | No handle argument. |
| Blocks | Until the deadline, or until a signal that runs an action is pending, or until the thread is to be suspended or to end. |
| Effects | The thread leaves its queue until the deadline. |

| Error | Returned when | State after |
|---|---|---|
| `INTERRUPTED` | A signal whose action would run is pending for the thread, or the thread is asked to end. A thread that is to be suspended also leaves the sleep, and the call runs again when it is resumed, so a suspension does not return `INTERRUPTED` to the program. This is checked before the deadline, so a deadline that has passed with such a signal pending returns `INTERRUPTED`. | The thread is awake. |
| `NO_MEMORY` | The kernel cannot make room in the list of sleepers. | The thread does not sleep. |

A sleep that reaches its deadline, and a sleep of a thread that has become `DEAD`, return success.

### `thread_yield`

```text
thread_yield() -> Status
```

Syscall number 113.

| Field | Value |
|---|---|
| Parameters | None. |
| Rights | No handle argument. |
| Blocks | It gives the processor to the queue and returns when the thread is picked again. |
| Effects | The thread goes back into its queue, and the queue picks the next thread, which may be the same one. |

The call has no error.

### `thread_set_priority`

```text
thread_set_priority(
    thread: Handle,
    resource: Handle,
    priority: u32,
) -> Status
```

Syscall number 53.

| Field | Value |
|---|---|
| Parameters | `priority` is from 0 to `MAX_PRIORITY`. `resource` is a resource that allows a priority above `DEFAULT_PRIORITY`, or `HANDLE_INVALID`. |
| Rights | `MANAGE` on `thread`, and `MANAGE` on `resource` when it is not `HANDLE_INVALID`, checked by the dispatch. |
| Blocks | No. |
| Effects | The thread's priority and weight change, from its next slice. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `priority` is above `MAX_PRIORITY`. | Nothing changed. |
| `ACCESS_DENIED` | `priority` is above `DEFAULT_PRIORITY`, and `resource` is `HANDLE_INVALID`, or is neither the root resource nor a priority resource that covers `priority`. | Nothing changed. |

### `thread_set_affinity`

```text
thread_set_affinity(
    thread: Handle,
    mask: *const u8,
    len: u64,
) -> Status
```

Syscall number 107.

| Field | Value |
|---|---|
| Parameters | `mask` is a set of processors, bit `n` of byte `n / 8` for processor `n`, and `len` is its length in bytes. Bytes beyond `MAX_CPUS` divided by 8 and bits of processors that the kernel does not use are ignored. |
| Rights | `MANAGE` on `thread`, checked by the dispatch. |
| Blocks | No. |
| Effects | The thread may run only on the processors of the mask. A queued thread moves to an allowed processor at once. A running thread stops at its processor's next reschedule check and moves once its state is saved. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `mask` is not in a readable range, or it selects no processor that the kernel uses. | Nothing changed. |

### `thread_get_affinity`

```text
thread_get_affinity(
    thread: Handle,
    mask: *mut u8,
    len: u64,
) -> Status
```

Syscall number 116.

| Field | Value |
|---|---|
| Parameters | `mask` receives the set of processors in the form that `thread_set_affinity` takes, and `len` is its capacity. |
| Rights | `INSPECT` on `thread`, checked by the dispatch. |
| Blocks | No. |
| Effects | `len` bytes are written: the mask, and zeros after the bytes that the processors in use need. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `mask` is not in a writable range. | Nothing is written. |
| `BUFFER_TOO_SMALL` | `len` is below the number of bytes that the processors in use need, the number of processors divided by 8, rounded up. | Nothing is written. |

## Behavior

### A thread's turns

```mermaid
stateDiagram-v2
    [*] --> Queued: started or woken
    Queued --> Running: the queue picks it
    Running --> Queued: the slice ends, or it yields
    Running --> Blocked: it waits
    Blocked --> Queued: woken
    Running --> [*]: ends
```

The processor runs the loop of the scheduler when it has no thread: it takes the pending log notifications, picks a thread, and switches to it. When the queue is empty, it runs a pending collection of channel endpoints if there is one, tries to steal a thread, and when that fails it arms its timer for the next deadline that the kernel has and halts until an interrupt. A thread that is queued and would be picked before the running one sets the reschedule flag of the processor, so a wake-up preempts at the next reschedule check.

A slice ends at the earlier of the thread's request and the next deadline of a queued thread. The timer interrupt sets a flag when the slice is over, and the running thread acts on it at its next preemption point or on its way back to user mode. The timer interrupt also wakes the sleepers whose deadlines have passed, in batches of 8, and fires the timers that have expired.

### Blocking and waking

A thread blocks by changing its state from `RUNNABLE` to `BLOCKED` and leaving the processor; whoever wakes it changes the state back and queues it. A wake that reaches a sleeping thread before it has gone to sleep sets a flag, and the thread's next sleep returns at once. The threads that block through a waiter list, as channel calls and object waits do, rely on the waker finding the thread already marked blocked: the thread marks itself blocked, and only then lets go of the list.

A thread in a wait that a signal, a suspension or a request to end interrupts leaves the wait. A thread that is asked to end is woken from every state in which it waits, is queued if it must run to end, and ends before it returns to user mode.

### Choosing the next thread

The queue picks, in this order: a queued thread whose run-time deadline has come, the one with the earliest such deadline; otherwise an eligible thread with the earliest virtual deadline; otherwise the thread with the smallest virtual point, which it does only when rounding has hidden every eligible thread. A thread that is picked because its deadline came while it was not eligible gets a slice of `MIN_SLICE`.

### The watchdog

The diagnostic build has a watchdog. Each processor's timer interrupts at least every `HEARTBEAT`, and records the time. At each timer interrupt a processor records the time and whether threads wait in its queue. The kernel stops with a message that begins `watchdog:` when a processor has not handled its timer interrupt for `WATCHDOG_LIMIT`, or when threads have waited in a processor's queue for `WATCHDOG_LIMIT` since the later of the time that this was first seen and the last time that a user thread ran on any processor. Other builds have no watchdog.

## Implementation

Each processor has a record that holds its fair queue, its sleepers, its timers, the thread that it runs, the end of the slice, and the threads that are on their way to another processor. Every access to another processor's queue takes that processor's lock, and no two are locked at once. The weight, virtual point and deadline of a queued or running thread are kept in the queue of the processor that owns it, under that processor's lock. The thread keeps a copy that is written when it stops and when it is picked, and read when it is queued.

The queue keeps its entries in the order that they were queued, and picking scans it for the entry with the earliest deadline. The queue has room for every thread that its processor owns, so that queueing never fails for lack of memory.

## Invariants

- A thread is in at most one queue, and a thread that is running is in none.
- A thread runs only on a processor that its affinity allows, except until its next reschedule check after the affinity changed.
- A thread's priority is at most `MAX_PRIORITY`, and a priority above `DEFAULT_PRIORITY` was given with authority.
- A wake of a sleeping thread that arrives before the thread has gone to sleep is kept and makes its next sleep return at once. A wake of a thread that blocked through a waiter list finds it marked blocked.
- Queueing a thread never allocates.

Deliberately absent: real-time priorities with strict precedence, a fixed time slice, and moving a running thread to another processor before it stops.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A priority is refused | A priority above the default without a resource that covers it | `ACCESS_DENIED`. | Give a priority resource, or a lower priority. |
| An affinity selects nothing | The mask has no bit of a processor in use | `INVALID_ARGS`. | Select at least one processor. |
| A thread starves | Not in this scheduler: each queued thread has a deadline in run time, the longer of `SLICE_MAX` and one `PERIOD_PER_THREAD` for each runnable thread counted when it was queued | The deadline brings it to the front. | None is needed. |
| A processor hangs | A lockup in the kernel, in the diagnostic build | The watchdog stops the kernel with a message. | Restart. |

## Security considerations

- A thread cannot raise its own priority above the default without a resource that grants it, which limits the weight of each thread. A process with more runnable threads still takes more processor time.
- A holder of `MANAGE` on a thread can change its priority up to the default, and its affinity, so a parent can confine and slow a child's threads.
- Fair weights and deadlines bound how long a thread of lower priority waits, so a thread of higher priority cannot starve it for ever.
