---
title: Service manager reference
description: The service manager serves several interfaces and calls others. This page lists each operation with its access and errors, and the limits, timeouts and log lines.
---

## Overview

The interfaces that the service manager serves, as cards, and the calls that it makes, as tables. It serves `mikros.service.ProcessDirectory` on its control endpoint, and `Directory`, `Registrar`, `Control`, `Services`, `ServiceControl` and `PackageServices` of the same library on the connections that the directory hands out. It calls the `Launcher` of the process manager, the permission broker, the log service, the device manager, the ACPI service, the install service and file system nodes. How the program works is in [Service manager](index.md), [The service directory](directory.md) and [Running and restarting services](supervisor.md).

The ordinal of an operation is the number after `@` in its MIDL file, which the message header carries as `ordinal`, as [MIDL](../midl/reference.md) describes. Every operation that has an error type returns a value of `mikros.base.Status`. The row `Access` gives the check that the code makes. The files `midl/mikros.service/*.policy` name an access for each method too; `xtask` checks only their form, and where a file differs from the code, the card says what the code does. The server of `Directory` runs each request on its own task. The servers of the other interfaces answer one request before they read the next.

## Operations

### `ProcessDirectory.Bind`

```text
Bind(client: ClientIdentity, directory: server_end<Directory>) -> () error Status
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `client` is the identity that the connection is bound to. `directory` is the server end of the `Directory` channel to serve. |
| Access | Served only on the control endpoint, the startup handle `USER` 0, which only the process manager has the other end of. Policy file: `public`. |
| Blocks | No. |
| Effects | The call always replies `OK`. The channel `directory` is served for `client` until it closes. A later `Bind` for the same `pid` replaces the identity that the requests on its earlier `Directory` connections use, for as long as the later connection is open. What those connections handed out earlier keeps the identity it was given. The requests on the channel wait until the manifests of the boot image were read. [The service directory](directory.md#bound-connections) says what the close of a bound connection does to the identity and to the instances of its pid. |

### `ProcessDirectory.RootAvailable`

```text
RootAvailable(
    usr: client_end<mikros.fs.Node>,
    etc: client_end<mikros.fs.Node>,
    drivers: client_end<mikros.fs.Node>,
    state: client_end<mikros.fs.Node>,
) -> () error Status
```

Ordinal 2.

| Field | Value |
|---|---|
| Parameters | The root file system's `/system` (`usr`), `/system/config` (`etc`) and `/system/drivers`, which the process manager opens read-only, and the service manager's own folder `/system/state/servicemgr` (`state`), read and write. The process manager makes the folder when it is missing, and makes this call only when it could open all four: when it cannot, it logs an error and the call is not made. |
| Access | As `Bind`. Policy file: `public`. |
| Blocks | No. |
| Effects | The root task starts, as [Service manager](index.md#the-root-file-system) describes. |

| Error | Returned when | State after |
|---|---|---|
| `BAD_STATE` | A call was made before. | The new handles are closed and the first ones are kept. |

### `Directory.Connect`

```text
Connect(protocol: string<128>, instance: string<64>?, server: handle<Channel>) -> () error Status
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `protocol` is the name. `instance` is absent for a protocol that a manifest provides and present for one with instances. `server` is the end that is forwarded to the provider. |
| Access | Policy file: `data-dependent`, `Dir::connect`. The permission of the protocol or the instance, if any, as [The service directory](directory.md#the-permission-check) describes, and the list of app IDs that the provider admits. |
| Blocks | While the broker answers. It does not wait for a starting service: the end is queued and the reply is `OK`. |
| Effects | `OK` means that the end was queued, forwarded with `Provider.Connect`, or served by the service manager. It does not mean that the connection is made: a queued end is closed, with no message, when the service does not start or its package is withdrawn, and a forward to a provider that closed is ignored. The client then sees `PEER_CLOSED` on its end after the reply `OK`. For a provider `Idle` and not disabled, every protocol of the service becomes `Waiting` and the supervisor is asked to start it. While a shutdown is in progress the start is dropped, the protocols stay `Waiting` and the end is never closed. It stays queued after a shutdown that failed, because `stopping` is not cleared. |

The checks run in this order. For a protocol that is provided: `INVALID_ARGS` for an `instance`, `NOT_FOUND` for a provider `Never`, `ACCESS_DENIED` for an `admits` list without the caller. For any other protocol: `NOT_FOUND` when it has no instances, `INVALID_ARGS` when `instance` is absent, `NOT_FOUND` when no instance has the name, `ACCESS_DENIED` for `admits`. Then `ACCESS_DENIED` for the permission, and then, after the broker answered, `NOT_FOUND` for a provider that is `Never`, or `Idle` and disabled, or an instance that is gone, and `ACCESS_DENIED` for `PackageServices`.

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `protocol` is provided and `instance` is present, or the protocol has instances and `instance` is absent. | `server` is closed. |
| `NOT_FOUND` | The provider is `Never`, the protocol has no instances and no manifest provides it, or the named instance does not exist. After the broker answered: the provider became `Never`, it is `Idle` and the service is disabled, or the instance is gone. | `server` is closed. |
| `ACCESS_DENIED` | The `admits` list is not empty and has not the caller's app ID, or the protocol or instance has a permission that is not allowed: the broker's decision is not `ALLOWED`, its call failed, or there is no broker. For `PackageServices`, which names no permission: the caller's app ID is not `system.pkgsvc`. | `server` is closed. |

### `Directory.List`

```text
List(protocol: string<128>) -> (instances: vector<string<64>, 64>) error Status
```

Ordinal 2.

| Field | Value |
|---|---|
| Parameters | `protocol` is a protocol with instances. |
| Access | Policy file: `data-dependent`, `Dir::list`. The caller sees the instances whose permission `Check` allows it. The `admits` list of an instance is not applied. |
| Blocks | While the broker answers, one call for each instance that has a permission. |
| Effects | The reply holds the names, sorted. `Dir::list` has no limit of its own: with more than 64 names the encoder returns `TooLong`, nothing is sent and the server ignores the error, so the call stays unanswered ([MIDL](../midl/index.md) says that nothing is sent). |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | A manifest or the service manager provides `protocol`. | Nothing changed. |
| `NOT_FOUND` | `protocol` has no instance. | Nothing changed. |

### `Directory.Watch`

```text
Watch(protocol: string<128>) -> () error Status
```

Ordinal 3.

| Field | Value |
|---|---|
| Parameters | `protocol` is a name that neither a manifest nor the service manager provides. It need not have instances. |
| Access | None; policy file: `public`. The events are filtered, as the next card says. |
| Blocks | No. |
| Effects | The connection is a watcher of the protocol, with the identity that it has now. An existing instance is not reported. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | A manifest or the service manager provides `protocol`. | Nothing changed. |
| `NO_RESOURCES` | The connection has `WATCHES_MAX` watches. | Nothing changed. |

### `Directory.OnInstanceAdded` and `Directory.OnInstanceRemoved`

```text
event OnInstanceAdded(protocol: string<128>, instance: string<64>)
event OnInstanceRemoved(protocol: string<128>, instance: string<64>)
```

Ordinals 4 and 5. The service manager sends the event to each watcher of `protocol` when an instance is registered, and when it is removed by `Unregister`, by the close of its provider, or by the close of the bound connection of its registrant. A watcher gets it only when `Check` allows its identity the permission of the instance, or the instance has none. The `admits` list of the instance is not looked at. A send that fails is ignored. Each event is sent by its own task, which asks the broker first when the instance has a permission, so the order of the events for one instance is not guaranteed.

### `Registrar.Register`

```text
Register(
    protocol: string<128>,
    instance: string<64>,
    permission: string<64>?,
    provider: client_end<Provider>,
) -> () error Status
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `permission` is the one that a client needs to connect or list, or absent. `provider` receives the forwarded connections. |
| Access | Checked when the connection to `Registrar` is made: a caller that holds `system.services.create` is privileged. Policy file: `data-dependent`, `registrar::serve`. |
| Blocks | While the broker answers, and while the install service lists packages, for a caller that is not privileged. |
| Effects | The instance is added, the watchers are told, and a task removes it when `provider` closes. An installed app that the install service lists as a package of the kind `driver` gets an instance that admits only its own app ID and the owner package's. When the install service is not available, or a page of its list fails before the page that holds the driver, or the caller is not a driver, or is privileged, the instance admits every app. A page that fails after the driver's leaves the restriction. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The caller is not privileged and is not an installed app, or `protocol` does not start with its app ID and `.`, or `permission` is present. An installed app is one whose app ID does not start with `system.` and whose identity has no portable checksum. | Nothing registered, `provider` closed. |
| `ALREADY_EXISTS` | A manifest or the service manager provides `protocol`, or the instance exists. | As above. |
| `INVALID_ARGS` | `permission` is present and the broker's `Check` answers `NOT_FOUND`. | As above. |
| `ACCESS_DENIED` | `permission` is present and `Check` fails in another way, or there is no broker. | As above. |
| `ALREADY_EXISTS` | The protocol or instance was taken while the broker answered. | As above. |

The rows are in the order of the checks. A caller that is not privileged gets `ACCESS_DENIED` for a protocol outside its app ID before the name is looked up, so a taken name gives it `ALREADY_EXISTS` only for a protocol under its own app ID.

### `Registrar.Unregister`

```text
Unregister(protocol: string<128>, instance: string<64>) -> () error Status
```

Ordinal 2.

| Field | Value |
|---|---|
| Parameters | The instance to remove. |
| Access | No privilege is asked for: any process that connected to `Registrar` may call it, and the instance must have been registered by the same pid. Policy file: `data-dependent`, `registrar::serve`, as for `Register`. |
| Blocks | No. |
| Effects | The instance is removed and the watchers are told. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_FOUND` | There is no such instance. | Nothing changed. |
| `ACCESS_DENIED` | Another pid registered it. | Nothing changed. |

### `Control.Shutdown`

```text
Shutdown(kind: ShutdownKind) -> () error Status
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `kind` is `POWER_OFF` or `RESTART`. |
| Access | Checked when the connection is made: `admin.power.control` by `Check`, or else `user.power.control` by `Request`. Nothing is checked per call. Policy file: `data-dependent`, `Dir::may_connect`. |
| Blocks | Until the services are stopped and the ACPI call returns, which is only after a failure. The connection reads no other request meanwhile. |
| Effects | As [Running and restarting services](supervisor.md#shutdown) describes. A failure of the device manager's `SetKind` is logged and the shutdown goes on. When the ACPI call returns `OK`, the reply is `OK`; the ACPI service of the system answers only with an error. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `kind` is not one of the two. | Nothing changed. |
| `BAD_STATE` | A shutdown began. | Nothing changed. |
| `NOT_SUPPORTED` | No `device.acpi` instance is listed, or the connection to it fails. | Nothing stopped, `stopping` cleared. |
| The status of the ACPI call, or `PEER_CLOSED` | `PowerOff` or `Restart` returned an error, or its channel failed. | The services are stopped, except the log service, and `stopping` stays set. |

### `Services.List`

```text
List(after: string<64>?) -> (entries: vector<ServiceEntry, 64>, more: bool)
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `after` is a name, or absent for the first page. |
| Access | None; policy file: `public`. |
| Blocks | No. |
| Effects | The reply holds at most `PAGE` entries, sorted by name, of the services whose name is greater than `after`, without the services of removed packages. `more` is true when more than `PAGE` remain, and the next call passes the last name as `after`. In each entry, `on_demand` is true when the manifest says `start: on-demand`, `enabled` when the name is not in the disabled list, and `pid` is 0 while the service does not run. `state` is `NOT_STARTED` until the service starts or fails, so a service that `order` blocked stays `NOT_STARTED`. Two manifests with one name are both listed, and a call by name acts on the first. `restarts` counts the restarts since boot, and no call resets it. `exit_status` is the exit code of the last end, as a signed 32-bit value (`i32::MIN` when it does not fit), and 0 before any end or when the end could not be read. It holds no signal number: for an end by a signal it is the code that the kernel recorded, as [Exit codes](../../kernel/processes/reference.md#exit-codes) lists. A name above 64 bytes makes the reply impossible to encode, and none is sent. |

The method has no error type.

### `ServiceControl.Start`

```text
Start(name: string<64>) -> () error Status
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `name` is the name of a service. |
| Access | Checked in this order, before the supervisor looks at the name. For `Start`, `Stop` and `Restart`, a caller that owns the service needs nothing more. It owns it when the service is not a `system.` one and its app ID is the caller's app ID, or the ID of a package whose owner, as the install service lists it, is the caller's app ID. Every other call, and a caller that owns nothing, needs the answer `ALLOWED` to a `Request` of `admin.services.control` with the reason `control the service <name>`, which may ask the user. An allowed answer is kept for the connection, and later calls on it skip the check. Policy file: `permission:admin.services.control` for all five methods. For `Enable` and `Disable` the code is as the file says. For `Start`, `Stop` and `Restart` it differs: an owner needs no permission. |
| Blocks | Until the service was spawned, and its `after` services. Before that, for the access check: while the broker answers the `Request`, and while the install service lists the packages for the owner check. |
| Effects | As [Running and restarting services](supervisor.md#servicecontrol) describes. A disabled service is started too: this call does not look at the disabled set. Neither does it look at the list of services that `order` blocked: a service that was blocked starts, and for a name that two manifests have, the first copy. It clears `held` and the restart times, as `Restart` does. |

The rows of the five `ServiceControl` cards are in the order of the checks. The access check comes first, so a caller that owns nothing gets `ACCESS_DENIED`, or is asked, even for a name that has no manifest, and `Stop` and `Restart` of a service of the boot image, which no caller owns, ask before `NOT_SUPPORTED`.

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The caller owns no such service, and the broker does not allow `admin.services.control`, or there is no broker. | Nothing changed. |
| `NOT_FOUND` | No service of that name has a valid manifest, or its package was removed. | Nothing changed. |
| `BAD_STATE` | A shutdown began, the service is being started, or it runs. | Nothing changed. |
| `INTERNAL` | The service or a service that it waits for did not start. | `FAILED`, protocols `Never`. A service that it waits for may have been started. |

### `ServiceControl.Stop`

```text
Stop(name: string<64>) -> () error Status
```

Ordinal 2.

| Field | Value |
|---|---|
| Parameters | As `Start`. |
| Access | As `Start`. |
| Blocks | As for the access check of `Start`, and then until the process has terminated: `TERM`, and `KILL` after the stop timeout, with no limit after that. |
| Effects | The service is held, so that it is not restarted when it ends. Its protocols become `Idle` for an on-demand service, which the next connection starts again, and `Never` for any other. A start by a connection does not clear `held`: a service that a connection started after `Stop` is not restarted when it ends, until `Start` or `Restart`. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED`, `NOT_FOUND` | As `Start`. | Nothing changed. |
| `NOT_SUPPORTED` | The service is in the boot image. | Nothing changed. |
| `BAD_STATE` | A shutdown began, the service is being started, or it does not run. | Nothing changed. |

### `ServiceControl.Restart`

```text
Restart(name: string<64>) -> () error Status
```

Ordinal 3.

| Field | Value |
|---|---|
| Parameters | As `Start`. |
| Access | As `Start`. |
| Blocks | As the access check of `Start`, then as `Stop`, and then as `Start`. |
| Effects | A service that runs is stopped, and then started; one that does not run is started. The restart times and `held` are cleared. Like `Start`, it does not look at the disabled set. Between the stop and the start, a service that is not on-demand has the state `EXITED` and the protocols `Never`, so `Connect` returns `NOT_FOUND` and `Services.List` shows `EXITED`. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED`, `NOT_FOUND` | As `Start`. | Nothing changed. |
| `NOT_SUPPORTED` | The service is in the boot image. | Nothing changed. |
| `BAD_STATE` | A shutdown began, or the service is being started. | Nothing changed. |
| `INTERNAL` | The service or a service that it waits for did not start. | The service was stopped, when it ran, and is `FAILED` with protocols `Never`. |

### `ServiceControl.Enable` and `ServiceControl.Disable`

```text
Enable(name: string<64>) -> () error Status
Disable(name: string<64>) -> () error Status
```

Ordinals 4 and 5.

| Field | Value |
|---|---|
| Parameters | As `Start`. |
| Access | `admin.services.control`, asked for with `Request`, and not asked again on the connection once it was allowed. A caller never owns a service for these calls. |
| Blocks | While the broker answers and the file is written and synced. |
| Effects | The name leaves or enters the disabled list, and the file `disabled` is written whole. Nothing is written when the set does not change. A running service is not stopped and a stopped one is not started, and `Start` and `Restart` still start a disabled service, as does a package service that returns with `start: boot`. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The broker does not allow the permission, or there is no broker. | Nothing changed. |
| `BAD_STATE` | The root file system is not available. | Nothing changed. |
| `NOT_FOUND` | No service of that name has a valid manifest, or its package was removed. | Nothing changed. |
| `NOT_SUPPORTED` | The service is in the boot image. | Nothing changed. |
| `NO_RESOURCES` | The channel to the file cannot be made. | Nothing changed. |
| `IO` | Opening, writing or syncing the file failed. The text is sent in one `Node.Write`, with no check of its size, so a text of more than 32768 bytes fails here, after the file was truncated. A short `Write` is not an error, because the written count is not looked at. | The set in memory is unchanged. The file may be empty or partial. |

### `PackageServices.ServicesChanged`

```text
ServicesChanged() -> () error Status
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | None. |
| Access | The protocol names no permission, and `Connect` refuses every caller whose app ID is not `system.pkgsvc` with `ACCESS_DENIED`. Policy file: `data-dependent`, `Dir::connect`. |
| Blocks | Until the removed services are stopped and the new ones are started. |
| Effects | The services of packages are read again, as [Service manager](index.md#package-services) describes. When the install service is not available, the list is empty and every package service counts as removed. A service that returns with `start: boot` is started with no look at the disabled set. |

| Error | Returned when | State after |
|---|---|---|
| `NO_RESOURCES`, or the error of `Connect` | The channel to the install service cannot be made, or the connection fails with an error other than `NOT_FOUND`. | Nothing changed. |
| The status of the install service | `Installer.Services` returned an error, or `PEER_CLOSED` when its channel failed. | Nothing changed. |

The rows are in the order of the checks: the connection to the install service is made before `Installer.Services` is called.

## Calls that the service manager makes

A call whose answer is not named is ignored, or its failure is logged.

| Interface and call | Ordinal | Made when | Sent |
|---|---|---|---|
| `Launcher.Spawn` | 1 | A service is started, and selftest. | A `SpawnRequest`, as [Running and restarting services](supervisor.md#launching-a-service) lists. The `pid` and `process` of the answer are kept for a service; selftest keeps only the `pid`. |
| `Launcher.Kill` | 3 | A service is stopped. | `pid` and the signal 15, then 9. |
| `Provider.Connect` | 1, no reply | A connection is forwarded to a service, a registered instance, the broker and the log service. | `protocol`, `instance` or absent, the `server` end and the `ClientIdentity` of the caller. |
| `Broker.Check`, `Broker.Request` | 1, 2 | `Check`: to connect, to list, to send an event, to find the privilege of a registrant, and to find whether the broker knows the permission of a registration. `Request`: an `admin` permission to connect or for `ServiceControl`, and `user.power.control` for `Control`. | The `ClientIdentity` and the permission; for `Request` the reason `connect to <protocol>` or `control the service <name>`. |
| `Broker.GrantSystem`, `Broker.GrantList` | 7, 13 | `GrantSystem`: a service is started, each program manifest, and the broker's start for `system.processmgr`. `GrantList`: a grant list of a system app. | The app ID and its permissions, at most 32 names. A longer list fails to encode. |
| `Broker.ListPermissions`, `Broker.RegistrationsDone` | 12, 14 | The known names are read before program manifests and grant lists, and the registrations are ended after the grant lists. | `after`, the last name read, until a page is empty. Nothing. A failure of `RegistrationsDone` is repeated, as the constants say. |
| `Sources.Add` | 1 | A service or selftest was spawned, or the log service started. | The pid, the app ID and the two stream ends. |
| `Shutdown.SetKind` | 1, no error | A shutdown, through the directory under the service manager's identity. | `POWER_OFF` or `RESTART`. |
| `RootDrivers.RootAvailable` | 1 | The root file system is available. | Read-only clones of the root's `/system` (`usr`) and `/system/drivers`. |
| `Acpi.PowerOff`, `Acpi.Restart` | 2, 3 | The last step of a shutdown. | Nothing. Replies only after a failure. |
| `Acpi.OnPowerButton` | 4, event | The power button task reads events. | |
| `Installer.List` | 4 | The kinds and owners of packages are needed: for the owner check of `ServiceControl` and for the instances that a driver registers. | `after`, an app ID, until a page is empty. |
| `Installer.Services` | 10 | The services of packages are read, with `Installer.ServiceManifest`. | `after`, a service name, until a page is empty. |
| `Installer.ServiceManifest` | 11 | For each listed service. | The service name. The manifest is at most 16384 bytes. |
| `Node.Open`, `Node.ReadDirectory`, `Node.Read` | 20, 21, 10 | Manifests, grant lists and the disabled file are read. | Relative paths below the nodes that the process manager gave. |
| `Node.Open`, `Node.Write`, `Node.Sync`, `Node.Clone` | 20, 11, 4, 3 | `Enable` and `Disable`, and the root's drivers are given. | `disabled`, with `CREATE` and `TRUNCATE`, mode `0o644`, rights `READ` and `WRITE`, and the whole text in one `Write`, which takes at most 32768 bytes. `Clone` with rights `READ`. |

## Types

### Layouts

The wire layout of every type is as [MIDL](../midl/reference.md) describes. The enums are flexible.

| Type | Fields |
|---|---|
| `ClientIdentity` | `pid` u32, `user` u32, `app_id` string<128>, `admin` u32, `koid` u64, `portable_checksum` string<71>. The service manager's own has the pid and user of its startup header, `system.servicemgr`, `admin` 0, the object ID of its process, and no checksum. |
| `ServiceEntry` | `name` string<64>, `state` `ServiceState`, `on_demand` bool, `pid` u32, `restarts` u32, `exit_status` i32, `enabled` bool, as [`Services.List`](#serviceslist) describes. |
| `ServiceState` | `NOT_STARTED` 1, `RUNNING` 2, `RESTARTING` 3, `EXITED` 4, `FAILED` 5. |
| `ShutdownKind` | `POWER_OFF` 1, `RESTART` 2. The device manager's `mikros.driver.ShutdownKind` has the same values. |

### Limits, constants and timeouts

| Name | Value | Meaning |
|---|---|---|
| `RESTARTS_MAX` | 5 | Restarts within `WINDOW`. The next end that wants a restart gives up. |
| `WINDOW` | 60 s | The span of the restart count. |
| `TERM`, `KILL` | 15, 9 | The signals of a stop. |
| `POLL` | 10 ms | How often a stop looks whether the process ended. |
| `stop_timeout` | 10 s, at least 1 | The wait after `TERM`. It is in the manifest. |
| `priority` | 16; `PRIORITY` handle for 17 to 31 | A value above 31 fails the start. |
| `WATCHES_MAX` | 256 | Watches of one connection. `NO_RESOURCES` beyond. |
| `PAGE` | 64 | Entries of one `Services.List` reply. |
| `OUTSTANDING_MAX` | 64 | Two-way requests of one connection that wait for a reply, before the server stops reading. |
| `CALLS`, `RETRY` | 6, 1 s | Calls of `RegistrationsDone`, one second after a failed one. |
| `FILE_MAX` | 65536 bytes | The disabled file that is read. Every failed read, a missing file, a read error and a larger file, gives an empty set, which the next `Enable` or `Disable` that changes the set writes back, so the names that the file held are lost. |
| `SIZE_MAX` | 16 MiB | The manifests, grant lists and program manifests that are read. |
| `ARGUMENTS_MAX` | 4096 bytes | The arguments object that is read to find the selftest word. |
| `STDOUT_ID`, `STDERR_ID` | `0x20000001`, `0x20000002` | The ids of the stream handles. |
| Exit code | -1 | When `Executor::new` or the startup transfer fails. The service manager does not return otherwise. |

### Log lines

The lines go to the kernel log. `{x}` is a value printed as text. `{x:?}` is a value printed in its debug form, such as `UnknownAfter("x")` for a reason or `AccessDenied` for a status; where the value is a whole result, as `{failed:?}` is, it prints as `Ok(Err(NotFound))`. Each entry names its level before its text.

| Area | Lines |
|---|---|
| Manifests | Error: the namespace has no /system/services. Error: listing /system/services failed: {failure:?}. Error: /system/services/{name}: not named by a system app ID. Error: reading {path} failed: {failure:?}. Error: {path}:{line}:{column}: {kind:?}. Warning: {path}:{line}:{column}: unknown key {key}. |
| Order | Error: service {name} will not start: {reason:?}. Info: read {n} service manifests; {m} services start at boot, where {m} is the length of the start list, which holds the on-demand services that a boot service waits for. Error: protocol {p} is provided by more than one service, so by none, from `set_services`. Error: protocol {p} is provided by more than one service, so the new one does not, from `add_services`, which also logs it for a protocol that is provided already, the service manager's own included. Error: protocol {p} is the service manager's own, not a service's, from `set_services` only. |
| Priority | Warning: without a root resource, no service gets a priority above 16. Error: creating the PRIORITY resource failed: {status}. |
| Start | Info: started service {name} as pid {pid}. Error: service {name} did not start: {why}, where {why} is one of: the permission broker is not running; registering {app_id}: {status:?}; registering {app_id}: {e:?}; its priority {n} is above 31; there is no PRIORITY resource for its priority; creating its PRIORITY resource: {status}; init gave no {name}; inspecting {name}; duplicating {name}: {status}; creating a stream: {status}; arguments: {status}; {e:?} when the channel of `Provider` cannot be made; Spawn failed: {status:?}; Spawn failed: {e:?}; sealing its manifest: {status}; connecting: {e:?}; waits for itself through after; a service it waits for did not start. Error: {why}, with no prefix, when the broker has started and another active service's `GrantSystem` failed, where {why} is registering {app_id}: {status:?} or registering {app_id}: {e:?}. |
| End | Info: service {name} exited with code {code}. Info: service {name} ended by signal {signal}. Error: service {name} could not be watched. Error: service {name} failed after 5 restarts within 60 s; it is not restarted again. |
| Stop | Warning: service {name} did not end within {n} s of TERM; killing it. Info: stopped service {name}. Info: shutting down: stopping the services. Warning: telling the device manager the kind of shutdown failed: {status:?}. |
| Power button | Warning: connecting to the ACPI server for the power button failed. Info: watching the power button. Info: the power button was pressed: shutting down. Error: shutting down for the power button failed: {status:?}. |
| Root | Info: the root file system is available. Info: registered {n} program manifests. Info: read {n} more service manifests from the root file system, also for the new package services that `ServicesChanged` finds. Info: service {name} is disabled. Warning: giving the device manager the root's drivers failed: {why}, where {why} is opening /system: {failed:?}, opening /system/drivers: {failed:?}, connecting: {status:?}, {failed:?}, or {e:?} when an endpoint cannot be made. Error: reading the services of packages failed: {e:?}. |
| Permissions | Error: the permission broker is not running; program manifests are not registered. Error: the permission broker is not running; grant lists are not registered. Error: {path}: {name} is ignored: {why:?}. Error: {path}: {name} is ignored: the broker does not know it. Error: {path}: {app_id} is a service's app ID; ignored. Error: {path}:{line}:{column}: {kind:?}; ignored. Error: {path}: registering {app_id}: {status:?}, or the same with {e:?}. Error: listing /system/programs failed: {failure:?}. Error: listing /system/apps failed: {failure:?}. Error: reading {path} failed: {failure:?}. Error: listing the permissions failed: {failed:?}. Error: registering {id}: {status:?}, or the same with {e:?}. Error: ending the registrations failed: {status:?}, or the same with {e:?}. Error: the registrations were not ended after 6 failed calls; going on without. |
| Packages | Error: service {name}: no manifest: {failed:?}. Error: service {name}: {line}:{column}: {kind:?}. Error: service {name}: {permission} is ignored. Info: the service {name} of a package was removed. |
| Output and selftest | Error: the log service did not take the output of {app_id} (pid {pid}). Error: connecting to the log service's mikros.log.Sources failed. Info: started selftest as process {pid}. Info: there is no /system/bin/selftest; the system boots as usual. Error: selftest did not start: {e}; selftest did not start: arguments: {status}; selftest did not start: {status:?}; selftest did not start: {e:?}. |
