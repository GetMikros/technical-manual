---
title: Memory objects reference
description: A memory object is made and changed with a set of operations. This page lists each with the kinds, options, seals, limits and the information record.
---

## Overview

The operations that create a memory object, read and write it, change its size, commit and decommit its pages, seal it, clone it and find its physical addresses. The syscalls are declared in `kernel/syscalls.yaml` with the rights of each handle argument. Before a handler runs, the generated dispatch checks the handle arguments and returns `BAD_HANDLE`, `WRONG_TYPE` or `ACCESS_DENIED`, as [Objects and handles](../objects/reference.md#overview) says, and a dispatch error leaves everything unchanged. An output pointer `out` is prepared as that page says too, and a call can wait for a pager when `out` lies in a paged memory object. The operations on paged memory objects are in [Pager](pager.md#operations), and how a memory object works is in [Memory objects](index.md). The calls that map a memory object are with address spaces.

Every call that creates an object returns a handle with the default rights of a memory object, `DUPLICATE`, `TRANSFER`, `READ`, `WRITE`, `EXECUTE`, `MAP` and `INSPECT`, except where a card says otherwise. A call that fails after the object exists destroys the object and releases its charges.

## Operations

### `mem_create`

```text
mem_create(size: u64, options: u32, out: *mut Handle) -> Status
```

Syscall number 16.

| Field | Value |
|---|---|
| Parameters | `size` is the size in bytes, a multiple of 4096, from 4096 to `MAX_SIZE`. `options` is 0 or `RESIZABLE`. `out` receives the handle. |
| Rights | No handle argument. |
| Blocks | No. |
| Effects | An anonymous memory object of `size` bytes. It holds no frames yet: a page gets a zeroed frame when it is first written or committed, and an unwritten page reads as zero. The object is charged to the budget of the caller, as [Charges](index.md#charges) says. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `size` is not a multiple of 4096, or `options` has a bit other than `RESIZABLE`. | No object is made. |
| `OUT_OF_RANGE` | `size` is 0 or above `MAX_SIZE`. | No object is made. |
| `NO_RESOURCES` | The charge of the object exceeds a limit of the budget, or the handle table is full, or the slot exceeds a limit. | No object is made. |
| `NO_MEMORY` | The kernel cannot allocate the object or the slot. | No object is made. |
| `INVALID_ARGS` | `out` is not in a mapped region. | The object is made and then destroyed, and no handle is inserted. |

### `mem_create_charged`

```text
mem_create_charged(
    budget: Handle,
    size: u64,
    options: u32,
    out: *mut Handle,
) -> Status
```

Syscall number 110.

| Field | Value |
|---|---|
| Parameters | As for `mem_create`. `budget` is the budget that the object and its frames are charged to. |
| Rights | `WRITE` on `budget`, and a handle of type `Budget`, checked by the dispatch. |
| Blocks | No. |
| Effects | As for `mem_create`, but the charges of the object and of its frames go to `budget` and not to the caller's budget. The handle's slot is charged to the caller's budget. |

The errors are those of `mem_create`.

### `mem_create_physical`

```text
mem_create_physical(
    resource: Handle,
    base: u64,
    size: u64,
    cache: u32,
    out: *mut Handle,
) -> Status
```

Syscall number 98.

| Field | Value |
|---|---|
| Parameters | `base` and `size` are the physical address and the size in bytes, both multiples of 4096. `cache` is the cache policy of the mappings: 0 cached, 1 uncached, 2 uncached device memory, 3 write-combining. |
| Rights | `MANAGE` on `resource`, and a handle of type `Resource`, checked by the dispatch. |
| Blocks | No. |
| Effects | A memory object that stands for the physical range. It holds no frames, and the kernel allocates nothing for it. Only the object is charged, to the caller's budget. The handle has `DUPLICATE`, `TRANSFER`, `READ`, `WRITE`, `MAP`, `MANAGE` and `INSPECT`. |

| Error | Returned when | State after |
|---|---|---|
| `OUT_OF_RANGE` | `size` is 0. | No object is made. |
| `ACCESS_DENIED` | The resource does not grant the physical range as memory-mapped I/O. | No object is made. |
| `INVALID_ARGS` | `base` or `size` is not a multiple of 4096, `cache` is above 3, or `out` is not in a mapped region. | No object is made. |
| `OUT_OF_RANGE` | `size` is above `MAX_SIZE`. | No object is made. |
| `NO_RESOURCES` or `NO_MEMORY` | The kernel cannot charge or allocate the object, or the slot. | No object is made. |

### `mem_create_contiguous`

```text
mem_create_contiguous(
    resource: Handle,
    size: u64,
    align_log2: u32,
    options: u32,
    out: *mut Handle,
) -> Status
```

Syscall number 99.

| Field | Value |
|---|---|
| Parameters | `size` is a multiple of 4096. `align_log2` is the alignment of the first frame as a power of two, from 12 to 21. `options` is 0 or `BELOW_4G`, which places all the frames below 4 GiB. |
| Rights | `MANAGE` on `resource`, checked by the dispatch. The handler also checks that the resource grants DMA for the range of size 0 from address 0, so it is the root resource or a DMA resource whose range starts at 0. |
| Blocks | No. |
| Effects | A memory object of physically contiguous, zeroed frames, allocated at creation. The frames are charged to the caller's budget as pages, with the kernel bytes of their entries, and so is the object. The handle has the rights of a physical memory object. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The resource does not grant DMA. | No object is made. |
| `INVALID_ARGS` | `size` is not a multiple of 4096, `options` has a bit other than `BELOW_4G`, `align_log2` is not from 12 to 21, or `out` is not in a mapped region. | No object is made. |
| `OUT_OF_RANGE` | `size` is 0 or above `MAX_SIZE`. | No object is made. |
| `NO_RESOURCES` | The charge of the pages or of the object exceeds a limit. | No object is made, and the charge is released. |
| `NO_MEMORY` | No run of free frames with that size, alignment and limit exists, or the kernel cannot allocate its bookkeeping. | No object is made, and the charge is released. |

### `mem_create_pinned`

```text
mem_create_pinned(
    resource: Handle,
    size: u64,
    options: u32,
    out: *mut Handle,
) -> Status
```

Syscall number 100.

| Field | Value |
|---|---|
| Parameters | `size` is a multiple of 4096. `options` is 0 or `BELOW_4G`. |
| Rights | `MANAGE` on `resource`, checked by the dispatch. The handler also checks that the resource grants DMA for the range of size 0 from address 0, as for `mem_create_contiguous`. |
| Blocks | No. |
| Effects | A memory object whose frames are allocated, one at a time and zeroed, at creation. The frames are not necessarily contiguous. They stay at the same physical addresses for the life of the object. They are charged as for `mem_create_contiguous`. The handle has the rights of a physical memory object. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The resource does not grant DMA. | No object is made. |
| `INVALID_ARGS` | `size` is not a multiple of 4096, `options` has a bit other than `BELOW_4G`, or `out` is not in a mapped region. | No object is made. |
| `OUT_OF_RANGE` | `size` is 0 or above `MAX_SIZE`. | No object is made. |
| `NO_RESOURCES` | The charge of a page or of the object exceeds a limit. | The frames made so far are freed and the charges released. |
| `NO_MEMORY` | No frame is free, or with `BELOW_4G` a frame at or above 4 GiB was the only one left. | The frames made so far are freed and the charges released. |

### `mem_get_physical`

```text
mem_get_physical(mem: Handle, out: *mut u64) -> Status
```

Syscall number 101.

| Field | Value |
|---|---|
| Parameters | `out` receives the physical address of the first byte of the object. |
| Rights | `MANAGE` on `mem`. |
| Blocks | No. |
| Effects | Nothing changes. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_SUPPORTED` | The object is not a physical or a contiguous memory object. | Nothing is written. |
| `INVALID_ARGS` | `out` is not in a mapped region. | Nothing is written. |

### `mem_get_physical_pages`

```text
mem_get_physical_pages(
    mem: Handle,
    first: u64,
    count: u64,
    out: *mut u64,
) -> Status
```

Syscall number 102.

| Field | Value |
|---|---|
| Parameters | `first` and `count` are a page index and a number of pages. `count` is at most `MAX_PHYSICAL_PAGES`. `out` receives the physical address of each page, `count` values of 8 bytes. |
| Rights | `MANAGE` on `mem`. |
| Blocks | No. |
| Effects | Nothing changes. A `count` of 0 writes nothing. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `count` is above `MAX_PHYSICAL_PAGES`, or `out` is not in a mapped region. | Nothing is written. |
| `NOT_SUPPORTED` | The object is not a contiguous or a pinned memory object. | Nothing is written. |
| `OUT_OF_RANGE` | `count` is not 0 and `first` plus `count` overflows or lies past the last page. | Nothing is written. |
| `NO_MEMORY` | The kernel cannot allocate the list. | Nothing is written. |

### `mem_read`

```text
mem_read(mem: Handle, offset: u64, buf: *mut u8, len: u64) -> Status
```

Syscall number 17.

| Field | Value |
|---|---|
| Parameters | `offset` and `len` are a byte range of the object, and `buf` receives `len` bytes. They need not be page-aligned. |
| Rights | `READ` on `mem`. |
| Blocks | Only for a paged object, while a page that is not there yet is requested from its pager. The wait ends when the pager supplies the page, fails it, or is gone, or when the object is revoked. |
| Effects | The bytes of the range are copied to `buf`. A page that has no frame reads as zero. Nothing changes in the object. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_SUPPORTED` | The object is a physical memory object. | Nothing is written. |
| `OUT_OF_RANGE` | `offset` plus `len` overflows or is above the size of the object. | Nothing is written. |
| `INVALID_ARGS` | `buf` is not in a mapped region. | Nothing is written. |
| `IO` or `ACCESS_DENIED` | A paged object: the pager failed a page, or the object was revoked. | Nothing is written. |
| `NO_RESOURCES` or `NO_MEMORY` | The kernel cannot prepare `buf`, cannot make the copy it needs when `buf` is backed by the object, or cannot charge the kernel memory that it holds for each page of the range while it reads, to the caller's budget. | Nothing is written. |

### `mem_write`

```text
mem_write(mem: Handle, offset: u64, buf: *const u8, len: u64) -> Status
```

Syscall number 18.

| Field | Value |
|---|---|
| Parameters | `offset` and `len` are a byte range of the object, and `buf` holds `len` bytes. They need not be page-aligned. |
| Rights | `WRITE` on `mem`. |
| Blocks | Only for a paged object, while a page is requested from its pager, and for a `STABLE` object while the page is being written back. |
| Effects | The bytes are copied into the object, 256 bytes at a time. A page that has no frame gets a zeroed frame. A page that shares its frame with a clone gets a copy of its own first, and a page whose frame is only lent is written in place. A frame that is lent and also used by a clone moves its whole group of users to a new frame. The pages of a paged object that tracks dirty pages become dirty. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_SUPPORTED` | The object is a physical memory object. | Nothing is written. |
| `OUT_OF_RANGE` | `offset` plus `len` overflows or is above the size of the object. | Nothing is written. |
| `INVALID_ARGS` | `buf` is not in the user address range: nothing is written. A page of `buf` that cannot be read: the chunks before it have been written. | See the reason. |
| `ACCESS_DENIED` | The object has the seal `SEAL_WRITE`, or it is a revoked paged object. A write of 0 bytes succeeds even when the object is sealed. | The chunks before it stay written. |
| `IO` | A paged object: the pager failed a page. | The chunks before it stay written. |
| `NO_RESOURCES` or `NO_MEMORY` | The kernel cannot allocate or charge a frame or a copy. | The chunks before it stay written. |

### `mem_set_size`

```text
mem_set_size(mem: Handle, size: u64) -> Status
```

Syscall number 19.

| Field | Value |
|---|---|
| Parameters | `size` is the new size in bytes, a multiple of 4096, from 4096 to `MAX_SIZE`. |
| Rights | `WRITE` on `mem`. |
| Blocks | Yes, while a kernel copy holds a frame that the call removes or while pages of the object are changing, and it yields while pages are being removed. |
| Effects | A larger size adds pages that read as zero and allocates nothing. A smaller size removes the pages past it: translations of the removed pages are dropped in every address space, and then their frames are freed. Every size is a whole number of pages, so no page is cut in the middle. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `size` is not a multiple of 4096. | Nothing changed. |
| `ACCESS_DENIED` | The object is a revoked paged object, or it has `SEAL_SHRINK` and the size gets smaller, or `SEAL_GROW` and the size gets larger. | Nothing changed. |
| `NOT_SUPPORTED` | The object was not created with `RESIZABLE`, also when `size` is the size that it has. | Nothing changed. |
| `OUT_OF_RANGE` | `size` is 0 or above `MAX_SIZE`. | Nothing changed. |
| `NO_MEMORY` | The kernel cannot allocate what it needs. | Nothing changed. |

### `mem_op`

```text
mem_op(mem: Handle, op: u32, offset: u64, len: u64) -> Status
```

Syscall number 61.

| Field | Value |
|---|---|
| Parameters | `op` is 1 to commit and 2 to decommit. `offset` and `len` are a range of pages, multiples of 4096. |
| Rights | `WRITE` on `mem`. |
| Blocks | Commit: only for a page of a clone that is still pending, which can wait for the pager of the origin. Decommit: no. |
| Effects | Commit gives a zeroed frame to every page of the range that has none. A page of a clone that is still pending takes the origin's frame instead, with the origin's contents. Decommit takes the frames from the pages of the range, drops their translations in every address space and frees them, so the pages read as zero again. A page that a kernel copy holds is kept until that copy ends. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `offset` or `len` is not a multiple of 4096, or `op` is not 1 or 2. | Nothing changed. |
| `NOT_SUPPORTED` | The object is not anonymous: it is physical, contiguous, pinned or paged. | Nothing changed. |
| `ACCESS_DENIED` | Decommit on an object with `SEAL_WRITE`, which is checked before the range. Commit does not check the seals. | Nothing changed. |
| `IO` or `ACCESS_DENIED` | Commit of a pending page of a clone whose origin is a paged object that fails the page or is revoked. | The pages committed before it stay committed. |
| `OUT_OF_RANGE` | The range is not inside the object. | Nothing changed. |
| `NO_RESOURCES` or `NO_MEMORY` | A frame cannot be charged or allocated. | The pages committed before it stay committed. The pages decommitted before it stay decommitted. |

### `mem_seal`

```text
mem_seal(mem: Handle, seals: u32) -> Status
```

Syscall number 64.

| Field | Value |
|---|---|
| Parameters | `seals` is a set of the seals in [Types](#options-and-seals). |
| Rights | `WRITE` on `mem`. |
| Blocks | For `SEAL_WRITE`: until no kernel copy holds a frame of the object and no supply is moving frames out of it. |
| Effects | The seals are added to the object, and a seal is never removed. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `seals` has a bit that is not a seal. | Nothing changed. |
| `NOT_SUPPORTED` | The object is not anonymous. | Nothing changed. |
| `ACCESS_DENIED` | The object has `SEAL_SEAL` already. | Nothing changed. |
| `BAD_STATE` | `seals` has `SEAL_WRITE`, and a region maps the object writable, or a frame of the object is lent. | Nothing changed. |

### `mem_clone`

```text
mem_clone(
    mem: Handle,
    options: u32,
    offset: u64,
    len: u64,
    out: *mut Handle,
) -> Status
```

Syscall number 76.

| Field | Value |
|---|---|
| Parameters | `offset` and `len` are a range of pages of `mem`, multiples of 4096. `options` is a set of `RESIZABLE` and `CLONE_WRITE`. `out` receives the handle of the clone. |
| Rights | `READ` on `mem`. |
| Blocks | Yes, while a kernel copy holds a frame of the range or pages of the range are changing, and for a paged `mem` while a supply is under way. |
| Effects | A new anonymous memory object of `len` bytes that starts as a copy of the range. The clone shares the frames of the pages that are present in `mem`, a lent frame included, until one of them is written, and then the writer gets a copy. When `mem` is anonymous and has no pending pages, a page that is absent reads as zero in the clone. When `mem` is paged or has pending pages, an absent page is recorded as a page to take from the origin when it is first used. Only the frames of a paged `mem` that have no record are copied. The clone is charged to the caller's budget, a slot of kernel memory for each frame that it shares and a bookkeeping charge for each frame that is shared for the first time. The handle has the rights of the handle `mem`, plus `WRITE` with `CLONE_WRITE`. For a paged `mem` it lacks `MANAGE` and `WAIT`. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `options` has a bit other than the two, `out` is not in a mapped region, or `offset` or `len` is not a multiple of 4096. | No clone is made. |
| `NOT_SUPPORTED` | `mem` is a physical, a contiguous or a pinned memory object. | No clone is made. |
| `OUT_OF_RANGE` | The range is not inside `mem`, or `len` is 0 or above `MAX_SIZE`. | No clone is made. |
| `ACCESS_DENIED` | `mem` is a revoked paged object. | No clone is made. |
| `NO_RESOURCES` or `NO_MEMORY` | The kernel cannot charge or allocate the clone or its records. | No clone is made. |

## Types

### Memory object kinds

The kind is what `object_get_info` returns in the record of the topic `INFO_MEMORY`. A kind is fixed when the object is created.

| Value | Kind | Made by | Holds |
|---|---|---|---|
| 1 | Anonymous | `mem_create`, `mem_create_charged`, `mem_clone` | Frames allocated on first use. |
| 2 | Physical | `mem_create_physical` | No frames. It stands for a physical range, with a cache policy. |
| 3 | Contiguous | `mem_create_contiguous` | Physically contiguous frames, allocated at creation. |
| 4 | Pinned | `mem_create_pinned` | Frames allocated at creation, which keep their addresses. |
| 5 | Paged | `pager_create_memory` | Pages that a pager supplies. |

### Options and seals

| Value | Name | Meaning |
|---|---|---|
| `1 << 0` | `RESIZABLE` | An option of `mem_create`, `mem_create_charged`, `mem_clone` and `pager_create_memory`: `mem_set_size` can change the size. |
| `1 << 1` | `TRACK_DIRTY` | An option of `pager_create_memory`: the object records the pages that are written. |
| `1 << 2` | `STABLE` | An option of `pager_create_memory`: a write to a page that is being written back waits until the writeback ends. It needs `TRACK_DIRTY`. |
| `1 << 1` | `CLONE_WRITE` | An option of `mem_clone`: the clone's handle can write. |
| `1 << 0` | `BELOW_4G` | An option of `mem_create_contiguous` and `mem_create_pinned`: every frame is below 4 GiB. |

The seals are bits of the word that `mem_seal` adds to. A seal is never removed, and only an anonymous object can have seals.

| Value | Name | Forbids |
|---|---|---|
| `1 << 0` | `SEAL_SEAL` | A later `mem_seal`. |
| `1 << 1` | `SEAL_SHRINK` | Making the object smaller. |
| `1 << 2` | `SEAL_GROW` | Making the object larger. |
| `1 << 3` | `SEAL_WRITE` | `mem_write`, a decommit, and mapping the object writable. |

### Limits

| Name | Value | Meaning |
|---|---|---|
| `MAX_SIZE` | `0x7FFFFFFEF000` bytes | The largest memory object: the size of the user address range. Larger sizes give `OUT_OF_RANGE`. |
| `MAX_PHYSICAL_PAGES` | 512 pages | The most pages that `mem_get_physical_pages` returns in one call. |
| `PAGE_ENTRY_COST` | 32 bytes | The kernel memory charged for each page that has a frame, for its entry in the object's page tree. |
| Alignment | 12 to 21 | The values of `align_log2` of `mem_create_contiguous`: 4 KiB to 2 MiB. |

### Information record

`object_get_info` with the topic `INFO_MEMORY` (4) writes `0x18` bytes for a memory object:

| Offset | Size | Field |
|---|---|---|
| `0x00` | 8 | Size in bytes |
| `0x08` | 4 | Kind, a value from the table above |
| `0x0C` | 4 | Options: `RESIZABLE`, and `TRACK_DIRTY` and `STABLE` for a paged object |
| `0x10` | 4 | Seals |
| `0x14` | 4 | Zero |

### Pager types

The operation codes of `pager_op`:

| Value | Name | Meaning |
|---|---|---|
| 1 | `OP_FAIL` | Marks the pages of the range that are not present as failed, so that an access to them returns `IO`. |
| 2 | `OP_EVICT` | Removes the pages of the range that are present, not dirty and not being written back. |
| 3 | `OP_WRITEBACK_BEGIN` | Starts a writeback of the dirty pages of the range. |
| 4 | `OP_WRITEBACK_END` | Ends a writeback of the exact range that it began, and makes the recorded pages clean. |
| 5 | `OP_WRITEBACK_ABORT` | Ends a writeback of the exact range that it began, and leaves the pages dirty. |
| 6 | `OP_DISCARD` | Removes the pages of the range that are present, dirty ones included. |

The packet that the kernel queues on the port of a paged object when a page is missing is 48 bytes long, in the byte order of the machine:

| Offset | Size | Field |
|---|---|---|
| `0x00` | 8 | The key that `pager_create_memory` was given. |
| `0x08` | 4 | The packet kind, `PACKET_PAGER` (3). |
| `0x0C` | 4 | The status, 0. |
| `0x10` | 4 | The command, `PAGER_READ` (1). |
| `0x18` | 8 | The byte offset of the missing page in the object, a multiple of 4096. |
| `0x20` | 8 | The length, 4096. |

The record that `pager_query_dirty` writes for each range of dirty pages is 16 bytes: a byte offset and a byte length, each a `u64`, both multiples of 4096.
