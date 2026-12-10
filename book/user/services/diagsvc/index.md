---
title: Diagnostic service
description: The diagnostic service of the diagnostic build turns the kernel's snapshot into text tables for clients that hold system.diagnostics.read. This page covers its build, start-up and tables.
---

## Overview

The diagnostic service, `diagsvc`, serves `mikros.diag.Overview` with one method, `Snapshot`. It reads the kernel's account of its state with `diag_snapshot` and returns it as text tables: uptime and build, memory, processors, processes, threads, kernel objects, the kernel heap and IOMMU domains. It adds the user and app ID of each process, which the process manager knows and the kernel does not. The text console of the diagnostic build shows the text on a screen of its own.

Only the diagnostic build installs the service. It depends on a kernel that has the diagnostic feature, on the root resource that the service manager gives it, on the [permission broker](../permbroker/index.md) for each client's `system.diagnostics.read`, on the process manager for identities, and on the [log service](../logsvc/index.md) for its own log lines. The [reference](reference.md) has the method, the records that it reads and the limits.

## Model

### The build

The package declares `kinds = ["diag"]` in `[package.metadata.mikros]`, so xtask installs it only in an image of the diagnostic build, and `image = "system"`, so the image is the system image ([Manifests](../../manifests/index.md)). The diagnostic build compiles user space with the cfg `mikros_diag`, which turns on the module `snapshot` and the module `serve` of the service. Without it the program does not contain the service: its `main` returns -1 at once. The kernel of the build has the feature that provides `diag_snapshot` and `DIAG` resources ([Diagnostics](../../../kernel/diagnostics/index.md#the-diagnostic-build)). A kernel without it refuses to make a `DIAG` resource, and the service ends.

The same build replaces the manifest of the console with `system.console.diag.yaml`, which lists `system.diagnostics.read`, so the console may read the overview.

### The manifest

| Key | Value |
|---|---|
| `name`, app ID | `diagsvc`, `system.diagsvc`. |
| `start`, `after`, `restart` | `boot`, none, not given (so `never`). |
| Image | `system`, with the runtime `mikros-rt` and no `std`. |
| `boot_handles` | `root_resource` (`USER` id 1). |
| `permissions` | `system.processes.read`, to list and inspect every process, and `system.permissions.read`, to call `Check` of the broker. |
| `provides` | `mikros.diag.Overview`, with no permission. |

The manifest is in the system image, so the service manager reads it when the root file system is available, together with the other manifests of the root, and starts the service then, after the broker ([Service manager](../../servicemgr/index.md#the-root-file-system)). It is not part of the first start sequence.

### State

The service keeps three things, all fixed at start: the `DIAG` resource, the connection to the broker, which may be absent, and the connection to the process manager's `Launcher`. It keeps nothing between calls of `Snapshot`.

## Behavior

### Start-up

```mermaid
flowchart TD
    A["receive the startup transfer"] -- "fails" --> X["exit with -1"]
    A --> B["connect the log: lines go to the log service"]
    B --> C["take the PROVIDER handle"]
    C -- "missing" --> X
    C --> D["take USER 1, the root resource"]
    D -- "missing" --> Y["log: no root resource; exit with -1"]
    D --> E["resource_create DIAG from the root resource, then close the root"]
    E -- "fails" --> Z["log: creating the DIAG resource failed; exit with -1"]
    E --> F["connect to the broker once"]
    F -- "fails" --> G["no broker: every Snapshot is refused"]
    F --> H["serve Provider.Connect"]
    G --> H
    H -- "the channel closes" --> X
```

The service has no kernel log handle. `mikros_rt::log::connect` gives its log lines to the log service through the directory, so the lines `diag: ...` reach the log like those of any other service. Only a connection with no instance name and the protocol `mikros.diag.Overview` is served, each by a task of its own. Other connections are dropped.

### A snapshot

```mermaid
sequenceDiagram
    participant C as Client
    participant D as diagsvc
    participant B as Broker
    participant P as Process manager
    participant K as Kernel
    C->>D: Snapshot
    D->>B: Check(client, system.diagnostics.read)
    alt not ALLOWED, a failed call, or no broker
        D-->>C: ACCESS_DENIED
    end
    D->>P: List, then GetInfo for each process ID
    Note over D,P: a failed call leaves its processes out
    D->>K: diag_snapshot into a buffer of 64 KiB
    alt BUFFER_TOO_SMALL
        D->>K: again with 1.25 times the size the kernel reported
    end
    alt another error, or the text is not UTF-8
        D-->>C: INTERNAL
    end
    D->>D: render the tables, cut at 60000 bytes
    D-->>C: the text
```

The check is made for every call, with the identity of the connection that the directory forwarded. Only the answer `ALLOWED` passes. The manifest names no permission for the protocol, so any process may connect, and the service judges every call alone.

The identities come first. `List` gives every process ID, and one `GetInfo` for each gives the kernel object ID (the koid), the user and the app ID. The service holds `system.processes.read`, so the process manager answers for every process ([Launcher](../../processmgr/launcher.md#getinfo)). A call that fails leaves that process out. The kernel's account follows: the kernel makes the text, and `Snapshot` takes it in a buffer that starts at 64 KiB and grows to 1.25 times the size that the kernel reports each time the text did not fit, until it fits. The text is a record on each line with tab-separated fields ([The snapshot](../../../kernel/diagnostics/reference.md#the-snapshot)). The service builds a table from each kind of record and joins every process of the account to its identity by koid.

### The tables

The text has these tables in this order, each with a title line, a header row, its rows and an empty line.

| Table | Records | Columns |
|---|---|---|
| `System` | `U`, `K` | `uptime s`, `build ID`: one row. |
| `Memory` | `F`, `B`, `D` | `what`, `amount`: the rows `frames in total`, `free`, `in memory objects`, `kernel and other` and `pinned for DMA`, each as a frame count and its size, then `kernel dynamic region` as used of total, then `kernel memory charged`. |
| `Processors` | `C`, `S` | `cpu`, `thread`, `idle s`, `shootdown pending` (`yes`, `no` or empty). |
| `Processes` | `P`, and the identities | `koid`, `user`, `app ID`, `threads`, `handles`, `mapped`, `name`. |
| `Threads` | `T` | `koid`, `process`, `state`, `waits on`, `cpu`, `run s`, `name`. |
| `Kernel objects` | `O` | `type`, `live`. |
| `Kernel heap` | `H` | `block size`, `in use`, `bytes`. |
| `IOMMU domains` | `I` | `device`, `domain`, `pinned pages`. |

A table without records has its title and header and no rows. The `user` and `app ID` of a process that the process manager did not list are empty. A line with another first field, or another number of fields, is skipped. The columns are as wide as their widest cell, counted in characters, with two spaces between them, and the trailing spaces of a line are cut.

```text
Processes
koid  user  app ID       threads  handles  mapped   name
5     0     system.init  1        4        2.0 MiB  init
```

Times in nanoseconds show as seconds with three decimals, cut and not rounded. A size shows as `KiB`, rounded up, or as `MiB` or `GiB` with one decimal, cut, from 1 MiB and 1 GiB. A count of frames and the pages of the heap are multiplied by 4096 for the size. `in memory objects` is the pages that the kernel's `B` record gives, and `kernel and other` is the frames in total less the free frames and these pages. The `Memory` rows for frames appear only when the kernel sent an `F` record, and `kernel memory charged` only with a `B` record.

The text is cut at 60000 bytes, at the end of the last whole line, so the tables at the end lose their last rows or all of them, in the order `IOMMU domains`, `Kernel heap`, `Kernel objects` and `Threads`. A cut leaves no sign.

### The end

The service has no handler for `TERM`, so the signal that the service manager sends to stop it ends the process with its default action ([Running and restarting services](../../servicemgr/supervisor.md#stopping-a-service)). Nothing is written or saved.

## Implementation

The package has two modules. `snapshot` holds `render`, which turns the text of the kernel into the tables, and builds on the host with its tests. `service` runs on Mikros only and holds the program's start and `serve`, which only the diagnostic build compiles. The `Service` has the `DIAG` resource, the optional broker client and the launcher client. The executor has one thread, so while one `Snapshot` calls `diag_snapshot` or waits for the process manager, no other connection is served.

## Invariants

- A snapshot is built only after an `ALLOWED` answer for that call.
- The text of a reply is at most 60000 bytes and ends at the end of a line.
- The service holds no root resource after start.

Deliberately absent: a cache of the broker's answers, a retry of the connection to the broker, any state between calls, and a way to ask for one table.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The service ends at start | The transfer, the `PROVIDER` handle or the root resource is missing, or the kernel refuses a `DIAG` resource | A log line, and the process ends with -1. The manifest has no `restart`. | Install the diagnostic kernel and image. |
| No broker | The first connection to the broker failed | Every `Snapshot` returns `ACCESS_DENIED` for the life of the process. | Restart the service. |
| The check fails | The broker's answer is not `ALLOWED`, or the call fails | `ACCESS_DENIED`. | Grant `system.diagnostics.read` in the app's manifest. |
| The account does not come | `diag_snapshot` returns an error other than `BUFFER_TOO_SMALL`, or the text is not UTF-8 | `INTERNAL`, and a log line `diag: diag_snapshot failed` with the status for the first. | Ask again. |
| No memory for the buffer | The reservation of the buffer fails | `NO_MEMORY`. | Ask again. |
| Identities are missing | `List` or a `GetInfo` fails, or a process started after the identities were read | The `user` and `app ID` cells of those processes are empty. | Ask again. |
| The text is cut | It is over 60000 bytes | The last tables lose rows. | None. |

## Performance

A snapshot is one `Check`, one `List` and one `GetInfo` for each process, one `diag_snapshot` into at least 64 KiB, for which the kernel builds the whole text on every call, also when the buffer is too small, and the rendering. The calls to the process manager are made one after the other, and the service serves no other connection meanwhile. The console asks once a second while its overview is shown.

## Security considerations

- A snapshot shows the processes of every user with their app IDs, the objects they wait on, and the memory and the structures of the kernel, so every call is checked with `system.diagnostics.read`, a permission of the scope `system`, which only a manifest can grant ([Permission broker](../permbroker/index.md)). Only the manifest of the console in the diagnostic build lists it.
- The check uses the identity that the service manager forwarded with the connection, and not anything in the request.
- The service keeps the `DIAG` resource and closes the root resource at once, so it holds no other right of the root.
- Every failure of the check is a refusal.
