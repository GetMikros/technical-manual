---
title: Polling, timers and signals in the C library
description: How the C library waits for descriptors with poll, select and epoll, counts timer expirations in timerfd, and delivers signals, with the limits and errors of each system call.
---

## Overview

The layer of the [C library](index.md) waits for descriptors with one kernel port for each call of `poll`, `ppoll`, `select` and `pselect6`, and one port for each `epoll` instance. A timer descriptor wraps a kernel timer and counts its expirations itself. Signals are the kernel's thread signals, with a trampoline in the layer that calls the C handler. This page covers `poll`, `epoll`, `timerfd` and `signal`.

The page depends on the kernel's [ports and waiting](../../../kernel/waiting/index.md), [timers](../../../kernel/waiting/timers.md) and [signals](../../../kernel/processes/signals.md), and on the [descriptors](descriptors.md) that it waits for.

## Model

### What can be waited for

| Description | `poll`, `select` | `epoll` | Ready when |
|---|---|---|---|
| Stream, channel | Yes | Yes | Readable, writable, or the peer closed (which is always watched) |
| Epoll | Yes, for input | Yes, for input | Its port has a packet |
| Timer | Yes, for input | Yes, for input | The timer has expired |
| Terminal | Yes | Yes | The input or output event of the terminal service |
| File, directory, folder, memory | Yes | `EPERM` | Always ready for the events asked |
| Handle | Never ready | `EPERM` | Never |
| A closed descriptor | `POLLNVAL` | `EBADF` | |

### Limits

| Limit | Value | Error |
|---|---|---|
| Descriptors in a `poll` or bits in a `select` set | 1024 | `EINVAL` beyond |
| Events of an `epoll_wait` | 1 to `i32::MAX` | `EINVAL` outside |
| Depth of nested `epoll` instances | 4 | `ELOOP` at 4 or more |
| Signals | 64, numbered 1 to 64 | `EINVAL` outside |
| Size of a signal set | 8 bytes | `EINVAL` otherwise |
| The smallest alternate signal stack | 16384 bytes | `ENOMEM` below |

## Behavior

### poll and select

A call makes one port. Each stream, channel, timer, epoll instance and terminal is watched with an asynchronous wait whose key is the entry's index plus 1, on the signals of its kind; the packet carries the signals that were observed. Files, directories, folders and memory descriptors are ready at once, and handles never. The call waits for the first packet until its deadline, then takes the packets that are ready with no wait. When the wait times out the loop ends. The waits that did not end are cancelled when the call returns.

`poll` takes a timeout in milliseconds: a negative one waits without a limit, 0 does not wait, otherwise the deadline is the monotonic clock plus the timeout. `ppoll` and `pselect6` take a timespec (a null pointer waits without a limit; a negative time gives `EINVAL`), and set the signal mask that they are given just before the wait. `select` takes a timeval: a negative number of seconds, or microseconds outside 0 to 999999, gives `EINVAL`.

The events that are reported are `POLLIN` and `POLLRDNORM` for input, `POLLOUT` and `POLLWRNORM` for output, and `POLLHUP` when the peer is closed. `POLLPRI` is never reported, so the exception set of `select` is never set. `poll` returns the number of entries with a report. `select` returns `EBADF` when any entry is a closed descriptor, and otherwise clears each set, sets the ready bits, and returns the number of bits that are set in the three sets, a descriptor in two sets counting twice.

### epoll

An `epoll` instance is a kernel port. `epoll_create` takes a size that must be positive, and `epoll_create1` takes its flags. `epoll_ctl` adds (`EPOLL_CTL_ADD` 1), deletes (2) or changes (3) an entry; an entry is keyed by the descriptor number and its description. Adding an entry that exists gives `EEXIST`, and changing or deleting one that does not exist `ENOENT`. A null event for an add or change gives `EFAULT`. A description that cannot be watched gives `EPERM`. The flags are those of Linux: an unknown bit gives `EINVAL`, `EPOLLEXCLUSIVE` and `EPOLLWAKEUP` are accepted and have no effect, and `EPOLLPRI` is accepted and never reported. On `EPOLL_CTL_ADD` of an epoll instance into another, a loop, or a nesting that reaches depth 4 counted from the added instance, gives `ELOOP`; adding an instance to itself gives `EINVAL`.

Each entry is registered with an asynchronous wait on its object. An entry that is level-triggered is looked at again at each wait, with a wait of no time, and a packet is queued for one that is still ready. An `EPOLLET` entry reports once for each packet, and an `EPOLLONESHOT` entry is spent after one report until it is changed with `EPOLL_CTL_MOD`. An entry whose description was closed is dropped. A failed `EPOLL_CTL_MOD` cancels the old registration first, so that the entry is removed from the instance and the error returned.

`epoll_wait` and `epoll_pwait` take the maximum number of events and a timeout in milliseconds; `epoll_pwait` takes a signal mask, and when one is given its size must be 8.

### Timer descriptors

`timerfd_create` takes `CLOCK_MONOTONIC` only and the flags `TFD_NONBLOCK` and `TFD_CLOEXEC`, and any other value gives `EINVAL`. The timer is a kernel timer. `timerfd_settime` takes the flag `TFD_TIMER_ABSTIME` only; a null new value gives `EFAULT`, a negative time or a nanosecond field of 1e9 or more gives `EINVAL`, and a value of 0 disarms the timer. The old value is written to the caller before the kernel call. `timerfd_gettime` gives `EFAULT` for a null pointer.

The layer counts the expirations. A read of fewer than 8 bytes gives `EINVAL`. It waits for the timer's signal and returns the count as 8 bytes: the periods that have passed, `(now - next) / interval + 1`, or 1 for a timer that has no interval, which it then disarms. With `O_NONBLOCK` and no expiry the read gives `EAGAIN`.

### Signals

`rt_sigaction` takes a signal in 1 to 64 and a set size of 8, and gives `EINVAL` otherwise. A handler other than the default (0) and ignore (1) is replaced by the layer's trampoline, with the restorer. The flags map to the kernel's action: `SA_RESTART` to 1, `SA_ONSTACK` to 2, `SA_NODEFER` to 4 and `SA_RESETHAND` to 8; `SA_SIGINFO` and `SA_RESTORER` stay with the layer's record, which a later call returns. A failure of the kernel restores the previous record and returns the error.

When a signal is delivered the trampoline calls the C handler with a `siginfo` of 128 bytes and a context that holds the registers and the mask, and copies them back afterwards. A signal that arrives in a thread whose thread pointer has not been set is held: it is blocked in the saved mask, and is sent again to the process when it was sent to it (code 0), or to the starting thread when the signal belongs to it; otherwise it stays blocked. `si_code` is `SI_USER` (0) for a signal from `kill`, `SI_QUEUE` (-1) for one with a value, `SI_TKILL` (-6) for `tkill`, a value that depends on the exception for an exception (1 `SEGV_MAPERR` for a page fault, 2 `SEGV_ACCERR` for a protection fault, 1 for an arithmetic fault, 7 for a floating-point one, and `SI_KERNEL` (0x80) for the others), with the fault address at offset 16, and `SI_KERNEL` for any other signal.

| Call | Behavior |
|---|---|
| `rt_sigprocmask` | `how` is 0 (block), 1 (unblock) or 2 (set), else `EINVAL`; the size must be 8; a null set only reads the mask. |
| `rt_sigpending` | Returns the pending set. |
| `rt_sigsuspend`, `pause` | Sets the wait mask and sleeps until a signal, and returns `EINTR`. |
| `rt_sigtimedwait` | A null set gives `EINVAL`; the timeout is relative and a negative one gives `EINVAL`; a timeout gives `EAGAIN`; returns the signal number and fills the `siginfo` when asked. |
| `sigaltstack` | Called on the alternate stack gives `EPERM`; a size under 16384 gives `ENOMEM`. `SS_ONSTACK` is 1 and `SS_DISABLE` 2. |
| `kill` | Signal 0 to 64, else `EINVAL`. A process ID of 1 or more names that process, 0 the caller's group, -2 or less the group of its absolute value, and -1 every process except init and the caller. The calls go to the process manager; see [Processes](processes.md). |
| `tkill`, `tgkill` | Signal 0 to 64, else `EINVAL`. The thread is found by its ID, else `ESRCH`. Signal 0 only tests that it exists. `tgkill` ignores the thread group argument. |

## Invariants

- The unfinished waits of a `poll` or `select` call are cancelled when the call ends.
- Nesting of epoll instances is at most 4 deep and never a loop.
- A signal's C handler runs with the saved mask restored on return.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| `poll` finds a closed descriptor | The descriptor is not open | The entry reports `POLLNVAL`; `select` gives `EBADF` | Close nothing that is waited for |
| An epoll change fails | The kernel refuses the new wait | The entry is gone from the instance and the error is returned | Add it again |
| A signal arrives before the thread is set up | The thread pointer is 0 | The signal is held and sent again | None |

## Security considerations

A signal to another process is a request to the process manager, which decides whether the caller may send it and, for a group, to whom; the layer's refusal is `EPERM` when the manager answers `AccessDenied` and `ESRCH` when there is no such process. `kill(-1, ...)` never signals init.
