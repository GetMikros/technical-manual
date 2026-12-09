---
title: Time and the timer
description: How the kernel chooses and reads the monotonic clock from the TSC, the HPET or the ACPI timer, measures frequencies, keeps wrapping counters, and arms the local APIC timer of each processor.
---

## Overview

The kernel has one monotonic clock, in nanoseconds from the end of its setup, and one timer on each processor. The clock reads a counter: the processor's invariant time stamp counter (TSC), the HPET, or the ACPI power management timer. The timer is the local APIC timer, which interrupts a processor at a time that the scheduler sets. The clock is what every deadline in the kernel is measured on, and the timer is what makes a processor look at the deadlines that have come.

This page depends on the ACPI tables `HPET` and `FACP` and on the local APIC of [Interrupts, time and processors](index.md). The [scheduler](../processes/scheduler.md) arms the timer and serves its interrupt. User space reads the clock with `clock_get_monotonic` and with the clock page, as [Waiting](../waiting/reference.md#the-clock-page) describes. The constants are in the [reference](reference.md#the-clock).

## Model

### The sources

The kernel chooses the source once, in this order: the TSC when CPUID reports that it is invariant, which means it runs at a constant rate in every power state; otherwise the HPET, when there is an HPET table; otherwise the ACPI power management timer, when the FADT describes one. Without any of them the kernel stops with a panic.

The HPET and the power management timer have registers that the kernel maps as device memory or reaches by port. The HPET's range is reserved at setup, so that no resource grants it. The power management timer's range is reserved when the kernel first uses it, which is to measure a frequency or as the clock. The kernel enables the HPET's counter whenever the table gives the HPET's address, even when the clock does not come from it. The HPET's period is in femtoseconds, in the upper half of its capabilities register, and its counter is 64 bits wide when a capability bit says so, and 32 bits otherwise. The power management timer has 32 bits when the FADT says it has, and 24 bits otherwise.

### The frequency of the TSC

The kernel takes the TSC's frequency from CPUID leaf `0x15`, which gives the frequency of a crystal and a ratio, when all three of its values are not zero, and otherwise from the base frequency in MHz of leaf `0x16`, when that is not zero. When CPUID gives neither, it measures the counter over 10 ms against the HPET, or when there is none against the power management timer, or when there is none against channel 2 of the PIT, which it runs in mode 0 with the gate open and the speaker off. When none of the three works, the kernel stops with a panic that says the frequency could not be measured. Only the PIT measurement is bounded: a measurement against the HPET or the power management timer waits until the reference has counted its 10 ms, so a reference that does not count stops the start-up for good.

### Reading the clock

The clock stores the value of the counter at the end of its setup. A reading is the time that the counter has counted since then, in nanoseconds, plus an offset, which is 0 until the clock changes its source. Before the setup, a reading is 0. The conversion depends on the source:

- for the TSC, `ticks * mult >> shift`, computed in 128 bits and cut at `i64::MAX`, where the shift is the largest one, up to 63, for which `mult`, the nanoseconds of a second shifted by it and divided by the frequency, rounded, still fits in 32 bits. The clock page gives user space the same two numbers, so that a program computes the same values;
- for the HPET, the ticks times the period in femtoseconds, divided by 1,000,000;
- for the power management timer, the ticks times a billion, divided by its frequency of 3,579,545 Hz.

A counter of fewer than 64 bits, which is the 32-bit HPET and the power management timer, wraps. The kernel extends such a reading to 64 bits by comparing it with the newest extended value: the first reading is taken as it is, a reading that is less than half a period ahead of the newest moves it, and one that is further ahead, which is a reading from before it, gets the value it had then and leaves the newest as it is. This works only while readings are less than half a period apart, which the maintenance of the next section keeps.

When a read of the HPET's counter returns all ones, which means that the HPET did not answer, the kernel reads again, up to 3 more times, and then holds the last value that it extended, rather than letting the clock go back.

### The timer

Each processor's local APIC timer sends the vector 240. Each processor's timer setup puts it in TSC-deadline mode when CPUID reports that mode, whichever source the clock has, and in one-shot mode otherwise, and stores the choice in one variable that all processors share, so the choice of the last processor to set up is the one that every `arm` follows. The feature comparison of a starting processor does not include this mode. In TSC-deadline mode a deadline is a value of the TSC. In one-shot mode the timer counts down from a count at a rate that the kernel measured on the boot processor, against the same references as the TSC, with the divide configuration set to 1. Its entry is masked when the local APIC is set up. The processor's timer setup unmasks it with the mode and the vector and leaves it stopped, and the scheduler arms it with `arm`.

`arm` takes a deadline on the monotonic clock. In TSC-deadline mode it writes the current TSC plus the ticks that the wait takes, at least 1, to `IA32_TSC_DEADLINE`. In one-shot mode it writes a count of the ticks of the wait, between 1 and 2^32 - 1. A deadline that has passed interrupts almost at once, because the count is 1. A deadline beyond the one-shot range interrupts at the end of the range, before the deadline, and the scheduler arms again. `disarm` writes 0 to the register or to the initial count.

## Behavior

### The setup

The boot processor runs the clock's setup after it has set up its local APIC and before it sets up the timer:

1. It finds the `HPET` and `FACP` tables, reserves the ranges of the HPET and enables its counter, and keeps its address, period and width.
2. It finds the frequency of the TSC, as above.
3. When CPUID reports no TSC-deadline mode, it starts the local APIC timer masked, counting down from its largest count, measures its rate over 10 ms against the same references, and stores it.
4. It chooses the source, stores the TSC's two numbers or the HPET's or the power management timer's frequency, and stores the counter value as the base of the clock.
5. It logs `monotonic clock from the TSC`, the HPET or the ACPI PM timer.

An ACPI table that has an error is logged as a warning and counts as absent.

### Maintenance

A clock whose counter wraps has to be read often enough, so the kernel reads it on a deadline. The interval is a quarter of the counter's wrap period: about 1.17 seconds for the 24-bit power management timer, and more for a 32-bit HPET, which wraps every 300 seconds at 14.3 MHz. A TSC and a 64-bit HPET have no interval. The boot processor starts the deadline after it has set up the platform, so that the interval is the one of the final source. Only the boot processor has the deadline: every other processor starts with none, and the deadline is kept in the record of the processor that started it. It is served from the timer interrupt of that processor, by the same code that serves the random number generator's reseed deadline, and then set again, and the boot processor keeps its timer armed while it idles.

### The clock after the processors start

When the other processors start, each one's counter is compared with the boot processor's, as [Starting the processors](smp.md#comparing-counters) says. When they disagree and the clock comes from the TSC, the boot processor moves the clock to the HPET if the machine has one. It disables interrupts, reads the time that the clock has reached, takes the HPET's address, period and width as the source, stores the counter as the new base and the time reached as the offset, so that the clock goes on from the time it had reached. No other processor reads the clock then, because the other processors wait for the release.

Without an HPET the source stays the TSC. Each processor reads its own counter, so a reading on one processor can be earlier than one made before it on another.

The clock page is written after this, so it describes the source that the clock has when `init` starts: when the clock moved to the HPET, its TSC fields are 0.

### An interrupt of the timer

The timer interrupt ends the interrupt of the local APIC and calls the scheduler's timer handler, which marks that no deadline is armed, serves the maintenance deadlines, moves the sleepers whose deadline has passed to the run queue, moving on those whose affinity changed, and sets the reschedule flag when the running thread's slice has ended. It fires the timer objects that have expired after it has released its lock, and arms the timer for the next deadline. [Scheduler](../processes/scheduler.md) describes what it decides.

## Invariants

- A reading of the clock is 0 until the clock's setup has stored its base.
- The clock changes its source only before the processors are released, and while no other processor reads it.
- The clock extends a counter of fewer than 64 bits only with readings that the maintenance keeps within half a period of each other.
- The HPET's counter runs from the moment the kernel has found the table, whether or not it is the source.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The kernel stops | No invariant TSC, no HPET and no power management timer | A panic that says there is no clock source. | Use a machine that has one. |
| The kernel stops | CPUID gives no frequency and none of the three references measures it | A panic that says the TSC or the local APIC timer frequency could not be measured. | Use a machine that has an HPET, a power management timer or a PIT. |
| The start-up does not end | The HPET or the power management timer is chosen as the reference and does not count | The measurement waits for ever. | None. |
| The clock holds | A read of the HPET's counter returns all ones, and so do the 3 reads after it | The reading is the last extended value, and the clock does not go back. | None is needed. |
| Time differs between processors | The counters disagree and there is no HPET | A reading on one processor can be earlier than one made before it on another. | Use a machine with an HPET. |
| A table is damaged | The `HPET` or `FACP` table has an error | The kernel logs a warning and the source counts as absent. | None. |

## Security considerations

- The clock page that user space reads has no write right, so a program cannot change the numbers from which others compute the time.

## Considerations

**Deadlines are times on the monotonic clock.** The timer counts in TSC ticks or in its own count, but the scheduler gives `arm` a time on the clock and `arm` converts it, so a deadline does not depend on which counter a processor's timer uses.
