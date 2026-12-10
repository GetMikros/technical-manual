---
title: Syscall interface reference
description: A system call is made with fixed registers and returns a status. This page lists the registers, the status values, the format of the declaring table, and the number and name of every call.
---

## Overview

The layouts and values that every system call shares: where the number and the arguments go, what comes back, the status values, the format of the table in `kernel/syscalls.yaml` that declares the calls, and the number and name of every call. How a call runs is in [Syscall interface](index.md). Each call has its own card on the page of the object or mechanism that it works on, and a card gives the same number as the table here. The bindings fill the registers from the arguments by zero extension, and the kernel takes the low 32 bits for a 32-bit argument.

## Types

### Registers

| Register | Use |
|---|---|
| `RAX` | The number of the call on entry. The status on return, a signed 64-bit integer. |
| `RDI` | Argument 1 |
| `RSI` | Argument 2 |
| `RDX` | Argument 3 |
| `R10` | Argument 4 |
| `R8` | Argument 5 |
| `R9` | Argument 6 |
| `R12` | Argument 7 |
| `R13` | Argument 8 |
| `RCX` | Holds the address of the instruction after `syscall` on entry, and is set to the return address on return. |
| `R11` | Holds `RFLAGS` on entry, and is set to the saved flags on return. |

A call has at most 8 arguments. Every other register keeps its value across a call, and the call changes `RAX`, `RCX` and `R11` only, except when a signal handler runs or a debugger changes the registers before the thread returns. The call is made with the instruction `syscall`, and the kernel returns with `sysret`, or with `iretq` when the handler changed the saved registers, reported an exception, or left an instruction pointer outside the user address range.

On entry the processor clears the flags `IF`, `TF`, `DF`, `AC` and `NT`, and the kernel enters with them clear. The user stack is not used: the kernel switches to the kernel stack of the thread first.

### Status values

A call returns `OK` in `RAX` when it succeeds, and a negative value when it fails.

| Value | Name | Typical meaning |
|---|---|---|
| 0 | `OK` | The call succeeded. |
| -1 | `INTERNAL` | An internal error of the kernel. |
| -2 | `NOT_SUPPORTED` | The object or the build does not support the operation. |
| -3 | `NO_RESOURCES` | A limit of a budget or of a table is reached. |
| -4 | `NO_MEMORY` | The kernel could not allocate. |
| -5 | `BAD_SYSCALL` | The number is not a call of this build. |
| -10 | `INVALID_ARGS` | An argument is not valid. |
| -11 | `BAD_HANDLE` | A handle value is not valid. |
| -12 | `WRONG_TYPE` | The handle's object is of another type than the call accepts. |
| -13 | `ACCESS_DENIED` | A right or an authority is missing. |
| -14 | `OUT_OF_RANGE` | A size or an offset is outside what is allowed. A user address that is not in the user address range gives `INVALID_ARGS`. |
| -15 | `BUFFER_TOO_SMALL` | A buffer is smaller than the result. |
| -20 | `BAD_STATE` | The object is in a state that does not allow the operation. |
| -21 | `TIMED_OUT` | A deadline passed. |
| -22 | `SHOULD_WAIT` | The operation would have to wait. |
| -23 | `CANCELED` | A wait ended because its handle was closed. |
| -24 | `PEER_CLOSED` | The other end is gone. |
| -25 | `NOT_FOUND` | The thing asked for does not exist. |
| -26 | `ALREADY_EXISTS` | The thing to make exists already. |
| -27 | `INTERRUPTED` | A signal or an exit request ended a wait. A suspension that ends a wait does not show: the call runs again after the resume. |
| -28 | `IO` | A device or a pager failed. |

The values -6 to -9 and -16 to -19 are not used.

### The syscall table

`kernel/syscalls.yaml` declares every call. The kernel's dispatch, the bindings of user space, the C header and the descriptions for the fuzzer are generated from it. Each entry has these keys.

| Key | Value |
|---|---|
| `name` | The name of the call, in `snake_case`. |
| `number` | The number that user space passes, unique in the table. |
| `arch` | The architectures that provide the call. The only one is `x86_64`. |
| `fuzz_only` | True for a call that exists only in fuzz builds. |
| `diag_only` | True for a call that exists only in diagnostic builds. |
| `spec` | A required, non-empty list of identifiers of the earlier documents that defined the call. The generated bindings repeat it in their comments. |
| `args` | The arguments in the order that they are passed. At most 8 on x86_64. |

An argument has a `name`, a `type` and a direction `dir`.

| Type | Direction | Meaning |
|---|---|---|
| `u32`, `u64`, `i32`, `i64` | `in` | An integer. The kernel takes the low 32 bits of the register for a 32-bit type. |
| `Handle` | `in` | A handle value, as a `u32`. |
| `*const T` | `in` | An address that the kernel reads. |
| `*mut T` | `out` or `inout` | An address that the kernel writes. |

`T` of a pointer is one of `u8`, `u32`, `u64`, `i32`, `i64` and `Handle`. A `Handle` argument also has the keys `object`, the type that it accepts, a list of types or `any`, and `rights`, the rights that it must hold, and optionally `allow_invalid`. A `*mut Handle` argument may name, in `object`, the type of the object whose handle it receives.

### Generated names

| Output | Name |
|---|---|
| The Rust binding of user space | `sys::<name>`, with the same arguments as the table. It executes `syscall` when the runtime library is built with its `runtime` feature, and otherwise calls the C function. A call that exists only in fuzz builds or only in diagnostic builds has a binding in those builds only. |
| The C function | `mikros_<name>`, declared in `<mikros/syscalls.h>`, returning `mikros_status_t`. Only the calls of every build have one. |
| The numbers for the fuzzer | `__NR_<name>`, for the architecture `amd64`. |

### Syscall numbers

The numbers run from 1 to 116 without a gap, and 0 is not a call.

| Number | Name | Build |
|---|---|---|
| 1 | `handle_close` | every build |
| 2 | `handle_duplicate` | every build |
| 3 | `handle_replace` | every build |
| 4 | `object_get_info` | every build |
| 5 | `budget_create` | every build |
| 6 | `budget_set_limits` | every build |
| 7 | `budget_set_thresholds` | every build |
| 8 | `process_create` | every build |
| 9 | `thread_create` | every build |
| 10 | `process_start` | every build |
| 11 | `thread_start` | every build |
| 12 | `thread_set_user_base` | every build |
| 13 | `thread_exit` | every build |
| 14 | `process_exit` | every build |
| 15 | `task_kill` | every build |
| 16 | `mem_create` | every build |
| 17 | `mem_read` | every build |
| 18 | `mem_write` | every build |
| 19 | `mem_set_size` | every build |
| 20 | `vm_map` | every build |
| 21 | `vm_unmap` | every build |
| 22 | `vm_set_inheritance` | every build |
| 23 | `channel_create` | every build |
| 24 | `channel_write` | every build |
| 25 | `channel_read` | every build |
| 26 | `exception_channel_create` | every build |
| 27 | `thread_resume_from_exception` | every build |
| 28 | `thread_read_state` | every build |
| 29 | `thread_write_state` | every build |
| 30 | `signal_set_action` | every build |
| 31 | `signal_set_mask` | every build |
| 32 | `signal_set_altstack` | every build |
| 33 | `process_signal` | every build |
| 34 | `thread_signal` | every build |
| 35 | `signal_get_pending` | every build |
| 36 | `signal_return` | every build |
| 37 | `signal_wait` | every build |
| 38 | `log_write` | every build |
| 39 | `log_read` | every build |
| 40 | `clock_get_monotonic` | every build |
| 41 | `thread_sleep` | every build |
| 42 | `log_console_release` | every build |
| 43 | `resource_create` | every build |
| 44 | `process_ioports_enable` | every build |
| 45 | `fuzz_cov_enable` | fuzz builds only |
| 46 | `fuzz_cov_disable` | fuzz builds only |
| 47 | `object_wait_one` | every build |
| 48 | `object_signal` | every build |
| 49 | `event_create` | every build |
| 50 | `timer_create` | every build |
| 51 | `timer_set` | every build |
| 52 | `timer_cancel` | every build |
| 53 | `thread_set_priority` | every build |
| 54 | `port_create` | every build |
| 55 | `object_wait_async` | every build |
| 56 | `port_wait` | every build |
| 57 | `port_queue` | every build |
| 58 | `port_cancel` | every build |
| 59 | `log_reader_create` | every build |
| 60 | `log_reader_read` | every build |
| 61 | `mem_op` | every build |
| 62 | `system_get_memory_info` | every build |
| 63 | `vm_protect` | every build |
| 64 | `mem_seal` | every build |
| 65 | `channel_call` | every build |
| 66 | `futex_wait` | every build |
| 67 | `futex_wake` | every build |
| 68 | `timeline_create` | every build |
| 69 | `timeline_signal` | every build |
| 70 | `timeline_get` | every build |
| 71 | `timeline_wait` | every build |
| 72 | `timeline_wait_async` | every build |
| 73 | `stream_create` | every build |
| 74 | `stream_write` | every build |
| 75 | `stream_read` | every build |
| 76 | `mem_clone` | every build |
| 77 | `pager_create` | every build |
| 78 | `pager_create_memory` | every build |
| 79 | `pager_supply` | every build |
| 80 | `pager_op` | every build |
| 81 | `pager_query_dirty` | every build |
| 82 | `pager_revoke` | every build |
| 83 | `system_get_random` | every build |
| 84 | `process_set_policy` | every build |
| 85 | `process_set_syscall_gate` | every build |
| 86 | `thread_suspend` | every build |
| 87 | `thread_resume` | every build |
| 88 | `process_get_thread` | every build |
| 89 | `process_read_memory` | every build |
| 90 | `process_write_memory` | every build |
| 91 | `fuzz_fail_alloc` | fuzz builds only |
| 92 | `fuzz_set_interval` | fuzz builds only |
| 93 | `fuzz_fail_random` | fuzz builds only |
| 94 | `fuzz_preempt_at` | fuzz builds only |
| 95 | `interrupt_create` | every build |
| 96 | `interrupt_ack` | every build |
| 97 | `interrupt_create_msi` | every build |
| 98 | `mem_create_physical` | every build |
| 99 | `mem_create_contiguous` | every build |
| 100 | `mem_create_pinned` | every build |
| 101 | `mem_get_physical` | every build |
| 102 | `mem_get_physical_pages` | every build |
| 103 | `bti_create` | every build |
| 104 | `bti_pin` | every build |
| 105 | `pmt_unpin` | every build |
| 106 | `bti_release_quarantine` | every build |
| 107 | `thread_set_affinity` | every build |
| 108 | `system_get_cpu_count` | every build |
| 109 | `signal_set_wait_mask` | every build |
| 110 | `mem_create_charged` | every build |
| 111 | `pager_lend` | every build |
| 112 | `diag_snapshot` | diagnostic builds only |
| 113 | `thread_yield` | every build |
| 114 | `firmware_variable_get` | every build |
| 115 | `firmware_variable_set` | every build |
| 116 | `thread_get_affinity` | every build |
