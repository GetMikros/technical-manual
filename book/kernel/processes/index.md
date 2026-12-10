---
title: Processes and threads
description: A process owns an address space, handles and threads, and a thread is what the scheduler runs. This page explains how they are made, started, suspended, inspected and ended.
---

## Overview

A process is a handle table, an address space and a budget that threads run in. A thread is the unit that runs: it has its own kernel stack, a priority, an affinity and a set of saved user registers. Both are [objects](../objects/index.md), and a process refers to them only through handles.

The kernel makes exactly one process by itself, `init`, as the [start-up](../startup/index.md#loading-and-starting-init) describes. Every other process is made by a process that holds a budget and a handle to the new process. This chapter covers the life of a process and its threads. How the scheduler runs the threads is in [Scheduler](scheduler.md), and how signals and exceptions reach them is in [Signals and exceptions](signals.md). The [reference](reference.md) lists the operations, the states and the records.

## Model

### What a process owns

A process owns its handle table, its [address space](../address-spaces/index.md), its threads, an optional exception channel, its signal state, its policies, an optional syscall gate, the ranges of I/O ports that it may use, and the CPU time that its threads have run. It belongs to one budget, which pays for the process record and for each of its threads, and the budget counts the process. A process has a name of at most `NAME_MAX` bytes, which only people read.

A process holds weak references to its threads, and a thread holds its process. So a process record stays while a thread of it exists, and it is destroyed after the last thread and the last handle to it are gone.

### States of a process

A new process is `NEW`: it has no running thread, and its handle table is empty. It becomes `RUNNING` when `process_start` starts its first thread. A signal can make it `STOPPED` and a later signal makes it `RUNNING` again. When it ends it is `TERMINATING` until its teardown is done and then `TERMINATED`. The values are in the [reference](reference.md#process-states).

While a process is `NEW`, its creator can set what only has an effect before it runs: the policies of `process_set_policy`, such as `ALLOW_WRITE_EXECUTE`, and the syscall gate. After it has started, both are refused with `BAD_STATE`.

### Threads

A thread belongs to one process and is made in the state `NEW` by `thread_create`. It runs when `process_start` starts the first one of the process, or `thread_start` another one in a running process. A thread has a priority from 0 to 31, an affinity mask over the processors, a suspend count, and a flag that says it is to end. Its state is one of the six in the [reference](reference.md#thread-states).

```mermaid
stateDiagram-v2
    [*] --> NEW
    NEW --> RUNNABLE: thread_start or process_start
    RUNNABLE --> BLOCKED: waits
    BLOCKED --> RUNNABLE: woken
    RUNNABLE --> EXCEPTION: reports an exception
    EXCEPTION --> RUNNABLE: the handler resumes it
    RUNNABLE --> SUSPENDED: suspend count above 0
    SUSPENDED --> RUNNABLE: count back to 0
    NEW --> DEAD: killed before it starts
    RUNNABLE --> DEAD: ends or is killed
    BLOCKED --> DEAD: ends or is killed
    EXCEPTION --> DEAD: ends or is killed
    SUSPENDED --> DEAD: ends or is killed
```

A thread that is `DEAD` never runs again. Its kernel stack is freed when the processor first switches away from it after it became `DEAD`, and its charge is released when the last reference to the thread goes. A thread ends before it returns to user mode, once it is `DEAD` or is asked to end.

### Starting

A process is started with a thread that belongs to it. The start gives the thread an entry address, a stack pointer, and two numbers, and it may move one handle of the caller into the new process. The thread begins in user mode at the entry with the moved handle's new value in `RDI` and the second number in `RSI`, or 0 in `RDI` when no handle moved. The other general registers are zero and `RFLAGS` is `0x202`. When the exception channel was made with `DEBUG_EVENTS`, the thread first reports `THREAD_STARTING` and runs its first instruction when that report is resumed. The new process has no other handle, so this is how a parent gives a child its first channel.

The entry address must be in the user address range, and the stack pointer in it or at its end. Neither has to be mapped when the process starts, so a thread can fault right away.

### Suspending and inspecting

`thread_suspend` raises a count and `thread_resume` lowers it, so suspensions nest: the thread runs again only when every suspension has been undone. A suspended thread, and a thread that waits for the handler of an exception, are stopped. A stopped thread's registers, extended state and debug registers can be read and written with `thread_read_state` and `thread_write_state`, and a thread that is not stopped refuses both with `BAD_STATE`. For the general and the debug state, `thread_write_state` checks the written values first, so a bad value is `INVALID_ARGS` even for a thread that is not stopped.

### The syscall gate and I/O ports

A process can be given a syscall gate, a range of addresses. A `syscall` instruction outside it is refused as a system call: the thread gets an exception of the kind `PROTECTION`, as if the instruction had raised a general protection fault. A process without a gate may make system calls from anywhere.

A process has access to no I/O port at first. `process_ioports_enable` gives it a range that a resource grants, and the range is charged to the caller. The access takes effect at once for the calling thread when it belongs to the process.

## Behavior

### Creating a process

```mermaid
sequenceDiagram
    participant P as Parent
    participant K as Kernel
    participant C as Child, NEW
    P->>K: process_create(budget, name)
    K-->>P: handle to the child
    P->>K: thread_create(child, name)
    K-->>P: handle to the thread
    P->>K: map memory, set policy or gate, make handles
    P->>K: process_start(child, thread, entry, stack, arg, arg2)
    K->>C: move arg into the child's table, state RUNNING
    K->>C: the thread runs at entry in user mode
```

The parent fills the address space of the child before it starts it, with `vm_map` on the child's handle and `process_write_memory`, so that the code and the stack are there when the thread runs.

### Termination

A process terminates when it calls `process_exit`, when `task_kill` names it, when its last started thread ends, when a signal ends it, when a thread waits for its exception handler and the handler's end closes, when the handler asks for it, or when a budget that holds it is killed. The kernel does these things, in this order.

1. It records the exit code and the terminating signal, if a process is not ending already. A second termination does nothing.
2. It sets the state `TERMINATING`, swaps the handle table for a closed one that takes no new handle, and makes every thread `DEAD`.
3. When the process is `init`, the kernel stops with `init terminated with exit code`.
4. It removes every region of the address space and every user translation.
5. It destroys the handles of the old table in steps of 512, yielding between the steps.
6. It cancels the asynchronous waits that the handles of the process made and drops the threads that were stopped.
7. It sets the state `TERMINATED`, clears the signal `SUSPENDED` of the process and sets `TERMINATED`.
8. It sets the signal `TERMINATED` on each thread.

A waiter that sees `TERMINATED` on a process therefore finds the address space gone and the handles closed.

### Ending a thread

A thread ends when it calls `thread_exit`, when `task_kill` names it, or when its process terminates. When the process asked for thread events on its exception channel, a thread that has started and is ended by `thread_exit` or `task_kill` first reports `THREAD_EXITING` on its way back to user mode, and ends when that report is resumed. Otherwise, and for a thread that was never started, the thread becomes `DEAD` at once. With thread events, the last thread of a process that ends through its report can end the process with exit code -2 instead of 0, when the handler's end is gone. When it was the last started thread of the process that was not dead, the process terminates with exit code 0.

A thread that waits, is stopped or suspended, or waits for an exception handler is woken so that it can end.

## Implementation

The kernel keeps a list of every process, so that killing a budget can find the processes that belong to it. A process keeps its threads in a list of weak references that it trims when it adds one. The list is under a lock that `process_start` and `thread_start` take, and that the setting of policies and the gate take to see the state without a race.

`process_start` takes the lock of the threads, checks the state of the process and of the thread, locks the table of the new process, and runs a step that moves the handle: it locks the caller's handle table, checks `TRANSFER` again, inserts the entry in the new process's table, and closes it in the caller's, with the caller's table locked, so that the handle cannot change in between. The lock of the threads is also taken by `thread_create` and by termination. A `NEW` process's table is locked before the table of any other process, which keeps two such calls from waiting for each other.

A thread's kernel stack has 32 KiB. The charge for a thread covers the thread record, the stack, the extended state area, and its entries in the lists of the process, of the run queues and of the sleepers.

## Invariants

- A process is started once: only a `NEW` process can be started, and only with one of its `NEW` threads.
- A terminated process has no threads that can run, no regions and no handles.
- The handle table of a process that is ending takes no handle.
- The exit code of a process is the one that the first termination recorded.
- A thread that is `DEAD` never runs again.
- The policies and the syscall gate of a process do not change after it has started.
- The termination of `init` stops the kernel.

Deliberately absent: a way to start a process that has no thread, a second start of a process, and a copy of a process: a new process always begins with an empty address space and an empty handle table.

## Failure modes

The exact state after each call is in the error tables of the [reference](reference.md#operations).

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The budget is full | A process, a thread or a handle exceeds a limit | The call returns `NO_RESOURCES`, and nothing is made. | End processes, or raise the limit. |
| A started process is changed | `process_set_policy` or `process_set_syscall_gate` after the start | `BAD_STATE`. | Set them before the start. |
| A thread is not stopped | `thread_read_state` or `thread_write_state` on a thread that runs or waits | `BAD_STATE`. | Suspend the thread first, and try again once it has stopped. |
| A thread cannot be made | The process has begun to terminate | `BAD_STATE`. | None. |
| A system call outside the gate | The process has a gate | The thread gets a `PROTECTION` exception. | Call from inside the gate. |
| The last thread ends | The only started thread calls `thread_exit` | The process terminates with exit code 0. | None. |
| `init` ends | Any termination of the initial process | The kernel stops. | None. |

## Security considerations

- A process can act on another only through handles. `process_create` needs `WRITE` on a budget, `thread_create` and `process_start` need `MANAGE` on the process, and `process_start` moves only a handle that has `TRANSFER`.
- A policy that allows writable and executable mappings can be set only by a holder of a policy resource or of the root resource, and only before the process starts.
- `MANAGE` on a thread lets its holder read and write its registers while it is stopped, and `MANAGE` on a process lets its holder read and write its memory. Both are as strong as running code in that process.
- A budget limits the memory that the processes and threads of its holder can cost, because each is charged to it, in bytes. A thread is charged to the budget of its process, so `MANAGE` on a process lets its holder spend that budget. `task_kill` on a budget ends every process below it, so `MANAGE` on a budget is the authority to end a whole subtree.
- The syscall gate lets a parent restrict a child's system calls to the instructions in a range of its choice. It checks only the address of the `syscall` instruction, so code inside the range, or code that jumps into it, can still call the kernel.
