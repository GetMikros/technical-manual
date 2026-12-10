---
title: Kernel start-up
description: The kernel starts on the boot processor and ends in the scheduler loop with init running. This page explains each step from the entry point, what it checks and builds, and what makes it stop.
---

## Overview

The kernel starts at its entry point `_start`, which the [bootloader](../../boot/loader/index.md) jumps to with a `BootInfo`. On the boot processor it checks the processor, decodes `BootInfo`, builds its frame allocator and its own page tables, sets up the platform, loads the boot module `init` into a new process, starts that process, and runs the scheduler. The other processors are started at the end of the platform set-up and then run the scheduler loop.

The start-up depends on the [boot handoff](../../boot/handoff/index.md), which gives the memory map, the boot modules and the firmware tables, and on the firmware's ACPI tables, which give the interrupt controllers and the other processors. It ends when the boot processor is in the scheduler loop. The [reference](reference.md) lists the startup message, the boot image layout, the checks and the constants.

Most failures of the start-up are panics. The exceptions are listed under Failure modes.

## Model

### Two layers

The kernel is two crates. The core is independent of the processor, and the x86_64 layer is the entry point and everything that needs the processor. The core calls the layer through one interface. The start-up uses these parts of it: `early_setup`, `platform_setup` and `boot_memory_reclaim`, which are the three steps that the layer does for the core, and the calls that give time, memory addresses, the random seed and the user thread start. The entry point, the processor set-up, the construction of the page tables and the platform set-up are in the layer, and the order of the steps, the frame allocator's data structure, the initial process, the random number generator and the scheduler are in the core.

### What the kernel keeps from BootInfo

The kernel reads `BootInfo` through the direct map of the bootloader, and it copies what it needs before it frees the memory of the bootloader. It keeps the `BootInfo` structure, and the command line, up to 4096 bytes, in a copy of its own. The memory map, the module array and the boot modules' paths are read in place until the initial process has its startup message, and the kernel frees the memory of the bootloader afterwards.

### The kernel's address space

The kernel runs on page tables of its own from the moment that it has built them. They map these things, and during start-up the kernel adds the framebuffer, written with write-combining, the HPET registers, uncached, and four stacks of 16 KiB for its interrupt stack table, all in the dynamic region:

| Mapping | Where | Access |
|---|---|---|
| The ranges of the memory map of the kinds listed below | The direct map, at `direct_map_base` plus the physical address | Readable and writable, not executable, global, cached |
| The kernel image | Its virtual addresses, which are those of the bootloader's tables | Text readable and executable, read-only data readable, data readable and writable |
| The kernel's stack of 64 KiB | In the dynamic region, with an unmapped page below it | Readable and writable |
| The firmware's runtime ranges | The runtime window, only when `RUNTIME_SERVICES_MAPPED` is set | By kind: code readable and executable, mixed code readable, writable and executable, data readable and writable, memory-mapped I/O uncached |

The direct map covers the kinds `Usable`, `BootloaderReclaimable`, `KernelStack`, `BootImage`, `PageTables`, `AcpiReclaimable`, `AcpiNvs`, `FirmwareRuntime`, `FirmwareRuntimeCode`, `FirmwareRuntimeMixed` and `ApTrampoline`. It does not cover `KernelImage`, `Framebuffer`, `Mmio`, `Reserved`, `Bad` or `FirmwareRuntimeMmio`. A runtime range that would end past the end of the runtime window is not mapped there.

### The frame allocator

The frame allocator is a bitmap with one bit for each page frame of the ranges that it can hand out: `Usable`, `BootloaderReclaimable`, `PageTables`, `KernelStack` and `BootImage`. The bitmap lives in the first `Usable` range that is large enough, and its own frames are reserved. At first, only the `Usable` ranges are free. The kernel adds `BootloaderReclaimable`, `PageTables` and `KernelStack` ranges when it reclaims the memory of the bootloader, and the frames of `BootImage` return to the allocator when the boot image object is destroyed.

### The initial process

The initial process is the process `init`, made from the boot module of that path. It belongs to the root budget and has one thread, and it is the only process that the kernel creates itself. The kernel starts it with one handle in its handle table, the bootstrap channel, and writes a startup message on that channel with the other handles that it needs. The termination of `init` is fatal: the kernel panics with `init terminated with exit code` and the code.

## Behavior

### The sequence

The boot processor runs these steps in order. A step that fails with a panic stops the start-up, and the diagram marks only the steps whose failure is not a panic.

```mermaid
flowchart TD
    A["_start: serial port, first log lines"] --> B["Check the 25 required processor features"]
    B -- "missing" --> P["Panic"]
    B --> C["cpu::init, percpu::init, context::init"]
    C -- "5-level paging on" --> P
    C --> D["Decode BootInfo"]
    D -- "magic, major version, size" --> P
    D --> E["Frame allocator from the Usable ranges"]
    E -- "entry size below 24, no range for the bitmap" --> P
    E --> F["Build the kernel page tables, switch tables and stack"]
    F -- "out of memory" --> P
    F --> G["early_setup: GDT, IDT, framebuffer check, console, reserved ranges, syscall entry"]
    G -- "framebuffer fails the checks" --> G2["Go on without a framebuffer"]
    G --> H["platform_setup: APIC, clock, timer, IOMMU, UEFI services, other processors"]
    G2 --> H
    H -- "no MADT, no clock source, strict IOMMU failure" --> P
    H --> I["Seed the random number generator"]
    I --> J["Start the maintenance deadlines"]
    J --> K["Load init and start it"]
    K -- "no init, a module check fails, init cannot be loaded" --> P
    K --> L["Start the log writer"]
    L -- "fails" --> L2["Warn and go on"]
    L --> M["Reclaim the memory of the bootloader"]
    L2 --> M
    M --> N["Run the scheduler loop"]
```

1. `_start` looks for the debug serial port, a 16550 UART at I/O port `0x3F8`, by writing and reading its scratch register, and sets it to 115200 baud, 8 data bits, no parity and 1 stop bit. A machine without a UART has no serial output, and the writes do nothing. It then logs the kernel version and the build kind, one of `fuzz`, `diag`, `debug` and `production`.
2. It reads `CPUID` and panics with `missing CPU features: ` and the list of missing ones, when the processor lacks one of the features in the [reference](reference.md#the-processor-features).
3. `cpu::init` sets `CR0`, `EFER`, `CR4` and `XCR0`, and panics with `5-level paging is enabled` when `CR4.LA57` is set. With kernel page-table isolation it leaves global pages and PCIDs off. The kernel then sets up the data of the boot processor and the layout of its extended state.
4. It decodes `BootInfo` as [Boot handoff](../../boot/handoff/index.md#decoding-in-the-kernel) describes, logs the protocol version and the number of memory map entries, reads the memory map, and builds the frame allocator. It panics with `the memory map size is invalid` when the entry size of the map is below 24 or the map does not fit in the address space.
5. `space::enter` keeps the base of the direct map and copies the command line, sets the page attribute table of the processor, builds the page tables of the kernel, and loads the new tables and the new stack. It continues in the core, with a zero return address on the new stack.
6. `early_setup` sets up the global descriptor table with four stacks of 16 KiB for its interrupt stack table, and the interrupt descriptor table, and then checks the framebuffer. When the framebuffer fails the kernel's checks, it logs a warning and clears the flag. It sets up the console on a framebuffer that passed. It reserves, so that no resource grants them, the I/O ports of the legacy interrupt controllers, the timer and the PCI configuration mechanism, the serial port when it is present, and every range of the memory map whose kind may not be device memory. It sets up the system call entry last.
7. The core installs the signal hook of the wait mechanism and the preemption hook of the locks, and then `platform_setup` runs: the interrupt controllers, the clock, the timer, the IOMMU, the firmware's variable services and the other processors, in this order.
8. It seeds the random number generator. It uses the firmware's seed, when `BootInfo` has one, together with the processor's random number generator, and when it has neither, it seeds from cycle counts across 2048 short busy loops and logs a warning.
9. It starts the maintenance deadlines of the clock and of the random number generator on the boot processor.
10. It loads `init` and starts it, as the next section describes.
11. It starts the kernel thread that draws log records on the console. Until the kernel has stored that thread, whoever appends a record also draws it on the console, and afterwards whoever appends wakes the thread instead. Whoever appends always writes the record to the serial port. When the thread cannot start, the kernel logs a warning.
12. It frees the memory of the bootloader, as the frame allocator section says, logs `kernel page tables active` and the amount of free memory in MiB, and runs the scheduler loop on the boot processor, which does not return.

### Platform setup

- The interrupt controllers, as [Interrupts, time and processors](../processors/index.md#interrupt-controllers) describes: the kernel reads the ACPI MADT and panics with `the ACPI MADT is missing` when there is none. It masks the legacy interrupt controllers and every I/O APIC entry, and sets up the local APIC of the boot processor.
- The clock, as [Time and the timer](../processors/time.md) describes: the kernel uses the invariant TSC, the HPET or the ACPI PM timer, and panics with `no clock source: no invariant TSC, HPET or ACPI PM timer` when there is none.
- The IOMMU: it enables DMA isolation with the table `DMAR` of Intel or `IVRS` of AMD, with the table `MCFG` for the configuration space. Without either table it logs that DMA is not isolated. When both tables exist it uses `DMAR` on an Intel processor and `IVRS` on an AMD processor. When enabling fails and the command line has the word `dma=strict`, it panics with `enabling the IOMMU failed` and the reason. Otherwise it logs an error and leaves DMA unrestricted. An error in the ACPI tables is a panic.
- The firmware's variable services: when `RUNTIME_SERVICES_MAPPED` is set, it finds `GetVariable` and `SetVariable` in the runtime window.
- The other processors, as [Starting the processors](../processors/smp.md) describes: the kernel starts those that the MADT lists through the trampoline page at `arch_data0`, a page between `0x1000` and `0xA0000`, and leaves unused those that fail. A processor whose features or whose x2APIC mode differ from those of the boot processor halts and stays unused. Without a trampoline page the kernel logs `no trampoline page: no other processor can be started` as a warning and runs on the boot processor alone. A started processor synchronizes its time stamp counter and then waits until the boot processor releases it, which is when the clock is final, and runs the scheduler loop from then on.

### Loading and starting init

1. The kernel panics with `boot protocol M.m passes no boot modules` when `BootInfo` is older than 1.4 or smaller than `0x108` bytes.
2. It checks the module array and the modules, builds the boot image object from them and finds the module with the path `init`. The checks and the layout are in the [reference](reference.md#the-boot-image-object).
3. It parses the module as an ELF image for the processor and for the user address range, and panics with `init: ` and the reason when it is not one.
4. It creates the process `init` in the root budget, and makes it the initial process. It maps each loadable segment in a new memory object with the permissions of the segment, and writes the file contents into it.
5. It maps a stack of 256 KiB with a guard page below it, and creates the first thread.
6. It builds the startup message and the handles that the [reference](reference.md#the-startup-message) lists, and panics with `the startup message of N bytes does not fit a message` when the message or its handles exceed the limits of a channel message. It creates the bootstrap channel, writes the message on one end, drops that end, so that `init` sees the peer closed after it has read the message, and starts the process with the other end in its handle table. The process starts at the entry point of the image, with the value of the bootstrap handle in `RDI` and 0 in `RSI`.

Nothing that the kernel makes for `init` before it starts is charged to a budget. From the start, the system calls and the faults of `init` are charged to the root budget.

## Implementation

The core has the start-up in the modules `boot`, `init`, `startup` and `modules`, and the interface to the layer in `arch`. The layer has the entry point and the processor set-up in `entry`, `cpu`, `features`, `percpu` and `context`, the frame allocator's start in `memory`, and the page tables and the switch in `space`. The switch to the new tables is the small assembly routine `kernel_switch`, which loads `CR3` and `RSP`, clears `RBP`, pushes a zero return address and jumps.

The frame allocator is protected by a spin lock. The copies of `BootInfo` and of the command line are static values under spin locks, made before the memory of the bootloader is freed.

## Invariants

- The start-up runs once, on the boot processor, with interrupts disabled, on the kernel's own tables and stack from the switch on.
- The kernel frees the memory of the bootloader only after the initial process has its startup message, because the message is built from the memory map and the command line there.
- The bootloader's page tables are not in use after the switch, because `CR3` holds the root of the kernel's tables, and their frames return to the allocator when the kernel frees the memory of the bootloader.
- No kernel mapping is writable and executable, except the firmware's `FirmwareRuntimeMixed` ranges in the runtime window.
- `init` is the only process that the kernel creates, and its termination stops the kernel.

Deliberately absent: a fallback for a missing processor feature, a kernel that starts without `init`, and a start of the other processors without the trampoline page.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The processor lacks a feature | One of the 25 required features is not reported | The kernel panics, with the names of the missing features. | Run on a processor that has them. |
| 5-level paging is on | `CR4.LA57` was set when the kernel started | The kernel panics. | Start with 4-level paging. |
| `BootInfo` is refused | Wrong magic, another major version or a size below `0xE8` | The kernel panics with the reason. | Start the kernel with its bootloader. |
| The memory map is refused | The entry size is below 24, or the map does not fit in the address space | The kernel panics with `the memory map size is invalid`. | As above. |
| No memory for the frame allocator | No `Usable` range holds the bitmap | The kernel panics. | None. |
| The page tables cannot be built | The kernel runs out of memory while it builds them | The kernel panics with `building the kernel page tables`. | None. |
| The ACPI tables lack the MADT or cannot be read | The firmware gives none, or a table is malformed | The kernel panics, with `the ACPI MADT is missing` when there is none. | None. |
| No clock source | No invariant TSC, HPET or PM timer | The kernel panics. | None. |
| The IOMMU cannot be enabled | The hardware or the tables refuse | With `dma=strict` the kernel panics. Without it, DMA is not isolated and the flag `DMA_ISOLATED` of the startup message is clear. | Use the word `dma=strict` to refuse such a boot. |
| No trampoline page | The bootloader found no page below `0xA0000`, and the MADT lists other processors | Only the boot processor runs, and the kernel logs a warning. | None. |
| A processor does not start | The start of an application processor fails | The processor stays unused. | None. |
| No `init` or a bad boot module | A check of the module array fails, or no module has the path `init`, or its ELF image is refused | The kernel panics with the reason. | Fix the boot list. |
| The framebuffer fails the checks | Its geometry or range is wrong | The flag is cleared, so the console draws nothing and `init` gets no framebuffer. | None is needed. |
| The log writer does not start | The kernel cannot make its thread | The kernel logs a warning, and whoever appends a record draws it. | None is needed. |
| `init` terminates | The process exits or is killed | The kernel panics with `init terminated with exit code`. | None. |

## Security considerations

- The kernel trusts what the bootloader gives it: the memory map, the module array and the firmware tables. It checks the module array against the memory map before it reads it, and it checks the framebuffer.
- `init` starts with the root resource, the root budget and the kernel log with `MANAGE`.
- The kernel's mappings are not writable and executable together, except the firmware's `FirmwareRuntimeMixed` ranges in the runtime window. The direct map is writable, so every frame of ordinary memory is writable through it, as the model says.
- The random number generator is seeded from the firmware's seed and the processor's random number generator. When the kernel has neither, it seeds from timer measurements and logs a warning. Without a hardware random source, the generator is not reseeded afterwards, because its reseed deadline never comes.
