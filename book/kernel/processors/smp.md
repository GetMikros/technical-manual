---
title: Starting the processors
description: How the boot processor finds the other processors in the MADT, starts each through the trampoline page, checks its features, compares its time stamp counter and releases it to the scheduler.
---

## Overview

The kernel starts on one processor, the boot processor, and starts the others before it starts `init`. It finds them in the ACPI MADT, starts them one at a time with the INIT and startup interrupts through a page of real-mode code, checks that each has the features that the boot processor has, compares each one's time stamp counter with the boot processor's, and lets them all run the scheduler once the clock is final. A processor that does not start, or whose features differ, is left unused, and the kernel runs on the rest. A processor whose counter disagrees is used.

This page depends on the local APIC and the clock that [Interrupts, time and processors](index.md) and [Time and the timer](time.md) describe. The values are in the [reference](reference.md#starting-processors).

## Model

### Which processors

The kernel takes the processors from the MADT entries for local APICs and x2APICs that have the enabled flag set, each APIC ID once. The boot processor is processor 0, whatever its APIC ID, and the others are numbered from 1 in the order of the table. The kernel uses at most 256 processors, and it logs a warning for each one beyond that, which stays unused.

### The trampoline page

A started processor begins in real mode. The bootloader gives the kernel a page for it, between `0x1000` and `0xA0000` with the whole page below that, in the field `arch_data0` of `BootInfo`, and the kernel copies a small program there. When that field is 0, no other processor starts and the kernel logs `no trampoline page: no other processor can be started` as a warning.

The program loads a GDT of its own, with the 64-bit code and data segments at `0x08` and `0x10`, and enables PAE, a startup page table, long mode and no-execute pages, and then paging and protection together. It jumps to its 64-bit code, which loads the stack and an argument from fixed places in the page, makes the argument the GS base and jumps to the kernel's entry point for a processor, `ap_entry`, with the argument in `RDI`. The stack and the argument are written by the boot processor, which does this before each start, so the page serves one processor at a time.

The startup page table has the upper half of the kernel's top-level table, and in its lower half only the trampoline page, mapped at its physical address and executable. Every table of it is in a frame below 4 GiB, because the processor loads `CR3` while it is still 32 bits wide. The boot processor frees the tables of its lower half when no processor is starting any more.

### Stages

A starting processor moves through stages that it stores in one shared variable, and the boot processor watches it:

| Stage | Set by | Meaning |
|---|---|---|
| `WAITING` | The boot processor | The processor has not started. |
| `STARTED` | The processor | It runs kernel code on its own stack. |
| `SYNCING` | The processor | It compares its counter with processor 0's. |
| `READY` | The processor | It has finished its setup. |
| `FAILED` | The processor | Its features differ. It halts. |

The release is a separate flag, set by the boot processor once every processor has started or failed and the clock is final.

## Behavior

### Starting one processor

```mermaid
flowchart TD
    A["Allocate the processor's data and a 64 KiB stack, write them into the trampoline page"] --> B["INIT interrupt, wait 10 ms"]
    B --> C["Startup interrupt"]
    C --> D{"Started within 200 microseconds?"}
    D -- "no" --> E["Second startup interrupt"]
    D -- "yes" --> F
    E --> F{"Started within 100 ms of the first startup?"}
    F -- "no" --> X["Log: did not start, leave it unused"]
    F -- "yes" --> G{"Same features as processor 0?"}
    G -- "no" --> Y["FAILED: the processor halts, the kernel logs why"]
    G -- "yes" --> H["Setup, then SYNCING: compare counters"]
    H --> I["READY: register the processor"]
    I --> J["Wait for the release, serving shootdowns"]
    J --> K["Start the timer, run the scheduler"]
```

The boot processor starts the processors in order and does not start the next until the last has become ready or failed.

The processor runs these steps in `ap_entry`:

1. It loads the kernel's page tables, points its GS base at its own data, and sets the stage to `STARTED`.
2. It compares what CPUID reports with what the boot processor reported: every required feature, the optional features and the x2APIC mode. When they differ it sets the stage to `FAILED` and halts.
3. It sets the page attribute table, serializes with `LFENCE`, and sets up its control registers, its mitigations, its GDT and TSS with four new IST stacks of 16 KiB, its IDT, the system call entry and its local APIC in the mode of the boot processor.
4. It joins the set of processors that take TLB shootdowns, sets the stage to `SYNCING`, and takes part in the comparison of counters.
5. It sets the stage to `READY` and waits for the release, answering TLB shootdowns meanwhile and not reading the clock.
6. After the release it sets up its local APIC timer and enters the scheduler loop.

When the stage is `READY`, the boot processor registers the processor as the next one, which makes it count in `system_get_cpu_count` and lets the scheduler place threads on it.

### Comparing counters

Each started processor's time stamp counter is compared with the boot processor's, in up to 1000 rounds. In each round the processors read their counters in turn, with `LFENCE` before and after the read, and each checks its value against the one the other read last. A value that lies before the other's by more than the tolerance, one nanosecond expressed in counter ticks, rounded up and at least 1, counts as a difference. The starting processor records how far it lay behind the boot processor, and the boot processor records how far the starting one lay ahead, and each keeps the largest. A comparison ends when it has run all rounds, or gives up after 100 ms.

When both see no difference, the counters agree. Otherwise, when the boot processor's CPUID reports `IA32_TSC_ADJUST` and fewer than three corrections have been made, the boot processor tells the starting processor to add a number to that register, the largest it recorded when the processor was behind or at least as far behind as ahead, and the negative of the largest it recorded otherwise, and waits for the processor to confirm, for up to 100 ms. The comparison then runs again, so a processor takes up to four comparisons. The kernel reads the CPUID bit on the boot processor and does not compare it between processors, and the starting processor reads and writes the register without a check of its own. When the register is not reported, when the corrections are used up, or when a comparison or a confirmation did not finish, the counters disagree. A comparison that is given up while a correction waits has no hand-shake of its own, and if the processor confirms after the boot processor has given up, the two can wait for each other for ever.

The boot processor logs, for each processor, how far apart the counters were at first and after the corrections, and whether the register is present, which is the boot processor's answer. A disagreement does not stop the processor: it stays in use. It is kept, and it decides the clock's source after the last processor has started, as [Time and the timer](time.md#the-clock-after-the-processors-start) describes.

### The release

When every processor has started or failed, the boot processor frees the startup page table's lower half. A processor that was given up because it did not start in 100 ms is not stopped, and its record and stack stay allocated, while the startup table that it would run on is freed. Then, when more than one processor runs, the boot processor logs:

1. when the counters disagree, how many cycles apart they were at most after the corrections, as `TSC comparison: up to N cycles apart after corrections`;
2. a verdict: `the TSCs of all N processors agree` when they agree. When they disagree and the clock comes from the counter, it moves the clock to the HPET if there is one and logs a warning, and logs an error if there is none; otherwise it logs that they disagree.

It then sets the release flag, which lets the waiting processors start their timers and run, and logs `N processors running`.

## Invariants

- At most one processor is starting at a time, and the trampoline page serves only that one.
- A processor is registered, and so counted, only after it is `READY`.
- A processor that reaches `FAILED` or does not start is never registered.
- No started processor reads the clock before the release, so the clock's source cannot change under a reader.
- No processor is added to the tables for user mode after an address space has copied them, so a processor must have finished its GDT setup before the first process exists.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| No other processor starts | `BootInfo` gives no trampoline page | The kernel logs a warning and runs on the boot processor. | None. |
| A processor does not start | It sets no stage within 100 ms of the first startup interrupt | The kernel logs `processor with APIC ID N did not start` and leaves it unused. | None. |
| A processor halts | Its CPUID features or its x2APIC mode differ from the boot processor's | The kernel logs that it stopped and leaves it unused. | Use processors that agree. |
| The counters disagree | After three corrections, or without `IA32_TSC_ADJUST`, a processor's counter is more than a nanosecond from the boot processor's | The processor stays in use. The clock moves to the HPET when there is one, and otherwise the kernel logs an error. | None is needed with an HPET. |
| A comparison gives up | It does not finish within 100 ms | The counters count as disagreeing. A processor that confirms a correction after the boot processor has given up waiting can leave both waiting for ever. | None. |
| A late processor | A processor starts after the kernel gave it up | Nothing stops it, and the startup page table that it would use has been freed. | None. |
| No memory | The kernel cannot allocate a processor's data or stack | The kernel stops with a panic. | None. |

## Security considerations

- The kernel maps the trampoline page executable only in the startup page table, which only starting processors use, and it frees the lower half of that table after the last processor has started.
- A processor with different features is not used, so no thread runs on a processor with fewer protections than the boot processor's, such as one without SMAP.
