---
title: Log service
description: The log service collects the kernel log, client records and process output into one log in memory, serves it to readers and writes it to files. This page covers its model, start-up, stop and failures.
---

## Overview

The log service, `logsvc`, is a boot service that keeps one log of records in memory. Four sources add to it: the kernel log, the clients of `mikros.log.Writer`, the output and error streams that the service manager adds for services through `mikros.log.Sources`, and those that the process manager adds for other processes through `mikros.log.ProcessSources`. Readers take the records through `mikros.log.Reader`, which needs the permission `admin.logs.read`, and through `mikros.log.OwnReader`, which gives each app its own records. The service also appends every record to files on the root file system and the EFI system partition, or to the temporary file system on a live system.

It depends on the [service manager](../../servicemgr/index.md), which starts it, gives it the `log_manage` and `platform_info` boot handles, and forwards each connection with the identity of the caller. [Log service records](records.md) describes the store and the line format of the files, [Log service sources](sources.md) how records get in, [Log service files](files.md) the files, and the [reference](reference.md) every method, type and limit. How the kernel keeps its own log is in [Diagnostics](../../../kernel/diagnostics/index.md).

## Model

### What it owns

| State | Owner | Page |
|---|---|---|
| The records, with their sequence numbers | `Log.store`, a `Store` | [Log service records](records.md#the-store) |
| The kernel log handle that records of clients are copied into | `Log.kernel` | [Log service sources](sources.md#the-kernel-copy) |
| The tasks that wait for a newer record or for the stop | `Log.waiting` | [Log service records](records.md#waiting-for-records) |
| The count of files that have not been written out for the last time, and the stop flag | `Log.open_files`, `Log.stopping` | [Log service files](files.md#the-stop) |

Nothing is kept in a file that the service reads again: the records of an earlier boot are not loaded.

### Protocols

| Protocol | Permission in the manifest | Callers in the tree | Page |
|---|---|---|---|
| `mikros.log.Writer` | None. | The runtime's `log` module for a process without a kernel log handle ([the runtime](../../runtime/index.md)), among them the permission broker, the diagnostic service and the terminal service. | [Reference](reference.md#writerwrite) |
| `mikros.log.Reader` | `admin.logs.read`. | The command `logs`, the console's log pane and the `gpudev` library. | [Reference](reference.md#readerread) |
| `mikros.log.OwnReader` | None. | The C library, in `mikros_own_log_read`. | [Reference](reference.md#ownreaderread) |
| `mikros.log.Sources` | `system.log_sources.create`. | The service manager, through the log service's `Provider` channel. | [Reference](reference.md#sourcesadd) |
| `mikros.log.ProcessSources` | None. | The process manager. | [Reference](reference.md#processsourcesadd) |

The service itself checks no permission. [The service directory](../../servicemgr/directory.md#the-permission-check) checks the permission that the manifest names, when a client connects, and the service checks one thing besides: `ProcessSources` is served only to the app ID `system.processmgr`. The service manager connects to `Sources` through the `Provider` channel and so passes no directory check, as [Running and restarting services](../../servicemgr/supervisor.md#launching-a-service) describes. A connection that names an instance, or a protocol that is not one of the five, is not served and its channel is closed.

### The manifest

| Key | Value |
|---|---|
| `name`, app ID | `logsvc`, `system.logsvc`. |
| `start`, `after`, `restart` | `boot`, none, not given (so `never`). |
| Image | `boot`, with the runtime `mikros-rt` and no `std`. |
| `boot_handles` | `log_manage` (the log of the kernel, `USER` id 2) and `platform_info` (id 5). |
| `permissions` | `system.filesystems.mount`, which connecting to `device.filesystem` instances and to `mikros.fs.Filesystem` needs. |

The service manager does not stop this service in a shutdown, so that the log lines of the shutdown still arrive ([Running and restarting services](../../servicemgr/supervisor.md#shutdown)). It refuses `ServiceControl.Stop` and `Restart` for it because it is a service of the boot image. The streams of services that start before it are kept by the service manager until it runs. The process manager gives the log service no standard output and error streams of its own ([Process manager](../../processmgr/index.md#the-output-of-a-process)).

## Behavior

### Start-up

```mermaid
flowchart TD
    A["receive the startup transfer"] -- "fails" --> X["exit with -1"]
    A --> B["take the PROVIDER handle"]
    B -- "missing" --> X
    B --> C["take USER 2 log_manage and USER 5 platform_info"]
    C --> D["live: the command line has the word live"]
    D --> E["make the Log with a 4 MiB store"]
    E --> F{"log_manage present"}
    F -- "no" --> G["log an error; no kernel records, no copies"]
    F -- "yes" --> H["use it for the service's own log lines, start the kernel reader task"]
    G --> I["block TERM, start the stop task, duplicate the directory handle"]
    H --> I
    I --> J["start the files task"]
    J --> K["serve Provider.Connect"]
    K -- "the channel closes" --> X
```

The command line is read from the memory object `platform_info`: the header holds the offset of the command line at `0x48` and its length at `0x4C`, as [the startup message](../../../kernel/startup/reference.md) lays out, and at most 4096 bytes are read. The system is live when a word of the command line, split at white space, is `live`. A command line that cannot be read, or is not UTF-8, counts as empty.

The service's own log lines go to the kernel log through `log_manage`, and not through its own `Writer`. They have the koid of the log service, so the kernel reader does not take them again.

The service keeps two clients of the service directory: the handle that the startup transfer gave, which the files task uses, and a duplicate of that handle, which the `OwnReader` connections use to reach the install service. The duplicate is a second handle to the same channel endpoint and not a second connection.

### Serving

`Provider.Connect` is the only request. Each accepted connection is served by a task of its own on the one executor.

| Protocol | Served by | Page |
|---|---|---|
| `Writer` | `writer::serve`: each `Write` becomes a record with the pid and app ID of the connection's identity. | [Log service sources](sources.md#writer) |
| `Reader` | `reader::serve`: `Read`, and `Follow`, which starts a task that sends `OnRecords` events. | [Log service records](records.md#readers) |
| `OwnReader` | `own::serve`: `Read` filtered to the app's records. A connection is dropped when the directory duplicate could not be made. | [Log service records](records.md#the-own-reader) |
| `Sources` | `sources::serve`: `Add` starts one task for each stream. | [Log service sources](sources.md#the-streams) |
| `ProcessSources` | `sources::serve_process`: as `Sources`, for the process manager only. | [Log service sources](sources.md#the-streams) |

### The stop

```mermaid
flowchart TD
    A["the stop task polls every 100 ms for a pending TERM"] --> B{"TERM pending"}
    B -- "no" --> A
    B -- "yes" --> C["Log.stop: mark stopping, wake every waiting task"]
    C --> D["files task writes the last records, syncs, counts the file closed"]
    D --> E{"open files 0, or 5 s passed"}
    E -- "no" --> D
    E -- "yes" --> F["process_exit 0"]
```

The service blocks `TERM` in its thread, so that the signal stays pending until the stop task takes it with `signal_wait` (a deadline of 0, every 100 ms). The tree has no sender of `TERM` for this service: the service manager's shutdown passes it over, and `ServiceControl` refuses it. The path runs when another process with the right to kill it sends signal 15 ([Launcher](../../processmgr/launcher.md#kill)).

## Implementation

The package has two modules. `store` holds the records and the formats of the files and builds on the host with its tests. `service` runs on Mikros only: `mod` has the start and the provider loop, `log` the `Log` that every other module shares, `kernel` the kernel reader, `writer`, `reader`, `own` and `sources` the protocols, and `files` the files.

`Log` holds the `Store` in a `RefCell`, and every task borrows it only between two waits. The executor has one thread, and the tasks wake each other through the list of wakers in `Log.waiting`. A record that a client adds goes first into the kernel log, then into the store, and then wakes the waiting tasks.

## Invariants

- The sequence numbers of the records rise by one, from 1, and a record is never changed after it is stored.
- The latest record is always kept, whatever its size.
- The pid and app ID of a `Writer` record are those of the connection's identity, and never a field of the message.
- The `utc` of every record is 0: the service has no source of the time of day.

Deliberately absent: a count of the records that were dropped, a way for a reader to learn the oldest or the latest sequence number, a filter by severity or app ID in `Reader`, a check that the pid and app ID of a stream match a real process, and any reading of the files that it wrote.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The service does not start | The transfer fails, or it has no `PROVIDER` handle | The process ends with exit code -1. The manifest has no `restart`, so it stays ended. | Correct the image. |
| The provider channel closes | The service manager's end is gone | The process ends with exit code -1. | None by itself. |
| No `log_manage` handle | The manifest lists it and the service manager gave none | The service logs an error that goes nowhere. It reads no kernel records and copies none into the kernel log. | None. |
| The kernel reader fails | `log_reader_create` or `log_reader_read` returns an error other than `SHOULD_WAIT` | The service logs the status and the task ends. Kernel records stop arriving for good. | None. |
| Records are dropped | The store passes 4 MiB | The oldest records go. A reader that is behind gets what is left, with no sign of the gap. | Read faster. |
| A record that a reader cannot receive | A stream line with bytes that are not UTF-8 grows past 1024 bytes when it is stored | A `Reader.Read` or `OwnReader.Read` reply that holds the record is never sent, and the caller waits for it. A follower stops receiving events. | The record leaves the window when 4 MiB of newer records push it out. |
| A follower is too slow | The channel queue to the client is full when an event is sent | The task that sends `OnRecords` ends. The client gets no more events and no error. A second `Follow` does not start another task. | Connect again. |
| Files cannot be written | The root or the EFI partition does not publish, a connect, `GetRoot` or `Open` fails, or an `Append` fails | An error line, and no more writes to that file. A failed connect or `GetRoot` is not tried again. | None. |
| The install service is missing | `OwnReader` cannot connect to `mikros.packages.Installer` or its list fails | The reply holds only the records of the client's own app ID. | None. |
| The directory handles interfere | An `OwnReader` read overlaps a call of the files task during boot | See [Log service files](files.md#waiting-for-the-partitions). | None. |

## Performance

A `Writer` record costs a `log_write` call on the kernel log, when the service has its handle, an insertion in the store and a wake of every waiting task. A stream line costs the same, after a read of up to 4096 bytes. `Reader.Read` copies at most 32 records. Each `OnRecords` event holds at most 32 records, and a follower is woken for each record that arrives. The files task appends once each time it is woken, so a steady stream of records is one `Append` per wake-up, with all that came meanwhile. The store holds at most 4 MiB, counting each record as 48 bytes and its app ID and message.

## Security considerations

- Any process may connect to `Writer` and write records under its own app ID and pid. It cannot choose them. It can fill the store and the kernel log with its records, and so push the records of others out of both: the store holds 4 MiB, and the kernel ring 256 records ([Diagnostics](../../../kernel/diagnostics/index.md#the-log)).
- Only a client that passes the directory's check for `admin.logs.read` reads every record, the kernel's included. For an `admin.` permission the directory calls `Request` of the broker, with the reason `connect to mikros.log.Reader`, so an administrator may be asked ([The service directory](../../servicemgr/directory.md#the-permission-check)).
- `OwnReader` needs no permission. It returns only records whose app ID is the client's, or the ID of a package that the install service lists with the client as its owner.
- A `Sources` connection and a `ProcessSources` connection trust the pid and app ID in each `Add`. The directory lets a client connect to `Sources` only with `system.log_sources.create`, which no manifest may list ([Manifests](../../manifests/index.md)), so the service manager is the only user. The service closes a `ProcessSources` connection unless the identity of the connection is `system.processmgr`.
- Messages are stored as they come. The files escape the backslash and the line feed and write every other control character as it is.
- Files are opened with the mode `0o644`.
