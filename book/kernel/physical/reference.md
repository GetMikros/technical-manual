---
title: Physical memory reference
description: The memory layer has fixed constants, a page table entry layout and a few internal interfaces. This page lists them with the cache policies, for the allocator, heap, mappings, shootdown and user copy.
---

## Overview

The constants, layouts and interfaces of physical memory in the kernel. They are internal to the kernel, except that `system_get_memory_info` reports two counts of the frame allocator. The calls that give a process memory are described with [memory objects](../memory-objects/reference.md) and address spaces. How the parts work together is in [Physical memory](index.md). The constants that place the kernel's regions in the address space, such as the dynamic region, are in the [Kernel start-up reference](../startup/reference.md#constants), and those of the direct map and the memory kinds are in the [Boot handoff reference](../../boot/handoff/reference.md#addresses-on-x86_64).

## Operations

### `system_get_memory_info`

```text
system_get_memory_info(out: *mut u8) -> Status
```

Syscall number 62.

| Field | Value |
|---|---|
| Parameters | `out` receives a record of 16 bytes, little-endian: the number of frames that the frame allocator manages, a `u64`, at `0x00`, and the number of free frames, a `u64`, at `0x08`. Both are 0 when the allocator is not set up. |
| Rights | No handle argument. |
| Blocks | Only to make `out` writable, as [Syscall interface](../syscalls/index.md#the-checks-of-the-dispatch) says. |
| Effects | Nothing changes. The counts are of frames of the page size, taken with the allocator's lock held. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `out` is not in the user address range for 16 bytes. | Nothing changed. |
| `ACCESS_DENIED`, `NO_RESOURCES` or `NO_MEMORY` | `out` cannot be made writable. | Nothing changed. |

## Types

### Constants

| Name | Value | Meaning |
|---|---|---|
| `PAGE_SIZE` | 4096 bytes | The size of a page and of a frame. |
| `MAX_ALIGN` | 512 frames (2 MiB) | The largest alignment of a contiguous run of frames. |
| `MIN_CLASS` | 16 bytes | The smallest block of the kernel heap. |
| `MAX_CLASS` | 2048 bytes | The largest block that the heap serves from a size class. |
| `CLASSES` | 8 | The number of size classes: 16, 32, 64, 128, 256, 512, 1024 and 2048 bytes. |
| `DEFERRED` | 8 blocks | The size of the list of blocks of whole pages that wait to be given back after the heap is unlocked. A call that frees one block adds at most one and gives it back before it returns. |
| `BATCH` | 32 pages | The most pages that the kernel unmaps before it invalidates their translations on the other processors. |
| `PAGES_ONE_BY_ONE` | 32 pages | The most pages that a processor invalidates one by one for a shootdown. A larger range flushes every translation. |
| `SHOOTDOWN_VECTOR` | 242 | The interrupt vector that asks a processor to invalidate translations. |
| `MAX_CPUS` | 256 | The most processors, and the size of a processor set. |
| `KERNEL` | 0 | The space ID of the kernel's own tables in a shootdown. |

### Page table entries

A page table has 512 entries of 8 bytes. The kernel uses four levels, and refuses to start with five. The index of a virtual address at level 0, the last, is bits 12 to 20, and each level above takes the next 9 bits.

| Bit | Name | Meaning |
|---|---|---|
| 0 | `PRESENT` | The entry maps something. |
| 1 | `WRITABLE` | The mapping is writable. |
| 2 | `USER` | User mode can use the mapping. |
| 3 | `PWT` | Bit 0 of the cache policy's PAT index. |
| 4 | `PCD` | Bit 1 of the cache policy's PAT index. |
| 7 | `HUGE` | In an entry above level 0: the entry maps a large page. In a level-0 entry the same bit is `PAT_4K`, bit 2 of the PAT index. |
| 8 | `GLOBAL` | The translation stays across a change of address space. |
| 12 | `PAT_HUGE` | In a large page entry: bit 2 of the PAT index. |
| 63 | `NO_EXECUTE` | The mapping is not executable. |

The physical address of the next table or of the page is in bits 12 to 51, which is the mask `0x000FFFFFFFFFF000`. Every mapping is readable. An entry that is not an entry of the last level and maps a table has the bits `PRESENT` and `WRITABLE`, and `USER` when it maps a user page.

### Cache policies

A cache policy is the number of an entry of the page attribute table, `IA32_PAT`, which the kernel sets to the value `PAT_VALUE`. The bits `PAT`, `PCD` and `PWT` of a mapping select the entry.

| Value | Policy | PAT entry | Memory type |
|---|---|---|---|
| 0 | `Cached` | 0 | write-back |
| 1 | `WriteCombining` | 1 | write-combining |
| 2 | `Uncached` | 2 | uncached-minus |
| 3 | `UncachedDevice` | 3 | uncached |

`PAT_VALUE` holds, from entry 0 to entry 7: write-back, write-combining, uncached-minus, uncached, write-back, write-protected, uncached-minus and write-through, written in the memory type codes 6, 1, 7, 0, 6, 5, 7 and 4.

### The kernel interface of the frame allocator

| Function | Meaning | Failure |
|---|---|---|
| `alloc_frame` | One free frame, the lowest, returned as a physical address. | `None` when none is free. |
| `alloc_contiguous(count, align, limit)` | `count` contiguous frames whose first frame number is a multiple of `align`, a power of two of at most `MAX_ALIGN`, that end at or below the physical address `limit`. The lowest such run is taken. | `None` when `count` is 0, `align` is not a power of two or is above `MAX_ALIGN`, `count` is above the number of free frames, or no run fits. |
| `free(phys, count)` | Gives back `count` frames from `phys`. | The first frame of the range that is free already stops the kernel, in every build. |
| `reserve(first, count)` | Marks the frames as in use. | None. |
| `add(first, count)` | Marks the frames free, clipped to the frames that the bitmap covers. | None. |

### The kernel interface of the kernel mappings

| Function | Meaning | Failure |
|---|---|---|
| `alloc_pages(size)` | Maps `size` bytes, rounded up to pages, of new frames in the dynamic region, writable, not executable and cached, with an unmapped page below. | `None` when frames or address space run out, with nothing left reserved. |
| `free_pages(start, size)` | Unmaps the pages, frees their frames and releases the address space. | None. |
| `new_stack(size)` | A stack made by `alloc_pages`, returned as its top. | The kernel stops, with `no memory for a stack of N bytes`. |
| `map_frames(frames)` | Maps the frames in the order given, writable and cached, in the dynamic region, with an unmapped page below. | `None` when address space or page tables run out, with nothing left reserved. |
| `unmap_frames(virt, len)` | Removes that mapping and keeps the frames. | None. |
| `map_physical_page(phys, policy)` | Maps one physical page writable with `policy` in the dynamic region, with an unmapped page below. | `None` when address space or page tables run out. |
| `map_physical(phys, size, policy)` and `map_device(phys, size)` | Map physical memory in the dynamic region, with `policy` or `UncachedDevice`, and return the address of `phys` there. | The kernel stops, with `mapping device memory` and the reason. |
| `reserve_dynamic(size)` | Reserves address space in the dynamic region with an unmapped page below it. | The kernel stops, with `no kernel address space for` and the size in hexadecimal, which includes the guard page. |
| `release_dynamic(start, size)` | Gives that address space back. | A failure leaves the range reserved and logs a warning. |
| `unmap_runtime_window()` | Removes every mapping of the runtime window from the kernel's tables, which every address space shares. It clears the second-level table under the window's top-level entry, and sends a shootdown of the whole window, which each other processor handles as a flush of every translation. | None. |

A mapping in the dynamic region is writable, not executable and global, and the page below it is not mapped.

### The kernel interface of the heap and fallible allocation

| Name | Meaning |
|---|---|
| The global allocator | Serves any size. A request whose size, alignment and `MIN_CLASS` have a largest of at most `MAX_CLASS` bytes comes from a size class. A larger block takes whole pages. A block aligned to more than `PAGE_SIZE` is refused. Failure is a null pointer. |
| `try_arc`, `try_box`, `try_box_uninit` | Make an `Arc` or a `Box`, and return `NO_MEMORY` when there is no room. |
| The node allocator | The allocator of the kernel's ordered maps and sets. It can take nodes from blocks claimed beforehand, so that an insertion whose claim succeeded does not fail. |

### The kernel interface of the user copy

| Function | Meaning | Failure |
|---|---|---|
| `copy_in(dst, src)` | Copies from a user address into kernel memory. | `INVALID_ARGS` when the range is not in the user address range or a page of it cannot be read. The destination may be partly written. |
| `copy_out(dst, src)` | Copies from kernel memory to a user address. | `INVALID_ARGS` when the range is not in the user address range or a page of it cannot be written. The bytes before the faulting byte may have been written. |

An empty range succeeds without a check.
