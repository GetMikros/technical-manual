---
title: Interrupts, time and processors
description: The processor layer sets up each x86-64 processor and takes its interrupts and exceptions. This page explains the interrupt controllers, the clock and timer, starting more processors and lock order.
---

## Overview

The processor layer of the kernel is the part that talks to the hardware of one processor and of the processors together. It gives each processor its segments, stacks and data, takes every interrupt and exception through one entry path, programs the interrupt controllers, keeps the monotonic clock and the timer, starts the processors beyond the first, and fixes the rules by which kernel code takes locks.

It depends on the ACPI tables that the firmware left, for the processors and the interrupt controllers and the timers, and on the [scheduler](../processes/scheduler.md) and the [signals and exceptions](../processes/signals.md) of the rest of the kernel, to which it hands the timer interrupt and the exceptions of user threads. Its parts are [Entering the kernel](entry.md), [Starting the processors](smp.md), [Time and the timer](time.md) and [Locks and preemption](locks.md). The [reference](reference.md) lists the selectors, vectors, layouts and constants.

## Model

### Processors and their data

The kernel uses up to 256 processors. The boot processor is processor 0, and the others are numbered from 1 in the order of the ACPI MADT, counting only those that start. Each processor has two records: the per-processor data of the architecture layer, which holds what the code that enters and leaves the kernel reads, and the record of the core, which holds among other things the count of spin locks that the processor holds. The processor's GS base points at its per-processor data while kernel code runs, and the data's first word holds its own address, so that the kernel finds its data in one instruction.

The first part of the per-processor data, the part that entry code uses, fills pages of its own. It holds the fixed-offset fields of the [reference](reference.md#per-processor-data), the processor's TSS and GDT, and a 4096-byte entry stack. With kernel page-table isolation, that part is also mapped for user mode.

### Segments and stacks

Each processor has its own GDT of eight words and its own task state segment (TSS). The segments are flat: kernel code and data, 64-bit user code and user data, and a 32-bit user code segment that is marked not present. The [reference](reference.md#segments) lists the selectors. The TSS names the stack that the processor switches to for an interrupt from user mode, the entry stack, and four stacks of 16 KiB for the vectors that use the interrupt stack table: the double fault, the NMI, the machine check and the debug exception. It also holds the I/O permission bitmap, which denies every port of user mode until the kernel allows a range for a process.

### Vectors

The processor has 256 vectors. 0 to 31 are exceptions. 32 to 47 are where the legacy interrupt controllers would deliver, and the kernel masks them. 48 to 239 are for device interrupts. The kernel keeps 240 for the local APIC timer, 241 for the request to look at the run queue again, 242 for the TLB shootdown, 243 for the fault events of the IOMMUs, and 255 for the local APIC's spurious interrupt. Every vector has an interrupt gate, a 16-byte entry stub, and a place in the dispatch below.

### Interrupt controllers

The kernel masks the two legacy controllers after remapping them to vectors 32 and 40, and masks every redirection entry of every I/O APIC that the MADT lists. It uses the local APIC of the boot processor in x2APIC mode when the processor reports it, and in xAPIC mode through a memory window mapped uncached otherwise, and every other processor has to use the same mode, or it is not started. It masks every local vector, then sets the inputs that the MADT names as NMI inputs of the processor to deliver an NMI, and enables the local APIC with vector 255 as its spurious vector. The timer is unmasked later, when the timer is set up.

The kernel does not read the interrupt source override entries of the MADT, so a device interrupt is routed to the I/O APIC input that has the number it names, and the kernel uses that number as it is.

### The clock and the timer

The monotonic clock counts nanoseconds from the end of the clock's setup. Its source is the invariant time stamp counter when there is one, otherwise the HPET, otherwise the ACPI power management timer. Each processor has a local APIC timer that interrupts at the deadline that the scheduler sets, and the timer interrupt is what ends time slices, wakes sleepers and serves the kernel's maintenance deadlines. [Time and the timer](time.md) describes both.

### Locks

Kernel code takes spin locks. A lock never disables interrupts itself, because kernel code runs with interrupts disabled except at preemption points and while a processor is idle. Every lock has a class, and a thread that holds a lock takes only locks of classes that come later in one fixed order. [Locks and preemption](locks.md) describes the rules.

## Behavior

### What an interrupt does

The entry code saves the registers into a frame and calls one Rust function, `interrupt`, with the frame. It never blocks and never switches threads, and it does not enable interrupts. What it does depends on the vector and on whether the processor was in user mode:

| Vector | Handling |
|---|---|
| 0 to 31 from user mode, except 2, 8 and 18 | For a page fault, `interrupt` stores the faulting address in the processor's data. It does nothing else: the work is left to the interrupted thread, as described below. |
| 0 to 31 from kernel mode, and 2 (NMI), 8 (double fault) and 18 (machine check) from either mode | The kernel stops with a panic that names the exception, as [Panics from exceptions](#panics-from-exceptions) says. Three cases of kernel mode are not a panic: a page fault or general protection fault in the routine that copies user memory, a fault in a call into the firmware's runtime services, and a debug exception while the running user thread has breakpoints set and the debug status names one of them or none, which is kept to be reported when the thread returns to user mode. A page fault in any other kernel code is a panic here, before `after_interrupt` runs. |
| 32 to 47 and 255 | Ignored, with no end of interrupt. |
| 48 to 239 | A device interrupt: the line of the owning interrupt object is masked, when it has one, then end of interrupt, then the object's signal `SIGNALED` is set. A vector with no owner only gets the end of interrupt. |
| 240 | End of interrupt, then the scheduler's timer interrupt. |
| 241 | End of interrupt only. The interrupt is the request: the thread that it interrupted looks at its reschedule flag as the handling ends, and an idle processor looks at its run queue. |
| 242 | The processor invalidates the translations that a shootdown names, then end of interrupt, as [Physical memory](../physical/index.md#page-tables) describes. |
| 243 | The IOMMU fault event handler. |
| 244 to 254 | End of interrupt only. |

When `interrupt` returns that the thread has work to do, the handling ends first: the entry code returns with `IRETQ` to a point in kernel mode, on the same stack, with interrupts still disabled, and calls `after_interrupt` from there. That function may wait and may switch threads, which the interrupt handler itself never does. Every entry from user mode, whatever its vector, and a page fault in the routine that copies user memory leave work. Only an entry from kernel mode for a vector from 32 up returns straight through. `after_interrupt` does it in this order:

1. A page fault is resolved when a region of the address space allows the access, waiting for the page when it has to. A page fault that no region allows is reported to the thread as a page fault, and one that runs out of memory as `OUT_OF_MEMORY`. A page fault in the user copy routine that cannot be resolved makes the copy fail.
2. Another exception from user mode, of a vector below 32, is reported with the exception type of its vector, as [Signals and exceptions](../processes/signals.md) describes.
3. A thread that is going back to user mode, which is every entry from user mode, lets another thread run when its slice has ended, makes its reports, takes its signals, and ends when it is to. A timer or device interrupt that came from user mode ends here too, so that is where the scheduler switches threads.

```mermaid
flowchart TD
    A["Vector arrives"] --> B["Entry stub: save registers, call interrupt"]
    B --> C{"NMI, double fault or machine check?"}
    C -- "yes" --> P["Panic"]
    C -- "no" --> D{"Vector below 32?"}
    D -- "no" --> E["Handle by vector: device, timer, request, shootdown, fault event"]
    D -- "yes, from kernel mode" --> F{"A fault that the kernel expects?"}
    F -- "no" --> P
    F -- "yes" --> G["Handle it"]
    D -- "yes, from user mode" --> H["Leave the work to the thread"]
    G --> H2{"Work left?"}
    E --> H2
    H2 -- "no" --> R["Restore and return"]
    H2 -- "yes" --> H
    H --> I["Return to kernel mode, run after_interrupt, which may wait"]
    I --> R
```

### Panics from exceptions

An exception in kernel mode that is not one of the four cases above stops the kernel with a title that names it, as `page fault (vector 14), error code 0x2`. The kernel writes a report of the registers and a backtrace to the serial port and the screen, and halts every processor.

## Implementation

The architecture layer of the kernel is the crate `kernel/arch/x86_64`, and its modules for this chapter are `gdt`, `idt`, `apic`, `timer`, `time`, `clock`, `smp`, `percpu`, `isolation`, `mitigations`, `control` and `cpu`. The kernel core calls into it through the architecture interface, which has the calls `early_setup`, `platform_setup`, `reschedule_send`, `monotonic_now`, `spin_wait` and `take_pending_interrupts`. The core owns the scheduler and the lock classes.

`platform_setup` runs, in this order, the interrupt controllers, the clock, the timer, the IOMMU, the firmware's runtime services, a self-test of them and the start of the other processors. `early_setup` runs before it and sets up the GDT and the IDT first, so that exceptions are handled from then on. [Kernel start-up](../startup/index.md#the-sequence) has the whole sequence.

All 256 gates share one IDT in a page of its own, and every processor loads the same table. Each gate is a 64-bit interrupt gate to the stub of its vector in the kernel code segment, so the processor clears the interrupt flag when it takes a gate.

## Invariants

- Kernel code runs with interrupts disabled, except at a preemption point and while a processor is idle, and no spin lock is held at either.
- `interrupt` never blocks, never switches threads and never enables interrupts. Work that may do any of them goes to `after_interrupt`.
- A user program can raise only the breakpoint vector with the `INT` instruction. The gate of every other vector has privilege level 0.
- Every vector from 48 to 239 is owned by at most one device interrupt object.

Deliberately absent: a second level of handlers for vectors the kernel keeps and does not use, so the vectors 244 to 254 only receive an end of interrupt, interrupt nesting by enabling interrupts inside a handler, and any use of the interrupt source overrides of the MADT.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The kernel stops | An exception in kernel mode that is not expected, or a double fault, an NMI or a machine check | The kernel writes the report to the serial port and the screen and halts every processor. | Restart the machine. |
| A processor does not start | No trampoline page, no answer within 100 ms, or features that differ from the boot processor's | The processor stays unused and the kernel logs why. | None. The kernel runs on the processors that started. |
| The TSCs disagree | Processors have counters that differ by more than a nanosecond after the corrections | The clock moves to the HPET when there is one. Without one, the kernel logs an error and keeps the TSC. | None is needed with an HPET. |
| No clock source | No invariant TSC, no HPET and no power management timer | The kernel stops with a panic during start-up. | Use a machine with one of them. |
| A required feature is missing | The processor lacks one of the features that the kernel needs | The kernel stops with a panic that lists them. | Use another processor. |
| A device interrupt arrives for a vector with no owner | A device that was not shut down raises a line | The kernel signals end of interrupt and nothing else. | None is needed. |

## Security considerations

- The user mode of a processor never runs on the kernel's page tables when the processor needs isolation. The tables for user mode map only the code that enters and leaves the kernel, its data, the IDT, the per-processor entry data and the IST stacks. [Entering the kernel](entry.md#page-table-isolation) describes them.
- The entry code clears the AC flag when the processor has SMAP, so that kernel code cannot touch user memory by accident, and the routine that copies user memory is the only code that sets it.
- The entry code restricts branch prediction, clears buffers and issues a barrier where the processor needs it, as [Entering the kernel](entry.md#mitigations) lists.
- The I/O permission bitmap denies every port to user mode until a process is granted a range, and the kernel sets `CR4.UMIP` when the processor reports it, which stops user mode from reading the descriptor table registers.
- Each processor's GDT, TSS and entry stack are its own, so no processor changes another's segments.

## Considerations

**Interrupts are disabled in kernel code.** A spin lock that interrupt handlers also take would deadlock a processor that took the interrupt while it held the lock, unless every holder disabled interrupts. The kernel disables them everywhere, and the locks need no check for it. The price is that interrupts are taken only at preemption points and in the idle loop, so a long kernel operation has to contain preemption points, as the destruction of many objects does.

**The TSC is the first clock.** It is read with one instruction, and only a clock that comes from the TSC lets a user program compute the time from the clock page without a call. The HPET and the power management timer are used when the TSC is not invariant, and the HPET also when the processors' counters disagree and there is one.
