---
title: Waiting
description: How a thread waits in the kernel, for the signals of an object, through ports that collect signals, on a word of memory with a futex, and on the clock, and what ends a wait.
---

## Overview

A thread that has nothing to do waits. The kernel has three ways to wait, and one clock to give the time. `object_wait_one` blocks the thread until a signal of an [object](../objects/index.md) is set. `object_wait_async` registers a wait on an object with a port, and the port gets a packet when the signal is set, so one thread can wait for many objects at once with `port_wait`. `futex_wait` blocks the thread until another thread wakes it, on a word of memory. Timers and events are objects whose signals the first two ways wait for. A timeline has no signals, and a thread waits for its value with `timeline_wait_async`.

The kernel's waits depend on the signals that [objects](../objects/index.md#signals) carry, on the [scheduler](../processes/scheduler.md) to block and wake threads, and on the budget of the waiting process, which pays a record for each wait. The [reference](reference.md) lists the operations, the packet layout and the limits.

## Model

### Waiters and watchers

When a thread waits for signals, the kernel records the wait as a waiter: the object's ID, the set of signals, the thread, and the process and handle that the wait goes through. It also marks the object as watched. An object with no watcher does not tell anyone when its signals change, so an object that nobody waits on costs nothing to signal.

When the signals of an object change, the kernel calls a hook. The hook wakes every waiter of the object whose set intersects the signals that are set now, and fires the registrations of the ports that wait on the object. The hook runs with kernel locks held, so it only wakes threads and queues packets that were prepared before.

### Blocking waits

A blocking wait loops until one of these happens, and checks them in this order each time it wakes.

1. A signal of the set is set: the wait succeeds.
2. The handle that the wait goes through left the handle table: the wait fails with `CANCELED`.
3. A signal that runs an action is pending or the process was asked to exit: the wait fails with `INTERRUPTED`. A thread that is to be suspended also leaves the wait, and the call runs again when the thread is resumed, so user space does not see `INTERRUPTED` for a suspension.
4. The thread is dead, or the deadline has passed: the wait fails with `TIMED_OUT`.

Otherwise the thread sleeps until the next wake or the deadline. A wait whose condition holds at the moment that it starts returns at once, and a deadline that has passed is not looked at before the signals are.

A wait always names the handle through which it waits. A handle leaves the table when it is closed, when `handle_replace` replaces it, and when it moves to another process, in a message that carries it or in the start of a new process. Each of these wakes the threads that wait through the handle and ends their waits. A thread that was between the check of the handle and the record of its wait when the handle left is not found, and its wait then lasts as it would have on the object.

### Ports

A port is an object that holds a queue of packets of 48 bytes and has the signal `READABLE` while the queue is not empty. A thread takes the oldest packet with `port_wait`, and blocks while there is none. Four things queue packets:

- a registration of `object_wait_async`, when a signal that it waits for is set on its object,
- a registration of `timeline_wait_async`, when its timeline reaches the value,
- `port_queue`, which a process uses to wake a thread of its own or to pass a value,
- and the kernel, for the page requests of paged memory objects.

A registration belongs to the port and the object. It is one-shot, or persistent with the option `EDGE`. A one-shot registration ends when it fires, which is when it queues its packet. An `EDGE` registration fires when a signal of its set becomes set that was clear before, and at once when a signal of its set is set already. It queues at most one packet at a time: it can queue the next only after the port's reader has taken the packet. Signals that become set while its packet waits are not queued separately, and an edge that arrives while the packet is unread is lost, so a reader that takes a packet looks at the signals of the object again. The packet records the signals at the time that it was made.

Ports can wait on ports: a port is an object with the signal `READABLE`, and a registration on it fires when a packet arrives.

A registration ends when its object's handle leaves the table, when `port_cancel` names it, when the process ends, and when its wait is one-shot and has fired. An `EDGE` registration whose port is gone ends at the next edge of its set. A registration matches on the handle of its object, so closing the port's handle ends no registration. Packets that a registration already queued stay in the queue when it ends in these ways, and only `port_cancel` removes them, which needs the handle of the object and so cannot be done after that handle has closed.

### Futexes

A futex waits on a word of memory. `futex_wait` names an address, and the kernel finds the memory object that is mapped there and the offset in it: that pair is the key, so two processes that map the same object wait on the same word. The waiter is entered before the word is read, so that a wake that follows a change of the word cannot be missed. The kernel does not interpret the word: the program that uses the futex defines what its values mean, and `futex_wake` wakes the oldest waiters of the key, up to a number.

### Deadlines

Every wait takes an absolute deadline on the monotonic clock, in nanoseconds. The kernel has no relative timeout and no slack. `i64::MAX` is no deadline.

The clock is the invariant time stamp counter when the processor has one, otherwise the HPET, otherwise the ACPI power management timer. `clock_get_monotonic` returns it, and the clock page that the initial process receives lets a program compute it from the counter without a call. The clock starts at 0 when the kernel sets it up. When the kernel starts the other processors and finds that their counters disagree, it moves the clock to the HPET and goes on from the time it had reached, if there is an HPET. Without an HPET the clock stays on the counter, and each processor reads its own counter, so the time that one processor reads can be earlier than what another read before. The clock page describes the source that the clock has when the initial process starts.

## Behavior

### A blocking wait

```mermaid
sequenceDiagram
    participant T as Waiting thread
    participant K as Kernel
    participant O as Object
    participant S as Signaling thread
    T->>K: object_wait_one(handle, signals, deadline)
    K->>K: record the waiter and watch the object
    K->>O: read the signals
    alt a signal of the set is set already
        K-->>T: success with the signals
    else
        K->>T: the thread sleeps
        S->>O: a signal is set
        O->>K: the hook runs, the waiter is woken
        K->>O: read the signals
        K-->>T: success with the signals
    end
    Note over T,K: the handle leaving the table, an interruption or the deadline end the sleep with an error instead, and the signals of the object are written in every case
```

### An asynchronous wait

`object_wait_async` records a registration on the port and watches the object. When the signals of the object change, the hook visits the registrations of the object. A one-shot registration whose set intersects the signals queues its packet and ends. An `EDGE` registration queues its packet when a signal of its set is set that was clear at the last look. A thread in `port_wait` is woken by the new packet.

`port_wait` takes the oldest packet, but only after the memory for the output is ready, so a fault or a refusal does not lose it. It looks at the handle of the port before it looks at the queue, so a thread whose port handle has closed gets `CANCELED` even when a packet is queued.

### Wake-ups and sleeping

A thread that sleeps in a wait is woken by whoever changes what it waits for. A wake that arrives before the thread has gone to sleep is kept, and makes the sleep return at once, so the check of the conditions and the sleep cannot miss a wake. A thread that is woken checks the conditions again, so a wake that does not concern it, or a signal that another thread took first, only costs a loop.

## Implementation

The waiters of blocking waits are in one list, with the object's ID, the set, the thread, the process and the handle. `handle_closed`, which `handle_close`, `handle_replace`, a channel write that moves handles and the start of a process that is given a handle call, marks the waiters of the process and handle as canceled and wakes them, and removes the registrations that were made through the handle. A waiter record costs the kernel memory of the record and its place in the list, charged to the budget of the waiting process while the wait lasts.

Each port keeps its queue and its waiting threads under a lock. The registrations of all ports are in one list under a lock of their own, which the hook takes. A registration holds weak references to its object and its port, so it keeps neither alive.

## Invariants

- A thread that waits has a record in the list of waiters or a registration, charged to its process's budget, for as long as the wait lasts, and the record is removed when the wait ends.
- A wait never misses a signal that was set before it started or while it was starting.
- A packet leaves a port only once the thread that takes it can receive it.
- A registration queues at most one packet until that packet is read.
- `port_queue` refuses a packet while `USER_MAX` packets that no registration made are queued, and a port has at most `REGISTRATIONS_MAX` registrations. The page requests that the kernel queues count among the packets that no registration made, and the kernel does not refuse them for that.

Deliberately absent: a relative timeout, a wait on several objects in one call that blocks without a port, and a call that returns when all of a set of signals are set.

## Failure modes

The exact state after each call is in the error tables of the [reference](reference.md#operations).

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A wait is canceled | Its handle left the handle table | `CANCELED`, with the signals of the object written. | Wait through the new handle. |
| A wait is interrupted | A signal that runs an action, or an exit request | `INTERRUPTED`. A suspension does not end the call in an error: the call runs again when the thread is resumed. | Call again. |
| The deadline passes | No signal arrives in time | `TIMED_OUT`, with the signals of the object written. | Wait again, or give up. |
| The port is full of user packets | `USER_MAX` packets are queued | `port_queue` returns `SHOULD_WAIT`. | Read packets, then queue again. |
| The port has too many registrations | `REGISTRATIONS_MAX` registrations | `object_wait_async` returns `NO_RESOURCES`. | Cancel registrations. |
| The value of a futex differs | The word changed before the thread slept | `futex_wait` returns `BAD_STATE`. | Read the word, and decide again. |
| A budget is full | The record of a wait or a registration exceeds a limit | `NO_RESOURCES`. | End waits, or raise the limit. |

## Security considerations

- A wait needs the right `WAIT` on its handle, a port needs `WRITE` to take registrations and packets and `READ` to be read, so a process cannot learn about an object that it has no handle to.
- The kernel sets the kind of a packet, and a process cannot forge a packet of a registration, a timeline or a page request with `port_queue`, which always makes a `USER` packet. The key is chosen by whoever registers a wait or queues a packet, and the kernel only copies it, so a process that reads a port it shares with others cannot trust a key by itself.
- A futex has no right: any process that can map the memory object can wait on and wake its words. That is by design, since sharing a memory object is how processes agree on a futex.
- Waits and registrations cost the budget of their owners, and a user packet costs the budget of its sender until it is read. The packet of a registration is paid for by the registration only while the registration exists: after a one-shot registration has fired and ended, its packet stays in the queue and costs no budget and no `USER_MAX` slot, so a process that registers waits on signals that are set already can grow the queue of a port that it holds `WRITE` on until the packets are read or the kernel has no memory.
