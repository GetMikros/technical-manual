---
title: Kernel start-up reference
description: Start-up fixes the startup message of the initial process, the boot image object and the required processor features. This page lists their layouts, the checks on boot modules and the constants.
---

## Overview

The layouts, checks and constants of the kernel start-up. The kernel builds the startup message and the boot image object for the initial process, `init`, and it checks the boot modules and the processor before that. How the start-up runs is in [Kernel start-up](index.md), and the structure that the kernel reads from the bootloader is in the [Boot handoff reference](../../boot/handoff/reference.md).

## Types

All values are little-endian.

### The startup message

The kernel writes one message on the bootstrap channel before it starts `init`. The message is a header of `0x68` bytes, the command line, and the memory map. The message has at most `BYTES_MAX` bytes of the [channel](../channel/reference.md#types), and at most `HANDLES_MAX` handles.

| Offset | Size | Field | Meaning |
|---|---|---|---|
| `0x00` | 4 | version | 1. |
| `0x04` | 4 | flags | The header flags below. |
| `0x08` | 8 | firmware table | The physical address of the ACPI root table, copied from `BootInfo.firmware_table_phys`. |
| `0x10` | 8 | framebuffer base | `Framebuffer.phys_base` of `BootInfo`, copied unchanged. |
| `0x18` | 8 | framebuffer size | `Framebuffer.size` of `BootInfo`. |
| `0x20` | 4 | framebuffer width | `Framebuffer.width`. |
| `0x24` | 4 | framebuffer height | `Framebuffer.height`. |
| `0x28` | 4 | framebuffer stride | `Framebuffer.stride`. |
| `0x2C` | 4 | framebuffer format | `Framebuffer.format`. |
| `0x30` | 4 | red mask | `Framebuffer.red_mask`. |
| `0x34` | 4 | green mask | `Framebuffer.green_mask`. |
| `0x38` | 4 | blue mask | `Framebuffer.blue_mask`. |
| `0x3C` | 4 | reserved mask | `Framebuffer.reserved_mask`. |
| `0x40` | 8 | boot image size | The size in bytes of the boot image object. |
| `0x48` | 4 | command line offset | The offset of the command line in the message. It is `0x68`. |
| `0x4C` | 4 | command line length | The length of the command line in bytes. |
| `0x50` | 4 | memory map offset | The offset of the memory map in the message, the end of the command line rounded up to a multiple of 8. |
| `0x54` | 4 | memory map count | The number of memory map entries. |
| `0x58` | 4 | architecture | `BootInfo.arch`. |
| `0x5C` | 4 | framebuffer PCI function | The segment in bits 16 to 31, the bus in bits 8 to 15 and the device and function number `devfn` in bits 0 to 7. Zero unless the flag `FRAMEBUFFER_PCI_VALID` is set. |
| `0x60` | 8 | boot time | `BootInfo.boot_time`, in seconds, a signed integer. |

The framebuffer fields are copied from `BootInfo` without a test of the flag, so they keep their values when the kernel rejects the framebuffer, and only the flag is clear then. The header flags:

| Bit | Name | Set when |
|---|---|---|
| 0 | `FRAMEBUFFER_PRESENT` | `BootInfo` has the flag `FRAMEBUFFER_PRESENT`, after the kernel's own checks of the framebuffer. |
| 1 | `BOOT_TIME_VALID` | `BootInfo` has the flag `BOOT_TIME_VALID`. |
| 2 | `FRAMEBUFFER_PCI_VALID` | A framebuffer is present and `BootInfo.framebuffer_pci_valid` is 1. |
| 3 | `DMA_ISOLATED` | An IOMMU isolates the DMA of devices. |

The command line follows the header, without a terminator. The memory map follows the command line: one entry of 24 bytes for each entry of the memory map in `BootInfo`, in the same order and with the same kinds.

| Offset | Size | Field |
|---|---|---|
| 0 | 8 | Physical start address |
| 8 | 8 | Number of pages of 4096 bytes |
| 16 | 4 | Kind, a [memory kind](../../boot/handoff/reference.md#memory-kinds) |
| 20 | 4 | Zero |

### The startup handles

The message carries these handles in this order, with the rights listed. The initial process receives them with the message.

| Index | Object | Rights |
|---|---|---|
| 0 | The initial process | `DUPLICATE`, `TRANSFER`, `MAP`, `WAIT`, `SIGNAL`, `MANAGE`, `INSPECT` |
| 1 | The initial thread | `DUPLICATE`, `TRANSFER`, `WAIT`, `SIGNAL`, `MANAGE`, `INSPECT` |
| 2 | The root resource | `DUPLICATE`, `TRANSFER`, `MANAGE`, `INSPECT` |
| 3 | The boot image, a memory object | `DUPLICATE`, `TRANSFER`, `READ`, `MAP`, `INSPECT` |
| 4 | The kernel log | `DUPLICATE`, `TRANSFER`, `READ`, `WRITE`, `MANAGE`, `INSPECT` |
| 5 | The root budget | `DUPLICATE`, `TRANSFER`, `WRITE`, `WAIT`, `MANAGE`, `INSPECT` |
| 6 | The clock page, a memory object | `DUPLICATE`, `TRANSFER`, `READ`, `MAP`, `INSPECT` |
| 7 | The framebuffer, a physical memory object, only with the flag `FRAMEBUFFER_PRESENT` | `DUPLICATE`, `TRANSFER`, `READ`, `WRITE`, `MAP`, `MANAGE`, `INSPECT` |

The bootstrap channel is the one handle in the handle table of the initial process before it runs. Its value is the first argument of the process. Its rights are `DUPLICATE`, `TRANSFER`, `READ`, `WRITE`, `WAIT` and `INSPECT`.

### The boot image object

The boot image is a memory object that the kernel builds from the boot modules. It starts with an index, and the contents of the modules follow.

| Offset | Size | Field | Meaning |
|---|---|---|---|
| 0 | 8 | magic | `MIKROSBM`. |
| 8 | 4 | version | 1. |
| 12 | 4 | count | The number of modules. |
| 16 + 24 times the module number | 8 | offset | The offset of the contents of the module in the object, 0 for an empty module. |
| 24 + 24 times the module number | 8 | size | The size of the contents in bytes. |
| 32 + 24 times the module number | 4 | path offset | The offset of the path in the object, within the index. |
| 36 + 24 times the module number | 4 | path length | The length of the path in bytes. |

The paths follow the entries without terminators, in the order of the modules. The index is padded to a multiple of 4096 bytes. The contents of each module follow at an offset that is a multiple of 4096 bytes, in the order of the modules, and each module takes a whole number of pages, with the bytes after its end set to zero. The size of the object is the end of the last module. The pages of the contents are the frames that the bootloader loaded the modules into, and the pages of the index are new memory.

### The checks on the boot modules

The kernel checks the module array and the modules before it uses them, and it panics when a check fails.

| Name | Value | Meaning |
|---|---|---|
| `MODULES_MAX` | 4096 modules | The most modules in all. A count of 0, or above this, is refused. The bootloader applies the same number to each of its two boot lists, so together they can pass more. |
| `PATH_MAX` | 1024 bytes | The longest module path. |
| Entry size | 32 bytes | The size of an entry of the module array. |

| Check | Failure |
|---|---|
| The module count is at least 1 and at most `MODULES_MAX`. | `the bootloader passed N boot modules` |
| The array lies in memory of the kind `BootloaderReclaimable`. | `the boot module array is not in bootloader memory` |
| An empty module has the address 0. | `boot module N is empty but has an address` |
| The address of a module is page-aligned. | `boot module N is not page-aligned` |
| The pages of a module lie in memory of the kind `BootImage`. | `boot module N is not in boot image memory` |
| The pages of two modules do not overlap. | `boot modules N and M overlap` |
| The path lies in memory of the kind `BootloaderReclaimable`, and its length is not 0. | `the path of boot module N is not in bootloader memory` or `boot module N has an invalid path` |
| The path is UTF-8, and its components are not empty and are neither `.` nor `..`. | `boot module N has an invalid path` |
| No two modules have the same path. | `boot modules N and M have the same path` |
| A module has the path `init`. | `there is no boot module init` |
| The version of `BootInfo` is 1.4 or later and its size is at least `0x108`. | `boot protocol M.m passes no boot modules` |

### The processor features

The kernel needs all of these features, which it reads with `CPUID`, and it panics with the list of the missing ones when the processor lacks any.

| Feature | Register and bit |
|---|---|
| long mode | leaf `0x80000001` EDX 29 |
| NX | leaf `0x80000001` EDX 20 |
| SYSCALL/SYSRET | leaf `0x80000001` EDX 11 |
| APIC | leaf 1 EDX 9 |
| PAT | leaf 1 EDX 16 |
| global pages | leaf 1 EDX 13 |
| TSC | leaf 1 EDX 4 |
| FXSAVE | leaf 1 EDX 24 |
| SSE2 | leaf 1 EDX 26 |
| XSAVE | leaf 1 ECX 26 |
| CMPXCHG16B | leaf 1 ECX 13 |
| POPCNT | leaf 1 ECX 23 |
| SSE3 | leaf 1 ECX 0 |
| SSSE3 | leaf 1 ECX 9 |
| SSE4.1 | leaf 1 ECX 19 |
| SSE4.2 | leaf 1 ECX 20 |
| AVX | leaf 1 ECX 28 |
| F16C | leaf 1 ECX 29 |
| FMA | leaf 1 ECX 12 |
| MOVBE | leaf 1 ECX 22 |
| LAHF/SAHF | leaf `0x80000001` ECX 0 |
| LZCNT | leaf `0x80000001` ECX 5 |
| AVX2 | leaf 7 subleaf 0 EBX 5 |
| BMI1 | leaf 7 subleaf 0 EBX 3 |
| BMI2 | leaf 7 subleaf 0 EBX 8 |

A leaf that the processor does not have counts as zero, so every feature in it is missing.

### Constants

| Name | Value | Meaning |
|---|---|---|
| Kernel stack | 64 KiB | The stack that the boot processor moves to. A page below it is not mapped. |
| Initial thread stack | 256 KiB | The stack of the first thread of `init`. A page below it is mapped without any access, and the region cannot be given any. |
| `DYNAMIC_START` | `0xFFFFC00000000000` | The start of the kernel's dynamic region, where it places stacks and other mappings of its own. |
| `DYNAMIC_END` | `0xFFFFFF8000000000` | The end of the dynamic region. The runtime window is a hole inside it. |
| Command line copy | 4096 bytes | The kernel keeps at most `CMDLINE_MAX` bytes of the command line for its own use. |

### Command line words

The kernel reads two words of the command line. A word is a part of the line between spaces, and a word counts only as a whole. The kernel gives the whole command line to `init` in the startup message, and the other words are for the programs that read it there.

| Word | Meaning |
|---|---|
| `dma=strict` | The kernel panics when an IOMMU that it found cannot be enabled. Without the word it logs the failure and leaves DMA unrestricted. |
| `uefi_selftest` | When the firmware's runtime services were moved to the runtime window, the kernel calls `GetNextVariableName` once for the first variable at start-up and logs the status that it returns. |
