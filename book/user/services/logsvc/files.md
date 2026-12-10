---
title: Log service files
description: The files that the log service writes, on the root file system, on the EFI system partition or on the temporary file system of a live system, with their names, rotation, timing and the stop.
---

## Overview

Once a file system is published, the log service appends every record to a text file on it. The root file system gets a new numbered file for each boot, and the oldest are removed above a total of 256 MiB. The EFI system partition gets one file for the boot, replaced at each boot and synced after every write. A live system writes to the temporary file system instead and touches neither partition. [Log service](index.md) describes the service, [Log service records](records.md#the-line-of-a-file) the format of a line, and the [reference](reference.md) the constants.

## Model

| Target | Found as | Folder | File | When it is written |
|---|---|---|---|---|
| The root file system | `device.filesystem`, instance `root` | `logs` | `boot-<n>.log`, with `<n>` one more than the highest number in the folder | Each time records arrive. |
| The EFI system partition | `device.filesystem`, instance `esp` | `EFI/Mikros` | `boot.log` | The first time at once, then at most every 10 seconds, synced each time. |
| A live system | `mikros.fs.Filesystem`, the instance with no name | `live/logs` | `boot-<n>.log` | As the root file system. |

A system is live when the command line of the kernel has the word `live` ([Log service](index.md#start-up)). The files hold the records that the store held when the task started, the oldest first, and then each new one. Records that the store had dropped before are not in them.

## Behavior

### Waiting for the partitions

The files task starts with the service. On a live system it connects once to `mikros.fs.Filesystem` through the directory, asks for the root of the temporary file system with read and write rights, and starts the root task on the folder `live/logs`. When that fails, it logs `log: connecting to mikros.fs.Filesystem failed` and ends.

On any other system it watches the protocol `device.filesystem`, which the device manager publishes with the instances `root` and `esp` once it has found the partitions.

```mermaid
flowchart TD
    A["Directory.Watch device.filesystem"] -- "fails" --> X["log an error, end"]
    A --> B["Directory.List device.filesystem"]
    B -- "the call fails" --> X
    B -- "the service has no instances yet" --> E
    B --> C{"root or esp listed and not started"}
    C -- "yes" --> D["mark it started, connect, GetRoot with read and write"]
    D -- "fails" --> F["log an error; it stays started and is not tried again"]
    D -- "ok" --> G["start the root task or the EFI task"]
    C -- "no" --> E{"root and esp both started"}
    F --> E
    G --> E
    E -- "yes" --> Z["end"]
    E -- "no" --> H["wait for OnInstanceAdded of device.filesystem, other events are skipped"]
    H -- "the channel fails" --> X
    H --> B
```

A listed instance is marked as started before the connection is made, so a connection or a `GetRoot` that fails is logged as `log: connecting to device.filesystem root failed` (or `esp`) and never tried again. A failed `Watch` is logged as `log: watching device.filesystem failed`. The two partitions are handled one after the other, and each gets a task of its own.

The files task owns the directory client that the startup transfer gave the service. The `OwnReader` connections use a duplicate of that handle, which is a second handle to the same channel endpoint. Both clients read the one queue of that endpoint, and each of them matches replies to its own calls.

### The root files

The root task, for the root file system and for a live system, does these steps.

1. It opens each name of the folder path below the root with `CREATE` and `DIRECTORY`, one at a time: `logs`, or `live` and then `logs`. It uses the mode `0o644` and read and write rights. A failure is logged as `log: making logs failed`, and the task ends.
2. It lists the folder with `ReadDirectory` and attributes until a call returns no entry. Only names that are `boot-`, decimal digits and `.log` count, with the size of each. A failure is logged as `log: listing logs failed`, and the task ends.
3. It creates `boot-<n>.log`, where `<n>` is one more than the highest number listed, or 1, with `CREATE` and `EXCLUSIVE`. A failure is logged as `log: creating logs/boot-<n>.log failed`, and the task ends. Otherwise it counts one more open file.
4. It appends every record after the last one written, in `Append` calls of at most 32768 bytes, each of whole lines. The first pass writes the whole store.
5. It removes old files: the total is what it appended in this run plus the sizes that step 2 listed, and while the total is over `KEPT`, 256 MiB, and an older file is left, it calls `Unlink` on the lowest number and subtracts that file's size from the total, whether or not the call worked. The file of this boot is never removed, and nothing limits its size.
6. When the service is stopping, it ends as [The stop](#the-stop) says. Otherwise it waits for a newer record and goes back to step 4.

An `Append` that fails is logged as `log: writing logs/boot-<n>.log failed`, and the task ends, counting the file closed. The files are not synced between writes.

### The EFI boot log

The EFI task opens `EFI` and `Mikros` below the root of the partition in the same way, and then `boot.log` with `CREATE` and `TRUNCATE`, so the log of the earlier boot is replaced. A failure is logged as `log: making EFI/Mikros failed`, `log: creating EFI/Mikros/boot.log failed` or `log: writing EFI/Mikros/boot.log failed`, and the task ends.

It then loops: it appends the records after the last written, syncs the file, and ends as [The stop](#the-stop) says when the service is stopping. Otherwise it waits for a newer record, and then waits 10 seconds (`ESP_EVERY`), in steps of at most 100 ms that end early when the service stops, so that the records that arrive meanwhile go out together.

### The stop

`finish` appends the records that are left, syncs the file and counts it closed. The stop task of the service waits until no file is counted open, but at most `FINISH_LIMIT`, 5 seconds, and then exits. A files task that waits for a newer record is woken by the stop. A file that was never opened is not counted, so a stop before the partition is published writes nothing. The root files are synced only here.

## Invariants

- The files hold the records in the order of their sequence numbers, with none repeated, up to the first failed `Append`.
- The file of a boot is created exclusively: a name that exists fails the creation, and the task ends.

Deliberately absent: reading an earlier log back, a limit on the size of one boot's file, and any retry of a connection or a write that failed.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A partition never publishes | The device manager finds no root or EFI partition | The files task waits, and nothing is written to that partition. | None. |
| A connection or `GetRoot` fails | The file system driver refuses or is not ready | The instance stays marked as started. The service logs an error and writes nothing to that partition for the rest of the run. | None by itself: the service manager does not restart the service. |
| A folder or file cannot be made | A failed `Open` | The task ends with a logged error. | None. |
| An `Append` fails | The file system is full or gone | The task ends, and the file holds the records before it. | None. |
| The directory replies are mixed up | An `OwnReader` read connects to the install service while the files task has a call or waits for an event | The reply or the event can be read by the client that does not wait for it ([Log service](index.md#failure-modes)). | None. |
| The machine stops | Power is cut, or a shutdown | The root files hold what the file system had written by then. Up to 10 seconds of the latest records can be missing from the EFI file. | None. |

## Considerations

**The EFI boot log is synced at each write.** The file is meant to hold the records should the boot fail, and a sync at each write is what makes it.

**A live system writes to the temporary file system.** A live system changes neither partition, so its records go to `live/logs` of the temporary file system and none to the EFI system partition.
