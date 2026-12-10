---
title: Service manager
description: The service manager reads service manifests, starts services in order and connects clients to them. This page explains its model, its start-up, the service states and how it fails.
---

## Overview

The service manager, `servicemgr`, starts the services of the system, keeps them running as their manifests say, stops them at shutdown, and serves the service directory through which every process finds a service. It is the program `/system/servicemgr` of the boot image. It reads the service manifests of the boot image, then those of the root file system and of installed packages. It starts the permission broker first, then the services whose manifest says `start: boot` in an order that honors `after`, and a service that says `on-demand` when the first connection to one of its protocols arrives.

It depends on the [process manager](../processmgr/index.md), which starts it at the request of [init](../init/index.md), binds a directory connection for every process over the control endpoint that it gives the service manager, and runs every spawn and kill that the service manager asks for. It depends on the permission broker for every permission check, on the log service for the output of services, and on the device manager and the ACPI driver at shutdown. [The service directory](directory.md) describes how connections are routed, [Running and restarting services](supervisor.md) how services are started, restarted and stopped, and the [reference](reference.md) lists every interface, limit and log line.

## Model

### What it owns

| State | Owner | Page |
|---|---|---|
| The protocols that manifests provide, with the state of each provider | The directory (`Dir`) | [The service directory](directory.md#model) |
| The named instances that processes register, and the watchers of protocols | The directory | [The service directory](directory.md#model) |
| The identity that each process was bound with | The directory | [The service directory](directory.md#bound-connections) |
| The services in the order read, their processes, states and restart times, the queue of demanded services | The supervisor (`Supervisor`) | [Running and restarting services](supervisor.md#model) |
| The disabled list | The directory, kept in a file of the root file system | [Disabled list](#the-disabled-list) |
| init's boot handles and the `PRIORITY` resource made from the root resource | `BootHandles` | [Running and restarting services](supervisor.md#launching-a-service) |
| The connection to the permission broker and the connection to the log service | The supervisor and `Sources` | [Running and restarting services](supervisor.md#the-broker-and-the-grants) |

### How it is started

Init calls `InitBootstrap.StartServiceManager` on the process manager, once, after it registered as process 1, and passes its boot handles, four or five. The process manager reserves a process ID, makes a `ProcessDirectory` channel and starts the program with these properties.

| Property | Value |
|---|---|
| Program | `/system/servicemgr`, from the boot file system |
| App ID, user | `system.servicemgr`, user 0 |
| Parent, process group, session | Process 1 |
| Arguments | The program's path, and one more word when the kernel command line asks for an automated run of selftest: `selftest` or `selftest=<names>` |
| Startup handles | `USER` id 0: the server end of `ProcessDirectory`, the control endpoint. `USER` ids 1 to 5: init's boot handles, in the table below. |

The process manager rejects a call whose handles are not all `USER` handles with an id from 1 to 5. The service manager takes the control endpoint out of the handle list while the startup transfer is still arriving and serves it at once, because the process manager binds the directory of the service manager's own process over it before it completes the transfer. When `Executor::new` or the startup transfer fails, the process ends with exit code -1 and no log line.

| Id | Name in a manifest | What it is |
|---|---|---|
| 1 | `root_resource` | The root resource that init holds. |
| 2 | `log_manage` | The log handle of init. The service manager writes its own log lines to it. |
| 3 | `root_budget` | The budget handle of init. |
| 4 | `framebuffer` | The memory object of the framebuffer. It is absent when init has none, and a service that lists it then gets nothing for it. |
| 5 | `platform_info` | A memory object that init made and filled with the startup message. A service gets it without `WRITE`. |

### Services

A service is one valid manifest. It runs as one process with a `Provider` channel, which the directory uses to hand it connections. The [manifests reference](../manifests/reference.md) lists the keys and their syntax; this table lists what the service manager does with each.

| Key | Effect |
|---|---|
| `name` | Identifies the service in `after`, in the `Services` list and in `ServiceControl`. A manifest of the root file system whose name is known already is dropped. |
| `binary` | The path that is spawned. The arguments are the path alone and there is no environment. |
| `start` | `boot`: started in the boot sequence. `on-demand`: started by the first connection to one of its protocols, or when a boot service waits for it. |
| `restart` | `always`, `on-failure` or `never` (the default): whether the service is started again when it ends. See [Running and restarting services](supervisor.md#watching-and-the-restart-policy). A service that `ServiceControl.Stop` stopped is not restarted when it ends, until `Start` or `Restart`, even when a connection started it again meanwhile. |
| `provides` | The protocols that the directory forwards to the service, each with an optional permission that a caller must hold. A protocol that two services provide is provided by none. |
| `after` | Services that start before this one. Used by `order` and again when a service is started later. |
| `boot_handles` | The boot handles that the service gets as duplicates. |
| `permissions` | Registered with the broker, as `GrantSystem` for the app ID, before the service is spawned. The broker's own are not: its manifest goes to it as a sealed object, and the service manager registers a fixed set for `system.processmgr` once the broker runs. |
| `namespace` | Checked by the parser and not used by the service manager: an entry that is not a map with a string `path` and a string `rights` makes the whole manifest invalid. The process manager reads the entries when it builds the namespace of the app ID. |
| `priority` | Default 16. From 17 to 31 the service gets a `PRIORITY` resource that covers 17 up to the value. Below 17 it gets none. Above 31 the service does not start. |
| `stop_timeout` | Seconds that the service has to end after `TERM`, at least 1, default 10. |

A package service differs: its name is `<package id>.<key>`, its app ID is the package id, its binary is under `/apps/<package id>/`, its protocols start with `<package id>.`, a manifest that lists `boot_handles` is invalid, and a `provides` entry may say `own_app` or `allow`, which limit who may connect. The service manager drops the `system`, `admin` and `user` permissions of a package service and logs each.

### Boot services, on-demand services and the first rule

The function `order` of the manifest library turns the manifests of the boot image into a start list and a list of blocked services, as [Running and restarting services](supervisor.md#the-ordering-function) describes. The start list holds the boot services, and the on-demand services that a boot service waits for through `after`, directly or not. Another on-demand service is checked for a duplicate name only: an `after` that names no manifest is not reported for it, and when the service is demanded, `start_with_after` skips that name and starts the service. The broker `permbroker` comes first: every other service waits for it, and when it is missing, duplicated or blocked, nothing starts. It is the first to start only because its own manifest has no `after`: `order` starts the services that its `after` names before it. Among the services that are ready, `tmpfs` comes first, and the others keep the order of the manifests, which is the order in which the directory `/system/services` lists its folders.

The start list gives the initial state of each protocol: a listed service is `Starting`, so that connections wait for it, an on-demand service that is not listed is `Idle`, and a blocked one is `Never`. [The service directory](directory.md#the-state-of-a-provider) describes these states.

### States

`Services.List` tells the state of each service. A service that never started, and a blocked one, is `NOT_STARTED`.

```mermaid
stateDiagram-v2
    [*] --> NOT_STARTED
    NOT_STARTED --> RUNNING: spawned, also for a blocked service that is started by name or waited for
    NOT_STARTED --> FAILED: not spawned, or a dependency did not start
    RUNNING --> RESTARTING: ended and restarted by its manifest
    RESTARTING --> RUNNING: spawned again
    RESTARTING --> FAILED: not spawned again
    RUNNING --> EXITED: ended and not restarted, or ended in a shutdown
    RUNNING --> FAILED: ended after the restart limit
    EXITED --> RUNNING: ServiceControl.Start, a connection to an on-demand service, or a service that waits for it
    FAILED --> RUNNING: ServiceControl.Start, or a service that waits for it
```

A `FAILED` service has the provider state `Never`, and a connection to it fails with `NOT_FOUND`. An `EXITED` service has it too, except an on-demand service that ended without a restart, which `ServiceControl.Stop` also leaves: it is `Idle` again and starts at its next connection. `ServiceControl.Start` starts a service in any of these states.

### Package services

The install service lists the packages that are installed for every user, and their services. The service manager reads them once the root file system is available, and again each time the install service calls `PackageServices.ServicesChanged`. A service that is no longer listed is stopped, its protocols are withdrawn from the directory and it is left out of `Services.List`; it keeps its place in the list of services. When it is listed again, it takes its place, with the manifest of the new listing, and starts as that manifest says. New services start as those of the root file system do. A service that is listed again and was not removed is skipped: its manifest is fetched and parsed again, and the permissions that are dropped are logged again, but a change in it is not applied. A listed service whose `ServiceManifest` call fails, whose manifest is invalid, or whose name does not start with its app ID and a dot, is not read: it is not in the list, and counts as gone. It is stopped and withdrawn, so a transient failure of the install service stops a running package service. A page of `Installer.Services` that fails makes the call return its error with no change. When there is no install service, because `Connect` to `mikros.packages.Installer` returns `NOT_FOUND`, the list is empty, and every service of a package is stopped and withdrawn.

### Root manifests

When the process manager reports the root file system with `ProcessDirectory.RootAvailable`, the service manager takes the manifests in the root's `/system/services` whose names it does not know yet. Every manifest in that folder is read and logged as at boot, a parse error or an unknown key included, and then one whose name is a service known already is dropped without a message. The new services are ordered by `order` together with the old ones, and each starts after the services that it waits for.

### The disabled list

The disabled list is a set of service names. It is read from the file `disabled` of the service manager's state folder, `/system/state/servicemgr`, when the root file system is available: one name per line, trimmed, empty lines ignored. Every failed read gives an empty set: a missing file, an unreadable one and one over 65536 bytes. Every service then counts as enabled. When `Enable` or `Disable` changes that set, the file is written again without the names that it held, so a read error at boot followed by one such call deletes every other name from the file.

`Disable` and `Enable` write the file only when the name enters or leaves the set. They write it whole, with `CREATE` and `TRUNCATE`, in one `Write`, and sync it before they reply. They are refused for the services of the boot image. A short write counts as success, because the written count is not looked at. A write that fails returns `IO` and leaves the set in memory as it was, but the file on disk is already truncated. A text of more than 32768 bytes, which one `Write` does not take, fails after the file was emptied, and the next start reads an empty set, so every service is enabled. Names stay in the set when their package is removed, so that a package that is installed again is still disabled.

The set is looked at in two places, besides `Services.List`, which shows it as `enabled`. The root task adds a disabled service with the provider state `Idle`, even when it says `start: boot`, and does not start it itself: it logs "service {name} is disabled". A connection to the idle protocols of a disabled service fails with `NOT_FOUND` instead of starting it, whichever manifest the service came from. No other path looks at it, so everything else starts a disabled service: a service that waits for it through `after`, `ServiceControl.Start` and `Restart`, and a returning package service with `start: boot`, which `ServicesChanged` adds with the provider state `Waiting` and starts.

## Behavior

### Start-up

```mermaid
flowchart TD
    A["Process manager starts servicemgr"] --> B["Serve ProcessDirectory while the transfer arrives"]
    B -- "the transfer fails" --> X1["Exit with -1, no log line"]
    B --> C["Take the boot handles, set the log handle, make the PRIORITY resource 17 to 31"]
    C --> D{"Namespace entry /system/services?"}
    D -- "missing" --> X2["Log an error and wait for ever: the directory is never ready, nothing starts"]
    D -- "present" --> E["Read every service.yaml; log and skip what is unreadable, invalid or misnamed"]
    E --> F["order: start list and blocked services"]
    F --> G["Dir.set_services: record the protocols, serve directory requests from now on"]
    G --> H["Spawn the power button task and the root task"]
    H --> I{"Start list empty?"}
    I -- "yes" --> X3["Every protocol read is Never; return"]
    I -- "no" --> J["Start the first service, the broker"]
    J -- "does not start" --> X4["Every protocol read is Never; return before the demand loop"]
    J -- "started" --> K["Start the other services of the list in order, one at a time"]
    K -- "one does not start" --> K1["Log it, mark it Failed and Never, start the next"]
    K --> L["Serve demands: on-demand services start at their first connection"]
```

A service is started when its process was spawned. The service manager does not wait until the service serves its `Provider` channel: connections queue on the channel, and the service answers when it runs. The next service starts as soon as the spawn of the previous one returned.

### The root file system

The task `root::follow` waits for `RootAvailable`, which hands it four connections: the root's `/system`, `/system/config`, `/system/drivers` and the service manager's state folder. It then does these steps in order.

1. Reads the disabled list from the state folder and logs "the root file system is available".
2. Reads the manifests in the root's `/system/services` that are not known yet.
3. Registers with the broker the permissions of every valid program manifest in `/system/programs`, as `GrantSystem` for its app ID. A manifest whose app ID is that of a service is skipped, and a permission that the grant rules refuse or that the broker does not know is logged and left out. The known names are read page by page with `ListPermissions`; when a page fails, the names read so far are used, and valid permissions beyond them are logged as unknown.
4. Registers the grant list `permissions.yaml` of each base copy `/system/apps/system.mikros.*` with `GrantList`, then calls `RegistrationsDone`. A failed `RegistrationsDone` is repeated every second, six calls in all, and then the service manager goes on without it. Without a broker, steps 3 and 4 register nothing and log that the broker is not running, and `RegistrationsDone` is not called.
5. Gives the device manager read-only clones of the root's `/system` and `/system/drivers` through `mikros.driver.RootDrivers`. A failure is logged as a warning.
6. Adds the new services and starts those that `order` lists, in its order, each with `start_with_after`, unless the service is active, a shutdown began, or it is disabled. A disabled service is logged and skipped here, but a service that waits for it starts it.
7. Reads the services of packages, as `ServicesChanged` does.
8. Starts selftest when the arguments asked for it.

Before it calls `RootAvailable`, the process manager changes the origin of the service manager's programs to the root's `/system`, so that the services of the root are found there.

## Implementation

The package is one program. It runs on one executor and one thread, and its state is shared through `Rc`, `Cell` and `RefCell`. It uses `mikros-rt` without the standard library.

| Module | Holds |
|---|---|
| `main` | The startup, and the server of `ProcessDirectory` on the control endpoint. |
| `services` | Reading manifests, building the supervisor, and `start`, the boot sequence. |
| `directory` | `Dir`: the provided protocols, the instances, the watchers, `connect`, `list`, `register`, the identities, the disabled set, and the handoff of the root. |
| `registrar`, `control`, `status`, `manage` | The servers of `Registrar`, `Control`, `Services`, `ServiceControl` and `PackageServices`. |
| `supervisor` | `Supervisor`: starting, watching, restarting, demand starts, stopping, shutdown and the power button. |
| `launch`, `boot`, `broker`, `sources` | The spawn request and the exit status, the boot handles and priorities, the start of the broker and its grants, and the streams of the services. |
| `root`, `grants`, `packages`, `disabled`, `selftest` | The root file system, the grant lists, the package services, the disabled file and the selftest launch. |

The tasks that run beside the requests are the server of the control endpoint, one task for each bound `Directory` connection and one for each request on it, one watch task for each running service, the demand loop, the power button task, the root task, and one task for each registered instance that waits for its provider to close.

## Invariants

- A protocol has one provider at most. `Dir.set_services` leaves a name that two manifests provide unprovided, and the names of the service manager's own interfaces are always its own. `Dir.add_services`, for the services that are added later, leaves a protocol that is provided already as it was, and leaves a name that two of the new services provide unprovided.
- No `Directory` request is answered before the manifests of the boot image were read and `Dir.set_services` ran.
- With the shipped broker manifest, which has no `after`, the broker is the first service to start at boot, and every other service starts after the broker was spawned and the permissions of its manifest were registered.
- A service that is in `running` has a watch task, and leaves `running` when its process has terminated.
- After a shutdown has begun, no restart, demand start, start of the root's manifests, return of a package service or `ServiceControl` call begins a start. The boot list of the start-up does not look at it, and a start that was in progress completes.
- `Enable` and `Disable` change the disabled set in memory only after the file was written and synced.

Deliberately absent: a wait for a service to be ready before the next one starts, a delay or growing pause between restarts, a limit and a timeout for the connections that wait for a service, a way to stop or restart a service of the boot image, a check of the `after` dependencies when a service restarts, and a health check of a running service.

## Failure modes

The exact state after each call is in the error tables of the [reference](reference.md#operations).

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| No `/system/services` in the namespace | The process manager gave none | An error is logged. `Bind` still succeeds, but every `Directory` request waits for ever and nothing starts. | None. |
| A manifest is left out | Unreadable, larger than 16 MiB, invalid, or its folder is not named `system.<name>` | A line in the log: for a manifest that cannot be read, the path and the failure; for an invalid one, the path with the line and column. A key that a manifest does not have is only a warning, and the manifest is kept. A manifest that is left out has no protocols, so a connection to them fails with `NOT_FOUND`. | Correct the manifest and restart the system. |
| A service is blocked | `order` found a duplicate name, an unknown or blocked dependency, a cycle, or no broker, for a boot service or an on-demand service that a boot service waits for. Any other on-demand service is blocked for a duplicate name only. | The line "service {name} will not start". Its protocols are `Never`, and its state is `NOT_STARTED`. The list of blocked services is not looked at again: `ServiceControl.Start` and a service that waits for the blocked one start it anyway, as [Running and restarting services](supervisor.md#the-ordering-function) says. | Correct the manifests. |
| The broker does not start | Any step of its start failed: sealing its manifest, the spawn, its priority or boot handles, the connection to it, or the grant for the process manager. Or the start list is empty, because `permbroker` has no manifest, has two, or is blocked. | Every protocol of the services read at boot is `Never`, the other boot services are not started, and the demand loop does not run. When the failure came after the spawn, the broker process keeps running, unwatched. The root task still runs, and each root service that it starts fails with "the permission broker is not running". An on-demand service of the root or of a package starts `Idle`: its first connection makes it `Waiting` and queues for ever, because nothing serves demands. | None until the next boot. |
| A service does not start | The grant, the priority, a boot handle that init did not give, or the spawn failed | The line "service {name} did not start". State `FAILED`, protocol `Never`. Services that wait for it through `after` still start at boot. | `ServiceControl.Start`. |
| A service ends too often | It ended, with a restart wanted, after five restarts within 60 s | State `FAILED`, protocol `Never`, one error line. | `ServiceControl.Start`, which clears the history. |
| The root file system never becomes available | The process manager does not call `RootAvailable`, which it does not when it cannot open `/system`, `/system/config`, `/system/drivers` or the state folder, which it makes when it is missing | The root task waits. Root and package services never start, and `Enable` and `Disable` return `BAD_STATE`. | None. |
| A service does not end after `KILL` | The kernel or process manager cannot end it | `Stop`, `Restart` and the shutdown wait for ever. | None. |
| The shutdown fails | An unknown kind, a shutdown that began, no ACPI service, or the power-off returned | `INVALID_ARGS` or `BAD_STATE`, and nothing changes. Without ACPI, `NOT_SUPPORTED` and nothing stopped. After the services were stopped, the error of the ACPI call, `ACCESS_DENIED` included, with every service still stopped. A failed `SetKind` to the device manager is only logged. A connection to an idle protocol during the shutdown is queued for ever, as [Running and restarting services](supervisor.md#failure-modes) says. | After a power-off that fails, none: later shutdowns return `BAD_STATE`. |
| The log service ends | Its provider channel closed | Each stream that was added to the dead connection before the first failure was seen is closed, and the connection is forgotten. Streams that are added after that wait. | The next start of the log service takes the waiting streams. |
| A package service is stopped | The install service is not available, or a call for its manifest fails | `ServicesChanged` counts the service as gone, stops it and withdraws its protocols. | Call `ServicesChanged` again once the install service works. |

## Security considerations

- The control endpoint is the only way to bind a directory, and the service manager takes the identity in `Bind` as given. Whoever holds the endpoint names the identity of any process. The endpoint is a startup handle of the service manager that only the process manager has the other end of.
- A permission is decided by the broker, and without a broker a protocol that needs a permission is refused. A protocol with no permission is open to every bound process. A permission is checked when the connection is made, and the service manager does not close a connection when the permission is revoked.
- A service gets only the boot handles that its manifest lists, as duplicates with the rights of the service manager's own. The platform information loses `WRITE`. The root resource goes to a service only when its manifest names it, and a `PRIORITY` resource covers only 17 up to the priority of the manifest.
- The service manager gives the output of services to the log service through the log service's `Provider` channel, which only it holds, and not through the directory. The manifest of the log service names `system.log_sources.create` as the permission of `mikros.log.Sources` in `provides`, and the manifest parser refuses that name in the `permissions` list of every service and program manifest, so no such manifest can give it to a program.
- The broker's manifest is given to it as a sealed memory object without `WRITE`.
- A package service cannot list `boot_handles`, because its manifest is then invalid. Its permissions of the scopes `system`, `admin` and `user` are dropped and logged. Its protocols must start with the package's app ID and a dot, and its `binary` must start with `/apps/<app ID>/` and have a rest that is not empty. The parser does not reject `..` in it: the process manager normalizes the path lexically and looks for the program in the namespace of the app ID. A protocol of a package service may be limited to its own package and the packages it names.
- The broker holds a fixed set of permissions for the app ID `system.servicemgr` from its start. The service manager's own connections, to the ACPI instance and to the device manager's `mikros.driver.Shutdown`, use it. The service manager registers a fixed set of six permissions for `system.processmgr` when the broker has started, as [Running and restarting services](supervisor.md#the-broker-and-the-grants) lists.

## Considerations

**Connections wait for a boot service that has not started, for a restarting service and for a demanded one.** The directory queues them, and refuses them only when the service will not run. A service that `ServiceControl.Start` starts after a failure refuses connections with `NOT_FOUND` until it runs, because its provider stays `Never` during the spawn.

**Disabled names stay.** A name of a service whose package was removed stays in the disabled file, so that the package stays disabled when it is installed again.
