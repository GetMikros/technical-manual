---
title: Memory, threads and time in the C library
description: How the C library maps memory, creates and ends threads, waits on futexes, reads the clocks and sets processor affinity, with the limits and errors of each system call.
---

## Overview

The layer of the [C library](index.md) has no program break, and no allocator of its own: musl's `malloc` maps memory with `mmap`. This page covers the calls that map and protect memory (`syscall` and `privmap`), the threads (`thread`), the futexes (`futex`), the clocks and the sleeps (`clock`), and the processor affinity (`affinity`).

The calls rest on the [memory objects](../../../kernel/memory-objects/index.md), [address spaces](../../../kernel/address-spaces/index.md), [threads](../../../kernel/processes/index.md) and [timers](../../../kernel/waiting/timers.md) of the kernel. The clock page and the time page come from the [startup transfer](../index.md#starting-through-the-c-library) and the [time service](../../services/timesvc/index.md).

## Model

### Mappings

`mmap`, `mprotect` and `munmap` map and protect the process's address space. `brk` returns 0 whatever the argument, so that the program break does not exist. A mapping that asks for write and execute together is refused with `EACCES`, in `mmap` and in `mprotect`.

| Call | Condition | Error |
|---|---|---|
| `mmap` | The length is 0 | `EINVAL` |
| `mmap` | The length rounded up overflows | `ENOMEM` |
| `mmap` | The protection is both writable and executable | `EACCES` |
| `mmap` of a file | The offset is negative or not a multiple of 4096 | `EINVAL` |
| `mmap` of a file | The type in the flags is not `MAP_PRIVATE` (2), `MAP_SHARED` (1) or `MAP_SHARED_VALIDATE` (3) | `EINVAL` |
| `mmap` of a file | The descriptor is not open | `EBADF` |
| `mmap` of a file | The descriptor is neither a file nor a memory descriptor | `ENODEV`, and `EINVAL` for a handle |
| `mprotect` | The protection is writable and executable | `EACCES` |
| `mprotect` | The address is not page-aligned, with write or execute asked | `EINVAL` |
| `mprotect` | Execute is asked for a range that holds a tracked private mapping of a file | `EACCES` |
| `mprotect` | The range overflows | `ENOMEM` |

A private mapping of a file's own object that is read-only (not writable, not executable) is tracked by the layer in runs of start, length, source object and offset, which never overlap. Shared file mappings, mappings of memory descriptors, and private mappings that are writable or executable, or that are copies, are not tracked. `MAP_FIXED` first unmaps the range and forgets the runs in it. `munmap` removes the part of the runs that it covers, and splits a run in two when the cut lies inside it.

`mprotect` takes the runs into account. Execute over a range that holds a tracked run gives `EACCES`. Write over a range turns each tracked run in it into a writable clone of its own pages, mapped at the same address, and forgets the run; when that fails the pages are mapped read-only from the source again and the run stays tracked. Then the protection of the whole range is set. The `ENOMEM` for a range that overflows is checked only when write or execute is asked.

### Threads

A thread is a kernel thread of the process plus an entry in the layer's table, keyed by its thread ID and by its thread pointer, which is the `pthread_t`. The start stores the handle of the first thread; its entry is made when musl first calls `set_tid_address`, with the kernel object ID of the thread handle as its ID.

The syscall `clone` is not dispatched: musl's `__clone` jumps to `__mikros_clone`, which takes the flags `CLONE_VM`, `CLONE_THREAD` and `CLONE_SETTLS` together (`0x100`, `0x10000`, `0x80000`) and returns `ENOSYS` without them. Other flags are ignored apart from two: `CLONE_PARENT_SETTID` (`0x100000`) stores the new thread's ID at the address that the call gives, and `CLONE_CHILD_CLEARTID` (`0x200000`) makes the child's address the one that is cleared and woken when the thread ends.

## Behavior

### Creating a thread

1. The layer creates a kernel thread in the process, and takes its object ID as the thread ID; with `CLONE_PARENT_SETTID` the ID is stored.
2. It enters the thread in the table and writes the function and its argument on the new stack, 16 bytes below the top that is aligned to 16.
3. It starts the thread at its entry with the stack and the thread pointer. A start that fails removes the entry and closes the thread's handle.
4. The new thread sets its thread pointer (the FS base), takes the function and the argument from the stack, calls the function, and ends through `exit` with the value that it returned.

### Ending a thread

A thread that ends with `exit` and is owned by its creator and not detached is marked as ended and keeps its handle until `__mikros_thread_joined` removes it; any other thread that ends with `exit` is removed from the table. The last steps run without a stack of the thread's own: when a stack range is given the thread unmaps it, then clears the address of `CLONE_CHILD_CLEARTID` and wakes all of its waiters, then ends. `exit_group` ends the process with its code. `__mikros_unmapself` removes the entry and ends the thread with the stack unmapped.

### The calls

| Call | Behavior |
|---|---|
| `set_tid_address` | Records the first thread, and sets the address to clear at its exit. |
| `gettid` | The thread ID; `ESRCH` when it is not in the table. |
| `set_thread_area` | Sets the thread pointer to the address, with no check. |
| `sched_yield` | Yields the processor and returns 0. |
| `exit` | Ends the calling thread. |
| `exit_group` | Ends the process with the code. |

### Futexes

The operation is the number without the flag `FUTEX_PRIVATE` (128), which is ignored; futexes are keyed by memory object.

| Operation | Behavior |
|---|---|
| `FUTEX_WAIT` (0) | Waits while the word has the value. The timeout is relative and becomes a monotonic deadline; a negative one or a nanosecond field out of range gives `EINVAL`; a null pointer waits without a limit. Returns 0 or the error. |
| `FUTEX_WAKE` (1) | A count of 0 or less wakes none; a count of `i32::MAX` or more wakes all. Returns the number woken. |
| `FUTEX_REQUEUE` (3), `FUTEX_CMP_REQUEUE` (4) | No waiter is moved: the call wakes the waiters named by the first count and by the count in the timeout argument. `FUTEX_CMP_REQUEUE` first compares the word with the sixth argument of the call and gives `EAGAIN` when it differs. |
| Any other | `ENOSYS`. This includes the bit-set operations. |

### Clocks

| Clock | Number | Source |
|---|---|---|
| `CLOCK_REALTIME` | 0 | The time page's offset plus the monotonic clock |
| `CLOCK_MONOTONIC` | 1 | The clock page, or the kernel |
| `CLOCK_PROCESS_CPUTIME_ID` | 2 | The process's CPU time |
| `CLOCK_THREAD_CPUTIME_ID` | 3 | The CPU time of the thread whose handle the layer was given at the start |
| `CLOCK_BOOTTIME` | 7 | The same as the monotonic clock |

Another clock number gives `EINVAL`. The layer maps the clock page read-only at the start, and the time page when the transfer has one. When the source word of the clock page (offset 8) is 1, the monotonic clock is computed from the processor's time stamp counter, with no call to the kernel: the layer reads the sequence word at offset 0 and retries while it is odd or changes, then returns `ns_base + ((counter - tsc_base) * mult >> shift)`, with `mult` at offset 0x10, `shift` at 0x14, `tsc_base` at 0x18 and `ns_base` at 0x20. For any other source the layer asks the kernel. With no time page, the real-time clock asks `mikros.time.Clock` through the process's directory for one: a second thread that asks at the same time, or a directory that has no such service, gets `EAGAIN`; any other status of the directory maps through the table of statuses, and a failed call or a failed mapping gives `EIO`. The CPU clocks read a 40-byte record of the kernel (the process at offset 0x18, the thread at 0x10); a short record gives `EIO`.

`nanosleep` and `clock_nanosleep` take `CLOCK_MONOTONIC` and `CLOCK_REALTIME`, and any other clock gives `EINVAL`; a null request gives `EFAULT`. An absolute real-time deadline is converted with the real-time clock. A sleep that a signal interrupts returns `EINTR`, and writes the time left for a relative sleep. `__mikros_timezone(buf, len, refresh)` copies the time zone name that it got from `mikros.time.Clock` and a `NUL` into the buffer and returns 0, or returns -1 for an empty name, an absolute one, one with an empty part or a `.` or `..` part, one that does not fit, or a null buffer. It keeps the name and asks the service again only on the first call and when `refresh` is not 0.

### Affinity

`__mikros_cpu_count` returns the number of processors, or the negated error. `__mikros_sched_affinity(pid, ...)` takes 0 for the calling thread, the process's own ID for its first thread, and gives `ESRCH` for any other process. `__mikros_thread_affinity` takes a `pthread_t`; it finds a thread that has ended but has not been joined too. The kernel's status "invalid arguments" becomes `EINVAL`, and "buffer too small" does when the affinity is read; the other statuses map by the table of the [reference](reference.md#errors-of-kernel-statuses).

## Invariants

- No mapping is writable and executable at once.
- A private run of the layer never overlaps another.
- A thread's entry is in the table from its start until it exits, or, when it is joinable, until `__mikros_thread_joined`.
- The stack of a thread is unmapped before its waiters are woken, so that no thread runs on it afterwards.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A thread does not start | The kernel cannot create or start it | The entry is removed and its handle closed; the error is returned | Retry |
| `clone` is refused | The flags lack `CLONE_VM`, `CLONE_THREAD` or `CLONE_SETTLS` | `ENOSYS` | Use `pthread_create` |
| No time page | The process has none and the time service is not reachable | `CLOCK_REALTIME` gives `EAGAIN` or `EIO` | Try again |
| A file is shorter than its mapping | The mapping covers pages beyond the end of the file | Those pages are reserved with no access | None |
