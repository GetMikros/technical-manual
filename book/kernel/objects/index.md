---
title: Objects and handles
description: Processes refer to kernel objects through handles that carry rights, and objects carry signals. This page explains handles, rights, signals and the budgets that pay for what a process holds.
---

## Overview

Everything that a process can act on in the kernel is an object: a process, a thread, a memory object, a channel, an event, a port, a timer, an interrupt, a resource, a log, a budget and a few more. A process never holds an object. It holds a handle, an entry of its own handle table, which refers to an object and carries the rights that the holder has on it.

An object has an ID that is never reused, a type and a set of signals. A handle has a value that only means something in its own process, and a set of rights. This chapter is the model that every other kernel chapter uses: the object types, the rights, the signals, the handle table and the budgets. The [reference](reference.md) lists the types, the values and the operations that work on any object.

An object does not know its handles. It lives as long as something refers to it, and a handle is one such reference. A budget limits what a process and its descendants can make the kernel hold for them.

## Model

### Objects

An object has a header with three things: its ID, its type and its signals. The ID is a 64-bit number from a counter that starts at 1, is never 0 and is never given twice. The type is one of the seventeen [object types](reference.md#object-types). The signals are a 32-bit word, and the type decides which bits can ever be set.

An object is destroyed when the last reference to it is dropped. A handle is a reference, and the kernel also holds references: a budget holds its parent, a child resource holds its parent, and a queued message holds the objects it carries. Nothing but the count of references decides when an object is destroyed.

### Rights

A right is a bit of a handle that lets the holder do one kind of thing with the object: duplicate or transfer the handle, read, write, execute, map, wait, signal, manage and inspect. The [reference](reference.md#rights) lists them. The rights belong to the handle and not to the object, so two handles to one object can have different rights. A handle never gains a right: a duplicate or a replacement has the rights of the original or fewer.

Every operation that takes a handle names the rights it needs and the object types it accepts. The syscall table declares them, and the dispatch checks them, in the order of the arguments, before the operation runs.

### Handles and the handle table

Each process has one handle table. A handle is a 32-bit value that is an index into the table and a generation. The value 0 never refers to anything. A table holds at most `HANDLE_LIMIT` handles, and a new slot is charged to the budget of the process whose call inserts the handle.

A handle comes to exist in five ways: the call that creates an object inserts a handle with the default rights of that type, `handle_duplicate` inserts a second handle to an object, `handle_replace` swaps a handle for one with other rights, reading a message from a channel inserts the handles that it carries, and `process_start` moves a handle with `TRANSFER` into the new process. A handle ceases to exist when its holder closes it, when `handle_replace` swaps it, when a message carries it away, or when its process terminates and the kernel closes the whole table.

A process that terminates replaces its table by a closed one, which takes no further handle, and then closes the handles of the old table.

### Signals

A signal says that something is true of an object: a channel has a message, a process has terminated. A signal is set and cleared by the kernel when the thing it describes changes, and only an event's signals can be set and cleared from user space. Threads wait for signals of an object with `object_wait_one`, and a port can report them with `object_wait_async`. A change that does not change the word of signals tells no one.

### Names

A process and a thread have a name of at most `NAME_MAX` bytes of UTF-8. The name is only for people: nothing in the kernel depends on it.

### Budgets

A budget is the object that pays. It counts two kinds of usage, kernel memory in bytes and pages, and it has a limit and a threshold for each. Budgets form a tree: a charge goes to a budget and to all its ancestors, and it fails when it would exceed the limit of any of them, with no change to any budget. The root budget starts with no limits and no parent, and a holder of `MANAGE` on it can set limits.

A process belongs to one budget, and what the process makes the kernel hold is charged to it, among other things its handle table slots, its messages, its channels, its waits and the budgets that it creates. A charge is released when the thing it paid for is destroyed. Creating a budget charges a fixed amount to the budget of the creator, and the new budget keeps its parent alive.

Killing a budget with `task_kill` and the right `MANAGE` terminates, with exit code -1, every process that belongs to the budget or to a budget below it.

A threshold is a usage at which the budget gets the signal `OVER_THRESHOLD`, so that a process that holds the budget can learn about it by waiting. The signal follows the usage in both directions.

## Behavior

### Checking a handle

For each handle argument, in the order of the arguments, the dispatch does these checks and stops at the first failure. The check of the type applies where the entry of the syscall table names object types. A call whose entry accepts any object, such as `object_signal`, checks the type of the object itself.

```mermaid
flowchart TD
    A["A handle argument"] --> B{"The value is a valid handle of this process?"}
    B -- "no" --> E1["BAD_HANDLE"]
    B -- "yes" --> C{"The object type is one the call accepts?"}
    C -- "no" --> E2["WRONG_TYPE"]
    C -- "yes" --> D{"The handle has every right the call needs?"}
    D -- "no" --> E3["ACCESS_DENIED"]
    D -- "yes" --> F["The handler runs"]
```

A call whose table entry allows `HANDLE_INVALID` for an argument, such as `handle_close`, skips the three checks for that value and treats it as no handle. A call that fails a check changes nothing, because the handler has not run.

### Handles that change hands

`handle_duplicate` needs `DUPLICATE`, and the new handle can have any subset of the old rights, or the same rights. `handle_replace` needs no right, and so a holder can always reduce the rights of its own handle, but never raise them. A handle that a message carries needs `TRANSFER`, and the handle arrives with the rights it was sent with. The same holds for the handle that `process_start` moves into the new process, and the slot for it is charged to the budget of the caller.

### Closing

Closing a handle does three things, in this order: it removes the handle from the table, it ends the waits that go through that handle, and it drops the entry. When the entry was the last reference to the object, the object is destroyed after the table's lock is released, because destroying a large object takes long and may need to reschedule.

## Implementation

The handle table is a vector of slots. A slot has a generation, an optional entry and the budget that was charged for it. The entry has the object, the rights and a flag for paged memory objects, which counts an entry without `MANAGE` as a use of the object for the signal `UNREFERENCED`. The table keeps a list of the free slots and makes room in that list when it adds a slot, so that closing a handle never needs memory.

Inserting a handle takes a free slot when there is one, without a charge, and otherwise charges `SLOT_COST` to the budget, makes room for a slot and for its place in the list of free slots, and releases the charge when it cannot. A slot that is freed gets the next generation, and a later insert takes the most recently freed slot first.

Operations that make a handle and also write its value to user memory, such as `channel_create` and `handle_duplicate`, first prepare the memory that they write, so that writing the value cannot fail after the handle is inserted.

An object's header is atomic: the word of signals changes with a compare-and-swap, and a hook that wakes waiters runs only when the word changed and the object has a waiter. The hook runs with kernel locks held, so it cannot allocate memory, charge a budget or drop an object.

The budgets' usage and limits change only under one lock, so that a charge sees a consistent path of budgets.

## Invariants

- An object ID is never 0 and is never given to a second object.
- A handle has at most the rights that the handle it came from has.
- The handle table of a process holds at most `HANDLE_LIMIT` handles, and the value 0 is never a handle.
- A handle value is valid only while its slot holds an entry of the same generation.
- A charge to a budget either fits under the limit of the budget and of every ancestor, or changes nothing.
- A budget's usage is never below zero: releasing more than was charged is a fault of the kernel, which stops it.
- A closed handle table takes no handle.
- An object's signals contain only the signals that its type allows.


## Failure modes

The exact state after each call is in the error tables of the [reference](reference.md#operations).

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A stale handle | The handle was closed or replaced, and its value is used again | The call returns `BAD_HANDLE`. After 256 handles of the same slot have been closed, the value matches a new handle of that slot. | Use the handle value that the call returned. |
| A handle of the wrong type | The object is not of a type the call accepts | `WRONG_TYPE`. | Use a handle to an object of the right type. |
| A handle without the right | The call needs a right that the handle lacks | `ACCESS_DENIED`. | Use a handle that has the right, or one that was made with it. |
| The handle table is full | The table holds `HANDLE_LIMIT` handles | A call that inserts a handle returns `NO_RESOURCES`. | Close handles. |
| A budget limit is exceeded | A charge would go over the limit of the budget or of an ancestor | The call returns `NO_RESOURCES` and no budget changes. | Release what the process holds, or raise the limit through `budget_set_limits` with `MANAGE`. |
| A budget is above a new limit | `budget_set_limits` lowers a limit below the usage | The usage stays, and every new charge of that kind fails, because it succeeds only when the usage plus the charge is at most the limit. | Release what the process holds. |

## Security considerations

- A handle is the only authority a process has over an object. A process cannot name an object that it has no handle to, because a handle value is only an index into its own table.
- The kernel checks that every handle argument is valid, and its rights and, where the entry names types, its type, before it runs the operation, in the order of the arguments and in the same order for every call.
- A handle can be given only with rights that it already has, and `handle_replace` lets a holder give up rights without needing any.
- A budget bounds what a process and its descendants can make the kernel hold. Setting a limit, and killing the processes of a budget, need `MANAGE` on a handle to that budget, and nothing else decides who may do it.
- A generation of 8 bits means that a stale handle value can refer to a handle again after 256 handles of the same slot have been closed. A process that keeps a handle value after it has closed it can refer to another object through it.
