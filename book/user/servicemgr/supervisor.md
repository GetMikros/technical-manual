---
title: Running and restarting services
description: The service manager launches each service, watches it, and restarts or stops it. This page explains the spawn request, the restart policy, shutdown, the ordering of boot services and the broker start.
---

## Overview

The supervisor starts each service through the process manager's `Launcher`, watches its process, and restarts it as its manifest says, up to a limit. It starts on-demand services when a connection asks for them, stops services with `TERM` and `KILL`, shuts the machine down through the ACPI service, and starts the permission broker before everything else. The function `order` of the manifest library decides the order of the boot services.

It depends on the `Launcher` of the [process manager](../processmgr/launcher.md) for every spawn and kill, on the permission broker for the permissions of each service, on the log service for the output of services, and on [the directory](directory.md), whose provider states it changes. [Service manager](index.md) describes the whole program, and the [reference](reference.md) lists the calls that the supervisor makes and the log lines that it writes.

## Model

The supervisor keeps these records. A service is named by its index in `services`, which lists the manifests in the order read: those of the boot image first, then those of the root file system and of packages as they come. A service is never taken out of the list.

| Record | Holds |
|---|---|
| `services`, `manifests` | The manifest of each service, and its bytes, which the broker gets as its own manifest. |
| `boot_services` | How many of the first services come from the boot image. `ServiceControl` can start these but not stop or restart them. |
| `active` | The services that started and have not stopped for good, including one that is restarting. |
| `running` | The index and pid of each running service, in the order they started. |
| `starting` | The services that are being started, or that a connection has asked for. |
| `held` | The services that `ServiceControl` stopped, and the services of removed packages. They are not restarted when they end. `Start` and `Restart` of `ServiceControl`, and the return of a removed package service, take a service out of it. A start by a connection does not. |
| `removed` | The services of packages that were removed. |
| `restarts` | When each service was restarted, within the last 60 seconds. |
| `demanded` | The on-demand services that connections asked for, in order. |
| `status` | The state, the number of restarts and the exit status of each service. |
| `stopping` | Set once a shutdown began. |

## Behavior

### Launching a service

`start(i)` launches service `i`, and records the result. A service that is not the broker needs a broker: while none is set, the start fails with "the permission broker is not running". Otherwise it asks `GrantSystem` to register the permissions of its manifest for its app ID, and spawns it only when that succeeded. The grant stays when the spawn fails. A list of more than 32 names does not fit `GrantSystem`, and the service does not start.

| Field of `Launcher.Spawn` | Value |
|---|---|
| `path` | The `binary` of the manifest. |
| `arguments` | A memory object that holds the argument count 1, the environment count 0 and the path, with a terminating 0. |
| `app_id` | The app ID of the manifest: `system.<name>`, or the package id. |
| `user` | `u32::MAX`, the user of the caller. |
| `login_session`, `new_session` | `false`. |
| `working_directory` | None. |
| `umask` | `u32::MAX`, which the process manager reads as its default. |
| `handles` | The startup handles below, in this order. |

| Handle | Role and id | Held by the service |
|---|---|---|
| The manifest, for the broker only | `USER`, 0 | A memory object sealed against writes, with the rights `DUPLICATE`, `TRANSFER`, `READ`, `MAP` and `INSPECT`. |
| `PRIORITY`, when `priority` is 17 or more | `PRIORITY`, 0 | A resource of the kind priority that covers 17 to the `priority` of the manifest. The service manager makes it from its own, which covers 17 to 31. |
| Each boot handle of the manifest, in its order | `USER`, 1 to 5 | A duplicate with the rights of the service manager's own handle. The platform information has no `WRITE`. A framebuffer that init did not give is left out; any other missing handle fails the start. |
| The service's `Provider` channel | `PROVIDER`, 0 | The server end. The service manager keeps the other end. |
| Standard output | `STDOUT`, `0x20000001` | One end of a new stream. |
| Standard error | `STDERR`, `0x20000002` | One end of a new stream. |

The ids of the streams hold the descriptor number in the low bits and the descriptor kind 2, a stream, from bit 28, as the C library reads them. The `priority` is 16 when the manifest names none. A `priority` above 31 fails the start, a value below 17 gives no handle and is not an error, and a value of 17 or more fails the start with "there is no PRIORITY resource for its priority" when init gave no root resource or the `PRIORITY` resource could not be made at start-up. The kernel's [streams](../../kernel/waiting/streams.md) carry the output.

After a successful spawn the supervisor logs "started service {name} as pid {pid}", sets the state `RUNNING`, adds the service to `active` and `running`, starts the watch task, and gives the directory the `Provider` channel with `Dir.running`, which forwards the connections that wait. The other ends of the streams go to the log service with `mikros.log.Sources.Add`, or wait in a list until the log service runs. When the service provides `mikros.log.Sources`, the supervisor connects to it through its `Provider` channel, as the service manager, and gives it the waiting streams. A failed `Add` closes the streams of that call, and drops the connection.

`start` does not change the provider state of the directory before it spawns. The protocols of a boot service are `Waiting` from the start, a restart sets `Waiting` before it calls `start`, and a demand does too. A service in `Never` that `ServiceControl.Start` starts keeps `Never` until the spawn is done, so connections to it fail with `NOT_FOUND` meanwhile, and a connection to a service in `Idle` meanwhile is queued, and forwarded when the service runs, because the service is marked as being started and no second start is asked for.

When anything fails, the supervisor logs "service {name} did not start: {why}", sets the state `FAILED`, takes the service out of `active` and makes its protocols `Never`, which closes the connections that wait.

### Watching and the restart policy

The watch task waits for the signal `TERMINATED` on the process, then reads the record of `INFO_PROCESS`, `0x28` bytes ([Information records](../../kernel/processes/reference.md#information-records)), and takes the exit code, a signed 64-bit value at offset 0, and the signal that ended the process, an unsigned 32-bit value at offset `0x10`. It logs "service {name} exited with code {code}", or "ended by signal {signal}" when the signal is not 0. When the wait or the read fails it logs "service {name} could not be watched" and records the exit code 0, but it does not restart the service, whatever its `restart` says: an end that could not be read counts as a stop. An on-demand service then becomes `Idle`, and the next connection starts a second instance while the first may still run. The task then removes the service from `running`.

```mermaid
flowchart TD
    A["The process ended"] --> C{"Shutdown begun?"}
    C -- "yes" --> S1["State EXITED, protocols Never"]
    C -- "no" --> D{"Held, or exit not readable?"}
    D -- "yes" --> S2["Not restarted"]
    D -- "no" --> E{"Restart wanted?"}
    E -- "no" --> S2
    E -- "yes" --> F{"5 restarts within 60 s already?"}
    F -- "yes" --> G["Give up: state FAILED, protocols Never, error line"]
    F -- "no" --> H["Count it, state RESTARTING, protocols Waiting, start at once"]
    H -- "does not start" --> I["State FAILED, protocols Never"]
    S2 --> J{"on-demand?"}
    J -- "yes" --> K["State EXITED, protocols Idle"]
    J -- "no" --> L["State EXITED, protocols Never"]
```

A restart is wanted with `restart: always`, and with `on-failure` when the exit code is not 0 or the signal is not 0. A manifest without `restart` says `never`. The supervisor keeps the times of the restarts of each service. When a restart is wanted, it drops the times that are 60 seconds or more old; with five left it gives up, and logs "service {name} failed after 5 restarts within 60 s; it is not restarted again". Otherwise it records the time and starts the service again at once with `start`, with no delay and without looking at `after`. `ServiceControl.Start` and `Restart` clear the times of the service, so that a manual start allows five more restarts. What `Services.List` shows of restarts and exit status is in the [reference](reference.md#serviceslist).

### Demand starts

A connection to the protocol of an `Idle` service that is not disabled calls `demand(name)`, which appends the service to `demanded` unless it is being started already, and wakes the demand loop. The demand loop runs after the boot services were started. It takes one service at a time and starts it with `start_with_after`, unless a shutdown began or the service is active. It then takes the service out of `starting`. A service that does not start gets `Never`, which closes the waiting connections.

`start_with_after(i)` first starts each service named in `after` of the manifest that is not active, with its own `after`, and then `i`. A name without a manifest is skipped. A name that is in the chain already fails with "waits for itself through after", and a dependency that did not start with "a service it waits for did not start": the supervisor logs "service {name} did not start: {why}", sets `FAILED`, makes the protocols `Never`, and returns without starting `i`. The root's services, the returning package services, a demand and `ServiceControl` use it. The boot list of the start-up does not: it starts each service of the list with `start`.

`start_with_after` looks at neither the disabled set nor `removed`. A disabled service that another service lists in `after` is started with it, and so is a service that `order` blocked, because a name without a manifest is skipped and the other names are started. The service of a removed package is started the same way. The latter finds no protocols in the directory, because they were withdrawn, is left out of `Services.List`, and is not restarted when it ends, because `held` still holds it. A returning package service with `start: boot` is started by `start_with_after` too, with no look at the disabled set.

`active` holds a service only once its spawn has finished, and `start` does not look at `starting`. A service that another path is still starting is therefore not in `active`, and `start_with_after` starts it a second time; the boot loop, which calls `start` for each service of the list, starts it again too. That happens when two paths reach one service at once: a `ServiceControl.Start` or a demand of a service that waits for X while X is being started, and a root service that waits for a boot service, when `RootAvailable` arrives before the boot loop has reached that service.

### ServiceControl

`ServiceControl` calls the supervisor with the name of a service, after the check of access that the [reference](reference.md#servicecontrolstart) describes. The supervisor then checks, in this order:

1. For `Enable` and `Disable`, `BAD_STATE` while the root file system is not available.
2. `NOT_FOUND` for a name without a valid manifest, and for a service of a removed package.
3. `NOT_SUPPORTED` for `Enable` and `Disable`, and for `Stop` and `Restart`, of a service of the boot image.
4. For `Start`, `Stop` and `Restart`, `BAD_STATE` while a shutdown is in progress or the service is being started, and `BAD_STATE` for `Start` of a service that runs and for `Stop` of one that does not.

| Call | Effect |
|---|---|
| `Start` | Clears `held` and the restart times and runs `start_with_after`. It fails with `INTERNAL` when the service did not start. It starts a service of the boot image that ended too, and a disabled service: `Start` and `Restart` do not look at the disabled set. |
| `Stop` | Puts the running service in `held`, sends `TERM`, and replies once the process has terminated. It is not restarted when it ends, until `Start` or `Restart`. Its protocols become `Idle` for an on-demand service, which a connection then starts again, and `Never` for any other. A start by a connection does not clear `held`, so that instance is not restarted either when it ends. |
| `Restart` | `Stop` and then `Start`; for a service that is not running, only `Start`. Between the two, a service that is not on-demand has the state `EXITED` and the protocols `Never`, so a connection fails with `NOT_FOUND`. |
| `Enable`, `Disable` | Take the name out of, or put it into, the disabled list, and write the file, with no effect on a running service. Nothing is written when the set does not change. A failed write returns `IO` and leaves the set in memory as it was, with the file already truncated, as [Service manager](index.md#the-disabled-list) says. |

### Stopping a service

`stop(i, pid)` sends `TERM` (15) with `Launcher.Kill` and ignores the answer. It then looks every 10 ms whether the service has left `running`. The stop timeout is the `stop_timeout` of the manifest, in seconds: 10 when the manifest names none, and at least 1. When it has passed, it logs "service {name} did not end within {n} s of TERM; killing it", sends `KILL` (9), and waits for the end of the process with no limit. It logs "stopped service {name}" when it ends.

### Shutdown

`Control.Shutdown(kind)` and the power button call `shutdown`. The flag `stopping` is set first, after which no service is restarted or started on demand. The supervisor connects to the ACPI service, tells the device manager the kind of shutdown, stops the services, and then asks the ACPI service to power off or restart.

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Service manager
    participant A as ACPI service
    participant D as Device manager
    participant X as Running services
    C->>S: Control.Shutdown(kind)
    S->>S: set stopping
    Note over S: an unknown kind gets INVALID_ARGS before this, a second shutdown BAD_STATE
    S->>A: connect to the first instance of device.acpi
    alt there is no instance, or the connection fails
        S-->>C: NOT_SUPPORTED, stopping is cleared
    end
    S->>D: Shutdown.SetKind(kind)
    Note over S,D: a failure is logged and the shutdown goes on
    loop the last started service that does not provide mikros.log.Writer
        S->>X: TERM, KILL after the stop timeout
        X-->>S: the process terminated
    end
    S->>A: PowerOff or Restart
    A-->>S: a reply only when it failed
    S-->>C: the status of that failure
```

The connection to the ACPI service is made first, through the directory: `connect_acpi` lists the instances of `device.acpi`, which the device manager publishes with the permission `system.devices.manage` that the service manager holds, takes the first, and connects to it. It returns when the end was forwarded. The ACPI service checks `admin.power.control` for the connection afterwards, in its own task, and keeps the answer. It never refuses the connection for it: when the answer is no, it asks once more at the first `PowerOff` or `Restart`, and replies `ACCESS_DENIED` when that is no too. Nothing in the shutdown waits for that check, and `stop_all` stops the broker, so a check that is still waiting when the broker stops counts as no. The `ACCESS_DENIED` then comes after every service but the log service was stopped, with `stopping` set. A call to `PowerOff` or `Restart` that fails in the channel gives `PEER_CLOSED`.

`stop_all` looks at `running` before each stop and ends when no service but the log service runs. The services stop one at a time, in the reverse of the order that they started, each after the previous has terminated; a service that restarted counts from its last start. It covers the services that run when it looks. The boot loop of the start-up does not look at `stopping`, and a start that was in progress when the shutdown began completes, so a service that starts after `stop_all` ended keeps running when the machine powers off. The log service, which is the one that provides `mikros.log.Writer`, is passed over so that the log lines of the shutdown reach the kernel log. The supervisor does not stop a process that it does not supervise, selftest included. A failure of the power-off leaves `stopping` set: services stay stopped and a later shutdown fails with `BAD_STATE`.

A connection to an `Idle` protocol while `stopping` is set makes the protocols of that service `Waiting`, and the supervisor drops the start: the demand loop skips it. The connection stays queued, and so does every later one. After a power-off that failed, `stopping` stays set and nothing starts the service. After a shutdown that ended with `NOT_SUPPORTED`, `stopping` is clear, and `ServiceControl.Start` starts it and forwards the queue.

The power button task waits until the ACPI service has an instance of `device.acpi`, connects to the first by name, and logs "watching the power button". Each event `OnPowerButton`, while no shutdown has begun, logs "the power button was pressed: shutting down" and calls `shutdown(PowerOff)`, which returns only when it failed. When the connection cannot be made, the task logs "connecting to the ACPI server for the power button failed", which is the only sign, and ends. It also ends when the connection fails or closes, and does not run again.

### The ordering function

`order(services, first, early)` returns the services to start at boot, as indices into `services`, and the services that never start, each with a reason. The service manager calls it with `first` = `permbroker` and `early` = [`tmpfs`], for the manifests of the boot image at start, and for the whole list each time services are added from the root file system or packages. Only the new services of that call are acted on.

1. A name that two manifests have blocks both with `DuplicateName`. Manifests that are read from folders cannot produce it, because a folder is named after its service.
2. Each other service waits for `first`, and for each name in its `after`. The service named `first` waits only for its `after`. A name that is not a service gives `UnknownAfter(name)`, a name that is a duplicate gives `Dependency(name)`, and a `first` that is missing or duplicated gives `NoFirst`.
3. An on-demand service is left out, unless a boot service waits for it, directly or through other on-demand services. Those are put in the start list too, and their protocols are `Waiting` at boot. An on-demand service that nobody waits for is checked for a duplicate name only. It is in neither list and is `Idle`, even when its `after` names no manifest or there is no `permbroker`. When it is demanded, `start_with_after` skips a name that no manifest has and starts the service.
4. The scan visits the services in a fixed order, the names of `early` first and then the others in the order of the slice. A service whose dependencies have all started is added to the start list, and the scan begins again from the first. A service with a blocked dependency is blocked with `Dependency(name)` of the first blocked dependency in its list: the broker, then `after` in order. So at each step the first ready service of the order starts, and a name of `early` goes ahead of the others when it is ready.
5. A service still pending after the scan waits on a cycle. It gets `Cycle` when it can reach itself through pending services, and `Dependency(name)` of its first pending dependency otherwise.

| Reason | Blocks | Meaning |
|---|---|---|
| `DuplicateName` | Every manifest with the name. Services that wait for it get `Dependency`, except when the name is `first`: then every other service gets `NoFirst`. | Another manifest has the same name. |
| `UnknownAfter(name)` | The service. Services that wait for it get `Dependency`. | `after` names a service that no manifest has. |
| `Dependency(name)` | The service. | A service it waits for never starts. |
| `Cycle` | Every service on a cycle, a service that lists itself too. Services that wait for them get `Dependency`. | It waits for itself through `after`. |
| `NoFirst` | Every boot service except `first`, and the on-demand services that a boot service waits for. | The service that every other one waits for has no unique manifest: it is missing, or its name is duplicated. When `first` is blocked for another reason, the others get `Dependency(first)`. |

The list of blocked services does two things: it keeps a service out of the start list, and it makes the protocols of the service `Never`. It is not looked at again. `start_with_after`, which `ServiceControl.Start` and a demand use, skips an `after` name that has no manifest and starts the others. So a service that `order` blocked for `UnknownAfter` starts when it is started by name, a blocked service starts when a service that waits for it is started, and `Start` of a name that two manifests have starts the first copy, because `position` returns the first. A cycle still fails, with "waits for itself through after".

A blocked service has its protocols `Never` and the state `NOT_STARTED`, and one error line "service {name} will not start: {reason}" is logged, with the reason printed as in `UnknownAfter("x")`. The start list holds the broker first when it holds anything. A broker that is on-demand starts at boot when any boot service exists. The list is empty when there is no boot service, and when `permbroker` has no manifest or is blocked. Then nothing starts, every protocol that was read is `Never`, on-demand services included, and the demand loop does not run.

### The broker and the grants

The broker is the service named `permbroker`. The supervisor spawns it with the sealed copy of its manifest as `USER` 0, connects to its `mikros.permissions.Broker` through its `Provider` channel with the identity of the service manager, and registers `GrantSystem` for `system.processmgr`: `system.devices.manage`, `system.filesystems.mount`, `system.unions.create`, `system.permissions.read`, `system.permissions.request` and `system.subvolumes.manage`. It keeps the connection and gives it to the directory for its checks. A broker that is started again gets `GrantSystem` for `system.processmgr`, and for every other active service from its manifest, again. The permissions that the root task registered from program manifests and grant lists, and `RegistrationsDone`, are not sent again. The broker connection of the supervisor and of the directory is replaced only when the new start succeeds: when a restarted broker fails at any step, the old, dead connection stays set, later grants fail with `PEER_CLOSED` and the directory's permission checks fail. A failure after the spawn, in the connection or in the grant for the process manager, leaves the process running with nobody watching it.

### The selftest launch

When the kernel command line has `selftest` or `selftest=<names>`, the process manager passes the word as the second argument of the service manager. It selects every test, or the names between the commas. The launch is the last step of the root task, after it started the root's services and read the package services. The supervisor spawns `/system/bin/selftest` with the arguments `--poweroff` and the names, as `system.selftest`, with a stream each for standard output and error, which go to the log service. It makes no `GrantSystem` call for `system.selftest`, gives the process no `Provider` channel, `PRIORITY` or boot handles, and does not watch it. When the program does not exist, it logs "there is no /system/bin/selftest; the system boots as usual".

## Implementation

`Supervisor` is shared through an `Rc`. `start` and `start_with_after` return boxed futures, because they call each other. Every wait, the poll of `stop` included, runs on the single executor: `terminated` sleeps with the reactor in steps of 10 ms and looks at `running`. The callbacks that the directory calls into the supervisor hold it by a weak reference.

## Invariants

- A service is in `running` from the end of its spawn to the end of its process, and a service in `running` is in `active`.
- A restart is counted before the service starts again, so after five restarts within 60 seconds the next end that wants one gives up. `ServiceControl.Start` and `Restart` clear the times that the window counts, so a manual start allows five more. The number of restarts that `Services.List` shows is not cleared.
- `stop` returns only when the service has left `running`.
- No `after` dependency is looked at again when a service restarts.
- The supervisor stops the services in the reverse of the order in which their current processes started.

Deliberately absent: a delay between restarts, a readiness check, the restart of a service that `ServiceControl` stopped, and a limit on the time to stop a service after `KILL`.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A service does not start | A failed grant, launch, priority or boot handle | `FAILED`, `Never`, one error line. The grant that was registered stays. Services that wait for it at boot still start, but the broker's failure stops the boot, as the next row says. | `ServiceControl.Start`. |
| The broker's start fails | Any step: sealing its manifest, the spawn, a boot handle or its priority, the connection to it, or the grant for `system.processmgr` | At boot, every protocol read is `Never`, the other boot services are not started and no demand is served. A service that starts later fails with "the permission broker is not running". When the failure came after the spawn, the broker process runs unwatched. When it was a restart of the broker, the old connection stays set. | None. |
| A restart does not start | The launch failed again | `FAILED`, `Never`, with no further try. | `ServiceControl.Start`. |
| A service in `after` is a removed package service | `start_with_after` finds it by name | It starts with no protocols and is not restarted. | `ServiceControl` cannot reach it. |
| A dependency fails at a later start | A service in `after` does not start in `start_with_after` | The dependent is `FAILED`, `Never`, and is not started. | `ServiceControl.Start` after the dependency runs. |
| A service ignores `TERM` | It does not exit | `KILL` after the stop timeout, then the wait has no limit. | None. |
| A kill is refused | The process manager refuses `Launcher.Kill` | The result is ignored, and the stop waits as above. | None. |
| The exit is not readable | The wait or the read of the information record fails | The service counts as ended with code 0 and is not restarted, whatever its `restart` says, but its process may run. An on-demand service becomes `Idle`, and the next connection starts a second instance. | None. |
| The shutdown cannot connect | `device.acpi` has no instance that the service manager may list, or `Connect` to it fails | `NOT_SUPPORTED`, and `stopping` is cleared. | Start the ACPI driver and call again. |
| The power-off fails | The ACPI service returns an error, `ACCESS_DENIED` included when its check of `admin.power.control` said no | The error is returned with every service but the log service stopped, and `stopping` stays set. | None. |
| A demand arrives in a shutdown | A client connects to an idle service while `stopping` is set | The protocols become `Waiting`, the start is dropped, and the connection stays queued, for ever after a failed power-off. | `ServiceControl.Start`, once `stopping` is clear. |
| A service starts during a shutdown | The boot loop, or a start that was in progress | It runs when the machine powers off, because `stop_all` ended. | None. |

## Security considerations

- The permissions of a service are registered with the broker for its app ID before the service is spawned, so a service does not run with its permissions unregistered. The broker alone has no such step: its manifest is given to it as the sealed `USER` handle 0.
- The `PRIORITY` resource of a service is a new resource limited to 17 up to its priority, and the service never gets the root resource unless its manifest lists `root_resource`.
- `ServiceControl` needs `admin.services.control`, which the broker may ask a user for, except that the owner of a service may `Start`, `Stop` and `Restart` it, as the [reference](reference.md#servicecontrolstart) says.
- The power button and `Control` both call the same shutdown, and the first one wins.

## Considerations

**The log service stays up while the others stop.** The log lines of the shutdown still reach the kernel log.

**The ACPI connection comes first in a shutdown.** The ACPI service keeps the answer of the permission check from the time that it received the connection, so a power-off after the broker has stopped does not ask the broker again when the answer was yes.

**A service that `ServiceControl` stopped stays stopped.** It is not restarted when it ends, until `Start` or `Restart` takes it out of `held`.

**A removed package service keeps its place in the list.** It takes the place again when the package comes back.
