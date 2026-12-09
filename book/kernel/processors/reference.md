---
title: Interrupts, time and processors reference
description: The selectors, TSS layout, vectors, frame layout, per-processor data, control register values, local APIC registers and constants of the processor layer, and the call that reports the processor count.
---

## Overview

The constants and layouts of the processor layer of the x86-64 kernel, and the one system call that belongs to it, `system_get_cpu_count`. [Interrupts, time and processors](index.md) explains how they are used, [Entering the kernel](entry.md) how the entry code uses the frame and the per-processor fields, [Starting the processors](smp.md) how the other processors start and [Time and the timer](time.md) how the clock and the timer work. All values are those of the x86-64 kernel.

## Operations

### `system_get_cpu_count`

```text
system_get_cpu_count(out: *mut u32) -> Status
```

Syscall number 108.

| Field | Value |
|---|---|
| Parameters | `out` receives the number of processors that the kernel uses, as a 32-bit integer. |
| Rights | No handle argument. |
| Blocks | Only to make `out` writable, as [Syscall interface](../syscalls/index.md#the-checks-of-the-dispatch) says. |
| Effects | Nothing changes. The count is the number of the highest processor that the kernel has started plus one, and 1 when none was started. A processor counts from the moment it is ready, which is before the boot processor has released it. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `out` is not in the user address range. | Nothing changed. |
| `ACCESS_DENIED`, `NO_RESOURCES` or `NO_MEMORY` | `out` cannot be made writable. | Nothing changed. |

## Types

### Segments

The GDT of a processor has eight 8-byte words. The selectors are the byte offsets of the words. A selector for user mode has its privilege level, 3, added when it is loaded.

| Selector | Word | Descriptor |
|---|---|---|
| `0x00` | `0` | Null. |
| `0x08` | `0x00AF_9B00_0000_FFFF` | Kernel code: present, privilege level 0, execute and read, accessed, 64-bit. |
| `0x10` | `0x00CF_9300_0000_FFFF` | Kernel data: present, privilege level 0, read and write, accessed. |
| `0x18` | `0x00CF_7B00_0000_FFFF` | 32-bit user code: privilege level 3, execute and read, accessed, not present. |
| `0x20` | `0x00CF_F300_0000_FFFF` | User data: present, privilege level 3, read and write, accessed. |
| `0x28` | `0x00AF_FB00_0000_FFFF` | User code: present, privilege level 3, execute and read, accessed, 64-bit. |
| `0x30` | Two words | The TSS descriptor: type `0x89`, an available 64-bit TSS, at the address of the processor's TSS, with a limit of `0x2068`. |

The user code selector with its privilege level is `0x2B` and the user data selector is `0x23`.

### The task state segment

The processor's TSS is in its per-processor data, with every field little-endian.

| Offset | Size | Field |
|---|---|---|
| `0x00` | 4 | Reserved. |
| `0x04` | 8 | `RSP0`: the top of the entry stack. `RSP1` and `RSP2` follow, at `0x0C` and `0x14`, and are 0. |
| `0x1C` | 8 | Reserved. |
| `0x24` | 8 each | `IST1` to `IST7`. The kernel sets 1 to 4 and leaves 5 to 7 at 0. |
| `0x5C` | 10 | Reserved. |
| `0x66` | 2 | The offset of the I/O permission bitmap, 104. |
| `0x68` | `0x2001` | The I/O permission bitmap, one bit for each of the 65,536 ports, and one more byte with every bit set. A set bit denies the port. |

| IST entry | Vector | Stack |
|---|---|---|
| 1 | 8, double fault | 16 KiB |
| 2 | 2, NMI | 16 KiB |
| 3 | 18, machine check | 16 KiB |
| 4 | 1, debug exception | 16 KiB |

The TSS entry of an IST vector names the address 16 bytes below the top of its stack, and the word at that address holds the address of the processor's data.

### Vectors

| Vector | Use |
|---|---|
| 0 to 31 | Exceptions. |
| 32 to 47 | The legacy interrupt controllers, remapped here and masked. `PIC_BASE` is 32. |
| 48 to 239 | Device interrupts: `DEVICE_VECTORS` is 48 up to 240. |
| 240 | The local APIC timer, `TIMER_VECTOR`. |
| 241 | The request to look at the run queue again, `RESCHEDULE_VECTOR`. |
| 242 | The TLB shootdown, `SHOOTDOWN_VECTOR`. |
| 243 | The fault events of the IOMMUs, `IOMMU_FAULT_VECTOR`. |
| 244 to 254 | Not used. |
| 255 | The local APIC's spurious interrupt, `SPURIOUS_VECTOR`. |

The exception vectors that the kernel names are 1 `DEBUG`, 2 `NMI`, 3 `BREAKPOINT`, 8 `DOUBLE_FAULT`, 13 `GENERAL_PROTECTION`, 14 `PAGE_FAULT` and 18 `MACHINE_CHECK`. The kernel always stops for 2, 8 and 18. The gate of vector 3 has privilege level 3, and every other gate has privilege level 0. Each gate is a present 64-bit interrupt gate in the kernel code segment, with the attribute byte `0x8E`, and `0xEE` for the gate of vector 3, whose privilege level is 3.

### Frame

The registers that the entry code saves, 22 words of 8 bytes, lowest address first:

| Offset | Field |
|---|---|
| `0x00` to `0x70` | `R15`, `R14`, `R13`, `R12`, `R11`, `R10`, `R9`, `R8`, `RBP`, `RDI`, `RSI`, `RDX`, `RCX`, `RBX`, `RAX`, in this order. |
| `0x78` | The vector. |
| `0x80` | The error code that the processor pushed, or 0 for a vector without one. |
| `0x88` | `RIP`. |
| `0x90` | `CS`. |
| `0x98` | `RFLAGS`. |
| `0xA0` | `RSP`. |
| `0xA8` | `SS`. |

The processor pushes an error code for the vectors 8, 10, 11, 12, 13, 14, 17, 21, 29 and 30. The architecture code of an exception report is the vector in its low 8 bits and, for those vectors, the low 32 bits of the error code in the bits 32 to 63. The kinds of exception that the vectors give are in [Exceptions and signals](../processes/reference.md#exceptions-and-signals).

### Per-processor data

The entry code reaches these fields from the GS base. The part of the structure that comes first, up to a break to the next page, is a whole number of pages, and it is the part that page-table isolation maps for user mode.

| Offset | Size | Field |
|---|---|---|
| `0x00` | 8 | The address of the structure. |
| `0x08` | 4 | The processor's number. |
| `0x10` | 8 | `kernel_stack`: the top of the running user thread's kernel stack. |
| `0x18` | 8 | `user_rsp`: where the system call entry keeps the user stack pointer. |
| `0x20` | 8 | The coverage buffer of the running thread, used only in the fuzz build. |
| `0x28` | 8 | The capacity of that buffer. |
| `0x30` | 8 | The depth of hardware interrupt handling, counted only in the fuzz build. |
| `0x38` | 8 | `entry_stack_top`: the top of the entry stack. |
| `0x40` | 8 | A word that the entry and exit code uses as scratch. |
| `0x48` | 8 | `kernel_cr3`: the tables that an entry from user mode loads. |
| `0x50` | 8 | `user_cr3`: the tables for user mode that a return loads. |

After these fields the first part has the TSS, the GDT of eight words and the entry stack of 4096 bytes, and then comes the break. The fields after it, which the entry code does not use, are the processor's PCID table, the address of the top of the stack of the thread that ran last, whether the debug registers hold a user thread's breakpoints, the I/O port ranges that the bitmap allows now, the depth of interrupt and exception handling, the address of a page fault that was left to its thread, the core's data for the processor, its APIC ID and whether a shootdown waits for it.

### Control registers

| Register | Set | Cleared |
|---|---|---|
| `CR0` | `PE`, `MP`, `NE`, `WP`, `PG` | `EM`, `TS`, `CD`, `NW` |
| `CR4` | `PAE`, `PGE`, `OSFXSR`, `OSXMMEXCPT`, `OSXSAVE`, and when CPUID reports them: `SMEP`, `SMAP`, `UMIP`, `PCIDE`, `FSGSBASE`, `MCE` | `TSD`, `VME`, `PVI`, `PKE`; also `PGE` and `PCIDE` with page-table isolation |
| `EFER` | `SCE`, `LME`, `NXE` | |
| `XCR0` | x87, SSE, AVX, and with AVX-512F: the opmask, `ZMM_Hi256` and `Hi16_ZMM` state | |

The CPUID bits that report the optional features are leaf 7 subleaf 0 `EBX` bit 7 for `SMEP`, bit 20 for `SMAP`, bit 0 for `FSGSBASE`, bit 16 for AVX-512F and bit 10 for `INVPCID`; leaf 7 `ECX` bit 2 for `UMIP`; leaf 1 `ECX` bit 17 for `PCIDE`; and leaf 1 `EDX` bit 7 for `MCE`. The kernel panics with `5-level paging is enabled` when `CR4.LA57` is set.

### Model-specific registers

| Register | Number | Use |
|---|---|---|
| `IA32_APIC_BASE` | `0x1B` | Bit 11 enables the local APIC, bit 10 selects x2APIC mode, and the bits 12 to 51 are the base of the xAPIC registers. |
| `IA32_TSC_ADJUST` | `0x3B` | Added to the processor's counter. |
| `IA32_SPEC_CTRL` | `0x48` | Bit 0 is `IBRS`. |
| `IA32_PRED_CMD` | `0x49` | Bit 0, `IBPB`, drops the branch predictions. |
| `IA32_ARCH_CAPABILITIES` | `0x10A` | Bit 0 is `RDCL_NO`, bit 1 `IBRS_ALL` and bit 5 `MDS_NO`. |
| `IA32_TSC_DEADLINE` | `0x6E0` | The time at which the timer interrupts, in TSC-deadline mode. |
| `IA32_EFER` | `0xC000_0080` | Bit 21 is `AIBRSE`, automatic IBRS. |
| `IA32_GS_BASE` | `0xC000_0101` | The GS base of the code that runs. |
| `IA32_KERNEL_GS_BASE` | `0xC000_0102` | The value that `SWAPGS` exchanges with `IA32_GS_BASE`. The kernel sets it to 0 as each processor starts. |

### The local APIC

The registers are listed by their xAPIC offset. In x2APIC mode the register at offset `o` is the MSR `0x800 + (o >> 4)`, and the interrupt command register is the one MSR `0x830`, with the destination in its bits 32 to 63.

| Offset | Register |
|---|---|
| `0x20` | ID |
| `0x30` | Version. Bits 16 to 23 hold the highest local vector table entry. |
| `0xB0` | End of interrupt |
| `0xF0` | Spurious interrupt vector. Bit 8 enables the local APIC. |
| `0x2F0` | LVT corrected machine check, which exists when the highest entry is at least 6 |
| `0x300`, `0x310` | Interrupt command, low and high. In xAPIC mode the destination is the high word's bits 24 to 31, and bit 12 of the low word is set while a command is being sent. |
| `0x320` | LVT timer |
| `0x330` | LVT thermal, which exists when the highest entry is at least 5 |
| `0x340` | LVT performance counters, which exists when the highest entry is at least 4 |
| `0x350`, `0x360`, `0x370` | LVT `LINT0`, `LINT1` and error |
| `0x380`, `0x390`, `0x3E0` | Timer initial count, current count and divide configuration |

The bits of an LVT entry that the kernel sets are bit 16, masked, bit 13, active low, which only an NMI input gets, from the polarity that the MADT gives, bits 8 to 10 with the value 4 for an NMI, and for the timer bits 17 and 18, where 0 is one-shot mode and 2 is TSC-deadline mode. The bits 13 and 15, active low and level triggered, are also the bits of an I/O APIC redirection entry, and the kernel sets 15 only there. The MADT's trigger flag of an NMI input is ignored. The interrupt commands all set bit 14: fixed delivery is `1 << 14` with the vector in the low byte; NMI is `0b100 << 8 | 1 << 14`; INIT is `0b101 << 8 | 1 << 14`; and startup is `0b110 << 8 | 1 << 14` with the number of the page of the code to run in the vector field. The divide configuration of the timer is `0b1011`, divide by 1.

### The I/O APIC

An I/O APIC has two registers, the select register at offset 0 and the window at offset `0x10`, in a window of `0x20` bytes that the kernel maps uncached. Register 1 holds the number of the highest redirection entry in the bits 16 to 23, and the entry `n` is the two registers `0x10 + 2n` and `0x11 + 2n`. The low half of an entry holds the vector, bit 13 for active low, bit 15 for level triggered and bit 16 for masked. Without remapping the high half holds the destination APIC ID in its top byte, in physical mode. With VT-d remapping the high half holds the index of the remapping entry in the bits 17 to 31, and bit 16 set for the remappable format, and bit 15 of the index is in bit 11 of the low half.

### CPUID bits

| Leaf | Register and bit | Use |
|---|---|---|
| 1 | `ECX` bit 21 | x2APIC. |
| 1 | `ECX` bit 24 | TSC-deadline mode of the timer. |
| 7, subleaf 0 | `EBX` bit 1 | `IA32_TSC_ADJUST`. |
| 7, subleaf 0 | `EDX` bit 10 | `MD_CLEAR`, which makes `VERW` clear buffers. |
| 7, subleaf 0 | `EDX` bit 26 | `IBRS` and `IBPB`. |
| 7, subleaf 0 | `EDX` bit 29 | `IA32_ARCH_CAPABILITIES`. |
| `0x80000008` | `EBX` bit 12, bit 14 | AMD's `IBPB`, and AMD's `IBRS`. |
| `0x80000021` | `EAX` bit 8 | Automatic IBRS. |
| `0x80000007` | `EDX` bit 8 | An invariant TSC. |

The selector that `VERW` names is `0x10`, the kernel data segment. On an AMD processor of family 10h or later that does not report `LFENCE` as always serializing, the kernel sets bit 1 of the MSR `0xC001_1029` as each processor starts, which makes `LFENCE` serializing.

### Starting processors

| Name | Value | Meaning |
|---|---|---|
| `MAX_CPUS` | 256 | The most processors. |
| Stack | 64 KiB | The stack of each processor beyond the first, in its start-up. |
| Wait after INIT | 10 ms | The time between the INIT and the first startup interrupt. |
| Second startup | 200 µs | The time after the first startup interrupt after which the kernel sends another when the processor has not started. |
| Start timeout | 100 ms | The time from the first startup interrupt after which a processor that has not started is given up. |
| `SYNC_ROUNDS` | 1000 | The rounds of reads in one comparison of time stamp counters. |
| Comparison timeout | 100 ms | The time after which a comparison is given up. |
| `TSC_CORRECTIONS` | 3 | The most corrections of one processor's counter. |

The stages of a starting processor, `WAITING` 0, `STARTED` 1, `READY` 2, `FAILED` 3 and `SYNCING` 4, are values of one variable. The release of the processors is a separate flag.

The trampoline page holds, at these offsets, the data that its code reads: `0xF80` its GDT of three descriptors, the null one, a 64-bit code segment `0x00AF_9A00_0000_FFFF` at `0x08` and a data segment `0x00CF_9200_0000_FFFF` at `0x10`; `0xF98` the GDT pointer; `0xFA0` the far pointer to its 64-bit code; `0xFA8` the startup page table; `0xFB0` the processor's stack; `0xFB8` the entry point; and `0xFC0` the argument, the address of the processor's data.

### The clock

| Name | Value | Meaning |
|---|---|---|
| `PM_TIMER_HZ` | 3,579,545 | The frequency of the ACPI power management timer. |
| `PIT_HZ` | 1,193,182 | The frequency of the PIT, used to measure frequencies. |
| Measuring window | 10 ms | The time over which a counter is measured against a reference. |
| `HPET_RETRIES` | 3 | The reads of the HPET counter after one that returned all ones. |

The HPET registers are at these offsets from its base: `0x00` the capabilities, whose bits 32 to 63 are the counter's period in femtoseconds and whose bit 13 is set for a 64-bit counter; `0x10` the configuration, whose bit 0 enables the counter; and `0xF0` the counter. The kernel maps `0x400` bytes.
