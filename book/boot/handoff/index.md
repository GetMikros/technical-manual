---
title: Boot handoff
description: What the bootloader gives the kernel at its entry point, the BootInfo structure and the memory map, and the state of the processor and of memory when the kernel starts.
---

## Overview

The bootloader enters the kernel with one argument, the virtual address of `BootInfo`, and ends its work there. `BootInfo` describes the memory map, the kernel image, the command line, the boot modules, the ACPI root table, the UEFI system table, the framebuffer, a random seed and the boot time. The crate `boot_protocol` defines it, and the bootloader and the kernel both build on that crate.

The handoff depends on the [Bootloader](../loader/index.md), which writes it, and on the kernel entry point, which reads it. The [reference](reference.md) lists every offset, constant and memory kind. This page stops where the kernel has decoded `BootInfo` and starts to use the memory map.

## Model

### BootInfo and what it points to

`BootInfo` is a fixed structure. It holds the physical addresses of four things that live in other memory: the memory map, the command line, the boot module array and the paths of the modules. These and `BootInfo` itself are in memory of the kind `BootloaderReclaimable`, which the direct map covers, so the kernel reads them at `direct_map_base` plus their physical address.

The structure has a version, a major and a minor number. A kernel carries an ELF note that names the version it is built for. The bootloader refuses a kernel whose note names another major version, and the kernel refuses a `BootInfo` of another major version. Each minor version adds fields at the end of the structure or values to a field, and the kernel reads a field only when the version and the `size` field say that the structure has it. The versions are listed in [Sizes by version](reference.md#sizes-by-version).

### Absent values

A field for something that the bootloader did not find is zero, and a flag says whether the value is there. The three flags `FRAMEBUFFER_PRESENT`, `RNG_SEED_VALID` and `BOOT_TIME_VALID` each belong to one value: `framebuffer`, `rng_seed` and `boot_time` with `boot_time_ns`. `cmdline_phys` is zero for an empty command line. `uefi_system_table_phys` is zero when the bootloader has no system table. `arch_data0` is zero when the bootloader found no page for the application processor trampoline. `framebuffer_pci_valid` is 1 only when the bootloader reports a framebuffer and found one PCI function that provides it, and the three fields of the function are zero otherwise.

The ACPI root table is always there: the bootloader refuses to boot without an ACPI 2.0 root table whose signature is `RSD PTR `, whose revision is at least 2 and whose two checksums are valid.

### The memory map

The memory map is an array of `memory_map_count` entries of `memory_map_entry_size` bytes. Each entry gives a range of whole pages and its [kind](reference.md#memory-kinds). The ranges are sorted by address and do not overlap, and a range is never next to a range of the same kind. Memory that is in no range does not exist for the kernel.

The bootloader builds the map from the firmware's final memory map, after boot services have ended. It converts each firmware range to a kind, and then gives these ranges kinds of their own, in this order, replacing the parts of other ranges that they cover:

1. The pages of runtime services code, with the kinds that the firmware's Memory Attributes Table gives them, when the table is usable.
2. The kernel image, as `KernelImage`.
3. The contents of the boot modules, as `BootImage`, when there are any.
4. The boot stack, as `KernelStack`.
5. The page for the application processor trampoline, as `ApTrampoline`, when there is one.
6. The pages that the bootloader reserved for page tables, as `PageTables`. The pages that it did not use for a table go back to `BootloaderReclaimable` in a last overlay, after the others and after the page tables are built.
7. The framebuffer, as `Framebuffer`, when there is one.

### Address spaces

The kernel image runs at `kernel_virt_base`, in the kernel image range at the top of the address space, and the physical memory that the direct map covers is at `direct_map_base` plus the physical address. Both bases are randomized when the kernel is position independent, the command line does not say `kaslr=off` and the bootloader got random words, as described in [Bootloader](../loader/index.md#placing-the-kernel-and-the-direct-map). When the bootloader has moved the firmware's runtime services, which the flag `RUNTIME_SERVICES_MAPPED` says, they are at the runtime window, at its fixed address. The page tables of the handoff do not map the window.

### Boot modules

The bootloader loads the files of a boot list into memory as boot modules. They replace the boot image of earlier versions of the protocol, and `boot_image_phys` and `boot_image_size` are zero. Each module has its own pages, and the modules are in the order of the boot list. [Bootloader](../loader/index.md#the-boot-list) describes the list.

## Behavior

### The state at the entry point

The bootloader jumps to the entry point of the kernel image, and does not call it. It sets this state before the jump:

| State | Value |
|---|---|
| Interrupts | Disabled. The bootloader never enables them. |
| Direction flag | Clear. |
| `IA32_EFER.NXE` | Set. |
| `CR0.WP` | Set. |
| `CR3` | The top-level table of the page tables that the bootloader built, four levels. |
| `RSP` | The virtual address of the top of the boot stack, less 8, which is 8 modulo 16. The 8 bytes at `RSP` are zero. |
| `RBP` | Zero. |
| `RDI` | The virtual address of `BootInfo`: `direct_map_base` plus the physical address of the structure. |
| `GDTR`, `IDTR`, the segment registers | Unchanged from the firmware's values. |

The page tables map only these things:

| Mapping | Where | Access |
|---|---|---|
| Each loadable segment of the kernel image | Its virtual address | Readable, writable when its segment is writable, executable when its segment is executable. |
| The boot stack, 64 KiB | The 64 KiB below `kernel_virt_base` | Readable and writable. |
| The direct map of every range whose kind is in the direct map | `direct_map_base` plus the physical address | Readable and writable. |
| The pages of the bootloader code that switch tables | Their physical address | Readable and executable. |

The bootloader maps each kernel segment and each run of adjacent direct-mapped ranges with the largest page that the alignment of its addresses and its size allow: 1 GiB pages only when the processor reports them, then 2 MiB pages, then 4 KiB pages. A run joins adjacent ranges of different kinds, so one large page can cover several ranges. No mapping is writable and executable. The direct map is writable, so the kernel image and the page tables are writable through it. The framebuffer and memory-mapped I/O are not mapped, because their kinds are not in the direct map.

The bootloader runs on one processor and never starts another. It does not call the firmware's multiprocessor services.

### Decoding in the kernel

The kernel reads the first 16 bytes of `BootInfo`, which give the magic, the version and the size, and then decodes the whole structure.

```mermaid
flowchart TD
    A["Kernel entry point, RDI holds the BootInfo address"] --> B["Read the 16-byte header"]
    B -- "magic is not MIKROSBI" --> P1["The kernel panics"]
    B -- "major version is not 1" --> P2["The kernel panics"]
    B -- "size is below 0xE8" --> P3["The kernel panics"]
    B --> C["Decode the fields by version and size"]
    C --> D["Check the memory map entry size"]
    D -- "below 24 bytes, or the map does not fit" --> P4["The kernel panics"]
    D --> G["Use the memory map"]
    G --> E["Later, on the kernel's own tables: check the framebuffer"]
    E -- "the checks fail" --> F["Clear FRAMEBUFFER_PRESENT, log a warning, go on"]
```

A field that a version adds is read only when the version of the structure has it and its `size` covers it. Otherwise the kernel takes the field as absent: `boot_time_ns` is computed from `boot_time` when `BOOT_TIME_VALID` is set and the structure is of version 1.0 or has fewer than `0xF0` bytes, and a time whose nanoseconds do not fit a signed 64-bit integer clears `BOOT_TIME_VALID` and zeroes `boot_time`, `RUNTIME_SERVICES_MAPPED` counts only from version 1.2, the framebuffer's PCI function only from version 1.3, and the boot modules only from version 1.4. Bytes after the fields of version 1.4 are ignored.

After it has used the memory map, the kernel uses a framebuffer only when its width and height are not zero, its stride is at least its width, its size covers its stride times its height times 4 bytes, its range does not run past the end of the physical address space, and `Framebuffer` ranges of the memory map cover all of it.

## Implementation

`BootInfo`, the memory map entry, the module entry and the framebuffer description are `repr(C)` structures in the crate `boot_protocol`. The crate has no dependencies and no allocation, and its tests check the offset of every field of `BootInfo` and some offsets of the other structures. The kernel decodes the structure field by field from bytes in `kernel_core::bootinfo`, and so reads each field at its offset rather than through the structure.

The bootloader allocates two pages for `BootInfo` and puts the command line at offset `0x200` of the first of them. The structure is the last thing the bootloader writes before the jump, after the memory map and the page tables, because its fields come from them.

## Invariants

- Every structure is little-endian, and every field that an earlier version has stays at its offset in later versions.
- A flag is set exactly when its value is present, and a value that is absent is zero.
- The memory map is sorted by `phys_start`, its ranges do not overlap and its adjacent ranges have different kinds.
- Every range of a kind that the direct map covers ends at or below `DIRECT_MAP_LIMIT`.
- The kinds `KernelImage`, `KernelStack`, `BootImage`, `PageTables`, `ApTrampoline` and `Framebuffer` are given only to the memory in the list under [The memory map](#the-memory-map), and no firmware range has them.
- No page of the handoff's page tables is writable and executable.

Deliberately absent: a boot image (the fields are zero), a copy of the ACPI tables, and any information about processors other than the trampoline page.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| Wrong magic | The address does not hold a `BootInfo`. | The kernel panics at its entry point. | Start the kernel with its own bootloader. |
| Unsupported version | The major version of `BootInfo` is not 1. | The kernel panics at its entry point. | Start the kernel with a bootloader of its major version. |
| Structure too small | `size` is below `0xE8`. | The kernel panics at its entry point. | Start the kernel with a bootloader that writes a whole structure. |
| Entry size too small | `memory_map_entry_size` is below 24. | The kernel panics when it reads the memory map. | As above. |
| Kernel of another major version | The kernel's note names a major version other than 1. | The bootloader refuses the kernel and reports a failure before boot services end. | Install a kernel of major version 1. |
| Framebuffer fails the checks | Its geometry or range is wrong. | The kernel clears `FRAMEBUFFER_PRESENT` in its copy, logs a warning and boots without a framebuffer. | None is needed. |
| The memory map or the page tables cannot be built | A firmware range overlaps another in the final map, the buffer for the map is full, a range of a kind that the direct map covers ends above `DIRECT_MAP_LIMIT`, or the pool of frames for page tables runs out | The bootloader stops the processor with interrupts disabled and shows nothing, because boot services have ended. | Restart the machine. |
| 5-level paging is enabled | `CR4.LA57` is set when the bootloader starts to prepare | The bootloader reports the failure before boot services end and does not enter the kernel. | Start the bootloader with 4-level paging. |

## Security considerations

The kernel trusts the bootloader that started it. It checks the magic, the version, the sizes, the memory map entry size and the framebuffer of `BootInfo`, and nothing else in it, and reads the addresses in it through the direct map. What is verified before the bootloader runs is described in [Boot](../index.md#security-considerations).
