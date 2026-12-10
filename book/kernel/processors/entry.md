---
title: Entering the kernel
description: Every interrupt and exception enters the kernel through one of 256 stubs and two common paths. This page explains the stacks and page tables they use and the mitigations that run on the way.
---

## Overview

Every interrupt and every exception, whether it comes from user mode or kernel mode, enters the kernel through one of 256 stubs and one of two common paths. The paths save the registers into a frame, change the GS base, the stack and the page tables when the processor came from user mode, restrict branch prediction where the processor needs it, and call the Rust function `interrupt`. On the way out they undo all of it. System calls have an entry of their own, which [Syscall interface](../syscalls/index.md) describes.

This page depends on the per-processor data and the TSS that [the concept page](index.md#segments-and-stacks) describes. The frame layout, the vectors and the offsets that the assembly uses are in the [reference](reference.md).

## Model

### The stubs and the gates

The kernel has one IDT with 256 interrupt gates, which every processor loads. The gate of vector `n` points at the stub at `interrupt_stubs + 16 * n`. A stub is 16 bytes. It pushes a zero when the processor pushes no error code for its vector, which is every vector from 32 up and every vector below 32 that is not in the [error code list](reference.md#frame), then pushes the vector number, and jumps to a common path. The vectors 1, 2, 8 and 18, the debug exception, the NMI, the double fault and the machine check, jump to `ist_common`. All others jump to `interrupt_common`.

The gate of a vector with an IST entry names the entry, so the processor switches to the stack of that entry in the TSS whatever the stack was. The other gates name no entry, and the processor switches only when it comes from user mode, to the entry stack in the TSS.

### Stacks

An interrupt from user mode arrives on the processor's entry stack, a page of 4096 bytes in its per-processor data. The entry code at once moves the seven words that the stub and the processor pushed, the vector, the error code and the five words of the processor, to the top of the kernel stack of the running thread and goes on there, so that the thread may block or switch while it handles the interrupt. An interrupt from kernel mode arrives on the stack that the kernel was using, and stays there. The four IST vectors always arrive on their own stacks.

### The frame

The frame is 22 words, 176 bytes: the 15 general registers, the vector, the error code and the five words that the processor pushed. `interrupt` takes a pointer to it, and the handling of an exception from user mode, a signal and the report to a debugger read and change it.

### Page-table isolation

On a processor that needs it, user mode runs on page tables that map almost none of the kernel. The kernel keeps a template top-level table for them. Each processor adds to it, while it starts and before any address space exists, at the addresses where the kernel's own tables map them: the entry code, as read and execute; the entry data, which the entry code reads, as read only; the page of the IDT, as read only; the entry part of each processor's data, which has the TSS, the GDT and the entry stack; and each processor's four IST stacks, as read and write. None of these pages is global. The top-level table of an address space for user mode has the lower half empty, for the address space's own mappings, and the kernel half copied from the template. After the first copy, no processor can be added to the template.

Two fields of each processor's data say which tables to load: `kernel_cr3` is the tables that an entry from user mode loads, the loaded address space's or the kernel's own, and `user_cr3` is the tables for user mode that a return loads. With isolation on, the kernel leaves `CR4.PGE` and `CR4.PCIDE` clear, so that no translation of the kernel's survives a load of `CR3`, and it uses no `INVPCID`.

### Mitigations

Each processor reads what it reports, as it starts, and the kernel turns on what the processor needs. The flags are read by the entry and exit code, and they are shared by all processors: the code only turns them on, so a mitigation that any processor needs is on for every processor, and the check that a started processor matches the boot processor compares only its CPUID features and its x2APIC mode.

| Mitigation | Needed when | What the kernel does |
|---|---|---|
| Page-table isolation | The processor is an Intel one and `IA32_ARCH_CAPABILITIES`, or 0 where CPUID reports no such register, has `RDCL_NO` clear. | Runs user mode on the tables above. |
| Enhanced IBRS | `IA32_ARCH_CAPABILITIES` has `IBRS_ALL`. | Sets `IA32_SPEC_CTRL.IBRS` once, on every processor, as it starts. |
| Automatic IBRS | There is no enhanced IBRS, the processor is an AMD one and CPUID `0x80000021` reports automatic IBRS. | Sets `EFER.AIBRSE` once. |
| IBRS on entry | There is neither, and CPUID leaf 7 reports IBRS and IBPB, or leaf `0x80000008` reports AMD's IBRS. | Writes 1 to `IA32_SPEC_CTRL` on every entry from user mode, and on every entry that uses an IST stack, and writes 0 before every return to user mode. The whole register is written, so its other bits are cleared. |
| Branch barrier | CPUID leaf 7 reports IBRS and IBPB, or leaf `0x80000008` reports AMD's IBPB. | Writes `IA32_PRED_CMD.IBPB` when the processor switches to a thread of another process. |
| Buffer clearing | CPUID leaf 7 reports `MD_CLEAR` and `IA32_ARCH_CAPABILITIES` has `MDS_NO` clear. | Executes `VERW` before every return to user mode. |

The boot processor logs what it found as `page-table isolation on, IBRS OnEntry, IBPB on, VERW off`, with the value of each. The flags that say whether isolation is on, whether IBRS is set on entry and whether `VERW` runs, and the selector that `VERW` uses, are in the entry data, so that they are mapped for user mode, where the entry and exit code reads them.

## Behavior

### An interrupt from user mode

```mermaid
flowchart TD
    A["The processor loads the entry stack and pushes five words"] --> B["Stub pushes error code and vector"]
    B --> C["SWAPGS, load the kernel tables"]
    C --> D["Move the seven words to the thread's kernel stack"]
    D --> E["Clear AC, save the registers, set IBRS"]
    E --> F["Call interrupt"]
    F --> G{"Work left for the thread?"}
    G -- "yes" --> H["IRETQ into kernel mode, call after_interrupt"]
    G -- "no" --> I["Clear IBRS, restore the registers"]
    H --> I
    I --> J["Five words to the entry stack, load the user tables, VERW, SWAPGS"]
    J --> K["IRETQ"]
```

`interrupt_common` tells where the processor came from with the privilege bits of the saved code segment. For user mode it swaps the GS base so that the kernel's per-processor data is the base, saves the register that it needs as scratch in that data, loads `kernel_cr3` when isolation is on, and moves the frame. It clears `RFLAGS.AC` when the processor has SMAP, because neither a gate nor the processor clears it and user code may have set it, and `IRETQ` restores the interrupted value. It pushes the registers, clears the direction flag, and, when the frame is for user mode and IBRS is set on entry, writes 1 to `IA32_SPEC_CTRL`. It then calls `interrupt` with the frame.

When `interrupt` returns that the thread has work to do, the code builds a return frame for kernel mode with `RFLAGS` of 2, so that interrupts stay disabled, and executes `IRETQ` to the point `interrupt_resume` on the same stack. There it calls `after_interrupt`, which may wait and switch threads, and falls into the common exit.

The exit writes 0 to `IA32_SPEC_CTRL` when IBRS is set on entry and the frame is for user mode, pops the registers, and drops the vector and the error code. For user mode it copies the five words of the return frame to the entry stack, loads `user_cr3` when isolation is on, executes `VERW` when buffer clearing is on, swaps the GS base back and executes `IRETQ`.

### An interrupt from kernel mode

The same path runs without the changes for user mode: no swap of the GS base, no change of tables, no move of the frame and no IBRS or `VERW` work. It clears `AC` when the processor has SMAP, saves the registers on the stack that was in use, and calls `interrupt`. The processor already runs with the kernel's GS base.

### The IST vectors

The four IST vectors can arrive anywhere, including in the first instructions of the system call entry, before the GS base is the kernel's. So `ist_common` does not trust the saved code segment or the GS base. The first word of each IST stack, above the frame that the processor pushes, holds the address of the processor's own data. The path pushes the registers, writes 1 to `IA32_SPEC_CTRL` when IBRS is set on entry, whatever the mode it came from, and, with isolation on, keeps the `CR3` that it found in `R12` and loads the processor's `kernel_cr3`. It clears `AC` when the processor has SMAP. It reads the GS base into `RBX`, loads the address from the first word of the stack as the GS base, calls `interrupt`, and writes the saved base back.

A debug exception from user mode is the one case that goes on as an entry from user mode: the path writes the kept user GS base to `IA32_KERNEL_GS_BASE` as `SWAPGS` would have left it, copies the 22 words to the thread's kernel stack, and continues in the common path, so that the thread can block, report to a debugger or switch like after any other entry from user mode.

On the way out `ist_common` writes the kept base back, clears IBRS when the frame is for user mode and IBRS is set on entry, loads the `CR3` kept in `R12`, executes `VERW` when it returns to user mode and buffer clearing is on, and executes `IRETQ`.

## Implementation

The entry code is assembly in the module `idt`, in the section `.text.entry`, and the data that it reads before it has the kernel's tables, the flags and the selector of `VERW`, is in the section `.data.entry`. The linker's symbols `__entry_text_start` and `__entry_text_end`, and `__entry_data_start` and `__entry_data_end`, delimit the two ranges that page-table isolation maps for user mode. The assembly reaches the per-processor fields at the fixed offsets that the [reference](reference.md#per-processor-data) lists, and the module of the per-processor data checks the offsets at compile time.

`interrupt` counts the depth of its handling in the processor's data, and the core's `handling_interrupt` reads the count. The scheduler asserts in debug builds that no thread switch and no preemption point happens while the count is not zero.

## Invariants

- The kernel's GS base is loaded whenever kernel code runs, except in the first instructions of an entry from user mode, before `SWAPGS`, and in the last ones of a return to it, after it.
- With isolation on, the only kernel memory that the tables for user mode map is the entry code, the entry data, the IDT page, and each processor's entry part of its data and IST stacks.
- The IST vectors never use the stack or the GS base of the code they interrupted, and, with isolation on, not its tables either. Without isolation they run on the tables that were loaded, which may be a user address space's.
- A return to user mode leaves from the entry stack, with the five words of the return frame.

## Security considerations

- On a processor that needs isolation, a thread in user mode runs on tables that map only the pages that the model lists, so a speculative load of other kernel memory has no translation.
- Every page that user mode's tables map has the user flag clear, so user code cannot read or write it either.
- Branch prediction and CPU buffers are restricted or cleared where the processor reports a need, by the table above.
- A user program cannot raise an interrupt gate other than the breakpoint, because the gates of all other vectors have privilege level 0.
