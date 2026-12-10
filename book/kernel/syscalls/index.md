---
title: Syscall interface
description: User space calls the kernel with the SYSCALL instruction, and one table declares every call. This page explains the calling convention, the generated code, the checks before a call and the return.
---

## Overview

A process calls the kernel with the instruction `syscall`. The number of the call is in `RAX`, up to eight arguments are in registers, and the status comes back in `RAX`. Every call is declared in one table, `kernel/syscalls.yaml`, and the kernel's dispatch, the bindings of user space, the C header and the descriptions for the fuzzer are generated from it, so the table, the kernel and the callers cannot differ. The kernel and the runtime generate their code when they are built, and the build of the system root generates the header and the descriptions.

The interface depends on the [handle table](../objects/index.md) of the calling process for the handles that a call names, and on the [signals](../processes/signals.md) and the [scheduler](../processes/scheduler.md) for what happens when a call returns. The [reference](reference.md) lists the registers, the status values, the format of the table and the number of every call.

## Model

### A call

A call has a number and up to eight arguments, and it works for the calling thread in the context of its process. The arguments are integers, handle values and addresses of user memory. A call that makes an object writes its handle to an address that the caller gives and returns a status. A call never returns a value other than a status in `RAX`: results go through addresses. A call that the gate refuses returns to the exception path and writes no status.

### The table

The table lists every call with its number, its arguments and, for each handle argument, the object types that it accepts and the rights that it needs. The dispatch enforces what the table declares for the arguments. The handles that a message carries are checked by the handler of the call that sends it, with the right `TRANSFER`, and a few calls check further rights in their handlers. A call can be limited to fuzz builds or to diagnostic builds, and the others are in every build.

### The generated code

Four things are generated from the table when the kernel and the runtime are built.

- The kernel's dispatch, a function that takes the number and the eight registers, checks the handle arguments and calls the handler of the call.
- The Rust bindings of user space, one function for each call. In a program built with the `runtime` feature of the runtime library, a binding executes `syscall` with the registers in place. In any other program it calls the C library function `mikros_<name>`. The bindings of a call that exists only in fuzz builds, or only in diagnostic builds, exist only in those builds.
- The C header `<mikros/syscalls.h>` and the C functions `mikros_<name>`, which call the same bindings. Only the calls of every build have a C function.
- The numbers and descriptions that the fuzzer uses.

### The checks of the dispatch

For each argument the dispatch converts the register to the type of the table: an integer is cut to its width, and a pointer is kept as an address without a check. For a handle argument it looks the value up in the handle table of the calling process, and fails with `BAD_HANDLE` for a value that is not valid, with `WRONG_TYPE` for an object of another type than the argument accepts, and with `ACCESS_DENIED` for a missing right, as [Objects and handles](../objects/index.md#checking-a-handle) describes. It checks the arguments in order, and the first failure is the status of the call. A handle argument that allows `HANDLE_INVALID` turns the value 0 into no handle, without a check. The value 0 of any other handle argument is not a valid handle and gives `BAD_HANDLE`.

The dispatch does not check pointers. Each handler checks that the range that it uses lies in the user address range, and prepares the memory that it writes before it changes anything, so a call that fails on its address changes nothing.

Preparing makes every page of the range writable. A page that belongs to a [paged memory object](../memory-objects/pager.md) may have to be supplied first, and the thread then waits for its pager, so a call that writes an output can block for that reason even when its own operation never blocks. Preparing charges a little kernel memory to the caller's budget while the call runs. It fails with `INVALID_ARGS` for a range outside the user address range or one that is not mapped writable in the address space, with `ACCESS_DENIED` when a memory object under the range is sealed or revoked, with `NO_RESOURCES` when the budget refuses the charge, and with the error of the memory or of the pager otherwise. Where another page lists `ACCESS_DENIED`, `NO_RESOURCES` or `NO_MEMORY` for an output that cannot be made writable, an output that is not mapped writable gives `INVALID_ARGS` as well.

## Behavior

### The path of a call

```mermaid
flowchart TD
    A["syscall: the processor enters the kernel on the kernel stack of the thread"] --> B{"The process has a gate and the instruction is outside it?"}
    B -- "yes" --> X["A PROTECTION exception for the thread"]
    B -- "no" --> C["Take the number and the eight argument registers"]
    C --> D["Apply a temporary signal mask when the call is a wait that it applies to"]
    D --> E{"The number is a call of this build?"}
    E -- "no" --> F["BAD_SYSCALL"]
    E -- "yes" --> G["Check the handle arguments in order, then run the handler"]
    G --> H{"The status is INTERRUPTED?"}
    H -- "yes" --> I["Run the call again after a suspension, otherwise remember its number"]
    H -- "no" --> J["Return the status"]
    F --> J
    I --> J
    J --> K["Preempt if the slice is over, report exceptions, deliver signals, stay suspended if asked"]
    K --> L["Restore the signal mask, end the thread if it is dead, return to user mode"]
```

The kernel enters on the kernel stack of the thread, saves every register, and calls the handler with the saved registers. The result goes into the saved `RAX`. The return is by `sysret` unless the saved registers changed, an exception was reported, or the instruction pointer is outside the user range, and then it is by `iretq`.

### Interrupted calls

A call that waits can end with `INTERRUPTED` because of a signal or a suspension. A call that a suspension interrupted runs again when the thread is resumed: the kernel sets the instruction pointer back to the `syscall` instruction and puts the number in `RAX` again. For a signal, the handler decides, as [Signals and exceptions](../processes/signals.md#interrupted-system-calls) describes: with the flag `RESTART`, the call runs again after the handler. A `channel_call` that was interrupted never runs again by itself, because its request was written.

### The temporary signal mask

`signal_set_wait_mask` gives the next call a mask of its own. It applies when the next call is `port_wait`, `futex_wait`, `object_wait_one` or `thread_sleep`, from before the wait begins, and any other call drops it. A call that the gate refuses does not take it, so it stays for the next call. The temporary mask is in force while the signals are delivered on the way back, and the thread's own mask comes back after that.

### The syscall gate

A process may have a gate, a range of addresses from which it may call the kernel. The kernel checks the address of the `syscall` instruction against the gate before it reads the number, and a call from outside the gate is refused with a `PROTECTION` exception.

## Implementation

The entry point is a short assembly routine in the section of the kernel that user page tables map. It swaps the `GS` base, switches to the kernel page tables when page-table isolation is on, moves to the kernel stack of the thread, builds a frame from which both `sysret` and `iretq` can return, and saves every general register. On some processors it sets the speculation control for the duration of the call. On the way out it switches to the user page tables, clears the processor's buffers with `verw` when the mitigation is on, and returns.

The processor is set up with `EFER.SCE`, the entry address in `IA32_LSTAR`, the segments in `IA32_STAR` and the flags that the processor clears on `syscall` in `IA32_FMASK`. Every processor does this when it starts.

The generated dispatch is one function with a `match` on the number, and one function for each call that decodes the arguments, checks the handles and calls the handler. A handler is an ordinary function that takes the checked values and returns a result, which the dispatch converts to the status.

## Invariants

- The table is the only declaration of a call: its number, its arguments and its rights are the same in the kernel, in the bindings and in the header, because all are generated from it.
- Numbers are unique, and the numbers 1 to 116 are all used.
- A handle argument is checked before its handler runs, in the order of the arguments, and the first failure ends the call.
- Every general register other than `RAX`, `RCX` and `R11` has the value after a call that it had before, unless a signal handler runs or the thread's registers were changed.
- A call that fails on a pointer changes nothing.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| Unknown number | The number is 0, above 116, or a call that exists only in a fuzz or diagnostic build that this kernel was not built as | `BAD_SYSCALL`. | Use a number of the table. |
| A bad handle | The value is not valid, the object has the wrong type, or a right is missing | `BAD_HANDLE`, `WRONG_TYPE` or `ACCESS_DENIED`, from the first handle that fails. | Use a handle that is valid and has the right. |
| A call from outside the gate | The process has a gate | A `PROTECTION` exception. | Call from inside the gate. |
| An interrupted wait | A signal or a suspension | `INTERRUPTED`, or the call runs again. | Call again, or use the flag `RESTART`. |

## Security considerations

- Every handle argument is checked against the calling process's own handle table, by one piece of generated code, before any handler runs, so a handler never sees an unchecked handle.
- The rights and types that a call needs come from one table, so a handler cannot forget a check that the table declares.
- The kernel does not trust a user pointer: it checks the range, copies through a routine that recovers from a fault, and prepares what it writes before it changes state.
- The processor clears the flags that could change the kernel's behavior, `IF`, `TF`, `DF`, `AC` and `NT`, when it executes `syscall`, and the entry moves to a stack of the kernel before it saves anything, so the user stack pointer is not trusted.
- With kernel page-table isolation the user page tables map only the entry code, its data page, the interrupt descriptor table page, the per-processor entry area and the interrupt stacks, so most of the kernel is not mapped while the user runs.
