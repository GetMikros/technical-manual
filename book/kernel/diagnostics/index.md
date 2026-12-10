---
title: Diagnostics
description: The kernel keeps one log in a ring of records that writers never wait on. This page explains how the log reaches the serial port and the screen, how processes read it, and how a panic is reported.
---

## Overview

The kernel keeps one log, a ring of 256 fixed-size records that kernel code and user processes write to and that never makes a writer wait. Every record is written out as a line of text to the serial port as it is made, and drawn on the framebuffer console by a kernel thread. A process reads the log through a log handle, one record at a time, and may take the console over. When the kernel cannot go on, it stops every processor and writes a report of the registers and a backtrace to the serial port and the screen.

This chapter depends on the serial port and the framebuffer that [Kernel start-up](../startup/index.md#the-sequence) sets up, on the clock for the timestamps, and on the [scheduler](../processes/scheduler.md) for the thread that draws. The calls are in the [reference](reference.md). The random number generator and the firmware variable calls, which are also kernel services, are in [Random numbers and firmware variables](services.md).

## Model

### The log

The ring has 256 slots, each holding one record of 288 bytes, 73,728 bytes in all. A record has a sequence number, a timestamp in nanoseconds on the monotonic clock, the koid of the process that wrote it, or 0 for the kernel, a severity, a source, and a message of at most 256 bytes. The severities are `Debug`, `Info`, `Warning` and `Error`, from 0 to 3, and the sources are `Kernel` and `User`. The [reference](reference.md#the-log-record) has the layout.

A writer takes the next sequence number and writes its record into the slot that the number selects, which is the slot of the record 256 before it. It does not wait. When the slot holds an older record that is complete, the new record replaces it, and nothing says that the old one went. When the slot is busy, because a writer is still writing a record that is 256 older into it, or already holds a newer record, the new record is dropped and its sequence number is skipped. A drop marks the slot as dropped up to the sequence of the dropped record, and a reader that looks for any record of that slot with that sequence or a lower one finds it gone. So the older record that was still being written is lost to readers as well, when it completes. A reader that looks for a record that was replaced or dropped finds it gone and skips it, and a reader that looks for one that is being written, or is not written yet, has to wait.

A kernel record is formatted from a message of arguments into a buffer of 256 bytes and cut at a character boundary. A record from a process comes from `log_write`, which takes up to 256 bytes of UTF-8 text.

### Writing the log out

Whoever appends a record also writes out every record that has not been written to the serial port, one at a time and in order. Only one caller does this at a time. A caller that finds another one writing returns, and the other writes its record too. A record that is still being written stops the writing until its writer is done. The text line of a record is `[seconds.microseconds] L source: message`, where the level `L` is `D`, `I`, `W` or `E`, the source is `kernel` or `p` and the koid of the process, and every byte of the message below `0x20` or equal to `0x7F` shows as `?`. A line is at most 320 bytes without its line break, which is a carriage return and a line feed on the serial port.

The serial port is the COM1 port at I/O port `0x3F8`, set to 115200 baud, 8 data bits, no parity and 1 stop bit. It is present only when its scratch register answers. The kernel waits for the transmitter before each byte, and answers TLB shootdowns while it waits. Writing out the records can also write the records that other callers have appended, which adds to the time of a call. A port whose transmitter does not empty within 100,000 reads of its status register is no longer written to.

The framebuffer console is drawn by a kernel thread, the log writer, which the kernel starts after it has started `init`. Until then, the caller that appends a record also draws it. The writer draws the records that were not drawn yet, one line at a time, with a preemption point after each, and sleeps until a caller wakes it or 50 ms have passed. A caller that holds a lock cannot wake it, so it marks that the writer has a record waiting, and the next point that can wake it does. The serial port is written by the appender and not by the writer, so the records reach the port even when the machine is switched off right after.

### The console

The console draws text in a fixed font of cells of 8 by 16 pixels, light grey on black, into the framebuffer that the bootloader gave, which the kernel maps write-combining. It writes 32-bit pixels with any layout of the red, green and blue masks, and assumes that the framebuffer has them: the kernel checks only that the stride times the height times 4 bytes fit in the framebuffer. Each cell holds one byte. The printable ASCII bytes from `0x20` to `0x7E` draw their glyph, a byte from `0x80` to `0xBF` is skipped, which drops the continuation bytes of UTF-8, and any other byte draws a replacement glyph. A line break moves to the next row, and a full screen scrolls. When the console is set up, it clears the screen and draws the records that exist.

A gate lets one line be drawn at a time. A line that arrives while another is being drawn is not drawn. That can happen only in the start-up window, when an appender that did not yet see the log writer draws at the same time as the writer's first round. The line that is lost is not drawn again, and the serial port has it. `log_console_release` closes the gate for good and waits until a line in flight is finished, so that a process can draw on the framebuffer itself, and from then on the kernel draws only the panic screen.

### Readers

A log reader is an object with a position, a sequence number. It has the signal `READABLE` while a record after its position is in the ring, so that a process waits for new records with the calls of [Waiting](../waiting/index.md). Reading takes the first record after the position and moves the position to its sequence. `log_read` is the same without an object, for a position that the caller keeps. A read finds no record when none after the position is written, and the caller waits. A reader whose position is ahead of the log finds nothing until the log reaches it.

### Panics

The kernel panics for a Rust panic anywhere in it, for an exception in kernel mode that it does not expect, and for a double fault, an NMI or a machine check. The processor that panics first writes the report. Any other processor that panics, or that the first one stops, writes none.

The first panicking processor disables interrupts, sends an NMI to every other running processor, and waits until they have all stopped or 50 million turns of a loop have passed. A processor that gets the NMI enters the panic path as an exception, finds that a panic is in progress, records that it stopped, and halts. A panic before the per-processor data is set up, such as the one for missing CPU features, sends no NMI and waits for nobody. The processors that have not stopped can go on logging, because appending has no check for a panic in progress and the panic screen does not close the console's gate, so the report can be interleaved with other output or drawn over.

The report is written to the serial port, after the records that were not yet written to it, which the panic path writes first, and then to the framebuffer, which the report clears first, also after the console was released. The screen shows only the report, not those records. It has these lines:

- `KERNEL PANIC: ` and the title, at most 120 bytes with control characters shown as `?`. The title of a panic is its message, and of an exception its name and vector and, for a vector with an error code, the code.
- `build ` and the build ID in hexadecimal.
- `cpu ` and the number of the processor.
- the registers, four on a line, each as its name, `=` and 16 hexadecimal digits: `rip`, `rsp`, `rbp`, `rflags`, the 14 other general registers `rax`, `rbx`, `rcx`, `rdx`, `rsi`, `rdi` and `r8` to `r15`, `cr0`, `cr2`, `cr3` and `cr4`, and for an exception `cs`, `ss`, `dr6` and `dr7` as well. For an exception the registers are those of the interrupted code. For a panic they are those that the panic handler holds when it reads them, so `rip` is an address in the handler, `rsp` and `rbp` are the handler's, and `rax` is the address of the buffer in which the handler keeps the general registers, not the value at the place of the panic.
- the frames of the backtrace, innermost first, as `#N` and the address as linked, so that it does not depend on where the bootloader put the kernel.
- `END KERNEL PANIC`.

The backtrace follows the frame pointers from `rbp`, on the stack of the running thread, the kernel's own stack, or the boot stack, whichever holds the first frame, and has at most 64 frames. It stops when a frame pointer is outside the stack or does not rise, or when a return address is 0. When no stack holds `rbp`, it has no frames. After the report the processor halts, with interrupts disabled. The kernel does not restart.

### The diagnostic build

A kernel built with the diagnostic feature also lets a process with a resource of the kind `DIAG` read a snapshot of the kernel's state with `diag_snapshot`, adds to the panic report a line for each other processor and a paragraph of state, checks the order of locks and watches spin locks, as [Locks and preemption](../processors/locks.md) says. A snapshot or a report that is taken while a lock is held leaves out the records that need that lock. The production kernel has none of this.

## Behavior

```mermaid
flowchart TD
    A["Kernel code or log_write appends a record"] --> B["Take the next sequence number"]
    B --> C{"Slot busy with a record 256 older, or taken by a newer one?"}
    C -- "yes" --> D["Drop the record, skip its sequence"]
    C -- "no" --> E["Write the record, replacing the older one"]
    D --> F["Write out the records not yet written to the serial port"]
    E --> F
    F --> G{"Is the log writer running?"}
    G -- "no" --> H["Draw the line on the console now"]
    G -- "yes" --> I["Wake the writer, or mark it pending when a lock is held"]
    H --> J["Notify the readers, or mark them pending when a lock is held"]
    I --> J
```

## Implementation

The ring, the record, the line format and the log readers are in the core, in the module `log`, and the serial port, the console surface and the panic path are in the architecture layer. The ring has a record's state in each slot, twice its sequence number, plus one while it is being written, so that a reader can tell a record that it read completely from one that changed under it.

A log reader costs the size of its record and of two weak references, its entry in the list of readers, in the budget of its creator. The kernel keeps the list of readers so that a writer can set `READABLE` on those that wait. A writer that holds a lock cannot take the locks of the signal hook, so it leaves the notification pending, and the next return to user mode, a pass of the scheduler loop, or the next change of the list of readers, makes it.

## Invariants

- A writer never waits for another writer or for a reader.
- A record is written out to the serial port in the order of its sequence. A panic can write a record again that a stopped writer had passed on already, and skips a record whose writer was stopped in the middle of writing it.
- A record that is returned is whole: a reader never sees one that a writer changed while it was read.
- After `log_console_release` has returned, the kernel draws nothing on the framebuffer except a panic report.
- Only the first panicking processor writes a report.

Deliberately absent: a count of the records that were lost, a way for a reader to ask for the oldest record, a filter by severity, and any restart after a panic.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A record is lost | The ring wrapped before a reader read it, a writer found its slot busy, or a record that was still being written lies in a slot where a later one was dropped | The reader skips it, and nothing reports it. | Read faster. |
| The serial port stops | Its transmitter does not empty within 100,000 reads | The kernel no longer writes to it. | None. |
| The console is not drawn | The bootloader gave no framebuffer, or the framebuffer failed the kernel's checks | The kernel logs to the serial port only. | None. |
| The log writer does not start | The kernel cannot make the thread | The kernel logs a warning, and every appender draws its own line. | None. |
| The kernel stops | A panic, or an unexpected exception in kernel mode | The report is written and every processor halts. | Restart the machine. |
| The report is short | Another processor does not stop within the wait | The panicking processor writes the report anyway. | None. |

## Security considerations

- A process that has a log handle with `WRITE` can fill the ring with its own records and so push others out, but it cannot wait on or block a writer. Every record that it writes names its koid.
- The kernel makes one log object, and gives `init` a handle to it with `DUPLICATE`, `TRANSFER`, `READ`, `WRITE`, `MANAGE` and `INSPECT`; every other handle comes from `init`.
- A process that has `READ` reads every record, the kernel's too, which can hold addresses and other state, so the log handle is given only to the processes that need it.
- `log_console_release` needs `MANAGE`, and a process that releases the console draws on the framebuffer alone.
- A message from a process cannot forge a kernel record: the source and the koid are set by the kernel, and the control characters of a message are shown as `?` in the text lines. Its text can still look like the text of a kernel line on the console, where only the prefix `p` and the koid tell them apart.

## Considerations

**The ring replaces its oldest records, and writers never wait.** A log that made writers wait could block code that holds locks or runs in an interrupt, so a lost record is the price of a log that every path of the kernel can write to.

**The serial port is written by the appender.** Drawing on a slow framebuffer takes long, which a thread that logs with interrupts disabled must not wait for, so a kernel thread draws. The serial port is written at once, by the caller, so that the records reach it even when the machine is switched off right after a call from user space.
