---
title: Random numbers and firmware variables
description: The kernel serves random bytes from a generator that it seeds and reseeds, and lets a process use the firmware variables that carry its vendor GUID. This page explains both and lists their calls.
---

## Overview

Two services of the kernel are not about hardware that a driver owns. The random number generator gives every process random bytes with `system_get_random`, from a generator that the kernel seeds at start-up and reseeds from the processor's random sources. The firmware variable calls let a process with a resource of the kind `FIRMWARE` read and write the UEFI variables that carry the vendor GUID of Mikros.

The generator depends on the firmware's seed in `BootInfo`, on the processor's random instructions and on the clock. The variable calls depend on the firmware's runtime services, which [Kernel start-up](../startup/index.md#platform-setup) says the kernel finds at start-up.

## Model

### The generator

The generator has a 32-byte key and a flag that says whether it has been seeded. A reseed replaces the key with the BLAKE2s-256 hash of a fixed string, the old key and each input, where the fixed string is `Mikros kernel RNG v1` and each input comes with its length as a little-endian 64-bit integer, so that inputs cannot run into each other. A request is served from the ChaCha20 keystream under the key, in the form with a 96-bit nonce, which is all zeros, and the block counter at 0: the first 32 bytes of the keystream become the next key, so that a later key leaks nothing about earlier output, and the bytes after them are the output. The generator refuses a request until it has been seeded, and refuses a request of more than 4096 bytes.

### Seeding and reseeding

The kernel seeds the generator at start-up, after the other processors have started, from the firmware's seed in `BootInfo`, which is 32 bytes and is used when `BootInfo` marks it valid, and the processor's random source, which tries `RDSEED`, when CPUID reports it, and then `RDRAND`, when CPUID reports it, and takes four 64-bit words from each, trying each word up to 10 times and skipping a word that fails. When there is no firmware seed and the instructions gave no output, the kernel measures the cycle counter across 2048 short busy loops and seeds from those, and logs a warning that the generator is seeded from timer measurements. With a firmware seed and no output from the processor, the generator is seeded from the firmware's 32 bytes alone, with no warning.

When CPUID reports a random source, the kernel reseeds the generator from it on a deadline of the maintenance of the boot processor, 290 seconds after the last successful reseed, and one second after a try that gave nothing, counted from the time the deadline was served. When CPUID reports no source there are no later reseeds. Other kernel code also takes random bytes from the generator, and does not clear its copy as `system_get_random` does.

### Firmware variables

A variable is named by 1 to 64 ASCII letters and digits, and has the vendor GUID `0663E1BD-86CE-4E8B-A025-500D76C60A1A`, the only one that the calls use. The kernel converts the name to UCS-2 and calls the firmware's `GetVariable` or `SetVariable` while it holds a lock, through the runtime window that it keeps. A page fault or a general protection fault in the firmware's code, with the instruction pointer in the window, ends the call with `IO`, removes the window's mappings and turns the firmware's runtime services off until the next boot. Any other exception in the firmware's code stops the kernel with a panic. The calls return `NOT_SUPPORTED` when the runtime services were not mapped, when the table gives an entry outside the window, or when the firmware has no such service. The Mikros vendor GUID is also the GUID of the bootloader's variable `MikrosBoot`, which holds the boot attempts, 80 bytes with the attributes 7, so a process with a `FIRMWARE` resource can read and change it.

A variable is set as non-volatile, with the attributes 7, which are non-volatile and boot-service and runtime access, or as volatile, with the attributes 6, which are the last two. It has at most 1024 bytes. A variable is read up to 65,536 bytes at once.

## Operations

### `system_get_random`

```text
system_get_random(buf: *mut u8, len: u64) -> Status
```

Syscall number 83.

| Field | Value |
|---|---|
| Parameters | `buf` receives `len` random bytes. `len` is at most 4096, and 0 writes nothing. |
| Rights | No handle argument. |
| Blocks | Only to make `buf` writable. |
| Effects | `len` bytes from the generator are written to `buf`, and the kernel's copy is cleared. Preparing `buf` charges kernel memory to the caller's budget for the length of the call. |

| Error | Returned when | State after |
|---|---|---|
| `OUT_OF_RANGE` | `len` is above 4096. | Nothing written. |
| `INVALID_ARGS` | `buf` is not in the user address range for `len` bytes, or is not mapped writable. | Nothing written. |
| `ACCESS_DENIED`, `NO_RESOURCES` or `NO_MEMORY` | `buf` cannot be made writable, as [Syscall interface](../syscalls/index.md#the-checks-of-the-dispatch) says. | Nothing written. |
| `INTERNAL` | The generator refuses, which cannot happen once start-up has seeded it. | Nothing written. |

### `firmware_variable_get`

```text
firmware_variable_get(
    resource: Handle,
    name: *const u8,
    name_len: u64,
    buffer: *mut u8,
    size: u64,
    actual: *mut u64,
    attributes: *mut u32,
) -> Status
```

Syscall number 114.

| Field | Value |
|---|---|
| Parameters | `name` is `name_len` bytes, 1 to 64 ASCII letters and digits. `buffer` has room for `size` bytes. `actual` receives the length of the value, or the length that is needed. `attributes` receives the variable's attributes. |
| Rights | `MANAGE` on `resource`, which must be a `FIRMWARE` resource. The root is refused. The dispatch gives `BAD_HANDLE` for a handle that is not valid, `WRONG_TYPE` for a handle that is not a resource and `ACCESS_DENIED` without `MANAGE`. |
| Blocks | Only to make the outputs writable. The call holds a lock while the firmware runs. |
| Effects | The value, its length and its attributes are written, with the outputs charged to the caller's budget for the length of the call. The kernel reads at most 65,536 bytes. When the value is longer than `size`, only `actual` is written. |

| Error | Returned when | State after |
|---|---|---|
| `WRONG_TYPE` | `resource` is not of the kind `FIRMWARE`. | Nothing changed. |
| `INVALID_ARGS` | `name_len` is above 64, the name is empty or has a byte that is not an ASCII letter or digit, or `actual`, `attributes` or `buffer` is not in the user address range. | Nothing changed. |
| `INVALID_ARGS` | `name` cannot be read. | Nothing changed. |
| `NO_MEMORY` | The kernel cannot allocate room for the value, or the state that the firmware's call needs. | Nothing changed. |
| `NOT_SUPPORTED` | The runtime services are not mapped, are off, or have no `GetVariable`. | Nothing changed. |
| `IO` | The firmware's code faulted. | The runtime services are off. |
| `BUFFER_TOO_SMALL` | The value is longer than `size`. | `actual` receives the length that is needed. |
| `NO_RESOURCES` | The firmware says that the buffer is too small, but the length it names is not above `size`, which is the case for a value longer than the 65,536 bytes that the kernel reads; or the firmware is out of resources; or the charge of the outputs exceeds a limit of the caller's budget. | Nothing written. |
| `NOT_FOUND` | The variable does not exist. | Nothing written. |
| `ACCESS_DENIED` | The firmware says write protected or security violation. | Nothing written. |
| `IO` | The firmware gave any other error. | Nothing written. |
| `ACCESS_DENIED`, `NO_RESOURCES` or `NO_MEMORY` | An output cannot be made writable. | Nothing written. |

### `firmware_variable_set`

```text
firmware_variable_set(
    resource: Handle,
    name: *const u8,
    name_len: u64,
    attributes: u32,
    data: *const u8,
    size: u64,
) -> Status
```

Syscall number 115.

| Field | Value |
|---|---|
| Parameters | `name` is as for `firmware_variable_get`. `attributes` is 7, non-volatile, or 6, volatile. `data` is `size` bytes, at most 1024. |
| Rights | `MANAGE` on `resource`, which must be a `FIRMWARE` resource. The root is refused. The dispatch checks the handle as for `firmware_variable_get`. |
| Blocks | No. The call holds a lock while the firmware runs. |
| Effects | The firmware stores the variable. Nothing is charged. A `size` of 0 is passed to the firmware as it is, and UEFI deletes a variable that is set with no data. |

| Error | Returned when | State after |
|---|---|---|
| `WRONG_TYPE` | `resource` is not of the kind `FIRMWARE`. | Nothing changed. |
| `INVALID_ARGS` | The name is not valid, `attributes` is not 6 or 7, or `size` is above 1024. | Nothing changed. |
| `INVALID_ARGS` | `name` or `data` cannot be read. | Nothing changed. |
| `NOT_SUPPORTED` | The runtime services are not mapped, are off, or have no `SetVariable`. | Nothing changed. |
| `NO_MEMORY` | The kernel cannot allocate the state that the firmware's call needs. | Nothing changed. |
| `IO` | The firmware's code faulted, or it gave an error that has no code of its own. | After a fault, the runtime services are off. |
| `NOT_FOUND`, `NO_RESOURCES` or `ACCESS_DENIED` | The firmware says not found, out of resources, or write protected or security violation. | Nothing changed. |

## Invariants

- The generator never serves a request before it has been seeded.
- A key serves one request only: the next key comes from the keystream of the last.
- The kernel's copy of the random bytes is cleared after it is published.
- A variable that the calls reach has the vendor GUID of Mikros and a name of ASCII letters and digits, so the calls cannot reach the firmware's own variables or those of other vendors. The bootloader's variable `MikrosBoot` has that GUID too.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| Weak seed | There is no firmware seed and the processor's random instructions gave no output | The generator is seeded from cycle counts, with a warning in the log. It is never reseeded when CPUID reports no source, and tried again each second when it reports one that fails. | Use a machine with a random source. |
| No reseed | The processor's random instructions give nothing | The kernel tries again after a second. | None is needed. |
| The runtime services go off | The firmware's code faults in a variable call | The call returns `IO`, and later calls return `NOT_SUPPORTED`. | Restart the machine. |

## Security considerations

- Output comes from the keystream under a key that is replaced after every request, so that a later key does not tell the output of earlier requests, and the kernel clears its copy of the bytes.
- The firmware variable calls need a resource of exactly the kind `FIRMWARE`, which the root does not satisfy, so only a process that was given that resource reaches the variables.
- The calls work only on the Mikros vendor GUID, with names of ASCII letters and digits, and at most 1024 bytes are written at once. That GUID includes the boot attempts of the bootloader, so a process with the resource can change them.
