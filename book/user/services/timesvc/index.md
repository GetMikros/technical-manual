---
title: The time service
description: The time service keeps UTC as the monotonic clock plus an offset in a page that every process maps, sets it from the platform and the real-time clock, and serves mikros.time.Clock.
---

## Overview

`timesvc` keeps UTC as the kernel's monotonic clock plus an offset. The offset lives in the time page, a memory object of one page that processes map read-only and read without calling the service. The service serves `mikros.time.Clock`: UTC as a number, the page, the system time zone, setting both, and the event `OnTimeChanged` for the connections that watch.

At start the offset makes UTC at monotonic time 0 the boot time of the platform information. When a real-time clock driver publishes `device.rtc`, UTC comes from it, unless `SetUtc` set the time first, and setting the time writes it back. When the root file system is published, the service reads there whether the clock keeps local time and which time zone the system has.

It depends on the service directory, on the permission broker for the permission to set the time, on the instance `root` of `device.filesystem` and the first instance of `device.rtc`, which [the device manager](../devicemgr/index.md) registers for drivers, and on the log service. [The time reference](reference.md) lists the cards, the layout of the page, the files and the limits. Its callers in the tree are the process manager, which fetches the page for the startup of every process, the C library, `tmpfs`, the FAT file system library and the `date` program.

## Model

### The time page

The page is a memory object of 4096 bytes that the service maps read and write into itself. It holds a sequence number, a version, and the offset of UTC from the monotonic clock in nanoseconds. UTC is the monotonic time plus the offset, with a saturating sum. A writer makes the sequence odd while it changes the offset, so a reader that sees an odd sequence, or a different one before and after, reads again. The handles that `GetTimePage` gives have `DUPLICATE`, `TRANSFER`, `READ`, `MAP` and `INSPECT`, and no `WRITE`. [The time reference](reference.md#the-time-page) has the layout.

### Where the offset comes from

| Order | Source | Offset |
|---|---|---|
| 1 | The platform information, at start | The boot time in seconds times 10^9, when the header flag says that it is valid. Otherwise 0, with the warning "time: the boot time is not known, so UTC starts at 0 at boot". |
| 2 | The root file system, when the clock keeps local time | The real-time clock's reading, or the platform's boot time when there is none yet, taken as local time of the system zone. |
| 3 | The first real-time clock that is published | The clock's reading, in whole seconds, at the monotonic time at which the reply arrived. |
| 4 | `SetUtc` | The given UTC minus the monotonic time now. |

Sources 2 and 3 apply only while `SetUtc` has not set the time since boot. After one successful `SetUtc`, neither changes the offset again.

### The real-time clock and local time

The file `config/time.yaml` of the root file system has the key `rtc`. The value `local` says that the real-time clock keeps local time of the system zone, and any other value, a missing key or a missing file says that it keeps UTC. The zone has its rules from a TZif file. UTC has no rules: a local time is then its own UTC time. A local time that occurs twice gives the earlier offset, and one in a gap gives the offset before the gap.

### The system time zone

The link `config/localtime` of the root file system names the zone: its target holds `system/share/zoneinfo/` and then the name, as `Europe/Berlin`. The service reads the zone's file once the root file system is connected, and again when `SetTimezone` names a zone. Without a link, or when the link names no zone that can be read, the zone is `UTC`.

### The manifest

| Key | Value | Effect |
|---|---|---|
| `name`, `binary` | `timesvc`, `/system/services/system.timesvc/timesvc` | The app ID is `system.timesvc`. |
| `start` | `boot` | The service manager starts it at boot, with no `after`. |
| `boot_handles` | `platform_info` | The platform information, without `WRITE`, for the boot time. |
| `provides` | `mikros.time.Clock`, with no permission | Every process may connect. Setting needs a permission that the service asks the broker for. |
| `permissions` | `system.permissions.read`, `system.permissions.request`, `system.filesystems.mount`, `admin.time.set` | `system.permissions.request` lets the service call `Broker.Request`. `system.filesystems.mount` and `admin.time.set` are the permissions that the instances `root` of `device.filesystem` and of `device.rtc` carry, which a client needs to connect to them and to be told of them. The code makes no call that needs `system.permissions.read`. |
| `restart`, `stop_timeout`, `priority` | Not set | The defaults of [the manifest reference](../../manifests/reference.md): `never`, 10 s and 16. |

The package is a service of the boot image that uses `mikros-rt` without the standard library. It has no log handle: its messages go to the log service, which it reaches through its directory.

## Behavior

### Start-up

```mermaid
flowchart TD
    A["Start"] --> B["Receive the startup transfer, connect to the log service"]
    B -- "the transfer fails, or there is no Provider handle" --> X1["Exit code -1"]
    B --> C["Read the boot time from platform_info"]
    C -- "absent, not valid, or overflows when multiplied by 10^9" --> D["Offset 0, one warning"]
    C --> E["Make the time page, map it, store version 1 and the offset"]
    D --> E
    E -- "no memory, or the mapping fails" --> X1
    E --> F["Connect to the broker once"]
    F -- "refused or fails" --> G["No broker: setting is refused for ever"]
    F --> H["Start the watch task"]
    G --> H
    H --> I["Serve Provider.Connect: a task for each Clock connection"]
    I -- "the provider channel closes" --> X1
```

The page exists before the first connection is served, so no client gets it unset. A connection for another protocol, or one with an instance name, is closed.

### Finding the root file system and the clock

One task, `watch`, calls `Directory.Watch` for `device.filesystem` and `device.rtc`, and logs a warning for each that fails. It then lists the instances of both, which were published before the watches, and reads `OnInstanceAdded` events from then on. It acts on the first instance of `device.filesystem` that is named `root` and on the first instance of `device.rtc` of any name, and ignores every later one. A single reader takes the events, because a second reader of the same channel would take events that are not its own.

```mermaid
sequenceDiagram
    participant W as watch task
    participant D as Service directory
    participant F as root file system
    participant R as RTC driver
    W->>D: Watch device.filesystem, Watch device.rtc
    W->>D: List both
    D-->>W: root appeared
    W->>F: Connect, GetRoot with READ and WRITE
    W->>F: read config/time.yaml, read link config/localtime, read the zone file
    W->>W: root_available: zone, rtc local or not, offset when local
    D-->>W: device.rtc appeared
    W->>R: Connect, Rtc.Get
    R-->>W: UTC
    W->>W: offset from the reading, tell watchers
```

A failed connection to the root file system is logged as "time: connecting to the root file system failed" and is not repeated; a failed `GetRoot` ends the task without a line. A failed connection to the clock is logged as "time: connecting to the real-time clock failed" and not repeated. A failed `Rtc.Get` is logged as "time: reading the real-time clock failed". A successful one logs "time: UTC set from the real-time clock".

### Setting the time

```mermaid
flowchart TD
    A["SetUtc(utc)"] --> B{"Connected to the broker at start?"}
    B -- "no" --> X["ACCESS_DENIED"]
    B -- "yes" --> C["Broker.Request(client, admin.time.set, 'set the time')"]
    C -- "not ALLOWED, or the call fails" --> X
    C -- "ALLOWED" --> D["Remember that the time was set"]
    D --> E["Write the offset into the page"]
    E --> F["OnTimeChanged to every watcher"]
    F --> G["Write the real-time clock, if one is connected"]
    G -- "fails" --> H["Warning, the reply is still OK"]
    G --> I["OK"]
    H --> I
```

The clock is written in whole seconds, as UTC or, when the clock keeps local time, as local time of the system zone. The request may ask a user or administrator, with no limit of time, and only that connection waits: other connections are served.

### Setting the time zone

```mermaid
flowchart TD
    A["SetTimezone(name)"] --> B["Broker.Request(client, admin.time.set, 'set the time zone to name')"]
    B -- "not allowed" --> X1["ACCESS_DENIED"]
    B --> C{"Root file system connected?"}
    C -- "no" --> X2["BAD_STATE"]
    C --> D{"A valid zone name with a readable file?"}
    D -- "not a zone name, or no file" --> X3["NOT_FOUND"]
    D -- "the file is no TZif file" --> X4["IO"]
    D --> E["Open config, remove the link localtime, make it again"]
    E -- "no config folder, or the link is not made" --> X4
    E --> F["Replace the zone in memory, OnTimeChanged"]
    F --> G{"Clock keeps local time?"}
    G -- "yes" --> H["Write the real-time clock in the new zone"]
    G -- "no" --> I["OK"]
    H --> I
```

The link is removed before the new one is made, so a failure after the removal leaves no link. UTC and the offset do not change.

## Implementation

| Module | Holds |
|---|---|
| `main` | The start-up, the boot time, the broker connection and the `Provider` loop. |
| `clock` | `Time`, the shared state, the `Clock` server, `SetUtc`, the clock's reading and writing, and the watchers. |
| `page` | The time page: creation, the update with the sequence number, and the read-only handle. |
| `root` | The files of the root file system: `config/time.yaml`, `config/localtime`, the zone files, and `Zone`. |
| `rtc` | The connection to the real-time clock. |
| `watch` | The task that finds the two instances. |

The program is single-threaded. `Time` holds the page, the broker client, the boot time, the weak references to the watching connections, whether `SetUtc` set the time, the root node, the zone, whether the clock keeps local time, the real-time clock's client and its last reading with the monotonic time at which it arrived. A `Clock` connection is a task that serves its requests one at a time, with the identity that `Provider.Connect` gave it. The zone files come from the library `mikros-tz`.

## Invariants

- UTC is always the monotonic clock plus the offset in the page, as a saturating sum.
- The sequence number of the page is odd only while the service changes the offset, and the version is 1.
- After one successful `SetUtc`, neither the real-time clock nor the root file system changes the offset.
- Every change of the offset is followed by `OnTimeChanged`, and so is every change of the zone.
- A zone name that reaches a path has parts of ASCII letters, digits and `_`, `-`, `+` and `.`, none of them empty, `.` or `..`.

Deliberately absent: slewing and leap seconds, a network time source, a second connection attempt to the root file system or the real-time clock, a size limit on the files that it reads, and a limit on watching connections.

## Failure modes

The exact state after each call is in the error tables of the [reference](reference.md#operations).

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The service does not start | The transfer fails, there is no provider handle, or the page cannot be made or mapped | Exit code -1. Connections to `Clock` fail once the service manager sees it ended, and nothing restarts it. | The next boot. |
| No broker | The connection at start was refused or failed | `SetUtc` and `SetTimezone` reply `ACCESS_DENIED` for ever. Reading works. | The next start. |
| The boot time is not known | The platform information has no valid boot time | UTC starts at 0 at boot until the real-time clock or `SetUtc` sets it. | A real-time clock, or `SetUtc`. |
| The real-time clock cannot be read | The driver fails `Get` or its channel closes | A warning. The page keeps its offset, and no later instance is tried. | `SetUtc`. |
| The real-time clock cannot be written | The driver fails `Set` | A warning. `SetUtc` and `SetTimezone` still reply `OK`. | None. |
| The root file system is not reached | No instance `root`, the connection or `GetRoot` fails | The zone stays `UTC`, the clock counts as keeping UTC, and `SetTimezone` replies `BAD_STATE`. | None until the next start. |
| The root file system is lost | Its server ends after the connection | `SetTimezone` finds no zone file and replies `NOT_FOUND`. The zone in memory stays. | None. |
| `config/time.yaml` is not valid | The file does not parse | A warning, and the clock counts as keeping UTC. | Correct the file and restart. |
| `config/localtime` names no readable zone | A missing link, a target without `system/share/zoneinfo/`, a missing or invalid zone file | The zone is `UTC`, with a warning when the link names a zone that cannot be read. | Set the zone with `SetTimezone`. |
| A zone is set and the link fails | The folder `config` or the new link cannot be made | `IO`. The old link is gone, and the zone in memory is the old one. | Call `SetTimezone` again. |

## Performance

`GetUtc` is one request and one reply with one clock read. A process that reads UTC from the page costs no message and no context switch. `SetUtc` and `SetTimezone` wait for the broker, and for a user when the broker asks one. A change of the time sends one event to each watching connection.

## Security considerations

- Reading is open: any process can connect to `Clock`, read UTC, the zone and the page, and watch. The page handle has no `WRITE`, so a client cannot map it writable, and it may pass the handle on.
- `SetUtc` and `SetTimezone` need `admin.time.set`, which the service asks the broker for with `Request` for the identity that `Provider.Connect` gave the connection, so that an administrator may allow it. Only the decision `ALLOWED` counts. The directory does not check it at connect, because the manifest names no permission for `Clock`. [The permission broker](../permbroker/reference.md) describes `Request`.
- The service holds `admin.time.set` itself. It writes the real-time clock only inside a permitted `SetUtc`, and inside a permitted `SetTimezone` when the clock keeps local time.
- A name for `SetTimezone` is checked before it becomes a path, so a client cannot make the service read a file outside `system/share/zoneinfo/` or link to one. A holder of the permission can point `config/localtime` at any zone file that exists, and set the time to any value.
- The files are read from the root file system with the rights `READ` and `WRITE`, through a connection that needs `system.filesystems.mount`.

## Considerations

**The page is made before the first connection is served.** The code comment gives the reason: no client gets it unset.

**One task reads the directory's events for both instances.** The code comment gives the reason: a second reader of the same channel would take events that are not its own.

**Setting is asked with `Request` and not checked.** The code comment says that this lets an administrator allow it for every client.
