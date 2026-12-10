---
title: Address spaces
description: Each process has an address space that shows memory objects in regions. This page explains how regions are placed and changed, how page faults are resolved, and how one process reads another's memory.
---

## Overview

Each process has one address space, which says what its threads see at each user address. An address space is a set of regions. A region shows a range of a [memory object](../memory-objects/index.md) at a range of addresses, with permissions. The page tables are made from the regions on demand, when a page is first used, and the kernel drops them when the regions change.

The address space depends on memory objects for the pages, on the [physical memory](../physical/index.md) layer for the page tables and the invalidation of translations on other processors, and on the budget of the caller for what the regions cost. The [reference](reference.md) lists the operations, the map options and the limits.

## Model

### The user address range

User addresses run from `USER_START` to `USER_END`, the second exclusive. The lower half of the top-level page table is the only part that belongs to a process: the entries of the upper half are the kernel's, and each address space copies them from the kernel's table, so that the kernel is mapped, with the same mappings, in every address space. An address outside the user range is in no region, and an access to it is a fault that is never resolved.

### Regions

A region is a range of addresses, the memory object that it shows, the offset in that object, its permissions, and the maximum permissions that `vm_protect` can give it. The maximum is what the handle that made the mapping allowed: `READ`, `WRITE` and `EXECUTE` of the memory object's handle become `PERM_READ`, `PERM_WRITE` and `PERM_EXECUTE`. A region also has an inheritance value, and a charge. Regions do not overlap, and the address space keeps them ordered by start address.

A region has permissions, and the permissions are those of the whole region: a region that `vm_protect` or `vm_unmap` touches only in part is cut in two or three, and each part keeps what the region had. Nothing joins two regions again, even when they match, until they are removed.

Every region is recorded in its memory object. When the object changes, for example when it shrinks or loses a frame, it goes through this list to drop the translations of the pages in each address space that shows them.

### Placement

A mapping without `SPECIFIC` gets an address that the kernel chooses. The kernel keeps the free ranges between regions in a tree, and it chooses uniformly among all page-aligned addresses at which the mapping fits in a free range, so a larger free range is more likely. It draws from the kernel's random number generator. With `BELOW_4G` it chooses below 4 GiB. A mapping with `SPECIFIC` gets the address that it names, and fails when it overlaps a region.

### Permissions

A permission is the right of the thread to read, write or execute at an address. A region must be readable to be written or executed. A region cannot be writable and executable at once, unless the process whose address space changes was given the policy `ALLOW_WRITE_EXECUTE` before it was started. The policy of that process counts, not the caller's. The permissions of a region cannot go beyond its maximum, which it got from the handle that made it.

A write seal on the memory object refuses a writable mapping of it, and so does a revoked paged object.

### Inheritance

A region has an inheritance value of 0, 1 or 2, set by `vm_map` and by `vm_set_inheritance`. The kernel stores the value with the region and keeps it through cuts. Nothing in the kernel reads it: the address space of a new process starts empty and is not copied from another process, so the value has no effect in this version.

### Charges

A region costs `REGION_COST` kernel bytes, charged to the budget of the process that makes the call, not of the process whose address space changes, and released when the region goes. A cut that makes a new region is charged the same way. The frames of the page tables are charged to the budget of the process that owns the address space. The tables that exist when the address space of `init` is made are not charged, but the tables that its page faults add are. The frames that the pages use are charged to the memory object's budget, as [Memory objects](../memory-objects/index.md#charges) says. A thread that waits for a pager is charged the record of its wait to its process's budget.

## Behavior

### A page fault

A page enters the page tables when a thread first uses it. The processor raises a page fault, and the kernel resolves it by looking up the region.

```mermaid
flowchart TD
    A["A page fault in user mode"] --> B{"The address is in the user range and in a region?"}
    B -- "no" --> D["Denied: a PAGE_FAULT exception"]
    B -- "yes" --> C{"The region's permissions allow the access?"}
    C -- "no" --> D
    C -- "yes" --> E["The memory object decides about the page"]
    E -- "the page has a frame" --> F["Enter it, read-only when it is shared and the access is a read"]
    E -- "no frame, a read" --> G["Enter the shared zero frame, read-only"]
    E -- "no frame, a write" --> H["Give the page a zeroed frame, drop the zero translations, enter it"]
    E -- "shared frame, a write" --> I["Copy the frame, or move the group of users, and enter the copy"]
    E -- "a paged object lacks the page" --> J["Ask the pager and wait, then try again"]
    E -- "no room for a frame or a table" --> K["Out of memory: an OUT_OF_MEMORY exception"]
    E -- "the pager fails the page, or the object is revoked" --> D
```

The access is allowed when the region is readable, writable for a write, and executable for an instruction fetch. A page that is waited for, changing or settled is tried again until it resolves. A fault with the reserved bit set, or one in kernel mode that is not in the user copy routine, is not resolved: in user mode it is an exception, and in kernel mode that is not the copy routine it stops the kernel. A fault inside the copy routine that cannot be resolved makes the copy fail.

A page that no thread used has no translation, and an unmap of its range has nothing to drop.

### Mapping

`vm_map` checks the options and the rights, then the object and the range, then prepares the output. It then adds the region under the lock of the address space: it charges the region, rechecks the revocation and the write seal, which may have changed while it waited to prepare the output, chooses the address, records the region in the object and inserts it. When the start, chosen or given, lies in a range that a removal is taking out, the call waits for the removal, yielding the processor, and tries again. No page is mapped by the call itself.

### Unmapping, protecting and changing inheritance

All three work on a range in steps of 512 regions, and yield between steps. `vm_unmap` marks the regions of a step as being removed, which hides them from lookups, drops the translations of their pages on every processor that has the address space loaded, and only then releases the regions, so that no frame is freed while a processor can still reach it. A call to `vm_map` whose start lies in the range being removed waits until the removal ends.

`vm_protect` and `vm_set_inheritance` first check the range, in steps of 512 regions with the lock released between the steps: every page must be in a region, or the call returns `NOT_FOUND`, and for `vm_protect` every region must accept the permissions, or the call returns `ACCESS_DENIED`, in both cases before anything changes. A region that another thread removes after its step was checked is skipped by the change, so the call can succeed on a range that is being unmapped. They then cut the regions at the ends of the range and change them. `vm_protect` then drops the translations of the whole range, so that every page enters again with the new permissions. A region that stopped accepting the permissions between the check and the change, because its object was sealed or revoked meanwhile, keeps its old permissions, the other regions change, and the call returns `ACCESS_DENIED`.

### Reading and writing another process

`process_read_memory` and `process_write_memory` find the pieces of the target's regions that the range covers, and refuse a range that has a byte in no region or in a region with no permissions, a revoked paged object or a physical object. They read through a kernel buffer of 256 bytes, or write through the direct map, and neither looks at the state of the target's threads. A write ignores the permissions of the target's regions and needs only the maximum permissions of the region, so a debugger can write the code of a read-only mapping. It does not change the translations.

### Activating an address space

When the scheduler switches to a thread of another process, the processor loads the address space's top-level table. A processor with process context identifiers keeps the translations of up to six address spaces, each under its own identifier from 1 to 6, takes the slots in turn when a new address space needs one, and checks a generation number to see whether the translations in a slot are still valid. A processor without them flushes when it loads a different address space. When kernel page-table isolation is on, each address space has a second top-level table for user mode that maps only the entry code of the kernel.

### Ending an address space

When a process terminates, its address space is closed, so that no region can be added. Every region and every translation in the user range, including translations that were made outside regions, is removed, and the page tables are freed when the last reference to the address space goes: the processors that have it loaded switch to the kernel's tables first and are told by a shootdown to drop its translations.

## Implementation

The regions are in an ordered map keyed by start address, with the free ranges in two trees of gaps, below and above the 4 GiB line, each ordered by length and counting the starts that fit, so that the placement is a draw over counts. The address space has one lock for its regions. A removal in progress is recorded in the region, so that the other operations treat the region as absent while the steps run without the lock.

The page tables are made by the code of the [physical memory](../physical/index.md#page-tables) layer, and an address space starts with an empty lower half and the kernel's upper half. A removal of translations goes through the tables of the address space and collects the frames that were mapped, in batches of up to 32. For each batch it sends one shootdown to the processors that have the address space loaded before it hands the frames on. Tables that became empty are freed after a removal, and their charge is released.

## Invariants

- Regions do not overlap, and every region lies inside the user address range.
- A region is readable if it is writable or executable, and it is not both writable and executable unless the process allows it.
- The permissions of a region never exceed its maximum.
- A translation that a removed or changed region left is dropped on every processor that may hold it before the pages are released.
- The kernel enters a page only after it has found a region that allows the access.
- No region is added to the address space of a process that has terminated.
- Every region is charged, and the charge is released when the region goes.

Deliberately absent: a merge of adjacent regions, a use of the inheritance value, a copy of an address space when a process is created, and a mapping of the same page at two addresses with different permissions in one region.

## Failure modes

The exact state after each call is in the error tables of the [reference](reference.md#operations).

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| No address range | No free range of the length exists, or none below 4 GiB with `BELOW_4G` | `vm_map` returns `NO_MEMORY`. | Unmap something, or map a smaller range. |
| The range is taken | `SPECIFIC` and the range overlaps a region | `vm_map` returns `ALREADY_EXISTS`. | Choose another address, or unmap first. |
| The mapping is refused | The handle lacks a right for a permission, or the object is revoked or sealed | `ACCESS_DENIED`. | Use a handle with the right, or map without the permission. |
| The budget is full | A region or a cut exceeds a limit | `NO_RESOURCES`, with nothing changed. | Unmap, or raise the limit of the budget. |
| A page cannot be had | No frame or no page table, or the budget refuses | The thread gets an `OUT_OF_MEMORY` exception. For a paged object, a refusal of kind `NO_MEMORY` while it waits for the page gives `PAGE_FAULT` instead. | Free memory. |
| An access is not allowed | No region, a region without the permission, or a revoked or failed paged object | The thread gets a `PAGE_FAULT` exception. | Fix the access, or the mapping. |
| A protect or an inheritance change touches a gap | A page of the range is in no region | `NOT_FOUND`, with nothing changed. | Protect only mapped ranges. |
| A protect meets a change meanwhile | A region was sealed or revoked after the check | The other regions change, the region keeps its permissions, and the call returns `ACCESS_DENIED`. | Look at the permissions, and call again. |
| The target is ending | `vm_map` on a process that has begun to terminate | `BAD_STATE`. | None. |

## Security considerations

- A process can change another process's address space only through a handle to it with `MAP`, and read or write its memory only with `MANAGE`. A write of another process's memory ignores the permissions of its regions, so `MANAGE` lets its holder change that process's code.
- Every mapping needs the matching rights on the memory object's handle: a handle without `WRITE` cannot make a writable mapping, and `vm_protect` cannot go beyond what the first mapping allowed.
- A mapping that is writable and executable needs a policy that the process receives before it starts, so a process cannot give itself the permission later.
- The kernel maps nothing into a user address space that no region describes, and a thread that touches an address in no region gets an exception.
- Placement is random, so the addresses of mappings are not predictable, except with `SPECIFIC`.
- The kernel half of the top-level table is the same in every address space, so a user thread cannot address kernel memory through its own tables, and with kernel page-table isolation the user-mode tables map only the entry code of the kernel.
