---
title: Processes and threads reference
description: Processes and threads are controlled with a set of operations. This page lists them with the states, state layouts, information records and limits.
---

## Overview

The operations on processes and threads: making them, starting them, ending them, suspending and resuming threads, reading and writing the registers of a stopped thread, and the settings of a process. The syscalls are declared in `kernel/syscalls.yaml` with the rights of each handle argument. Before a handler runs, the generated dispatch checks the handle arguments, as [Objects and handles](../objects/reference.md#overview) says, and a dispatch error leaves everything unchanged. How processes and threads work is in [Processes and threads](index.md). The operations that schedule a thread are in [Scheduler](scheduler.md#operations), and those on signals and exceptions are in [Signals and exceptions](signals.md#operations).

An output pointer `out` is prepared as the page on objects says. A call that makes an object and then fails to write its handle destroys the object and releases its charges.

## Operations

### `process_create`

```text
process_create(
    budget: Handle,
    name: *const u8,
    name_len: u64,
    out: *mut Handle,
) -> Status
```

Syscall number 8.

| Field | Value |
|---|---|
| Parameters | `name` and `name_len` are the name of the process, at most `NAME_MAX` bytes of UTF-8. `out` receives the handle. |
| Rights | `WRITE` on `budget`, and a handle of type `Budget`, checked by the dispatch. |
| Blocks | No. |
| Effects | A process in state `NEW` with an empty address space, an empty handle table and no thread. It belongs to `budget`, and the process record is charged to it. The process counts in `budget`'s count of processes. The handle has the default rights of a process, and its slot is charged to the caller's budget. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `name_len` is above `NAME_MAX`, `name` cannot be read, or the name is not UTF-8. | No process is made. |
| `NO_RESOURCES` | The record of the process exceeds a limit of `budget`. | No process is made. |
| `NO_RESOURCES` | The handle table of the caller is full, or the slot exceeds a limit. | The process is made and then destroyed. |
| `NO_MEMORY` | The kernel cannot allocate the process or its address space. | No process is made. |
| `NO_MEMORY` | The kernel cannot allocate the slot. | The process is made and then destroyed. |
| `INVALID_ARGS` | `out` is not in a mapped region. | The process is made and then destroyed. |

### `thread_create`

```text
thread_create(
    process: Handle,
    name: *const u8,
    name_len: u64,
    out: *mut Handle,
) -> Status
```

Syscall number 9.

| Field | Value |
|---|---|
| Parameters | `name` and `name_len` are as for `process_create`. `out` receives the handle. |
| Rights | `MANAGE` on `process`, and a handle of type `Process`, checked by the dispatch. |
| Blocks | No. |
| Effects | A thread in state `NEW` that belongs to `process`. Its record, its kernel stack of `KERNEL_STACK_SIZE` bytes, its extended state and its entries in the lists of the process and of the scheduler are charged to the budget of `process`. The thread has the priority `DEFAULT_PRIORITY` and may run on every processor. The handle has the default rights of a thread. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | The name is invalid, as for `process_create`. | No thread is made. |
| `BAD_STATE` | The process has begun to terminate. | No thread is made. |
| `NO_RESOURCES` | The charge exceeds a limit of the process's budget. | No thread is made. |
| `NO_RESOURCES` | The handle table of the caller is full, or the slot exceeds a limit. | The thread is made and then destroyed. |
| `NO_MEMORY` | The kernel cannot allocate the thread, its stack or its entries. | No thread is made. |
| `NO_MEMORY` | The kernel cannot allocate the slot. | The thread is made and then destroyed. |
| `INVALID_ARGS` | `out` is not in a mapped region. | The thread is made and then destroyed. |

### `process_start`

```text
process_start(
    process: Handle,
    thread: Handle,
    entry: u64,
    stack: u64,
    arg: Handle,
    arg2: u64,
) -> Status
```

Syscall number 10.

| Field | Value |
|---|---|
| Parameters | `thread` is a thread of `process`. `entry` is the address of the first instruction, in the user address range. `stack` is the initial stack pointer, in the user address range or equal to its end. Neither needs to be mapped. `arg` is a handle of the caller that moves into the new process, or `HANDLE_INVALID` for none. `arg2` is a number. |
| Rights | `MANAGE` on `process` and on `thread`, checked by the dispatch. `TRANSFER` on `arg`, when it is not `HANDLE_INVALID`. |
| Blocks | No. |
| Effects | The process becomes `RUNNING` and the thread starts at `entry` in user mode, with `stack` as its stack pointer, the value of the moved handle in the new process in `RDI` and `arg2` in `RSI`, or 0 in `RDI` without `arg`. The handle `arg` leaves the caller's handle table, any wait through it ends, and it enters the table of the new process with the same rights. The slot in the new table is charged to the caller's budget. |

| Error | Returned when | State after |
|---|---|---|
| `BAD_HANDLE`, `ACCESS_DENIED` | `arg` is not a valid handle of the caller, or lacks `TRANSFER`. | Nothing changed. |
| `INVALID_ARGS` | `entry` is not in the user address range, or `stack` is outside it and is not its end. | Nothing changed. |
| `BAD_STATE` | The process is not `NEW`, `thread` does not belong to it, or `thread` is not `NEW`. | Nothing changed. |
| `NO_RESOURCES` or `NO_MEMORY` | The new process's handle table is full, or a limit of the caller's budget is exceeded, or the slot cannot be allocated. | Nothing changed. |

### `thread_start`

```text
thread_start(
    thread: Handle,
    entry: u64,
    stack: u64,
    arg1: u64,
    arg2: u64,
) -> Status
```

Syscall number 11.

| Field | Value |
|---|---|
| Parameters | `entry` and `stack` are as for `process_start`. `arg1` and `arg2` are numbers. |
| Rights | `MANAGE` on `thread`, checked by the dispatch. |
| Blocks | No. |
| Effects | The thread starts at `entry` in user mode with `stack` as its stack pointer, `arg1` in `RDI` and `arg2` in `RSI`. It is placed on the processor with the least load that its affinity allows. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `entry` or `stack` is not allowed, as for `process_start`. | Nothing changed. |
| `BAD_STATE` | The thread has no process, is not `NEW`, or its process is not `RUNNING`. | Nothing changed. |

### `process_exit`

```text
process_exit(code: i64) -> Status
```

Syscall number 14.

| Field | Value |
|---|---|
| Parameters | `code` is the exit code of the process. |
| Rights | No handle argument: it ends the calling process. |
| Blocks | It does not return to the caller. |
| Effects | The calling process terminates, as [Termination](index.md#termination) says, with the exit code `code`. |

The call has no error.

### `thread_exit`

```text
thread_exit() -> Status
```

Syscall number 13.

| Field | Value |
|---|---|
| Parameters | None. |
| Rights | No handle argument: it ends the calling thread. |
| Blocks | It does not return to the caller. |
| Effects | The calling thread ends. When the exception channel of its process was made with `DEBUG_EVENTS`, the thread first reports `THREAD_EXITING` on its way back to user mode, and becomes `DEAD` when the report is resumed. Otherwise it becomes `DEAD` at once. When it was the last thread of the process that was started and not dead, the process terminates with exit code 0. Otherwise the thread gets the signal `TERMINATED`. |

The call has no error.

### `task_kill`

```text
task_kill(handle: Handle) -> Status
```

Syscall number 15.

| Field | Value |
|---|---|
| Parameters | `handle` is a process, a thread or a budget. |
| Rights | `MANAGE` on `handle`, and a handle of type `Process`, `Thread` or `Budget`, checked by the dispatch. |
| Blocks | For a budget: until every process of the budget has terminated. |
| Effects | A process terminates with exit code -1. A thread is ended as `thread_exit` ends it, and a thread in a wait, a stop, a suspension or an exception is woken to end. A budget: every process that belongs to the budget or to a budget below it terminates with exit code -1, also those created meanwhile, and the calling process goes last when it belongs there. |

The call has no error of its own.

### `process_get_thread`

```text
process_get_thread(process: Handle, koid: u64, out: *mut Handle) -> Status
```

Syscall number 88.

| Field | Value |
|---|---|
| Parameters | `koid` is the object ID of a thread. `out` receives a handle to it. |
| Rights | `MANAGE` on `process`, checked by the dispatch. |
| Blocks | No. |
| Effects | A new handle to the thread, with the default rights of a thread. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_FOUND` | `process` has no thread with that ID that is not dead. | Nothing changed. |
| `NO_RESOURCES` or `NO_MEMORY` | The kernel cannot make the list of threads, or the handle. | Nothing changed. |
| `INVALID_ARGS` | `out` is not in a mapped region. | Nothing changed. |

### `process_set_policy`

```text
process_set_policy(
    process: Handle,
    resource: Handle,
    policy: u32,
) -> Status
```

Syscall number 84.

| Field | Value |
|---|---|
| Parameters | `policy` is a set of the policies in [Types](#policies). |
| Rights | `MANAGE` on `process` and on `resource`, checked by the dispatch. `resource` is the root resource or a resource of the kind policy. |
| Blocks | No. |
| Effects | The policies of the process are replaced by `policy`. |

| Error | Returned when | State after |
|---|---|---|
| `WRONG_TYPE` | `resource` is not the root resource and not a policy resource. | Nothing changed. |
| `INVALID_ARGS` | `policy` has a bit that is not defined. | Nothing changed. |
| `NOT_SUPPORTED` | `policy` has `CODE_32BIT`. | Nothing changed. |
| `BAD_STATE` | The process is not `NEW`. | Nothing changed. |

### `process_set_syscall_gate`

```text
process_set_syscall_gate(
    process: Handle,
    code_start: u64,
    code_len: u64,
) -> Status
```

Syscall number 85.

| Field | Value |
|---|---|
| Parameters | `code_start` and `code_len` are a range of addresses. |
| Rights | `MANAGE` on `process`, checked by the dispatch. |
| Blocks | No. |
| Effects | The process may make system calls only from instructions in the range. A `syscall` instruction outside it is refused as a system call: the thread gets an exception of the kind `PROTECTION`, as if the instruction had raised a general protection fault, and the address in the report is that of the instruction. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `code_len` is 0, or `code_start` plus `code_len` overflows. | Nothing changed. |
| `BAD_STATE` | The process is not `NEW`, or already has a gate. | Nothing changed. |

### `process_ioports_enable`

```text
process_ioports_enable(
    process: Handle,
    resource: Handle,
    base: u64,
    size: u64,
) -> Status
```

Syscall number 44.

| Field | Value |
|---|---|
| Parameters | `base` and `size` are a range of I/O ports. |
| Rights | `MANAGE` on `process` and on `resource`, checked by the dispatch. The resource must grant the ports. |
| Blocks | No. |
| Effects | The threads of `process` may access the I/O ports of the range. The range is charged to the caller's budget, and the charge is released when the process record is destroyed, not when the process terminates. When the caller is a thread of `process`, the change takes effect at once. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `size` is 0. | Nothing changed. |
| `ACCESS_DENIED` | `resource` does not grant the ports as I/O ports. | Nothing changed. |
| `NO_RESOURCES` or `NO_MEMORY` | The range cannot be charged or recorded, or the kernel cannot make room in the port bitmap. | Nothing changed. |

### `thread_suspend`

```text
thread_suspend(thread: Handle) -> Status
```

Syscall number 86.

| Field | Value |
|---|---|
| Parameters | None beyond the handle. |
| Rights | `MANAGE` on `thread`, checked by the dispatch. |
| Blocks | No. |
| Effects | The thread's suspend count goes up by one. A thread that waits in a system call, or is stopped by a signal, leaves the wait, and the system call runs again when the thread has been resumed. The thread is in the state `SUSPENDED`, with the signal `SUSPENDED`, while its count is not 0 and it has stopped running. |

| Error | Returned when | State after |
|---|---|---|
| `BAD_STATE` | The thread is `NEW` or `DEAD`. | Nothing changed. |

### `thread_resume`

```text
thread_resume(thread: Handle) -> Status
```

Syscall number 87.

| Field | Value |
|---|---|
| Parameters | None beyond the handle. |
| Rights | `MANAGE` on `thread`, checked by the dispatch. |
| Blocks | No. |
| Effects | The thread's suspend count goes down by one, and a suspended thread runs again when the count reaches 0. |

| Error | Returned when | State after |
|---|---|---|
| `BAD_STATE` | The thread is `NEW` or `DEAD`, or its suspend count is 0. | Nothing changed. |

### `thread_set_user_base`

```text
thread_set_user_base(which: u32, value: u64) -> Status
```

Syscall number 12.

| Field | Value |
|---|---|
| Parameters | `which` is 0 for the `FS` base and 1 for the `GS` base. `value` is the new base, 0 or an address in the user address range. |
| Rights | No handle argument: it changes the calling thread. |
| Blocks | No. |
| Effects | The user base register of the calling thread is set. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `which` is not 0 or 1, or `value` is not 0 and not in the user address range. | Nothing changed. |

### `thread_read_state`

```text
thread_read_state(
    thread: Handle,
    kind: u32,
    buf: *mut u8,
    len: u64,
) -> Status
```

Syscall number 28.

| Field | Value |
|---|---|
| Parameters | `kind` is 0 for the general registers, 1 for the extended state and 2 for the debug registers, as listed in [Types](#thread-state). `buf` receives the state and `len` is its capacity. |
| Rights | `MANAGE` on `thread`, checked by the dispatch. |
| Blocks | No. |
| Effects | The state of the thread is copied to `buf`. Nothing changes. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `kind` is not 0, 1 or 2, or `buf` is not in a mapped region. | Nothing is written. |
| `BUFFER_TOO_SMALL` | `len` is below the size of the state. | Nothing is written. |
| `BAD_STATE` | The thread is not stopped, that is not in an exception or suspended with its registers recorded. | Nothing is written. |
| `NO_RESOURCES` or `NO_MEMORY` | The kernel cannot make the copy. | Nothing is written. |

### `thread_write_state`

```text
thread_write_state(
    thread: Handle,
    kind: u32,
    buf: *const u8,
    len: u64,
) -> Status
```

Syscall number 29.

| Field | Value |
|---|---|
| Parameters | `kind` and `buf` are as for `thread_read_state`, and `len` is the size of the state in `buf`, at least that of the kind. |
| Rights | `MANAGE` on `thread`, checked by the dispatch. |
| Blocks | No. |
| Effects | The state in `buf` replaces the state of the stopped thread. For the general registers, only the flags that user space controls are taken from `RFLAGS`, and bit 1 and `IF` are always set. The segment registers are not changed. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `kind` is not 0, 1 or 2, or `buf` cannot be read. | Nothing changed. |
| `BUFFER_TOO_SMALL` | `len` is below the size of the state. | Nothing changed. |
| `INVALID_ARGS` | General: `RIP` is not in the user address range, or a segment base is neither 0 nor in it. Extended: the length field does not equal the length of the area, or the image cannot be loaded. Debug: a debug register value is not allowed. | Nothing changed. |
| `BAD_STATE` | The thread is not stopped. | Nothing changed. |
| `NO_RESOURCES` or `NO_MEMORY` | The kernel cannot make the copy. | Nothing changed. |

## Types

### Process states

| Value | Name | Meaning |
|---|---|---|
| 0 | `NEW` | Made, not started. It has no running thread. |
| 1 | `RUNNING` | Started. |
| 2 | `TERMINATED` | Ended, and its teardown is done. |
| 3 | `STOPPED` | Stopped by a signal. |
| 4 | `TERMINATING` | Set first when it ends, until its teardown is done. |

### Thread states

| Value | Name | Meaning |
|---|---|---|
| 0 | `NEW` | Made, not started. |
| 1 | `RUNNABLE` | Running or ready to run. |
| 2 | `BLOCKED` | Waiting for something. |
| 3 | `EXCEPTION` | Waiting for the handler of an exception. |
| 4 | `DEAD` | Ended. |
| 5 | `SUSPENDED` | Suspended. |

### Policies

| Value | Name | Meaning |
|---|---|---|
| `1 << 0` | `ALLOW_WRITE_EXECUTE` | A mapping of the process can be writable and executable. |
| `1 << 1` | `CODE_32BIT` | Defined and refused: `process_set_policy` returns `NOT_SUPPORTED`. |

### Limits

| Name | Value | Meaning |
|---|---|---|
| `NAME_MAX` | 32 bytes | The longest name of a process or a thread. |
| `KERNEL_STACK_SIZE` | 32 KiB | The kernel stack of each thread. |
| Initial stack | up to the end of the user range | A start stack pointer may be the end of the user address range. |

### Scheduler constants

| Name | Value | Meaning |
|---|---|---|
| `DEFAULT_PRIORITY` | 16 | The priority of a new thread, with the weight 1024. |
| `MAX_PRIORITY` | 31 | The highest priority that a call can set. |
| Weight | 1024 times 1.25 to the power of the priority minus 16, rounded | The weight of a priority. The priority 0 has the weight 29, the priority 16 has 1024 and the priority 31 has 29104. |
| `SLICE_MAX` | 10 ms | The shortest scheduling period, and the longest that a queued thread waits among few threads. |
| `PERIOD_PER_THREAD` | 1 ms | The period grows by this much for each runnable thread. |
| `REQUEST_MAX` | 4 ms | The longest request of a thread. |
| `MIN_SLICE` | 50 µs | The shortest request, and the slice of a thread whose deadline has come while it is not eligible. |
| `MAX_CPUS` | 256 | The most processors, and the size of an affinity mask in bits. |
| `HEARTBEAT` | 1 s | In the diagnostic build, the longest that a processor's timer interrupts stay apart. |
| `WATCHDOG_LIMIT` | 10 s | In the diagnostic build, how long a processor may go without a timer interrupt, and user threads without running while one waits. |

### Exit codes

The exit code of a process says how it ended.

| Value | Meaning |
|---|---|
| The code of the call | `process_exit`. |
| 0 | The last started thread that was not dead ended. |
| -1 | `task_kill` on the process or on a budget that holds it. |
| -2 | An exception was resolved with `TERMINATE`, or its handler is gone or could not be told. |
| -3 | A signal whose default action terminates the process, an exception whose signal is blocked, ignored or cannot be made pending, or a failed signal frame or return. |

### Thread state

The state that `thread_read_state` and `thread_write_state` copy, all little-endian.

The general registers are 160 bytes, 20 values of 8 bytes in this order:

| Index | Register |
|---|---|
| 0 to 7 | `RAX`, `RBX`, `RCX`, `RDX`, `RSI`, `RDI`, `RBP`, `RSP` |
| 8 to 15 | `R8` to `R15` |
| 16 | `RIP` |
| 17 | `RFLAGS` |
| 18 | The user `FS` base |
| 19 | The user `GS` base |

A written `RFLAGS` keeps only the bits `CF`, `PF`, `AF`, `ZF`, `SF`, `TF`, `DF`, `OF` and `AC`, and always has bit 1 and `IF`.

The extended state is 8 bytes that hold the length of the area, followed by the area, which is an `XSAVE` image in the standard format. The size of the area is the extended state size of the processor. A written image is refused when it enables a component that is not enabled in `XCR0`, when it uses the compacted format, when the rest of its header is not zero, or when `MXCSR` has a bit outside the mask that the thread's current extended state records, which is `0xFFBF` when it records none.

The debug state is 48 bytes, six values of 8 bytes: `DR0` to `DR3`, `DR6` and `DR7`. A written `DR7` may set only the enable bits `L0` to `L3` and the condition and length fields, may not select I/O breakpoints, and an enabled breakpoint must be at an address in the user address range.

### Exceptions and signals

The exception kinds, the values of `ExceptionKind`:

| Value | Name | Raised by |
|---|---|---|
| 1 | `GENERAL` | A fault of a vector that has no kind of its own, such as vectors 4, 5, 7, 9, 15 and 20. |
| 2 | `PAGE_FAULT` | A page fault, vector 14, that is not resolved. |
| 3 | `UNDEFINED_INSTRUCTION` | An undefined instruction, vector 6. |
| 4 | `ARITHMETIC` | A divide error, vector 0. |
| 5 | `FLOATING_POINT` | A floating point error, vector 16 or 19. |
| 6 | `BREAKPOINT` | A breakpoint instruction, vector 3. |
| 7 | `DEBUG` | A debug trap, vector 1. |
| 8 | `PROTECTION` | A fault of vector 10, 11, 12, 13 (general protection) or 21, and a system call outside the syscall gate. |
| 9 | `ALIGNMENT` | A misaligned access, vector 17. |
| 10 | `OUT_OF_MEMORY` | A page fault that could not be resolved for lack of memory. |
| 11 | `THREAD_STARTING` | A thread starts, with `DEBUG_EVENTS`. |
| 12 | `THREAD_EXITING` | A thread ends, with `DEBUG_EVENTS`. |

The option `DEBUG_EVENTS` of `exception_channel_create` is `1 << 0`. The actions of `thread_resume_from_exception` are `RESUME` 0, `TERMINATE` 1 and `DELIVER_SIGNAL` 2.

The report of an exception is 48 bytes (`0x30`), in the byte order of the machine:

| Offset | Size | Field |
|---|---|---|
| `0x00` | 4 | The kind |
| `0x04` | 4 | Zero |
| `0x08` | 8 | The object ID of the process |
| `0x10` | 8 | The object ID of the thread |
| `0x18` | 8 | The address: the faulting address for `PAGE_FAULT`, the entry address for `THREAD_STARTING`, 0 for `THREAD_EXITING`, otherwise the address of the instruction |
| `0x20` | 8 | The vector in the low byte, and for the vectors 8, 10, 11, 12, 13, 14, 17, 21, 29 and 30, where the processor pushes an error code, that code in the high 32 bits. A system call outside the gate reports the vector 13 with the code 0, and the thread events report 0. |
| `0x28` | 8 | The report number of the thread, which `thread_resume_from_exception` takes. The first report of a thread has the number 1. |

Signal numbers:

| Value | Name | Default action |
|---|---|---|
| 4 | `ILL` | Terminate |
| 5 | `TRAP` | Terminate |
| 7 | `BUS` | Terminate |
| 8 | `FPE` | Terminate |
| 9 | `KILL` | Terminate. It cannot be caught, blocked or ignored. |
| 11 | `SEGV` | Terminate |
| 17 | `CHLD` | Ignore |
| 18 | `CONT` | Continue |
| 19 | `STOP` | Stop. It cannot be caught, blocked or ignored. |
| 20 | `TSTP` | Stop |
| 21 | `TTIN` | Stop |
| 22 | `TTOU` | Stop |
| 23 | `URG` | Ignore |
| 28 | `WINCH` | Ignore |

Every other number from 1 to `SIG_MAX` has the default action terminate. The signal with the number `n` has the bit `1 << (n - 1)` in a mask.

| Name | Value | Meaning |
|---|---|---|
| `SIG_MAX` | 64 | The highest signal number. |
| `SIG_RT_MIN` | 32 | The first real-time signal number. |
| `RT_QUEUE_MAX` | 1024 | The most real-time signals that a process and its threads hold queued. |
| `ALTSTACK_MIN` | 16384 bytes | The smallest alternate signal stack. |
| `ACTION_SIZE` | 32 bytes | The size of an action record. |
| `INFO_SIZE` | 40 bytes | The size of a signal information record. |

The action record is 32 bytes:

| Offset | Size | Field |
|---|---|---|
| `0x00` | 8 | The handler: 0 for the default action, 1 to ignore, otherwise the address of a handler in the user address range |
| `0x08` | 8 | The mask of signals that are blocked while the handler runs |
| `0x10` | 8 | The restorer, an address in the user address range when there is a handler |
| `0x18` | 4 | The flags: `RESTART` `1 << 0`, `ONSTACK` `1 << 1`, `NODEFER` `1 << 2`, `RESETHAND` `1 << 3`. Other bits are refused. |
| `0x1C` | 4 | Zero |

The information record is 40 bytes:

| Offset | Size | Field |
|---|---|---|
| `0x00` | 4 | The signal number |
| `0x04` | 4 | The code: 0 sent to a process, 1 sent to a thread, 2 from an exception. The value 3, for the kernel, is defined and never used. |
| `0x08` | 8 | The object ID of the sender |
| `0x10` | 8 | The value that the sender gave |
| `0x18` | 8 | The address of an exception |
| `0x20` | 4 | The kind of the exception |
| `0x24` | 4 | Zero |

### Signal frame

The kernel writes this frame on the stack of a thread to run a handler. The context address is the highest address aligned to 64 bytes at which the frame ends at or below the stack pointer less 128 bytes, or below the end of the alternate stack. The frame starts 72 bytes below the context address and must lie in the user address range.

| Offset from the context address | Size | Field |
|---|---|---|
| -72 | 8 | The restorer, which the handler returns to |
| -64 | 40 | The signal information record |
| `0x00` | 160 | The general registers, in the layout of the [thread state](#thread-state) |
| `0xA0` | 8 | The mask of blocked signals that the thread had before the wait or the handler, not a temporary wait mask |
| `0xA8` | 8 | The length of the extended state |
| `0xB0` | 16 | Zero |
| `0xC0` | the length at `0xA8` | The extended state, an `XSAVE` image |

The 24 bytes from 24 below the context address to the context address are zero. The handler starts with `RDI` the signal number, `RSI` the address of the information record, `RDX` the context address, `RSP` the address of the restorer's slot, and the direction flag clear. The other registers keep the values of the interrupted code, and `RAX` holds the status `INTERRUPTED` of a system call that the handler interrupted and that is not restarted.

### Information records

The record of the topic `INFO_PROCESS` (2) is `0x28` bytes, in the byte order of the machine, which is little-endian on x86-64:

| Offset | Size | Field |
|---|---|---|
| `0x00` | 8 | Exit code |
| `0x08` | 4 | State |
| `0x0C` | 4 | The number of threads that are not dead |
| `0x10` | 4 | The signal that ended the process, or 0 |
| `0x14` | 4 | The signal that stopped the process last, or 0 when it was never stopped |
| `0x18` | 8 | The CPU time that the threads of the process ran, in nanoseconds, including the slices that are running |
| `0x20` | 4 | The number of times the process was stopped |
| `0x24` | 4 | The number of times the process was continued |

The record of the topic `INFO_THREAD` (3) is `0x18` bytes:

| Offset | Size | Field |
|---|---|---|
| `0x00` | 4 | State |
| `0x04` | 4 | Priority |
| `0x08` | 4 | The kind of the exception, while the thread is in the state `EXCEPTION`, otherwise 0 |
| `0x0C` | 4 | Zero |
| `0x10` | 8 | The CPU time that the thread ran, in nanoseconds |

The topic `INFO_THREADS` (7) is a list of the 8-byte object IDs of the threads of a process that are not dead.
