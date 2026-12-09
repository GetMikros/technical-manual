---
title: Memory objects
description: The kernel's memory objects, the objects that own memory and that processes map, read and write, with their kinds, how they hold pages, how they are charged, shared, cloned, sealed and resized.
---

## Overview

A memory object is a range of bytes that is made of pages. It is the only way a process gets memory: a process maps a memory object into its address space, or reads and writes it through a handle. An object has a size in whole pages and, for most kinds, owns the frames behind its pages. It is an [object](../objects/index.md) like any other, and a process refers to it through a handle.

A memory object depends on the [physical memory](../physical/index.md) for its frames, on the budget of its creator for what it holds, and on the address spaces that map it, which it has to tell when a page changes. A paged object, whose pages a pager supplies, has its own page, [Pager](pager.md). The [reference](reference.md) lists the operations, the kinds, the options, the seals and the limits.

## Model

### Kinds

A memory object has one of five kinds, and the kind is fixed when it is created. An anonymous object holds frames that the kernel allocates on use. A physical object stands for a range of physical addresses and holds no frames. A contiguous object and a pinned object hold frames that are allocated when the object is created, for devices that do DMA. A paged object gets its pages from a pager. The [reference](reference.md#memory-object-kinds) lists the calls that make them.

### Pages and frames

An object has a size, and it has a page for each 4096 bytes of it. A page has a frame or has none. The frames of an object are in a tree by page index, and the tree is under one lock of the object. A page that has no frame reads as zero. A read through a mapping before the page is written maps a shared zero frame, which nothing ever writes, and `mem_read` and `mem_write` read such a page as zero without a frame. A page gets a frame of its own, zeroed, when it is written, or when `mem_op` commits it.

A frame can be shared by more than one object or more than one use, and its entry in the tree says so. While a clone uses a frame that another object uses too, a writer gets a copy first, and the last user of the frame writes it in place.

### Cloning

`mem_clone` makes a new anonymous object from a range of pages of another. The clone starts out sharing the frames of the pages that the source has, a frame that is lent to a pager included. When either one writes a shared page, the writer gets a copy and the other keeps the frame, and the last user of a frame writes it in place. A page that the source does not have reads as zero in the clone, and the source's later writes to it are not seen by the clone. A clone of a paged object, or of a clone whose pages are still pending, records its absent pages instead and takes them from the origin when it first uses them, and the origin stays alive for that. Only the frames of a paged object that have no record of their own are copied when the clone is made.

### Charges

An object is charged to the budget of its creator, or to the budget that `mem_create_charged` names, for as long as it lives. The charges are of two kinds, as [Budgets](../objects/index.md#budgets) says.

- The object itself costs kernel memory, the size of its record.
- Each page that has a frame costs one page and `PAGE_ENTRY_COST` bytes of kernel memory for its entry in the tree.
- A contiguous object and a pinned object are charged for all their pages when they are created, and a physical object is charged only for the object.
- A clone pays `PAGE_ENTRY_COST` bytes of kernel memory for each frame that it shares, and the page stays charged to the frame's owner. The first time that a frame is shared, a fixed bookkeeping charge goes to the caller. A clone also pays for the entries of the pages that it records and does not have yet.

The charges are released when the frames are freed and when the object is destroyed. An object that the kernel made at boot has no budget and charges nothing.

### Size

An object has a size from one page to `MAX_SIZE`, the size of the user address range. An object that was created `RESIZABLE` can change its size with `mem_set_size`. A larger object has more pages that read as zero. A smaller object loses its last pages: the kernel drops every translation of the removed pages in every address space, and then frees their frames. Every size is a whole number of pages, so a shrink never keeps part of a page.

### Seals

A seal is a promise that an anonymous object makes and never takes back. `mem_seal` adds seals, and nothing removes one. A seal forbids a kind of change: that the object gets smaller, that it gets larger, that it is written or mapped writable, or that it is sealed again. A write seal can be added only when no region maps the object writable and none of its frames is lent, so that no writable path to the contents exists afterwards. The [reference](reference.md#options-and-seals) lists the seals.

### Physical memory objects

A physical object stands for a range of physical addresses that a resource grants, with a cache policy for the mappings. It has no frames, so the kernel allocates and frees nothing for it, and `mem_read`, `mem_write` and `mem_clone` refuse it. A process maps it to reach the registers or the memory of a device.

A contiguous object has physically contiguous frames, aligned as its creator asked, and `mem_get_physical` gives the address of the first. A pinned object has frames that need not be contiguous and that stay at the same physical addresses, and `mem_get_physical_pages` gives their addresses. Both are for a driver that gives the addresses to a device, and both need a resource that grants DMA.

### Reading and writing through a handle

`mem_read` and `mem_write` copy bytes between a user buffer and the object. The kernel copies through a small buffer of 256 bytes, a chunk at a time, and never more than a page at a time, because the user buffer can itself be backed by the object. Before it writes a chunk, it makes sure that the page has a frame of its own that is not shared, and that nothing is changing its translations.

## Behavior

### The life of a page

```mermaid
stateDiagram-v2
    [*] --> Absent
    Absent --> ReadZero: read, mapped read-only
    ReadZero --> Own: write
    Absent --> Own: write or commit
    Own --> Shared: mem_clone
    Shared --> Own: write, the writer copies
    Own --> Absent: decommit, shrink
    Shared --> Absent: decommit, shrink
```

A page that is absent reads as zero. A page that is shared is read-only for everyone until one of them writes it. A decommit or a shrink drops the page's translations in every address space that maps the object first, and only then frees the frame, so that no process can still reach it.

### Making a clone

`mem_clone` checks that the source is not a physical, a contiguous or a pinned object and that the range lies inside it. It then makes a new object, and for each piece of the range it waits until no kernel copy holds the frames and no page of the range is changing, shares the frames that the source has, and records the absent pages when the source is paged or has pending pages. A failure on the way drops the new object and releases its charges.

### Sealing

`mem_seal` checks the bits and that the object is anonymous and not sealed against sealing. For a write seal it waits until no kernel copy holds a frame of the object, so that no output prepared before the seal is written after it, and until no supply is moving frames in or out. It then refuses a write seal when a region maps the object writable or a frame is lent, and otherwise adds the seals.

## Implementation

The object record has the header, the budget, the lock of the pages, the physical range for a physical object, the regions that map it, the count of the regions that map it writable, the pages that are changing, the seals, the count of supplies under way and, for a paged object, the pager's state. The record of the pages has the size, the options, the tree of frames by page index, the frames that a kernel copy holds, the frames that wait to be freed after a shrink, and the pages that a clone has recorded and not taken yet.

A frame in the tree carries two flags in its low bits, which a page-aligned address leaves free: that more than one use refers to it, and that the entry belongs to a clone and not to the owner of the frame. A write to a shared frame, or to a page whose translations are being replaced, waits for the old translations to go before it writes.

The tree of the frames, and the lists that the object keeps, take their nodes from blocks that the kernel claims first, so that an operation that has made its claims cannot fail halfway.

## Invariants

- A frame belongs to the tree of one owner, and is freed once, when its last use ends.
- While a clone uses a frame that another object uses too, a write goes to a copy, and only the last user writes in place.
- A frame is freed only after every translation of it has been dropped in every address space.
- A seal is never removed, and a write seal exists only on an object that no region maps writable.
- The size of an object is at least one page, at most `MAX_SIZE`, and a multiple of 4096.
- The charge of an object and of its frames is released when the frames are freed and when the object is destroyed, so a budget never counts memory that is gone.
- The zero frame is never written.

Deliberately absent: a way to remove a seal, a physical object that holds frames, and a clone of a physical, a contiguous or a pinned object.

## Failure modes

The exact state after each call is in the error tables of the [reference](reference.md#operations).

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| No memory for a page | No frame is free, or the budget is at its limit | A write, a commit, a read that needs a copy and a creation of a contiguous or a pinned object return `NO_MEMORY` or `NO_RESOURCES`. The pages done before stay. | Free memory, or raise the limit of the budget. |
| Not resizable | `mem_set_size` on an object created without `RESIZABLE` | `NOT_SUPPORTED`, even for the size that it has. | Create the object with `RESIZABLE`. |
| Sealed | A seal forbids the call | `ACCESS_DENIED`, or `BAD_STATE` for a write seal that cannot be added. | None: a seal is permanent. Make a clone. |
| Wrong kind | The call needs another kind | `NOT_SUPPORTED`. | Use an object of the right kind. |
| A write of an unmapped page of a paged object waits | The pager is slow or has gone | The call waits for the pager, and ends with `IO` when the pager fails the page or is gone. | See [Pager](pager.md#failure-modes). |
| A bad range | The range is outside the object, or the offset and length are not page-aligned where the call needs it | `OUT_OF_RANGE` or `INVALID_ARGS`. | Correct the range. |

## Security considerations

- A write seal makes the contents of an object fixed for every holder. The kernel refuses it while the object is mapped writable or lent, so a holder cannot keep a writable path after it.
- A clone shares frames only until a write, so a write to a clone never changes the source, and a write to a page of the source that a clone shares goes to a copy and never changes the clone.
- A process cannot read a frame that it has not got an object for. A new frame is zeroed before the object gets it, so the contents of another object's freed frame do not reach it.
- A physical, a contiguous and a pinned object need a resource with `MANAGE`. A physical object needs the resource to grant the range of physical addresses as memory-mapped I/O, and the other two need a resource that grants DMA. Without such a resource, a process cannot make an object that reaches a device or gives addresses to a device.
- The budget of the object limits what a process can make the kernel hold in frames. A decommit releases the charges of the frames that it frees, and a clone charges for its slots and its bookkeeping.
