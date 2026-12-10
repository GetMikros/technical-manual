---
title: Objects and handles reference
description: The kernel has 17 object types, ten rights and a set of signals. This page lists them with the handle value layout, information records, limits and the operations on handles, signals and budgets.
---

## Overview

The operations that work on every object through its handle, `handle_close`, `handle_duplicate`, `handle_replace`, `object_get_info` and `object_signal`, the three operations of budgets, and the types, rights, signals and limits that they use. The syscalls are declared in `kernel/syscalls.yaml`. Before a handler runs, the generated dispatch checks every handle argument in the order of the arguments: it returns `BAD_HANDLE` for a value that is not a valid handle of the caller, then `WRONG_TYPE` for an object of another type than the entry names, when it names types, then `ACCESS_DENIED` for a missing right. An entry that accepts any object, as `object_signal` and `object_get_info` do, names no types, and those two calls check the type of the object in the handler. A dispatch error leaves everything unchanged, because the handler does not run. How objects and handles work is in [Objects and handles](index.md).

An output pointer, such as `out`, is prepared before the call changes anything. A pointer that does not lie in a mapped region of the caller's address space makes the call return `INVALID_ARGS`, and the kernel returns `NO_RESOURCES` or `NO_MEMORY` when it cannot make the memory writable. Neither changes handles, objects or budgets, but the pages of the output may stay writable and charged to the caller's budget.

## Operations

### `handle_close`

```text
handle_close(handle: Handle) -> Status
```

Syscall number 1.

| Field | Value |
|---|---|
| Parameters | `handle` is the handle to close. The value `HANDLE_INVALID` (0) is accepted without a check, and the call does nothing. |
| Rights | None. |
| Blocks | No. |
| Effects | The handle leaves the caller's handle table, and its slot can be used again. A thread that is blocked in a call that names the handle ends the call with `CANCELED`, and the waits that a port holds on the handle are canceled. The object is destroyed when nothing else refers to it, and then the work of destroying it happens after the table's lock is released. |

| Error | Returned when | State after |
|---|---|---|
| `BAD_HANDLE` | `handle` is not `HANDLE_INVALID` and is not a valid handle of the caller. A value of a closed handle is not valid. | Nothing changed. |

### `handle_duplicate`

```text
handle_duplicate(
    handle: Handle,
    rights: u32,
    out: *mut Handle,
) -> Status
```

Syscall number 2.

| Field | Value |
|---|---|
| Parameters | `rights` is the set of rights of the new handle. It is a subset of the rights of `handle`, or the value `SAME_RIGHTS`, which stands for all of them. `out` receives the new handle. |
| Rights | `DUPLICATE` on `handle`, checked by the dispatch. |
| Blocks | No. |
| Effects | A new handle to the same object is inserted into the caller's handle table, with `rights`. When no free slot is left in the table, a new slot is charged `SLOT_COST` to the caller's budget. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `out` is not in a mapped region, or `rights` is not a subset of the rights of `handle`. | Nothing changed. |
| `NO_RESOURCES` | The table holds `HANDLE_LIMIT` handles, or a new slot exceeds a limit of the budget. | Nothing changed. |
| `NO_MEMORY` | The kernel cannot allocate the slot. | Nothing changed. |

### `handle_replace`

```text
handle_replace(
    handle: Handle,
    rights: u32,
    out: *mut Handle,
) -> Status
```

Syscall number 3.

| Field | Value |
|---|---|
| Parameters | `rights` is the set of rights of the new handle, a subset of the rights of `handle` or `SAME_RIGHTS`. `out` receives the new handle. |
| Rights | None. The dispatch checks only that `handle` is valid. |
| Blocks | No. |
| Effects | `handle` leaves the table and a new handle to the same object with `rights` takes its slot. The new handle has the index of the old slot and the next generation, so its value differs from the old value. Waits through the old handle end as they do when a handle is closed. The new handle exists before the old one is dropped, so the object has a reference throughout, and nothing is charged. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `out` is not in a mapped region, or `rights` is not a subset of the rights of `handle`. | `handle` stays valid and nothing changed. |
| `NO_RESOURCES` or `NO_MEMORY` | The kernel cannot make the memory of `out` writable. | `handle` stays valid and nothing changed. |

### `object_get_info`

```text
object_get_info(
    handle: Handle,
    topic: u32,
    buf: *mut u8,
    len: u64,
    out_len: *mut u64,
) -> Status
```

Syscall number 4.

| Field | Value |
|---|---|
| Parameters | `topic` selects the record, as listed in [Types](#information-topics). `buf` receives the record and `len` is the capacity of `buf` in bytes. `out_len` receives the size of the record. |
| Rights | `INSPECT` on `handle`, checked by the dispatch. |
| Blocks | No. |
| Effects | The record is written to `buf`, and its size to `out_len`. Nothing else changes. |

| Error | Returned when | State after |
|---|---|---|
| `WRONG_TYPE` | `topic` is not defined for the type of the object. | Nothing is written. |
| `INVALID_ARGS` | `out_len` is not in a mapped region, or `len` is at least the size of the record and `buf` is not in a mapped region. | Nothing is written. |
| `BUFFER_TOO_SMALL` | `len` is below the size of the record. | The size of the record is written to `out_len`, and `buf` is not written. |
| `NO_RESOURCES` or `NO_MEMORY` | The kernel cannot allocate the list of `INFO_THREADS`, or cannot prepare the outputs. | Nothing is written. |

### `object_signal`

```text
object_signal(
    handle: Handle,
    clear: u32,
    set: u32,
) -> Status
```

Syscall number 48.

| Field | Value |
|---|---|
| Parameters | `clear` and `set` are sets of signals. Only `SIGNALED` and the user signals `USER0` to `USER7` can be in them. |
| Rights | `SIGNAL` on `handle`, checked by the dispatch. |
| Blocks | No. |
| Effects | The signals in `clear` are cleared and the signals in `set` are set on the event, in one step, and waits on the event see the change. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `clear` or `set` has a signal other than `SIGNALED` and the user signals. | Nothing changed. |
| `WRONG_TYPE` | The object is not an event. | Nothing changed. |

### `budget_create`

```text
budget_create(
    parent: Handle,
    kernel_limit: u64,
    page_limit: u64,
    out: *mut Handle,
) -> Status
```

Syscall number 5.

| Field | Value |
|---|---|
| Parameters | `parent` is a budget. `kernel_limit` is the limit of kernel memory in bytes and `page_limit` the limit of pages of the new budget. The value `UNLIMITED` (`u64::MAX`) means no limit. The limits of the child are not bounded by those of `parent`: a charge to the child must fit under the limit of every budget on its path, so the effective limit is the smallest. `out` receives a handle to the new budget. |
| Rights | `WRITE` on `parent`, and a handle of type `Budget`, checked by the dispatch. |
| Blocks | No. |
| Effects | A child budget of `parent` is created with no usage. It keeps `parent` alive. `BUDGET_COST` is charged to the budget of the caller, and released when the child is destroyed. The handle has the default rights of a budget and is charged to the caller's budget as a slot. |

| Error | Returned when | State after |
|---|---|---|
| `NO_RESOURCES` | `BUDGET_COST` exceeds a limit of the caller's budget, the handle table is full, or the slot exceeds a limit. | No budget is created. |
| `NO_MEMORY` | The kernel cannot allocate the budget or the slot. | No budget is created. |
| `INVALID_ARGS` | `out` is not in a mapped region. | No handle is inserted, and the new budget is destroyed. |

### `budget_set_limits`

```text
budget_set_limits(
    budget: Handle,
    kernel_limit: u64,
    page_limit: u64,
) -> Status
```

Syscall number 6.

| Field | Value |
|---|---|
| Parameters | `kernel_limit` and `page_limit` are the new limits, as for `budget_create`. |
| Rights | `MANAGE` on `budget`, and a handle of type `Budget`, checked by the dispatch. |
| Blocks | No. |
| Effects | Both limits are set. The limits are not compared with the usage: a budget whose usage is above a new limit keeps it. A charge succeeds only when the usage plus the charge is at most the limit, so while the usage is above a limit every charge of that kind fails. The call has no error of its own. |

### `budget_set_thresholds`

```text
budget_set_thresholds(
    budget: Handle,
    kernel_threshold: u64,
    page_threshold: u64,
) -> Status
```

Syscall number 7.

| Field | Value |
|---|---|
| Parameters | `kernel_threshold` and `page_threshold` are the usage at which the signal `OVER_THRESHOLD` is set, for kernel memory in bytes and for pages. The value `UNLIMITED` means never. |
| Rights | `MANAGE` on `budget`, and a handle of type `Budget`, checked by the dispatch. |
| Blocks | No. |
| Effects | Both thresholds are set, and `OVER_THRESHOLD` is set on the budget when its usage of either kind is at or above its threshold, and cleared otherwise. The signal follows the usage from then on. The call has no error of its own. |

## Types

### Object types

The value of `ObjectType` is what `object_get_info` returns in the basic record. The values run from 1.

| Value | Type | Default rights |
|---|---|---|
| 1 | `Process` | `DUPLICATE`, `TRANSFER`, `MAP`, `WAIT`, `SIGNAL`, `MANAGE`, `INSPECT` |
| 2 | `Thread` | `DUPLICATE`, `TRANSFER`, `WAIT`, `SIGNAL`, `MANAGE`, `INSPECT` |
| 3 | `MemoryObject` | `DUPLICATE`, `TRANSFER`, `READ`, `WRITE`, `EXECUTE`, `MAP`, `INSPECT` |
| 4 | `Channel` | `DUPLICATE`, `TRANSFER`, `READ`, `WRITE`, `WAIT`, `INSPECT` |
| 5 | `Event` | `DUPLICATE`, `TRANSFER`, `WAIT`, `SIGNAL`, `INSPECT` |
| 6 | `Port` | `DUPLICATE`, `TRANSFER`, `READ`, `WRITE`, `WAIT`, `INSPECT` |
| 7 | `Timer` | `DUPLICATE`, `TRANSFER`, `WRITE`, `WAIT`, `INSPECT` |
| 8 | `Interrupt` | `DUPLICATE`, `TRANSFER`, `WRITE`, `WAIT`, `INSPECT` |
| 9 | `Resource` | `DUPLICATE`, `TRANSFER`, `MANAGE`, `INSPECT` |
| 10 | `Log` | `DUPLICATE`, `TRANSFER`, `READ`, `WRITE`, `MANAGE`, `INSPECT` |
| 11 | `Budget` | `DUPLICATE`, `TRANSFER`, `WRITE`, `WAIT`, `MANAGE`, `INSPECT` |
| 12 | `LogReader` | `DUPLICATE`, `TRANSFER`, `READ`, `WAIT`, `INSPECT` |
| 13 | `Pager` | `DUPLICATE`, `TRANSFER`, `MANAGE`, `INSPECT` |
| 14 | `Timeline` | `DUPLICATE`, `TRANSFER`, `READ`, `WAIT`, `SIGNAL`, `INSPECT` |
| 15 | `Stream` | `DUPLICATE`, `TRANSFER`, `READ`, `WRITE`, `WAIT`, `INSPECT` |
| 16 | `Bti` | `DUPLICATE`, `TRANSFER`, `MANAGE`, `INSPECT` |
| 17 | `Pmt` | `MANAGE`, `INSPECT` |

The default rights are those of the handle that the call creating the object returns. Physical, contiguous and pinned memory objects have `DUPLICATE`, `TRANSFER`, `READ`, `WRITE`, `MAP`, `MANAGE` and `INSPECT` instead.

### Rights

| Value | Name |
|---|---|
| `1 << 0` | `DUPLICATE` |
| `1 << 1` | `TRANSFER` |
| `1 << 2` | `READ` |
| `1 << 3` | `WRITE` |
| `1 << 4` | `EXECUTE` |
| `1 << 5` | `MAP` |
| `1 << 6` | `WAIT` |
| `1 << 7` | `SIGNAL` |
| `1 << 8` | `MANAGE` |
| `1 << 9` | `INSPECT` |
| `0x3FF` | `ALL`, every right that is defined. |
| `0x80000000` | `SAME_RIGHTS`, which stands for the rights of the source handle where a call takes rights. |

### Signals

A signal is a bit of a 32-bit word of the object. An object can have only the signals of its type, and a call that sets another one leaves it clear.

| Value | Name | Set on |
|---|---|---|
| `1 << 0` | `READABLE` | A channel, a stream, a log reader or a port, while a message or a record can be read. |
| `1 << 1` | `WRITABLE` | A channel or a stream, while it can be written. |
| `1 << 2` | `PEER_CLOSED` | A channel or a stream, when its peer is dropped. |
| `1 << 3` | `SIGNALED` | An event, a timer or an interrupt. |
| `1 << 4` | `TERMINATED` | A process or a thread that has terminated. |
| `1 << 5` | `SUSPENDED` | A process or a thread that is suspended. |
| `1 << 6` | `OVER_THRESHOLD` | A budget whose usage is at or above a threshold. |
| `1 << 7` | `CONTINUED` | A process that a `CONT` signal resumed, until it stops again. |
| `1 << 8` | `UNREFERENCED` | A paged memory object, while no handle without the right `MANAGE` refers to it. |
| `0xFF << 24` | `USER0` to `USER7` | An event, by `object_signal`. |

An object of another type than those named has no signals. A process has `TERMINATED`, `SUSPENDED` and `CONTINUED`, a thread `TERMINATED` and `SUSPENDED`, and a user can set and clear signals of an event only.

### Handles

| Name | Value | Meaning |
|---|---|---|
| `HANDLE_INVALID` | 0 | The handle value that refers to nothing. |
| `HANDLE_LIMIT` | 65536 handles | The most handles that one handle table holds. A handle beyond it is refused with `NO_RESOURCES`. |
| `GENERATION_BITS` | 8 | The low bits of a handle value that hold the generation of its slot. |
| `SLOT_COST` | The size of a slot plus the size of a `u32` | The kernel memory that a new slot of a handle table is charged to a budget. A slot that was used before is reused without a charge. |

A handle value is `(index + 1) << 8 | generation`, where `index` is the index of the slot in the table of the process and `generation` is the generation of the slot, a number from 0 to 255. A slot gets the next generation each time its handle is removed, and the generation wraps from 255 to 0. A value whose slot is empty, out of range or of another generation is not valid, so a stale handle is refused until its slot has had 256 more handles removed.

### Names

| Name | Value | Meaning |
|---|---|---|
| `NAME_MAX` | 32 bytes | The longest name of an object that has one. A longer name, or one that is not UTF-8, is refused with `INVALID_ARGS`. |

### Information topics

`object_get_info` writes a record of at most `0x40` bytes for these topics, except for the list of threads. Each topic is defined for the types in its row.

| Value | Topic | Types | Size |
|---|---|---|---|
| 1 | `INFO_BASIC` | Every type | 24 bytes |
| 2 | `INFO_PROCESS` | `Process` | `0x28` bytes |
| 3 | `INFO_THREAD` | `Thread` | `0x18` bytes |
| 4 | `INFO_MEMORY` | `MemoryObject` | `0x18` bytes |
| 5 | `INFO_RESOURCE` | `Resource` | `0x18` bytes |
| 6 | `INFO_BUDGET` | `Budget` | `0x38` bytes |
| 7 | `INFO_THREADS` | `Process` | A list of the 8-byte IDs of the threads of the process that are not dead, charged to the caller's budget while the call runs |

The basic record:

| Offset | Size | Field |
|---|---|---|
| 0 | 8 | Object ID, `koid` |
| 8 | 8 | Related object ID: for a channel endpoint the ID of its peer, 0 when the peer is gone, and for a thread the ID of its process. 0 for every other type. |
| 16 | 4 | Type, an `ObjectType` value |
| 20 | 4 | The rights of the handle that `object_get_info` was called with |

The budget record, in the byte order of the machine, which is little-endian on x86-64:

| Offset | Size | Field |
|---|---|---|
| `0x00` | 8 | Limit of kernel memory in bytes |
| `0x08` | 8 | Kernel memory in use |
| `0x10` | 8 | Limit of pages |
| `0x18` | 8 | Pages in use |
| `0x20` | 4 | The number of processes that belong to the budget |
| `0x24` | 4 | Zero |
| `0x28` | 8 | Threshold of kernel memory |
| `0x30` | 8 | Threshold of pages |

The records of the other topics are defined with their objects.

### Budgets

| Name | Value | Meaning |
|---|---|---|
| `UNLIMITED` | `u64::MAX` | The limit or the threshold that never takes effect. |
| `BUDGET_COST` | The size of a budget | The kernel memory that a budget is charged to the budget that created it. |

A budget counts two kinds of usage, kernel memory in bytes and pages. A charge goes to the budget and to every ancestor of it, and it succeeds only when it fits under every limit on that path. A charge that does not fit fails with `NO_RESOURCES` and changes no budget.
