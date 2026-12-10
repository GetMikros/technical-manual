---
title: Diagnostic service reference
description: The method of mikros.diag.Overview with its access check and errors, the kernel records that the service reads, the layout of the tables, and the limits and constants.
---

## Overview

The diagnostic service serves `mikros.diag.Overview` with one method, `Snapshot`, on the connections that the service manager forwards, in the diagnostic build only. [Diagnostic service](index.md) describes the service and its tables. The ordinal of a method is the number after `@` in its MIDL file, and the errors are values of `mikros.base.Status`.

## Operations

### `Overview.Snapshot`

```text
Snapshot() -> (text: string<60000>) error Status
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | None. |
| Access | The caller holds `system.diagnostics.read`. The service asks the permission broker, with `Check` for the identity that the service manager forwarded with the connection, on every call, and only the decision `ALLOWED` passes. The policy file says `permission:system.diagnostics.read`. The manifest names no permission for the protocol, so the directory checks nothing at the connection. |
| Blocks | Yes. The service calls the process manager's `List` and `GetInfo`, and the kernel's `diag_snapshot`, and serves no other connection meanwhile. There is no deadline. |
| Effects | None on the system. The reply holds the tables of [Diagnostic service](index.md#the-tables), at most 60000 bytes, cut at the end of a line. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The service has no connection to the broker, the call to the broker fails, or its decision is not `ALLOWED`. | Unchanged. |
| `NO_MEMORY` | A buffer for the kernel's text cannot be reserved. | Unchanged. |
| `INTERNAL` | `diag_snapshot` returns an error other than `BUFFER_TOO_SMALL`, or the text that it returns is not UTF-8. The first is logged. | Unchanged. |

The kernel's `diag_snapshot` is described in [Diagnostics reference](../../../kernel/diagnostics/reference.md#diag_snapshot). The service passes a buffer of 64 KiB. On `BUFFER_TOO_SMALL` it reserves 1.25 times the size that the kernel reported and calls again, as often as it takes.

## Types

### The records that the service reads

The kernel's account has one record on each line, with tab-separated fields. [The snapshot](../../../kernel/diagnostics/reference.md#the-snapshot) describes them. The service takes a record only with the number of fields in the table, and skips any other line. A field that is not a number counts as 0 where a number is needed, and is shown as it is where a time is shown.

| Record | Fields | Used for |
|---|---|---|
| `U` | 2: uptime in ns | The `uptime s` of `System`, which the row of `K` takes. |
| `K` | 2: build ID | The `System` row. |
| `O` | 3: type, live | A row of `Kernel objects`. |
| `B` | 3: kernel bytes, pages | `in memory objects` and `kernel memory charged`. |
| `C` | 4: cpu, thread, idle ns | A row of `Processors`. |
| `S` | 3: cpu, pending | The `shootdown pending` of that row: `1` is `yes`, any other value `no`. |
| `H` | 3: block size and in use, or `pages` and a count | A row of `Kernel heap`. |
| `F` | 4: total, free, pinned frames | The frame rows of `Memory`. |
| `D` | 3: used, total bytes | The `kernel dynamic region` row. |
| `I` | 4: device, domain, pages | A row of `IOMMU domains`. |
| `P` | 6: koid, threads, handles, mapped bytes, name | A row of `Processes`. |
| `T` | 8: koid, process, state, waits on, cpu, run ns, name | A row of `Threads`. |

A `K` record is read after `U`, which the kernel writes first. The `bytes` cell of a heap row shows the block size times the number in use as a size, and that of the `pages` row the count times 4096.

### Limits and constants

| Name | Value | Meaning |
|---|---|---|
| `TEXT_MAX` | 60000 bytes | The longest text of a reply, the bound of `text`. |
| `FIRST_BUFFER` | 64 KiB | The size of the first buffer for `diag_snapshot`. |
| Growth | The reported size plus a quarter | The size of the next buffer after `BUFFER_TOO_SMALL`. |
| `PAGE` | 4096 bytes | The size that a page or a frame counts for. |
| `KIND_DIAG` | 9 | The kind of the resource made from the root resource. |
| `ROOT_RESOURCE_ID` | 1 | The `USER` id of the boot handle `root_resource`. |
| Column gap | 2 spaces | Between the columns of a table. |

### The service's own log lines

The service writes these through the log service, with the severity `Error`.

| Line | When |
|---|---|
| `diag: no root resource` | The startup transfer has no handle `USER` 1. |
| `diag: creating the DIAG resource failed: ` and the status | The kernel does not make the resource. |
| `diag: diag_snapshot failed: ` and the status | The kernel's call fails with an error other than `BUFFER_TOO_SMALL`. |
