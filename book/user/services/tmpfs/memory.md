---
title: tmpfs memory and budgets
description: How tmpfs keeps file contents in memory objects, charges them to directory budgets, hands them to clients as paged objects, and decides when a file that is run from may change.
---

## Overview

The bytes of a file live in one resizable anonymous memory object, which tmpfs makes when the file first needs one. Clients that ask for the file's memory do not get that object: they get a paged object whose pages tmpfs lends from the file's object, so that writes through a mapping and through the file show in each other, and so that tmpfs can tell when a file that is run from may change again. The memory is charged to the budget of the nearest directory above the file that has one, as `TemporaryFilesystem.SetBudget` sets, or to tmpfs's own budget when none has.

The page depends on the kernel's [memory objects](../../../kernel/memory-objects/index.md) and [budgets](../../../kernel/objects/index.md#budgets), on a pager object that tmpfs makes at start-up, and on the crate `mikros-runtrack` for the run rules. The file calls that use all this are on [File operations](file-operations.md), and `SetBudget` is on [The tmpfs reference](reference.md).

## Model

A file holds four things: its size in bytes, its memory object, its paged object and a budget to charge the memory object to when it is made. The memory object covers the size rounded up to a whole page of 4096 bytes, and at least one page, and a file that has none reports `allocated` 0. A page of the object has no frame until it is written, and a page without one reads as zero, so a file made large by `Truncate` costs nothing until it is written. The tree itself, the names and the links' targets are in tmpfs's heap, and no directory budget pays for them.

| Object | Made | Charged to | Dropped |
|---|---|---|---|
| The memory object of a file | By the first `Write` with data, by a `Truncate` to a size above the file's, and by `GetMemoryObject` | The budget that `budget_of` finds at that moment, or tmpfs's own | When the file is dropped, unless its paged object lives on, which holds it |
| The paged object of a file | By the first `GetMemoryObject` without `PRIVATE` | tmpfs's own budget, as the caller of `pager_create_memory` | When the file is dropped and nothing refers to the object any more |
| A private clone | By each `GetMemoryObject` with `PRIVATE` | tmpfs's own budget, as the caller | By the client |

### Budgets

`SetBudget` records a budget handle for a directory. When a file makes its memory object, `budget_of` looks for a budget at the directories above the file, the file's parent first and then each one above it by the first name of each node, up to the root, and the first one found is used with `mem_create_charged`. When none is found the object is made with `mem_create` and charged to tmpfs. A budget applies only to objects made after it was set: an object keeps the budget it was made with, also when its file moves to another directory, and a new budget for a directory does not reach files that have memory already. A budget handle stays in the record until it is replaced or the directory is dropped.

The kernel charges the object's record and one page, with its entry, for each page that gets a frame, and refuses a charge that would pass a limit of the budget or of one above it, as [Charges](../../../kernel/memory-objects/index.md#charges) says. That refusal comes at the write that needs the page, not at the call that made the object: `mem_create_charged` can fail, which gives `NO_SPACE`, but a page that cannot be charged makes `mem_write` fail, which gives `IO`.

### Paged objects

A paged object is made by `pager_create_memory` with tmpfs's pager object, a port of the executor's reactor and a key, and its pages come from tmpfs. tmpfs never maps it, so the kernel signals `UNREFERENCED` on it when every client handle and mapping is gone. A task of its own, `answer`, serves its page requests and its signals until the file is gone and the object unreferenced.

```mermaid
sequenceDiagram
    participant C as Client
    participant K as Kernel
    participant A as tmpfs task for the paged object
    participant F as File's memory object
    C->>K: touch a page of the mapping
    K->>A: pager packet, read at offset and length
    alt the range is inside the paged object
        A->>K: pager_lend from the file's object
        K-->>C: the page, shared with the file
    else the range is beyond it, or the lend fails
        A->>K: pager_op fail for the range
        K-->>C: the access fails
    end
```

Only read requests are answered, because the pages are always the file's own, and any other pager packet is ignored. The object has the size of the file's memory object: a growth sets it after the file's object has grown, a shrink discards the pages past the new size and sets the size before the file's object shrinks, and if setting the size fails the object keeps the size it had and the call fails with `IO`. A page that the client wrote through the mapping is the file's page, so there is nothing to write back. Writes through a mapping change the bytes only: the file's size, its times and its watchers do not learn of them.

### Running a file

The tracker of the paged object remembers whether a handle with `EXECUTE` and a handle with `WRITE` were given, and whether the object has been seen unreferenced since. After a handle is given tmpfs registers a wait for `UNREFERENCED`. A signal that arrives after another handle was given says nothing, and the wait is registered again.

| Call | Fails with `BUSY` while |
|---|---|
| `Write` with data, `Truncate`, `Open` with `TRUNCATE`, `GetMemoryObject` with `WRITE` and without `PRIVATE` | A handle with `EXECUTE` was given and the object has not been seen unreferenced since. |
| `GetMemoryObject` with `EXECUTE` and without `PRIVATE` | A handle with `WRITE` was given and the object has not been seen unreferenced since. |

A handle without `WRITE` or `EXECUTE`, and a private clone, make nothing busy. tmpfs asks the question when it needs the answer and registers a lost wait again then.

## Behavior

```mermaid
flowchart TD
    A["A call needs the file's memory object"] --> B{"Does the file have one?"}
    B -- "yes" --> G["Grow it if the end needs more pages"]
    B -- "no" --> C["Find the nearest budget above the file"]
    C --> D{"Is there one?"}
    D -- "yes" --> E["mem_create_charged"]
    D -- "no" --> F["mem_create"]
    E -- "the kernel refuses" --> X["NO_SPACE"]
    F -- "the kernel refuses" --> X
    E --> G
    F --> G
    G -- "mem_set_size fails" --> X
    G --> H["Write the bytes into the object"]
    H -- "mem_write fails, a page cannot be charged" --> Y["IO"]
```

A growth of the file's object also grows the paged object. A shrink first lets the paged object lose its pages, then shrinks the file's object, and then writes zeros over the rest of the last page, so that a later growth reads zero. Bytes that a client wrote through a mapping beyond the file's size, but inside its last page, are not zeroed and show up when the file grows.

A file that is dropped lets go of its paged object, which registers a wait of its own if none is registered and ends its task once the object is unreferenced. The paged object holds the file's memory object, so the memory and its charge last until the last client lets go.

## Implementation

The code is the modules `file`, `paged` and `budget` of the service. `File` is stored in each file node. `Paged` holds the server's handle of the object, the pager, the port and key of its packets, the file's object, its size, the tracker and a flag for a gone file. `Fs` holds the pager, which `pager_create` makes at start-up, and the table of budgets by directory number, which keeps each budget handle in a shared pointer. A node is dropped through `Fs::forget`, which removes its budget too. Everything runs on one thread, and the tables are behind `RefCell`.

## Invariants

- The size of a file is at most `i64::MAX`, and a memory object covers at least the size rounded up to a page.
- A file's memory object is charged to one budget for its whole life, chosen when it is made.
- The paged object of a file is never mapped by tmpfs, and every handle given for it comes from `Paged::handle`.

Deliberately absent: a total limit on memory, a check of the memory that names, links and watches take, and a write-back, because the pages of a paged object are the file's own.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| No memory object | A budget is exhausted when the object is made, or the kernel refuses the size | `NO_SPACE` | Free memory below the budget, or write less. |
| A write cannot be charged | The budget has no room for a page | `IO` for the write, which may have written chunks before the failure. The size is unchanged. | As above. |
| No pager | `pager_create` failed at start-up | `GetMemoryObject` without `PRIVATE` gives `IO`, and every other call works. | Restart tmpfs. |
| A page request fails | The lend fails or the range is outside the object | The client's access fails, and an error is logged for a failed lend. | None. |
| A wait is not registered | `object_wait_async` fails | An error is logged. The next question about the file registers it again. | None. |
| A file stays busy | A client holds a handle for ever | `BUSY` for the conflicting calls | The client lets go of its handle. |

## Security considerations

- The `WRITE` and `EXECUTE` rights of a memory object come only from the flags of the call, and need the right on the connection and in the node's list. Its `READ` right follows the check of `READ`, whether or not the flags ask for it.
- A client that holds a handle with `EXECUTE` stops every change of the file, so a program that is run cannot have its code changed under it, and a client that holds one with `WRITE` stops a handle to run from.
- A budget limits only the memory that files hold, so a client that makes many names, links and watches grows tmpfs's own heap, which no directory budget limits.

## Considerations

**Clients get a paged object.** The module comment says that this lets tmpfs tell when a file that is run from may change again: the server never maps the object, so it is unreferenced exactly when every client let go of it, and the kernel's signal says so. The file's own object is never handed out for sharing.
