---
title: Locks and preemption
description: The kernel guards shared data with spin locks of 69 classes taken in one fixed order. This page explains the preemption points where interrupts come in and the checks of fuzz and diagnostic builds.
---

## Overview

The kernel guards its shared data with spin locks. A lock does not disable interrupts, because kernel code already runs with them disabled, except at preemption points and while a processor idles, and no lock is held at either. Each lock belongs to a class, and a thread that holds a lock takes only locks of classes that come later in one fixed list. The fuzz and the diagnostic builds check that order as the locks are taken.

This page describes the lock, the order, the preemption points and the checks. It depends on the architecture's interrupt flag and on the [scheduler](../processes/scheduler.md), which provides the preemption point. [Entering the kernel](entry.md) describes the handling of an interrupt that a preemption point lets in.

## Model

### The spin lock

A `SpinLock` holds a value and a flag, and a class. `lock` takes the lock, and returns a guard that gives access to the value and releases the lock when it is dropped. A thread that finds the lock taken tries again until it is free. There is no queue, so waiters get the lock in no order. While a processor spins it also serves a pending TLB shootdown, so that a processor that waits for a lock that the sender of a shootdown holds does not stop the shootdown.

A processor counts the locks that it holds, and the count is what the kernel checks to see that no lock is held.

There are three ways to take a lock. `lock` takes it and checks that no lock of the same class or of a later one is held. `lock_nested` is for two locks of one class that a caller has ordered by another rule: it checks only that no lock of a later class is held. `try_lock` takes the lock if it is free, and returns nothing if it is not. It does not check the order when it takes the lock, because trying cannot deadlock, but the lock counts as held, so what is taken while it is held must come after it.

### The order of the classes

A thread that holds a lock of a class takes only locks of classes that are listed after it. The classes, in order, are these 69, with their positions:

| Position | Classes |
|---|---|
| 0 to 7 | `LOG_READERS`, `PROCESS_REGISTRY`, `PROCESS_INIT`, `RESOURCE_LIVE`, `PROCESS_THREADS`, `PROCESS_HANDLES`, `PROCESS_EXCEPTION`, `PROCESS_STOPPED` |
| 8 to 15 | `PROCESS_SIGNALS`, `THREAD_SIGNALS`, `TIMER`, `PAGER_OBJECTS`, `MEMORY_PAGES`, `MEMORY_PAGING`, `MEMORY_CHARGES`, `MEMORY_WRITEBACK` |
| 16 to 23 | `MEMORY_CHANGING`, `FRAME_SHARES`, `ASPACE_REGIONS`, `MEMORY_MAPPINGS`, `ZERO_FRAME`, `CHANNEL_SHARED`, `CHANNEL_TRANSIT`, `CHANNEL_DYING` |
| 24 to 31 | `CHANNEL_NEXT`, `CHANNEL_HOLDER`, `CHANNEL_OUTER`, `CHANNEL_OBSERVER`, `STREAM_SHARED`, `MEMORY_USES`, `PORT_REGISTRATIONS`, `PORT_STATE` |
| 32 to 39 | `PAGER_WAITERS`, `WAIT_WAITERS`, `WAIT_CALLERS`, `WAIT_FUTEXES`, `TIMELINE_WAITERS`, `LOG_OBJECT`, `FUZZ_STOP`, `BTI_QUARANTINE` |
| 40 to 47 | `BTI_PIN`, `IOMMU`, `IOMMU_LOGGED`, `INTERRUPT_SLOTS`, `IO_APICS`, `RESERVED_RANGES`, `SCHED`, `THREAD_COVERAGE` |
| 48 to 55 | `THREAD_USER`, `THREAD_DEBUG`, `THREAD_ENTITY`, `PROCESS_IOPORTS`, `OPEN_PORTS`, `ASPACE_INNER`, `BUDGET_ACCOUNTS`, `RNG` |
| 56 to 63 | `NODES_RESERVE`, `HEAP`, `TLB_SENDER`, `SPACE_DYNAMIC`, `FRAMES`, `PCIDS`, `SMP_APIC_IDS`, `SMP_BOOT_FEATURES` |
| 64 to 68 | `SPACE_BOOT_INFO`, `SPACE_CMDLINE`, `UEFI_CALLS`, `MOCK_OUTPUT`, `TEST` |

The order goes roughly from the registries of processes, through the objects and their waiters, the scheduler's lock `SCHED`, the heap and the frame allocator, `FRAMES`, to the leaves. `HEAP` and `FRAMES` are near the end of the order, so code can take them while it holds any lock before them; a few classes of the architecture layer come after them.

### Preemption points

A preemption point is a place where a thread lets interrupts in and lets another thread run. `preempt_point` executes `sti`, `nop` and `cli`, which lets any pending interrupt be handled before interrupts are disabled again, and then, when the processor's reschedule flag was set, switches to another thread. `preempt_point_if_unlocked` does the same only when no lock is held and no interrupt is being handled, for code that runs in either place.

Long operations call a preemption point between their steps: those of the address space, of memory objects, of processes, of the pager, of the system call handlers that copy or process many pages, of BTI pinning, of the log writer and of the console, which calls one between the rows that it draws. Destroying objects is reported to `destroyed`, which calls the preemption point once 512 objects have been destroyed on a processor since the last call, when no lock is held.

An idle processor executes `sti`, `hlt` and `cli`, so a pending interrupt is handled when it wakes, with no lock held.

## Behavior

### Taking a lock in a checked build

```mermaid
flowchart TD
    A["Take a lock of class C"] --> B{"Which way?"}
    B -- "lock" --> C{"A held class at or after C?"}
    B -- "lock_nested" --> D{"A held class after C?"}
    B -- "try_lock" --> E["No check"]
    C -- "yes" --> V["Violation"]
    D -- "yes" --> V
    C -- "no" --> F["Spin until free, serving shootdowns, record C as held"]
    D -- "no" --> F
    E --> T{"Free now?"}
    T -- "yes" --> R["Record C as held"]
    T -- "no" --> N["Return nothing, never spin"]
    V -- "fuzz or diagnostic build" --> P["Panic: lock order, taking C while holding H"]
    V -- "discovery build" --> L["List the pair once and go on"]
```

A kernel build for the fuzz or the diagnostic feature records the classes that each processor holds, and checks the order when a lock is taken. A build with the environment variable `MIKROS_LOCK_DISCOVER` set does the same for any kernel build, and lists each pair of classes that violates the order once, as a line `LOCKORDER` with the two names on the serial port, instead of stopping, to find the order. The check is not made in the host builds, where the tests share one mock processor across threads. A build that is not one of these does not check the order.

### The diagnostic watchdog

In the diagnostic build, a thread that spins for a lock reads the clock every 1024 turns, and when it has waited 5 seconds, counted from the first of those readings, the kernel stops with a panic that names the class of the lock and where its holder took it, or says that it was never taken.

## Implementation

The lock and its guard are in the module `sync` of the core, and the classes are in `lock_order`. The count of held locks is a field of the core's record of the processor, and so are the held classes that the checking builds keep, in an array of 32 slots that records the order in which they were taken. A lock taken while 32 are held is counted and not recorded or checked. A class is a number, and the order is the order of the numbers.

A lock is released by dropping its guard, which clears the flag and lowers the processor's count. The guard does not have to be dropped in the order in which the locks were taken, and the checking build removes the class of the lock that is released from the list.

## Invariants

- A thread holds no lock when it reaches a preemption point, when it switches threads, and when the processor idles. Debug builds assert it.
- Kernel code runs with interrupts disabled, except in a preemption point and in the idle loop.
- An interrupt handler may take locks, because no lock is held at a point where interrupts are enabled, so no handler of a maskable interrupt can interrupt a processor that holds a lock that it then takes. The NMI, the double fault and the machine check are not masked by the interrupt flag.
- A thread that holds a lock of a class takes only locks of later classes, which the fuzz and the diagnostic builds check and the other builds do not.

Deliberately absent: a lock that disables interrupts, a lock that sleeps, and a check of the order in the production build.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The kernel stops | A lock is taken against the order in a fuzz or a diagnostic build | A panic that says `lock order: taking` the class `while holding` the other. | Fix the order of the code. |
| The kernel stops | A thread waits 5 seconds for a lock in a diagnostic build | A panic that names the class and the place where the holder took the lock. | Find what holds the lock. |
| The kernel stops | A debug build switches threads, or reaches a preemption point or the idle loop, with a lock held | A failed assertion. | Fix the code. |
| A violation is not found | The order is broken in a build that does not check | Nothing detects it. A deadlock that results leaves the processors that wait spinning, and serving shootdowns. | Build with the check to find it. |

## Considerations

**Locks do not disable interrupts.** Kernel code runs with interrupts disabled, so a lock that disabled them again would only save and restore the flag on each take. The kernel enables interrupts at preemption points and in the idle loop, where the checks say that no lock is held.

**A processor that spins serves shootdowns.** The processor that sends a TLB shootdown waits until every other processor has handled it. A processor that spins for a lock with interrupts disabled does not take the interrupt, so spinning serves a pending shootdown too, and a processor that waits for a lock that the sender holds does not stop it.
