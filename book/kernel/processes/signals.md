---
title: Signals and exceptions
description: How a thread learns what happened to it, through exceptions that the processor raises and signals that processes and the kernel send, how they are queued and delivered, and the operations on them.
---

## Overview

Two mechanisms tell a thread that something has happened. An exception is raised by the thread itself, such as a page fault that is not resolved, an undefined instruction or a breakpoint. A signal is sent to a process or a thread, by another process or by the kernel. A process that has an exception channel gets its exceptions as messages on it and decides what happens to the thread. Without a channel, an exception becomes a signal for the thread that raised it.

The mechanism depends on the [handle and channel](../channel/index.md) machinery for the exception channel, and on the [scheduler](scheduler.md) for waking and stopping threads. Signals reach a thread when it returns to user mode, so a thread that is in the kernel takes them when its system call ends or when it is interrupted. The [reference](reference.md#exceptions-and-signals) lists the kinds, the numbers and the layouts.

## Model

### Exceptions and the exception channel

A process has at most one exception channel at a time, made with `exception_channel_create`. The kernel keeps one end and the caller gets the other, and the channel's rights are those of a channel. A new channel is refused with `ALREADY_EXISTS` while an earlier one still has its other end open.

When a thread raises an exception and its process has a channel, the thread enters the state `EXCEPTION` and the kernel writes a report on the channel: a message of 48 bytes that carries one handle to the thread, with the rights `DUPLICATE`, `TRANSFER`, `WAIT`, `MANAGE` and `INSPECT`. The thread waits there until the handler calls `thread_resume_from_exception` with the report's number and an action. The number is a counter of the thread, so a report that a later one replaced, or an exception that has been resumed already, is stale and is refused with `BAD_STATE`.

The actions are `RESUME`, which lets the thread run again from where it is, with the registers that the handler may have changed through `thread_write_state`, `TERMINATE`, which terminates the process with the exit code -2, and `DELIVER_SIGNAL`, which turns the exception into the signal that it stands for.

A channel made with the option `DEBUG_EVENTS` also gets reports for the start and the end of every thread, of the kinds `THREAD_STARTING` and `THREAD_EXITING`. Those two reports can be resumed or terminated but not turned into a signal.

The process ends with the exit code -2 when the handler's end of the channel is closed while a thread waits for it, when the report cannot be written, or when the handler asks for `TERMINATE`.

### Exceptions without a channel

Without a channel, a thread start or exit is not reported, and any other exception becomes a signal for the thread: an undefined instruction gives `ILL`, an arithmetic or floating point error `FPE`, a breakpoint or a debug trap `TRAP`, a misaligned access or running out of memory `BUS`, and every other kind `SEGV`. When the thread blocks that signal, or the process ignores it, or the signal cannot be made pending, the process terminates because of the signal. After the handler's end of the channel has closed, the process has no channel, and its exceptions become signals again.

### Signals

A signal has a number from 1 to `SIG_MAX`. The numbers below `SIG_RT_MIN` are standard: a standard signal that is pending already is not queued again. The others are real-time: each one is queued with its information, up to `RT_QUEUE_MAX` for the whole process, and each is charged to the budget of its sender until it is taken.

A signal is sent to a process or to one thread. A signal for a process is taken by the first thread that does not block it. Each thread has a mask of the signals that it blocks and an optional alternate stack for handlers. `KILL` and `STOP` can be neither caught, blocked nor ignored. Each process has an action for every signal: the default, ignore, or a handler with a mask, a restorer and flags.

The default actions are: ignore for `CHLD`, `URG` and `WINCH`, continue for `CONT`, stop for `STOP`, `TSTP`, `TTIN` and `TTOU`, and terminate for every other signal. Making `CONT` pending discards the stop signals that are pending, and making a stop signal pending discards a pending `CONT`.

### Stopping a process

A signal whose action is the default stop makes the process `STOPPED`. Each of its threads then stops where it is about to return to user mode, and a stopped process acts only on `KILL`. `CONT` makes the threads run again at once when it is sent.

## Operations

### `exception_channel_create`

```text
exception_channel_create(
    process: Handle,
    options: u32,
    out: *mut Handle,
) -> Status
```

Syscall number 26.

| Field | Value |
|---|---|
| Parameters | `options` is 0 or `DEBUG_EVENTS`. `out` receives the handle of the channel. |
| Rights | `MANAGE` on `process`, checked by the dispatch. |
| Blocks | No. |
| Effects | A channel whose other end the kernel keeps for the process. It is charged to the caller's budget as a channel is. The handle has the default rights of a channel. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `options` has a bit other than `DEBUG_EVENTS`, or `out` is not in writable user memory. | Nothing changed. |
| `ALREADY_EXISTS` | The process has a channel whose other end is open. | Nothing changed. |
| `NO_RESOURCES` or `NO_MEMORY` | The channel cannot be charged or allocated, or the handle table is full. | Nothing changed. |

### `thread_resume_from_exception`

```text
thread_resume_from_exception(
    thread: Handle,
    report_id: u64,
    action: u32,
) -> Status
```

Syscall number 27.

| Field | Value |
|---|---|
| Parameters | `report_id` is the number in the report. `action` is 0 for `RESUME`, 1 for `TERMINATE` and 2 for `DELIVER_SIGNAL`. |
| Rights | `MANAGE` on `thread`, checked by the dispatch. |
| Blocks | No. |
| Effects | `RESUME` makes the thread run again. `TERMINATE` terminates the process with exit code -2. `DELIVER_SIGNAL` makes the thread run again with the exception turned into its signal, which it takes before it returns to user mode. |

| Error | Returned when | State after |
|---|---|---|
| `BAD_STATE` | The thread is not in the state `EXCEPTION`, or `report_id` is not that of its current report. This is checked first, so it also hides an invalid `action`. | Nothing changed. |
| `INVALID_ARGS` | `action` is not 0, 1 or 2. | Nothing changed. |
| `BAD_STATE` | `action` is `DELIVER_SIGNAL` and the report is `THREAD_STARTING` or `THREAD_EXITING`. | Nothing changed. |

### `signal_set_action`

```text
signal_set_action(
    signo: u32,
    action: *const u8,
    old: *mut u8,
) -> Status
```

Syscall number 30.

| Field | Value |
|---|---|
| Parameters | `signo` is from 1 to `SIG_MAX`. `action` is an action record of `ACTION_SIZE` bytes, or null to leave the action as it is. `old` receives the earlier action, or is null. |
| Rights | No handle argument: it changes the calling process. |
| Blocks | No. |
| Effects | The action of the process for `signo` is replaced. When the new action ignores the signal, the pending instances of it, for the process and for every live thread, are discarded. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `signo` is not a signal number. `action` is not null and `signo` is `KILL` or `STOP`, or the record cannot be read or is not valid. `old` is not null and not in writable user memory. | Nothing changed. |
| `NO_RESOURCES` or `NO_MEMORY` | The kernel cannot make the list of threads or prepare `old`. | Nothing changed. |

### `signal_set_mask`

```text
signal_set_mask(how: u32, mask: u64, old: *mut u64) -> Status
```

Syscall number 31.

| Field | Value |
|---|---|
| Parameters | `how` is 0 to add `mask` to the blocked signals, 1 to remove it, and 2 to replace them. `old` receives the earlier mask, or is null. `KILL` and `STOP` are removed from `mask` first. |
| Rights | No handle argument: it changes the calling thread. |
| Blocks | No. |
| Effects | The thread's mask changes as `how` says. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `how` is above 2, or `old` is not null and not in writable user memory. | Nothing changed. |

### `signal_set_wait_mask`

```text
signal_set_wait_mask(mask: u64) -> Status
```

Syscall number 109.

| Field | Value |
|---|---|
| Parameters | `mask` is the temporary mask, without `KILL` and `STOP`. |
| Rights | No handle argument. |
| Blocks | No. |
| Effects | The calling thread's next system call, when it is `port_wait`, `futex_wait`, `object_wait_one` or `thread_sleep`, runs with `mask` as its mask. |

The call has no error.

### `signal_set_altstack`

```text
signal_set_altstack(base: u64, size: u64, old: *mut u64) -> Status
```

Syscall number 32.

| Field | Value |
|---|---|
| Parameters | `base` and `size` are the alternate stack, or both 0 to remove it. `size` is at least `ALTSTACK_MIN`, and the range lies in the user address range. `old` receives the earlier base and size, two values of 8 bytes, or is null. |
| Rights | No handle argument. |
| Blocks | No. |
| Effects | The calling thread's alternate stack is replaced. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `base` and `size` are not both 0 and the stack is smaller than `ALTSTACK_MIN` or not in the user range, or `old` is not null and not in writable user memory. | Nothing changed. |
| `BAD_STATE` | The thread is running on its alternate stack. | Nothing changed. |

### `process_signal`

```text
process_signal(process: Handle, signo: u32, value: u64) -> Status
```

Syscall number 33.

| Field | Value |
|---|---|
| Parameters | `signo` is from 1 to `SIG_MAX`, or 0 to check only. `value` is a number that goes into the information record. |
| Rights | `SIGNAL` on `process`, checked by the dispatch. |
| Blocks | No. |
| Effects | The signal is pending for the process, with the record: the number, the code `CODE_PROCESS`, the object ID of the sending process and `value`. Threads that wait are woken, and threads that run take it on their way back to user mode. `CONT` lets a stopped process run again, and `KILL` wakes its stopped threads. A real-time signal is charged to the caller's budget until it is taken. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `signo` is above `SIG_MAX`. | Nothing changed. |
| `BAD_STATE` | The process is neither `RUNNING` nor `STOPPED`. | Nothing changed. |
| `SHOULD_WAIT` | `signo` is a real-time signal and `RT_QUEUE_MAX` signals are queued. | Nothing changed. |
| `NO_RESOURCES` or `NO_MEMORY` | The signal cannot be charged or queued, or the list of threads cannot be made. | Nothing changed. |

A `signo` of 0 returns success without sending anything.

### `thread_signal`

```text
thread_signal(thread: Handle, signo: u32, value: u64) -> Status
```

Syscall number 34.

| Field | Value |
|---|---|
| Parameters | `signo` is from 1 to `SIG_MAX`. `value` is as for `process_signal`. |
| Rights | `SIGNAL` on `thread`, checked by the dispatch. |
| Blocks | No. |
| Effects | As for `process_signal`, but the signal is pending for the thread alone, with the code `CODE_THREAD`. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `signo` is not a signal number. | Nothing changed. |
| `BAD_STATE` | The thread is `NEW` or `DEAD`, or has no process. | Nothing changed. |
| `SHOULD_WAIT`, `NO_RESOURCES`, `NO_MEMORY` | As for `process_signal`. | Nothing changed. |

### `signal_get_pending`

```text
signal_get_pending(out: *mut u64) -> Status
```

Syscall number 35.

| Field | Value |
|---|---|
| Parameters | `out` receives the set of signals that are pending for the calling thread or its process, as a mask of the bits of `bit(signo)`. |
| Rights | No handle argument. |
| Blocks | No. |
| Effects | Nothing changes. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `out` is not in writable user memory. | Nothing is written. |

### `signal_wait`

```text
signal_wait(mask: u64, deadline: i64, out: *mut u8) -> Status
```

Syscall number 37.

| Field | Value |
|---|---|
| Parameters | `mask` is the set of signals to wait for, without `KILL` and `STOP`. `deadline` is an absolute time on the monotonic clock. `out` receives the information record of the signal, `INFO_SIZE` bytes. |
| Rights | No handle argument. |
| Blocks | Until a signal of the mask is pending for the thread or its process, a signal that runs an action or terminates arrives, the thread is to be suspended, or the deadline passes. |
| Effects | The signal is taken, the thread's own before its process's, and its record is written to `out`. The action of the signal does not run. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `out` is not in writable user memory of `INFO_SIZE` bytes. | Nothing changed. |
| `INTERRUPTED` | A signal that is not ignored and is not in `mask` is pending, or the thread is asked to end. A suspension does not return the error: the call runs again when the thread is resumed. | Nothing changed. |
| `TIMED_OUT` | The deadline passed, or the thread is dead. | Nothing changed. |

### `signal_return`

```text
signal_return(context: u64) -> Status
```

Syscall number 36.

| Field | Value |
|---|---|
| Parameters | `context` is the address of the saved context that the handler was given in `RDX`. |
| Rights | No handle argument. |
| Blocks | It does not return to its caller. |
| Effects | On the way back to user mode, the registers, the extended state and the mask are restored from the context, so the thread continues where the signal interrupted it. A context that cannot be read, is not allowed, has an extended state of another size, or has a reserved field that is not zero terminates the process as `SEGV` would. |

The call itself has no error: its status is never seen.

## Behavior

### Delivery

A thread takes its signals on its way back to user mode, at the end of a system call or of an interrupt. The kernel looks first at the signals pending for the thread and then at those pending for its process, in order of signal number, and skips the ones that the thread blocks.

```mermaid
flowchart TD
    A["A thread returns to user mode"] --> B{"The process is stopped?"}
    B -- "yes" --> C["Only KILL is taken; otherwise the thread stops here"]
    B -- "no" --> D{"A pending signal that the thread does not block?"}
    D -- "no" --> R["Return to user mode, restarting a wait that a stop or continue interrupted"]
    D -- "yes" --> E{"The action"}
    E -- "ignore, or default ignore or continue" --> D
    E -- "default stop" --> S["The process stops"]
    E -- "default terminate" --> T["The process terminates with exit code -3"]
    E -- "a handler" --> F["Write a signal frame on the stack"]
    F -- "the frame cannot be written" --> G["The process terminates as if by SEGV"]
    F --> D
```

A signal frame is written on the thread's stack, below the red zone of 128 bytes, or on the alternate stack when the action has `ONSTACK`, the thread has an alternate stack and it is not on it already. `ONSTACK` has no effect without an alternate stack. When several signals are taken on one return, each frame is written below the previous one, so that the handler of the last signal runs first. The thread then continues at the handler, with the signal number in `RDI`, the address of the information record in `RSI` and the address of the saved context in `RDX`. The stack pointer points at the restorer's address, so that the handler returns to the restorer, which calls `signal_return` with the context address. The [reference](reference.md#signal-frame) gives the layout.

While the handler runs, the signals in the action's mask are blocked, and so is the signal itself unless the action has `NODEFER`. When the handler interrupted a wait under a temporary mask, that mask stays in force too, and the context keeps the mask that the thread had before the wait. An action with `RESETHAND` goes back to the default when its handler starts. `signal_return` restores the registers, the extended state and the mask from the context. A context that cannot be read, or has an instruction pointer or a segment base that is not in the user address range, or an extended state of the wrong size or format, terminates the process as `SEGV` would.

### Interrupted system calls

A signal that is not ignored ends a wait in a system call with `INTERRUPTED`: one with a handler, one whose default action is terminate, stop or continue. When the action has the flag `RESTART`, the kernel moves the instruction pointer back to the `syscall` instruction and sets the number of the call again, so the call runs again after the handler returns. A wait that a stop, a continue or a suspension interrupted, without a handler, runs again with the same arguments. A `channel_call` ends only for a signal that terminates the process or runs a handler without `RESTART`, and a suspension does not end it. An interrupted `channel_call` is not run again. A wait that runs under a temporary mask is different: it returns `INTERRUPTED` for a signal, also when the action has `RESTART` and also for a stop or a continue, and only a suspension runs it again, with the same temporary mask.

### Waiting for signals

`signal_wait` waits for a signal in a mask, and returns its information record instead of running an action. The signal stays pending while the kernel prepares the output, and another thread that takes it meanwhile makes this one wait again. `signal_set_wait_mask` gives the thread a temporary mask for the next of `port_wait`, `futex_wait`, `object_wait_one` and `thread_sleep`: it applies from before the wait begins, and the saved mask comes back when the call ends. Any other call drops the temporary mask.
