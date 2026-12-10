---
title: Pager
description: A paged memory object gets its pages from a pager process. This page explains the page request protocol, supplying and lending, dirty tracking and writeback, revocation, and the operations on pagers.
---

## Overview

A paged memory object is a memory object whose pages are not made by the kernel but supplied by a pager, a process that holds a pager object. When a page that the object does not have is needed, the kernel queues a request on the port that the object names and waits for the pager to answer. The pager supplies the page, lends it, fails it or revokes the object, and the kernel wakes the waiters.

The mechanism depends on [memory objects](index.md), on a port that receives the requests, and on the pager object, which names the objects that it serves. A pager can also track which pages are written and write them back. The types, the operation codes and the packet layout are in the [reference](reference.md#pager-types).

## Model

### The pager and its objects

A pager is an object. It holds a list of the paged objects that it serves, and the objects hold only its ID. A paged object has a port, which it holds weakly, a key, and a pager ID. The pager object can be destroyed before its objects: they then fail every page that they do not have.

The calls that manage a paged object, `pager_supply`, `pager_lend`, `pager_op`, `pager_query_dirty` and `pager_revoke`, need `MANAGE` on the pager and name an object that the pager serves, and a pager that is not the object's pager gets `ACCESS_DENIED`. A paged object starts out unreferenced, and its handle from `pager_create_memory` has `MANAGE` and `WAIT`, so that the pager can wait for the signal `UNREFERENCED` without that handle counting as a use of the object.

### Page requests

A page of a paged object is absent, requested, present or failed. When a thread needs an absent page, by a fault on a mapping or by a read or a write of the kernel, the kernel does these things, under the locks of the object. The statuses below are what `mem_read`, `mem_write` and the kernel's own copies get. A thread that faults on a mapping gets an exception instead of a status.

1. It marks the page requested. When the page is requested already, it waits for the pager that was asked.
2. It registers the thread as a waiter of the page, charging the wait to the thread's process.
3. It queues a packet on the object's port, with the key, the byte offset of the page and the length of a page.
4. It sleeps until a wake, without a deadline, and then looks at the page again.

A packet is charged to the budget of the object until the pager reads it, and the waiting thread's process pays only for the record of its wait while it waits. The pager reads the packet from the port and answers with `pager_supply`, `pager_lend` or `pager_op` with `OP_FAIL`. A page that the pager fails is failed, and an access to it returns `IO` until the pager supplies it. A request that cannot be queued fails the page too, and the waiter gets `IO`, unless the budget of the object refuses the charge of the packet: then the request is withdrawn and the waiter gets `NO_RESOURCES`. A packet that is queued counts against the port's total of packets.

### Supply and lend

`pager_supply` moves frames from an anonymous source object into the paged object. The source's pages that have no frame are committed first, so an absent source page supplies a frame of zeros. The frames leave the source, whose pages are decommitted, and belong to the paged object, but they stay charged to the budget of the source. A page of the paged object that is present already, or for which the kernel cannot allocate its bookkeeping, takes nothing, and the frame that was meant for it is freed. `pager_lend` keeps the frames in the source and records one more use of each: the pages of the paged object are shared with the source, present and clean, and it skips the pages that are present already. A lent frame is freed only when its last use ends. A write to a lent source page goes in place and the paged object sees it, unless a clone also uses the frame, and then a copy or a move of the group of users goes first.

Both calls wait until no kernel copy holds a frame of the source object, and both refuse a source that is not anonymous, a source that has `SEAL_WRITE` and a revoked object. A page that is supplied or lent wakes the threads that wait for it. When the kernel cannot allocate the bookkeeping for a page, both calls go on and return success: the page stays absent, and the pager has to supply it again.

### Dirty tracking and writeback

An object created with `TRACK_DIRTY` records the pages that are written. `pager_query_dirty` reports the ranges of dirty pages, in pieces, so the result is not a snapshot of one instant. A writeback is how a pager writes dirty pages out. `OP_WRITEBACK_BEGIN` records the dirty pages of a range, and the writeback stays open until the pager ends it with `OP_WRITEBACK_END`, which makes the recorded pages clean when they were not written since, or with `OP_WRITEBACK_ABORT`, which leaves them dirty. A write to a page that a writeback recorded is noted. In an object created with `STABLE`, a write to such a page waits until the writeback ends, so that the contents that the pager writes out do not change under it.

### Revocation and a pager that is gone

`pager_revoke` takes the object away from its users. It waits until no kernel copy holds a frame and no supply is under way, marks the object revoked, unmaps all its pages and wakes every waiter. Afterwards every access to the object returns `ACCESS_DENIED`, including pages that are present, and so does a supply or a lend into it. The frames are not freed by the revocation.

When the pager object is destroyed, each object that it served is told, and fails the pages that it does not have: a waiter and every later access to such a page return `IO`. The pages that are present stay, except that a write to a present page that a writeback has recorded, in an object with `STABLE`, returns `IO`, because it would wait for a writeback that can no longer end. The object is not revoked.

## Operations

### `pager_create`

```text
pager_create(options: u32, out: *mut Handle) -> Status
```

Syscall number 77.

| Field | Value |
|---|---|
| Parameters | `options` must be 0. `out` receives the handle. |
| Rights | No handle argument. |
| Blocks | No. |
| Effects | A pager object. Its record is charged to the budget of the caller and released when it is destroyed. The handle has `DUPLICATE`, `TRANSFER`, `MANAGE` and `INSPECT`. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `options` is not 0, or `out` is not in a mapped region. | No pager is made. |
| `NO_RESOURCES` or `NO_MEMORY` | The charge exceeds a limit, or the kernel cannot allocate the pager or the slot. | No pager is made. |

### `pager_create_memory`

```text
pager_create_memory(
    pager: Handle,
    port: Handle,
    key: u64,
    size: u64,
    options: u32,
    out: *mut Handle,
) -> Status
```

Syscall number 78.

| Field | Value |
|---|---|
| Parameters | `key` is a value that the kernel puts in every packet of this object. `size` is a multiple of 4096, from 4096 to `MAX_SIZE`. `options` is a set of `RESIZABLE`, `TRACK_DIRTY` and `STABLE`, and `STABLE` needs `TRACK_DIRTY`. `out` receives the handle. |
| Rights | `MANAGE` on `pager`, and `WRITE` on `port`, which must be a port, checked by the dispatch. |
| Blocks | No. |
| Effects | A paged memory object with no pages. It is charged to the caller's budget, with its entry in the pager's list, and it starts unreferenced. The handle has the default rights of a memory object and `WAIT` and `MANAGE`. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `size` is not a multiple of 4096, `out` is not in a mapped region, `options` has another bit, or has `STABLE` without `TRACK_DIRTY`. | No object is made. |
| `OUT_OF_RANGE` | `size` is 0 or above `MAX_SIZE`. | No object is made. |
| `NO_RESOURCES` or `NO_MEMORY` | The charge exceeds a limit, or the kernel cannot allocate the object, its entry or the slot. | No object is made. |

### `pager_supply`

```text
pager_supply(
    pager: Handle,
    mem: Handle,
    offset: u64,
    len: u64,
    source: Handle,
    source_offset: u64,
) -> Status
```

Syscall number 79.

| Field | Value |
|---|---|
| Parameters | `offset` and `len` are a range of pages of `mem`, and `source_offset` is the first page of the range of `source` that supplies it. All three are multiples of 4096. |
| Rights | `MANAGE` on `pager`, no right on `mem`, and `READ` and `WRITE` on `source`, checked by the dispatch. |
| Blocks | Yes, while a kernel copy holds a frame of the source object. |
| Effects | The pages of the range of `source` that have no frame are committed, and then the frames of the range move to the pages of `mem`, which become present. A page of `mem` that is present already, or for which the kernel cannot make room, is not replaced, and its frame is freed. The range of `source` stays decommitted. Threads that wait for the pages wake. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_SUPPORTED` | `mem` is not a paged object, or `source` is not anonymous. | Nothing changed. |
| `ACCESS_DENIED` | `pager` is not the pager of `mem`, `source` has `SEAL_WRITE`, or `mem` is revoked. | Nothing changed. |
| `INVALID_ARGS` | `offset`, `len` or `source_offset` is not a multiple of 4096. | Nothing changed. |
| `OUT_OF_RANGE` | A range is not inside its object. | Nothing changed. |
| `NO_RESOURCES` or `NO_MEMORY` | The kernel cannot commit the pages of the source, or allocate the list that it works with. | The pages supplied before stay supplied. A page for which the kernel cannot make room is skipped without an error. |

### `pager_lend`

```text
pager_lend(
    pager: Handle,
    mem: Handle,
    offset: u64,
    len: u64,
    source: Handle,
    source_offset: u64,
) -> Status
```

Syscall number 111.

| Field | Value |
|---|---|
| Parameters | As for `pager_supply`. |
| Rights | As for `pager_supply`. |
| Blocks | Yes, while a kernel copy holds a frame of the source object, and while its pages are changing. |
| Effects | The pages of `mem` are present, clean and shared with the pages of `source`, which stay where they are. A page of `mem` that is present already is skipped. The source's pages become shared. Threads that wait for the pages wake. |

The errors are those of `pager_supply`, and the checks come in this order: `mem` is not a paged object, `source` is not anonymous, `source` has `SEAL_WRITE`, `mem` is revoked, the alignment, and the ranges. A misaligned call on a revoked object therefore returns `ACCESS_DENIED`. The pages lent before an error stay lent. The source's pages stay marked shared after the unused frames are released.

### `pager_op`

```text
pager_op(
    pager: Handle,
    mem: Handle,
    op: u32,
    offset: u64,
    len: u64,
) -> Status
```

Syscall number 80.

| Field | Value |
|---|---|
| Parameters | `op` is a value from the [operation codes](reference.md#pager-types). `offset` and `len` are a range of pages, multiples of 4096. |
| Rights | `MANAGE` on `pager`, and no right on `mem`. |
| Blocks | For `OP_DISCARD`, `OP_EVICT` and `OP_WRITEBACK_BEGIN`, while a kernel copy holds a frame of the object. `OP_WRITEBACK_BEGIN` also waits while a discard covers the range. |
| Effects | As the table of codes says. `OP_FAIL` wakes the threads that wait for the pages, and `OP_WRITEBACK_END` and `OP_WRITEBACK_ABORT` wake the threads that wait for a stable page. A page that `OP_FAIL` cannot record as failed is not failed: its request is forgotten, and the access that waited returns `IO` and asks again the next time. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `offset` or `len` is not a multiple of 4096. | Nothing changed. |
| `NOT_SUPPORTED` | `mem` is not a paged object. | Nothing changed. |
| `ACCESS_DENIED` | `pager` is not the pager of `mem`. | Nothing changed. |
| `INVALID_ARGS` | `op` is not from 1 to 6. | Nothing changed. |
| `OUT_OF_RANGE` | The range is not inside the object. | Nothing changed. |
| `NOT_SUPPORTED` | A writeback code is used on an object without `TRACK_DIRTY`. | Nothing changed. |
| `BAD_STATE` | `OP_DISCARD` on a range that a writeback is recording or has recorded. `OP_WRITEBACK_BEGIN` on a range that overlaps an open writeback. `OP_WRITEBACK_END` or `OP_WRITEBACK_ABORT` for a range that no open writeback has exactly, or that is still recording or ending. | Nothing changed. |
| `NO_RESOURCES` or `NO_MEMORY` | The kernel cannot reserve or charge what the operation needs. | For `OP_FAIL`, the pages before the first without room stay failed. For `OP_WRITEBACK_BEGIN`, the writeback is cancelled. |

### `pager_query_dirty`

```text
pager_query_dirty(
    pager: Handle,
    mem: Handle,
    offset: u64,
    len: u64,
    out: *mut u8,
    cap: u64,
    count: *mut u64,
) -> Status
```

Syscall number 81.

| Field | Value |
|---|---|
| Parameters | `offset` and `len` are a range of pages, multiples of 4096. `cap` is the most ranges that the call reports. `out` receives the ranges, 16 bytes each, as [Pager types](reference.md#pager-types) says, and `count` receives their number. |
| Rights | `MANAGE` on `pager`, and no right on `mem`. |
| Blocks | No. |
| Effects | Nothing changes. The kernel scans the range in steps and may be preempted between them, so the result is not a snapshot of one instant. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `offset` or `len` is not a multiple of 4096, `count` is not in a mapped region, or `out` cannot hold the ranges found. | Nothing is written. |
| `NOT_SUPPORTED` | `mem` is not a paged object, or has no `TRACK_DIRTY`. | Nothing is written. |
| `ACCESS_DENIED` | `pager` is not the pager of `mem`. | Nothing is written. |
| `OUT_OF_RANGE` | The range is not inside the object. | Nothing is written. |
| `NO_RESOURCES` or `NO_MEMORY` | The kernel cannot charge or allocate the list. | Nothing is written. |

### `pager_revoke`

```text
pager_revoke(pager: Handle, mem: Handle) -> Status
```

Syscall number 82.

| Field | Value |
|---|---|
| Parameters | None beyond the handles. |
| Rights | `MANAGE` on `pager`, and no right on `mem`. |
| Blocks | Yes, until no kernel copy holds a frame of the object and no supply moves frames. |
| Effects | The object is revoked, as [Revocation](#revocation-and-a-pager-that-is-gone) says. All its pages are unmapped, and every thread that waits for it wakes and returns `ACCESS_DENIED`. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_SUPPORTED` | `mem` is not a paged object. | Nothing changed. |
| `ACCESS_DENIED` | `pager` is not the pager of `mem`. | Nothing changed. |

## Behavior

### A fault on an absent page

```mermaid
sequenceDiagram
    participant T as Thread
    participant K as Kernel
    participant P as Port
    participant G as Pager
    T->>K: access to a page that is absent
    K->>K: mark the page requested, register the waiter
    K->>P: packet with the key and the offset
    K->>T: the thread sleeps
    G->>P: read the packet
    alt the pager supplies or lends the page
        G->>K: pager_supply or pager_lend
        K->>T: wake, the access goes on
    else the pager fails the page
        G->>K: pager_op with OP_FAIL
        K->>T: wake, the access returns IO
    else the pager revokes the object
        G->>K: pager_revoke
        K->>T: wake, the access returns ACCESS_DENIED
    else the pager is destroyed
        K->>T: wake, the access returns IO
    end
```

When the budget of the object refuses the charge of the packet, the kernel withdraws the request and the access returns `NO_RESOURCES`. When the packet cannot be queued for any other reason, including a port that is gone, the page is failed and the access returns `IO` until a supply. A wait also ends when the thread is asked to exit, with `INTERRUPTED`, and a thread that is dead gets `IO`. A mapped access that fails faults instead of returning a status.

### A writeback

The pager calls `pager_query_dirty` to find dirty ranges, `OP_WRITEBACK_BEGIN` on a range to record its dirty pages, writes the pages out, and ends the writeback with `OP_WRITEBACK_END`. A page that was written after it was recorded stays dirty. A pager that fails to write the pages calls `OP_WRITEBACK_ABORT`, which leaves them dirty.

## Implementation

A paged object keeps, besides the record of a memory object, the pager's ID, the weak reference to the port, the key, the state of its pages, the revoked flag, the origin of each frame, the open writebacks by byte range and the count of uses. The state of the pages knows, for each page, whether it is requested, failed, dirty and recorded by a writeback. The kernel keeps the waiters of all paged objects in one list, by the object's ID and the thread's ID, and a wake visits it in steps, so that it does not hold the lock long.

The origin of a frame says whether the frame was supplied, which stays charged to the source's budget, or lent, which is counted as one more use.

## Invariants

- A page is in one of four states: absent, requested, present or failed, and it is requested once at a time.
- A frame that a pager lent is freed only when its last use ends.
- A revoked object stays revoked, and the revocation does not free its frames.
- A writeback is identified by its exact range, and two open writebacks never overlap.
- A thread that waits for a page sleeps without a deadline. What ends its wait is an answer from the pager's side, a supply, a lend, a failure, a revocation or the end of the pager, or a request of the thread to exit.

Deliberately absent: a deadline on a page request, and a retry of a failed page without a supply.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The pager never answers | The pager process hangs or does not read its port | The threads that need the page sleep without a deadline. | Destroy the pager or revoke the object, which wakes them. |
| The pager fails a page | `OP_FAIL` | The access returns `IO`, and later accesses too, until a supply. | The pager supplies the page. |
| The pager is gone | The pager object is destroyed | The pages that are not present fail with `IO`. The present pages stay, but a write to a recorded page of a `STABLE` object returns `IO`. | Make a new object. |
| The object is revoked | `pager_revoke` | Every access returns `ACCESS_DENIED`. | None: revocation is permanent. |
| The port is gone | Every handle of the port was closed | The request fails the page, and the access returns `IO` until a supply. | Supply the page, or make the object again with a live port. |
| A packet cannot be queued | The charge of the packet exceeds a limit of the object's budget, or the kernel cannot allocate room for it | When the cause is the limit, the request is withdrawn and the access returns `NO_RESOURCES`. For any other cause the page is failed and the access returns `IO` until a supply. | Try again later, or supply the page. |
| A writeback cannot start | An open writeback overlaps the range, or a discard covers it | `BAD_STATE`, or a wait for the discard. | End the open writeback first. |

## Security considerations

- Only the holder of `MANAGE` on the pager can supply, lend, fail, discard, write back and revoke the pages of the objects that it serves, and a pager cannot act on an object of another pager.
- A paged object is always charged to a budget, and the packet of a request is charged to that budget until the pager reads it, so a process cannot make the kernel queue unbounded requests without paying.
- A page that a pager supplies or lends comes from an anonymous source that the pager can write, and a source with `SEAL_WRITE` is refused, so a sealed object cannot move or share its frames into a paged object.
- A thread that waits for a pager that never answers waits for ever. A holder of `MANAGE` on the pager can end the wait with `pager_revoke`, and destroying the pager ends it too.
