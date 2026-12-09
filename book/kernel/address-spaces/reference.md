---
title: Address spaces reference
description: The operations that map, unmap and protect memory in an address space and that read and write another process's memory, with the map options, permissions and limits.
---

## Overview

The operations that change the regions of a process's address space, `vm_map`, `vm_unmap`, `vm_protect` and `vm_set_inheritance`, and the two that read and write the memory of another process, `process_read_memory` and `process_write_memory`. The syscalls are declared in `kernel/syscalls.yaml` with the rights of each handle argument. Before a handler runs, the generated dispatch checks the handle arguments, as [Objects and handles](../objects/reference.md#overview) says, and a dispatch error leaves everything unchanged. An output pointer is prepared before the call changes anything, as that page says too.

The calls name the address space through a handle to its process, so a process can change the address space of another process whose handle it holds with the right `MAP`. Charges for the regions go to the budget of the caller. How address spaces work is in [Address spaces](index.md). The futex calls are in the chapter on waiting.

## Operations

### `vm_map`

```text
vm_map(
    process: Handle,
    options: u32,
    addr: u64,
    mem: Handle,
    offset: u64,
    len: u64,
    out_addr: *mut u64,
) -> Status
```

Syscall number 20.

| Field | Value |
|---|---|
| Parameters | `options` is a set of permissions, an inheritance value and flags, as listed in [Types](#map-options). `addr` is the address to map at with `SPECIFIC`, a multiple of 4096, and otherwise 0. `offset` is the byte offset in the memory object, a multiple of 4096. `len` is the length in bytes, not 0 and rounded up to whole pages. `out_addr` receives the address of the new region. |
| Rights | `MAP` on `process` and `MAP` on `mem`, checked by the dispatch. The handler also needs `READ` on `mem` for the permission `PERM_READ`, `WRITE` for `PERM_WRITE` and `EXECUTE` for `PERM_EXECUTE`. |
| Blocks | While another thread is removing regions in the range, which ends when that removal ends. |
| Effects | A region of `len` rounded up bytes is added to the address space of `process`, which shows the part of `mem` that starts at `offset` with the permissions of `options`. No page is mapped yet: the pages enter the page tables when they are first used. The region remembers the permissions that the rights of the handle `mem` allow, which `vm_protect` cannot exceed. The region is charged `REGION_COST` to the caller's budget, and it is recorded in the memory object, so that the object can drop its pages from the page tables when it changes. Without `SPECIFIC` the kernel chooses the address, as [Placement](index.md#placement) says. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `options` has a bit that is not defined. A permission `WRITE` or `EXECUTE` is set without `READ`. `WRITE` and `EXECUTE` are both set and the process does not allow it. The inheritance value is 3. `SPECIFIC` and `BELOW_4G` are both set. `SPECIFIC` is set and `addr` is not a multiple of 4096, or `SPECIFIC` is clear and `addr` is not 0. `offset` is not a multiple of 4096. `len` is 0. | Nothing changed. |
| `ACCESS_DENIED` | The handle `mem` lacks a right that a permission of `options` needs. | Nothing changed. |
| `OUT_OF_RANGE` | `offset` plus `len` is not inside the memory object. | Nothing changed. |
| `ACCESS_DENIED` | The memory object is a revoked paged object, or `options` has `PERM_WRITE` and the object has `SEAL_WRITE`. | Nothing changed. |
| `INVALID_ARGS` | `out_addr` is not in a writable mapped region, or `len` rounded up overflows. | Nothing changed. |
| `NO_RESOURCES` or `NO_MEMORY` | The kernel cannot make the memory of `out_addr` writable. | Nothing changed. |
| `OUT_OF_RANGE` | `SPECIFIC` is set and the range is not inside the user address range, or the rounded length is above the size of the user address range. | Nothing changed. |
| `NO_RESOURCES` | `REGION_COST` exceeds a limit of the caller's budget. | Nothing changed. |
| `ACCESS_DENIED` | The object was revoked or sealed after the first check. | Nothing changed. |
| `BAD_STATE` | The process whose address space it is has begun to terminate. | Nothing changed. |
| `NO_MEMORY` | Without `SPECIFIC`, no free range of that length exists in the user address range, or below 4 GiB with `BELOW_4G`. Or the kernel cannot allocate the bookkeeping of the region. | Nothing changed. |
| `OUT_OF_RANGE` | The range, chosen or given, is not inside the user address range. | Nothing changed. |
| `ALREADY_EXISTS` | `SPECIFIC` is set and the range overlaps a region. | Nothing changed. |

### `vm_unmap`

```text
vm_unmap(process: Handle, addr: u64, len: u64) -> Status
```

Syscall number 21.

| Field | Value |
|---|---|
| Parameters | `addr` is a multiple of 4096. `len` is a length in bytes, not 0, rounded up to whole pages. |
| Rights | `MAP` on `process`, checked by the dispatch. |
| Blocks | No. It does its work in steps of 512 regions and yields between them. |
| Effects | The part of the range that lies in the user address range is removed from the regions. A region that extends beyond the range is cut, and the part inside goes. A part of the range that is in no region is skipped without an error, and a range that lies wholly outside the user address range, or whose end overflows, succeeds without doing anything. The translations of the removed pages are dropped in every address space and on every processor that uses it, and only then are the regions released, with their charges. A region that a cut adds is charged `REGION_COST` to the caller's budget. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `addr` is not a multiple of 4096, or `len` is 0. | Nothing changed. |
| `NO_RESOURCES` | A cut adds a region and its charge exceeds a limit of the caller's budget. | Nothing changed. |
| `NO_MEMORY` | The kernel cannot allocate the room for the cuts. | Nothing changed. |

### `vm_protect`

```text
vm_protect(
    process: Handle,
    options: u32,
    addr: u64,
    len: u64,
) -> Status
```

Syscall number 63.

| Field | Value |
|---|---|
| Parameters | `options` is a set of the permissions `PERM_READ`, `PERM_WRITE` and `PERM_EXECUTE` and nothing else. `addr` is a multiple of 4096. `len` is a length in bytes, not 0, rounded up to whole pages. |
| Rights | `MAP` on `process`, checked by the dispatch. |
| Blocks | No. It works in steps of 512 regions and yields between them. |
| Effects | Every region in the range gets the permissions, and a region that extends beyond the range is cut first. The translations of the whole range are dropped, so that the next access enters the pages again with the new permissions. A region that a cut adds is charged to the caller's budget. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `options` has a bit other than the three permissions, `WRITE` or `EXECUTE` is set without `READ`, both are set and the process does not allow it, `addr` is not a multiple of 4096, or `len` is 0. | Nothing changed. |
| `NOT_FOUND` | The range is not inside the user address range, or a page of the range is in no region. | Nothing changed. |
| `ACCESS_DENIED` | A region of the range cannot have the permissions: they are beyond what the handle used for the mapping allowed, or the object is revoked, or `PERM_WRITE` is asked and the object has `SEAL_WRITE`. | Nothing changed. |
| `NO_RESOURCES` or `NO_MEMORY` | A cut cannot be charged or allocated. | Nothing changed. |
| `ACCESS_DENIED` | A region that was accepted by the check no longer accepts the permissions when its turn comes, because the object was sealed or revoked meanwhile. | The other regions of the range have the new permissions, and that region keeps its old ones. |

### `vm_set_inheritance`

```text
vm_set_inheritance(
    process: Handle,
    addr: u64,
    len: u64,
    inheritance: u32,
) -> Status
```

Syscall number 22.

| Field | Value |
|---|---|
| Parameters | `inheritance` is 0, 1 or 2. `addr` is a multiple of 4096. `len` is a length in bytes, not 0, rounded up to whole pages. |
| Rights | `MAP` on `process`, checked by the dispatch. |
| Blocks | No. It works in steps and yields between them. |
| Effects | The regions in the range get the inheritance value, and a region that extends beyond the range is cut first, with the new region charged to the caller's budget. The kernel records the value and does not use it: nothing in the kernel reads the inheritance of a region. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `addr` is not a multiple of 4096, `len` is 0, or `inheritance` is above 2. | Nothing changed. |
| `NOT_FOUND` | A page of the range is in no region, or in a region that is being removed. | Nothing changed. |
| `NO_RESOURCES` or `NO_MEMORY` | A cut cannot be charged or allocated. | Nothing changed. |

### `process_read_memory`

```text
process_read_memory(
    process: Handle,
    addr: u64,
    buf: *mut u8,
    len: u64,
) -> Status
```

Syscall number 89.

| Field | Value |
|---|---|
| Parameters | `addr` is an address in the address space of `process`, and need not be aligned. `buf` receives `len` bytes. |
| Rights | `MANAGE` on `process`, checked by the dispatch. |
| Blocks | Only inside the waits for the pages of a paged memory object, as [Pager](../memory-objects/pager.md#page-requests) says. |
| Effects | The bytes of the range of `process` are copied to `buf`. A `len` of 0 succeeds for any `addr`. The state of the threads of `process` is not looked at, and the permissions of the regions are not looked at beyond the check below: a region that is mapped without any permission is refused. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | A part of the range is backed by a revoked paged object. | Nothing is written. |
| `NOT_FOUND` | A byte of the range is in no region, or in a region that is being removed, or in a region mapped without any permission. | Nothing is written. |
| `NOT_SUPPORTED` | A part of the range is backed by a physical memory object. | Nothing is written. |
| `INVALID_ARGS` | `buf` is not in a writable region of the caller. | Nothing is written. |
| `NO_RESOURCES` or `NO_MEMORY` | The kernel cannot charge or allocate what it needs for the copy. | Nothing is written. |
| `IO` | A paged object fails a page. | Nothing is written. |

### `process_write_memory`

```text
process_write_memory(
    process: Handle,
    addr: u64,
    buf: *const u8,
    len: u64,
) -> Status
```

Syscall number 90.

| Field | Value |
|---|---|
| Parameters | `addr` is an address in the address space of `process`. `buf` holds `len` bytes. |
| Rights | `MANAGE` on `process`, checked by the dispatch. |
| Blocks | Only inside the waits for the pages of a paged memory object. |
| Effects | A `len` of 0 succeeds for any `addr`. The bytes of `buf` are copied into the memory of `process`, through the direct map, so the write ignores the permissions of the regions: it needs only that the handle used for the mapping could write, which the region's maximum permissions record, and that the object has no `SEAL_WRITE`. It does not change a translation. The caller's buffer is held whole before the first byte is written, so reading it cannot fail halfway. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | A part of the range is backed by a revoked paged object, or a region's maximum permissions lack `PERM_WRITE`, or an object has `SEAL_WRITE`. | Nothing is written. |
| `NOT_FOUND` | A byte of the range is in no region, or in a region that is being removed, or in a region mapped without any permission. | Nothing is written. |
| `NOT_SUPPORTED` | A part of the range is backed by a physical memory object. | Nothing is written. |
| `INVALID_ARGS` | `buf` is not in the user address range of the caller, or a page of it is in no region of the caller. | Nothing is written. |
| `OUT_OF_RANGE` | A part of the range lies beyond the end of its memory object. | Nothing is written. |
| `NO_RESOURCES` or `NO_MEMORY` | The kernel cannot charge or allocate what it needs. | Nothing is written. |

## Types

### Map options

The `options` of `vm_map` is a set of these bits, in the low bits of the word. Bits that are not listed are refused.

| Value | Name | Meaning |
|---|---|---|
| `1 << 0` | `PERM_READ` | The region can be read. |
| `1 << 1` | `PERM_WRITE` | The region can be written. It needs `PERM_READ`. |
| `1 << 2` | `PERM_EXECUTE` | The region can be executed. It needs `PERM_READ`. |
| `1 << 8` | `SPECIFIC` | Map at `addr` and nowhere else. |
| `3 << 9` | Inheritance | A value of 0, 1 or 2, in bits 9 and 10. The value 3 is refused. |
| `1 << 11` | `BELOW_4G` | The kernel chooses an address below 4 GiB. It cannot be used with `SPECIFIC`. |

A mapping with both `PERM_WRITE` and `PERM_EXECUTE` is refused unless the process whose address space changes allows it. A process allows it when it was given the policy `ALLOW_WRITE_EXECUTE` before it was started. A mapping with no permission bit at all is accepted, and `vm_protect` accepts the option 0 too: such a region gives a `PAGE_FAULT` on every access and is refused by `process_read_memory` and `process_write_memory`.

### Limits

| Name | Value | Meaning |
|---|---|---|
| `USER_START` | `0x10000` | The lowest address of a user mapping. |
| `USER_END` | `0x7FFFFFFFF000` | The end, exclusive, of the user address range, one page below 2^47. |
| `PAGE_SIZE` | 4096 bytes | The unit of every address, offset and length. |
| `REGION_COST` | 2 times (the size of a `u64` map key, of a region, of the room of 64 bytes for its record in the memory object, and of two gap nodes) | The kernel memory that a region is charged to a budget while it exists. |
| Cut | A region cut in two | Each cut adds a region, charged `REGION_COST`. |
| Step | 512 regions | The number of regions that an unmap, a protect and an inheritance change handle before they yield. |

### Faults

A page fault of a user thread either resolves or becomes an exception. The kernel resolves it when a region maps the address and allows the access: it needs `PERM_READ`, and `PERM_WRITE` for a write and `PERM_EXECUTE` for an instruction fetch.

| Outcome | Exception kind sent | When |
|---|---|---|
| Resolved | None | The page is entered and the instruction runs again. |
| Denied | `PAGE_FAULT`, with the faulting address | The address is not in the user range, in no region, or in a region that does not allow the access. Or a page request fails, or the object is revoked. |
| Out of memory | `OUT_OF_MEMORY`, with the instruction address | A frame or a page table cannot be had, or a budget refuses the charge. |

A page fault in kernel mode that is not inside the user copy routine stops the kernel. The exception kinds and what happens to a thread that gets one are in the chapter on processes and threads.
