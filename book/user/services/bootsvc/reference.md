---
title: The boot attempts reference
description: The operations of mikros.boot.Attempts and mikros.boot.Version, the layout of the MikrosBoot variable that the boot attempts service reads and writes, and its limits and startup handles.
---

## Overview

The boot attempts service serves `mikros.boot.Attempts` with three operations and `mikros.boot.Version` with one. The operations of `Attempts` return a value of `mikros.base.Status`; `Version.Get` has no error. A message that does not decode closes the channel, as [MIDL](../../midl/index.md) describes. The service ignores the instance names and the other protocols of `Provider.Connect`, and closes those connections.

The ordinal of an operation is the number after `@` in its MIDL file. The row `Access` of a card gives the check that the code makes, and the policy file of each protocol names the same permission or none. How the service works is in [The boot attempts service](index.md).

## Operations

### `Attempts.GetState`

```text
GetState() -> (state: BootState) error Status
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | None. |
| Access | The permission `system.boot_state.set`, which [the service directory](../../servicemgr/directory.md#the-permission-check) checks when the client connects to `Attempts`. The service makes no check of its own. Policy file: `permission:system.boot_state.set`. |
| Blocks | No. |
| Effects | Reads the variable once. Nothing changes. `state` is `BootState` of [Types](#types), built as [the model](index.md#what-getstate-says) says. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_SUPPORTED` | The command line has no `system=` word, or the kernel answers the read with `NOT_SUPPORTED`. | Nothing changed. |
| `IO` | The read fails with any other status of the kernel, except `NOT_FOUND` and `BUFFER_TOO_SMALL`, which count as a missing variable. | Nothing changed. |

The check for the booted version comes before the read, so a service without one never calls the kernel.

### `Attempts.MarkGood`

```text
MarkGood() -> () error Status
```

Ordinal 2.

| Field | Value |
|---|---|
| Parameters | None. |
| Access | As `GetState`. Policy file: `permission:system.boot_state.set`. |
| Blocks | No. |
| Effects | Reads the variable. When it is missing, invalid, or names the booted version, writes the booted version as `good` with 0 boots left. When it names another version, or the booted name is empty or longer than 64 bytes, writes nothing and replies `OK`. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_SUPPORTED` | No `system=` word, or the kernel answers the read or the write with `NOT_SUPPORTED`. | Nothing written. |
| `IO` | The read or the write fails with any other status of the kernel. | No write succeeded. |

A reply of `OK` therefore does not say that the version is good: it is not when the variable names another version.

### `Attempts.StartTrying`

```text
StartTrying() -> () error Status
```

Ordinal 3.

| Field | Value |
|---|---|
| Parameters | None. |
| Access | As `GetState`. Policy file: `permission:system.boot_state.set`. |
| Blocks | No. |
| Effects | Writes the booted version as `trying` with 3 boots left, without reading the variable and whatever it holds. When the booted name is empty or longer than 64 bytes, writes nothing and replies `OK`. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_SUPPORTED` | No `system=` word, or the kernel answers the write with `NOT_SUPPORTED`. | Nothing written. |
| `IO` | The write fails with any other status of the kernel. | No write succeeded. |

### `Version.Get`

```text
Get() -> (version: string<64>)
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | None. |
| Access | None: any process may connect. The manifest names no permission for `Version`. Policy file: `public`. |
| Blocks | No. |
| Effects | Nothing changes. `version` is the booted version, and empty when the command line has no `system=` word. |

The method has no error clause. A booted version of more than 64 bytes cannot be encoded: nothing is sent, the server ignores the failure, and the call stays unanswered.

## Types

### Limits and constants

| Name | Value | Meaning |
|---|---|---|
| Variable name | `MikrosBoot` | The only variable that the service reads or writes, under the vendor GUID that the kernel fixes for Mikros variables. |
| Attributes | 7 | Non-volatile, with boot service and runtime access. The write uses them, and a variable with others counts as missing. |
| Size | 80 bytes | The size of the record. A variable of another size counts as missing. |
| Name length | 1 to 64 bytes | The longest version name that the record holds. |
| Read buffer | 1024 bytes | A larger variable counts as missing. |
| `TRIES` | 3 | The boots left that `StartTrying` writes. |
| Command line | 4096 bytes | The most that the service reads from the platform information. |
| `Version.Get` and `GetState` | `string<64>` | The bound of the version in a reply. |

### Startup handles

| Role | Id | What it is |
|---|---|---|
| `PROVIDER` | 0 | The channel on which the service manager forwards `Provider.Connect`. |
| `USER` | 1 | `root_resource`. The service makes a `FIRMWARE` resource from it, and closes it. |
| `USER` | 5 | `platform_info`, read for the command line and closed. |

The platform information is read at the offsets `0x48`, the offset of the command line, and `0x4C`, its length, as the [startup message](../../../kernel/startup/reference.md#the-startup-message) lays out.

### `BootState`

A structure of the reply of `GetState`.

| Field | Type | Meaning |
|---|---|---|
| `version` | `string<64>` | The booted version. |
| `good` | `bool` | The variable names the booted version as good. |
| `tries_left` | `u32` | The boots left, when the variable names the booted version, else 0. |
| `fell_back` | `bool` | The variable names another version that is being tried and has no boots left. |

### The `MikrosBoot` record

All values are little-endian.

| Offset | Size | Field | Meaning |
|---|---|---|---|
| 0 | 4 | version | 1. Another value makes the record count as missing. |
| 4 | 4 | state | 0 while the version is tried, 1 when it is good. Another value makes the record count as missing. |
| 8 | 4 | boots left | The boots that the bootloader still allows. |
| 12 | 4 | name length | 1 to 64. Another value makes the record count as missing. |
| 16 | 64 | name | The version name, then zero bytes. The service does not check the bytes after the name. |

The bootloader reads and writes the same variable, as [Boot](../../../boot/index.md) introduces its boot attempts. The decoder looks only at the attributes, the size and the four fields above.

### Kernel statuses

| Status of the kernel call | Meaning for the service |
|---|---|
| `NOT_FOUND` on a read | The variable is missing: no error. |
| `BUFFER_TOO_SMALL` on a read | The variable is larger than the buffer: counts as missing, no error. |
| `NOT_SUPPORTED` on a read or write | Reply `NOT_SUPPORTED`. |
| Any other status | Reply `IO`. |

The calls are `firmware_variable_get` and `firmware_variable_set`, described in the [system call reference](../../../kernel/syscalls/reference.md).

### Messages on standard error

| Message | Cause |
|---|---|
| `bootsvc: the provider or a boot handle is missing` | A startup handle of the table above is absent. Exit code 1. |
| `bootsvc: creating a FIRMWARE resource failed` | `resource_create` of kind `FIRMWARE` failed. Exit code 1. |
