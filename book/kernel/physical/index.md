---
title: Physical memory
description: The kernel manages physical memory as frames and keeps its own heap and mappings. This page explains the frame allocator, page tables, shootdowns on every processor and copies to and from user memory.
---

## Overview

Physical memory is a set of 4 KiB frames that the kernel hands out one at a time or as contiguous runs. On top of the frames sit the kernel heap, which serves the kernel's own allocations, and the kernel's mappings in its dynamic region, which give it memory with a guard page. The page tables, the page attribute table and the invalidation of translations on the other processors belong to the same layer, and so does the copy between kernel memory and user memory.

The layer depends on the memory map of the [boot handoff](../../boot/handoff/index.md), which says which ranges are free, and it is set up in the [kernel start-up](../startup/index.md). It is the base of the memory objects and the address spaces, which give frames to processes. The [reference](reference.md) lists the constants, the page table entry layout and the interfaces.

## Model

### Frames

A frame is 4096 bytes of physical memory at a physical address that is a multiple of 4096. The frame allocator is a bitmap with one bit for each frame, set while the frame is free. It manages the frames of the memory map ranges of the kinds `Usable`, `BootloaderReclaimable`, `PageTables`, `KernelStack` and `BootImage`, and at first only the `Usable` ones are free. The bitmap itself lives in the first `Usable` range that is large enough, and its own frames are reserved.

The allocator gives out the lowest free frame, and for a contiguous run the lowest run that fits, with the alignment that the caller asks for, up to 2 MiB, and below the limit that the caller sets. The caller gives each frame back, and giving back a frame that is free already stops the kernel.

### The kernel heap

The heap serves the allocations of the kernel itself. A request is served from a size class when the larger of its size, its alignment and 16 bytes is at most 2048: the classes are the powers of two from 16 to 2048 bytes, and the request takes the smallest class that is at least that large. A class takes a page from the page source, splits it into blocks of its size, and keeps them on a list of free blocks. A freed block goes back on its list, and the heap never returns the pages of a size class. A larger request takes whole pages, and the pages go back to the page source when the block is freed. A request aligned to more than a page is refused.

The page source is the kernel's dynamic region. It maps new frames there on demand. The heap lock does not disable interrupts, so an interrupt handler must not allocate.

Allocation that must report failure uses `try_arc`, `try_box` and the node allocator of the kernel's ordered maps, which return `NO_MEMORY` and, for the maps, can take nodes from blocks claimed beforehand so that an insertion whose claim succeeded does not fail.

### The dynamic region and the kernel's mappings

The dynamic region is a range of kernel addresses that the kernel hands out in pieces, with a hole at the runtime window. Every piece that it hands out has an unmapped page below it, so that an access that runs off the bottom faults. The kernel gets a piece for a stack, for heap pages, for the mapping of frames that it holds, for a device's registers and for a page that it needs to reach. A mapping there is writable, not executable and global.

A device's memory is mapped uncached, and a framebuffer is mapped with write-combining. The cache policy of a mapping selects an entry of the page attribute table, as the [reference](reference.md#cache-policies) lists.

### Page tables

The page tables have four levels, and the kernel maps with 2 MiB pages, and with 1 GiB pages when the processor has them, wherever the alignment and the length allow, which includes the mappings of devices in the dynamic region. The top-level table has 512 entries, of which the entries 0 to 255 belong to the lower half, the user addresses, and the entries 256 to 511 to the upper half, the kernel's addresses. The kernel's tables are made with a table behind each upper entry from the start, so that the upper entries never change, and every address space copies those entries from the kernel's table. A mapping that the kernel adds to its dynamic region later is therefore in every address space at once.

A mapping has a physical address, and the flags writable, executable, global, user and the cache policy. Every mapping is readable. An entry that maps a table is writable, and is a user entry when it leads to user pages.

### Invalidating translations

A processor caches translations. When the kernel removes or changes a mapping, it has to make every other processor that may use it drop its cached translation, and it may free the frame only after that. This is a TLB shootdown. The sender stores a request, sends an interrupt, with the vector 242, to every other processor in the set, and waits until each has handled it. A processor handles it in its interrupt, and also while it spins for a lock, so that a processor that waits for a lock that the sender holds still answers. A processor invalidates up to 32 pages one by one, and flushes everything for a larger range. Only one shootdown is in flight at a time.

### Copying to and from user memory

The kernel copies to and from user addresses with `copy_in` and `copy_out`. Both check that the range lies in the user address range. The copy itself is a short routine that the kernel's exception handlers know. A page fault inside the routine is first handled like any fault of user memory, so a page that is mapped lazily or copied on write is resolved and the copy goes on. When the fault cannot be resolved, and when a general protection fault happens inside the routine, the kernel does not stop but resumes at the end of the routine, and the copy fails with `INVALID_ARGS`. When the processor has supervisor-mode access prevention, the routine allows user accesses only for the length of the copy.

## Behavior

### Making a mapping of new memory

`alloc_pages` takes a piece of the dynamic region with a guard page, and then, one page at a time, a frame and a mapping for it. When a frame or a page table cannot be had, it unmaps and frees what it mapped, gives back the whole piece, and returns nothing. Freeing is the reverse: it unmaps the pages, invalidates their translations, frees the frames and releases the piece.

### Removing a mapping

```mermaid
sequenceDiagram
    participant K as Kernel
    participant T as Page tables
    participant O as Other processors
    participant F as Frame allocator
    K->>T: remove up to 32 pages from the tables
    K->>K: invalidate the page on this processor
    K->>O: shootdown of the range, wait for every processor
    O-->>K: each processor has dropped the translations
    K->>F: free the frames of the removed pages
    Note over K,F: the frames are freed only after the shootdown has returned
```

The kernel works in batches of 32 pages. It removes the pages of a batch, invalidates each on its own processor, and when the batch is full or the range is done it sends one shootdown for the range, and frees the frames of the batch after the shootdown has returned.

### Freeing a block of the heap

A block of a size class goes on the list of its class. A block of whole pages gives its pages back to the dynamic region, which takes a shootdown. The heap is locked while the block is freed, and the shootdown must not hold up every other allocation, so the heap hands the pages back after it is unlocked, within the same call that freed the block. A call that frees one block holds at most one such block. A failed `alloc_pages` also unmaps its pages with a shootdown while the heap is locked, and a processor that waits for a lock answers shootdowns, so this does not deadlock.

## Implementation

The frame allocator and the heap are in the core of the kernel, and the page tables, the kernel's mappings, the shootdown and the user copy are in the x86_64 layer. The frame allocator is behind a spin lock, and so is the heap, the free address space of the dynamic region and the sender of shootdowns. The set of processors that take shootdowns is the set of the processors that are running once their local APIC can receive the interrupt, and a processor joins it, and drops every translation it had, when it starts to take shootdowns.

The page table code takes its frames through a small interface, which gives a frame, takes one back and reaches a table through its physical address. The kernel's own tables use the frame allocator and the direct map for this. Two processors that map into the same missing table of the kernel's tables each make a table, and the one that stores its table first wins, and the other gives its table back, so that no mapping is lost.

## Invariants

- A frame is either free or in use. Freeing a frame that is free stops the kernel.
- The frames of a kernel mapping that was removed are freed only after every processor in the set has dropped its translations.
- The entries 256 to 511 of the kernel's top-level table never change after the table is made.
- Every piece of the dynamic region that the kernel hands out has an unmapped page below it.
- One shootdown is in flight at a time.
- The kernel's copies to and from user addresses go through one routine, which recovers from a fault.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| No free frame | Every frame is in use | `alloc_frame` and `alloc_contiguous` return nothing. A caller that needs the frame returns `NO_MEMORY` or `NO_RESOURCES`. | Free memory, for example by destroying objects. |
| No contiguous run | No run of that length, alignment and limit is free, even though enough frames are free | `alloc_contiguous` returns nothing. | None is needed. |
| A frame is freed twice | A fault of the kernel | The kernel stops with `freeing frame`, the address of the first frame of the range that is free already, and the number of frames. | None. |
| No address space in the dynamic region | The region is used up | `alloc_pages` and the mapping calls that return an option return nothing. `reserve_dynamic` stops the kernel with `no kernel address space for` and the size in hexadecimal, which includes the guard page. | None. |
| The heap has no memory | `alloc_pages` fails | A heap allocation returns a null pointer, and an allocation through `try_arc` or `try_box` returns `NO_MEMORY`. | Free memory. |
| A stack cannot be made | `alloc_pages` fails for a stack | The kernel stops with `no memory for a stack of`. | None. |
| A bad user address | The range is outside the user range, or a page of it cannot be read or written | `copy_in` or `copy_out` returns `INVALID_ARGS`. The bytes before the faulting byte may have been copied. | Pass a valid range. |
| Page tables cannot be made | No frame for a table | A mapping call that returns an option returns nothing. A call that does not stops the kernel with the reason. | None. |

## Security considerations

- A user cannot make the kernel read or write a kernel address through a system call: the copy checks that the range is in the user range, and a bad page fails the copy instead of faulting in the kernel.
- With supervisor-mode access prevention, the kernel reads and writes user memory only inside the copy routine.
- The direct map is writable, so a frame of ordinary memory is writable through the direct map even when it is mapped read-only elsewhere.
- A guard page below every piece of the dynamic region stops a stack overflow or an overrun of a mapping from running into the next one.
- A freed block of a size class keeps its old contents, apart from the bytes that hold the link of the list of free blocks, until it is allocated again, and the heap does not clear it.
