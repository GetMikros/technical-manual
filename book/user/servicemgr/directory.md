---
title: The service directory
description: Clients find services through a directory that the service manager serves to each process. This page explains how connections are routed and queued, how services register, and the permission checks.
---

## Overview

The service directory is the interface `mikros.service.Directory`, which the service manager serves to every process on a connection that the process manager bound to the identity of that process. A client asks for a protocol by name with `Connect` and gives a channel end. The directory forwards that end to the service that provides the protocol, with the identity of the caller, and the client then talks to the service directly. `List` and `Watch` tell the named instances of a protocol that processes register through the `Registrar`.

The directory depends on the permission broker for every permission check, on the supervisor to start on-demand services, and on the process manager for the connections that it serves and for the identity of each. [Service manager](index.md) describes the whole program, [Running and restarting services](supervisor.md) the start and restart of the services that the directory waits for, and the [reference](reference.md#operations) the operations with their errors.

## Model

### Bound connections

The process manager calls `ProcessDirectory.Bind` once for each process that it starts, and again for a process that is elevated. Each call gives the service manager the server end of a `Directory` channel and the `ClientIdentity` of the process: its pid, user, app ID, its elevation (`admin`, 0 when it is not elevated), the kernel object ID of its process and the checksum of a portable app, which is empty for any other app. The service manager serves the channel for as long as it stays open, and treats every call on it as made by that identity. A later `Bind` for the same pid replaces the identity that its earlier `Directory` connections use: each request on a connection looks up the identity that the pid was bound with last. The replacement lasts while the later connection is open: when it closes, its entry is removed, and the earlier connections go back to the identity they were bound with. What a request has handed out keeps the identity it was given: the server of `Registrar` or `ServiceControl` keeps the identity of the `Connect` that made it, a provider got it in `Provider.Connect`, and a watcher keeps the one it had at `Watch`. The directory answers no request before the manifests of the boot image were read.

When a bound connection closes, the identity entry of its pid is removed if the connection holds the latest one, and every instance that the pid registered is removed in any case. Closing any bound connection therefore removes the instances of a process that still runs and has another connection open. The process manager does not close the replaced connection, because the process holds its end, and it keeps the client end of the new one in the record of the process.

### Two kinds of protocol

A protocol that a manifest provides has one provider, a service, and no instance names. A client connects to it by its name alone. The service manager provides five protocols itself, which a manifest cannot take over: `mikros.service.Registrar`, `mikros.service.Control`, `mikros.service.Services`, `mikros.service.ServiceControl` and `mikros.service.PackageServices`.

A named protocol has instances. A process that is allowed adds an instance with `Register`, with a `Provider` channel to forward connections to, and a client names it in `Connect`. An instance may have a permission of its own, and a list of the app IDs that may connect. `Register` refuses a name that a manifest provides. The reverse is not checked: `add_services`, which adds the manifests of the root file system and of packages, looks only at the protocols that are provided. A manifest that provides a protocol that has instances becomes its provider, and `List`, `Watch` and `Connect` with an instance then fail with `INVALID_ARGS` for that name, while the instances stay in the table.

### The state of a provider

Each protocol that a manifest provides has a provider in one of these states, which the supervisor changes.

| State | Meaning |
|---|---|
| `Waiting` | A boot service that is not spawned yet, a service that ended and restarts, or an on-demand service that a connection asked for. Connections are queued, each with the server end and the identity of the caller. |
| `Running` | The service runs. Connections are forwarded at once to its `Provider` channel. |
| `Idle` | An on-demand service that is not running. The first connection starts it, unless the service is disabled, and then the connection fails with `NOT_FOUND`. |
| `Never` | The service will not run. Connections fail with `NOT_FOUND`. |
| The manager's own | The interface is served by the service manager. |

```mermaid
stateDiagram-v2
    [*] --> Waiting: a boot service, an on-demand service that a boot service waits for, or a root or package service that starts at boot
    [*] --> Idle: an on-demand service, or a disabled one
    [*] --> Never: a blocked service
    Idle --> Never: the broker did not start, or a service it waits for did not start
    Waiting --> Running: the service was spawned, the queue is forwarded in order
    Waiting --> Never: the service did not start, the queued ends are closed
    Idle --> Waiting: the first connection asks for the service
    Idle --> Running: started by ServiceControl, or by a service that waits for it
    Running --> Waiting: the service ended and is restarted
    Running --> Idle: an on-demand service ended and is not restarted, or was stopped
    Running --> Never: the service ended for good, or failed too often
    Never --> Running: ServiceControl.Start or a service that waits for it spawned the service, and connections fail meanwhile
```

### Instances and watchers

An instance records its permission, the app IDs that it admits, the channel to its provider, the pid of the process that registered it and a number that tells it apart from a later instance of the same name. A watcher records a protocol, the identity that the watching connection had when it called `Watch`, and a weak reference to the connection.

## Behavior

### Connecting

`Connect` has three stages. The first looks the name up and fails at once on a refusal that does not need the broker. The second asks the broker for the permission, which can take as long as a prompt to a user. The third looks the name up again, because the provider may have changed while the broker answered, and routes the connection. It only routes: the permission and the `admits` list are not checked again, and for a protocol that is provided it ignores `instance`. A manifest that began to provide the name, or an instance that was removed and registered again with another permission or `admits` list while the broker answered, gets the connection on the first decision.

```mermaid
flowchart TD
    A["Connect(protocol, instance, server)"] --> B{"Protocol provided?"}
    B -- "yes" --> C{"Instance given?"}
    C -- "yes" --> E1["INVALID_ARGS"]
    C -- "no" --> D{"Provider Never?"}
    D -- "yes" --> E2["NOT_FOUND"]
    D -- "no" --> F{"Caller admitted?"}
    B -- "no" --> G{"Instances of the protocol?"}
    G -- "none" --> E2
    G -- "yes" --> H{"Instance named, and found?"}
    H -- "no name" --> E1
    H -- "unknown name" --> E2
    H -- "found" --> F
    F -- "no" --> E3["ACCESS_DENIED"]
    F -- "yes" --> P["Ask the broker for the permission"]
    P -- "refused" --> E3
    P -- "allowed" --> R{"Look up again"}
    R -- "provider Waiting" --> W["Queue the end, reply OK"]
    R -- "provider Running" --> X["Provider.Connect, reply OK"]
    R -- "provider Idle" --> I["All protocols of the service Waiting, ask the supervisor to start it, reply OK"]
    R -- "Never, or Idle and disabled" --> E2
    R -- "the manager's own" --> O["Serve the interface on the end, reply OK"]
    R -- "instance" --> Y["Provider.Connect with the instance name, reply OK"]
    R -- "instance gone" --> E2
```

The reply `OK` means that the end was queued, forwarded with `Provider.Connect` or served by the service manager. It does not say that the connection is made. A queued end is closed when the service does not start, and when its package is withdrawn: the directory drops the queue. A forward to a provider whose channel closed fails without any message. The directory ignores the result of every `Provider.Connect` that it sends, and in these cases the client sees `PEER_CLOSED` on its end after it had the reply `OK`. A refused `Connect` closes the end too. The caller's identity goes to the provider in `Provider.Connect`, so that the service knows who connects.

A protocol with the manager's own provider is served on the end, without the provider states, in the third stage. `Control` has the permission check above. `Registrar`, `Services` and `ServiceControl` have no permission at `Connect`, and their calls decide what each caller may do. `PackageServices` has no permission either: its only check is the app ID, and a caller other than `system.pkgsvc` gets `ACCESS_DENIED`. What `Control.Shutdown` does is in [Running and restarting services](supervisor.md#shutdown), and the access rules of `ServiceControl` are in the [reference](reference.md#servicecontrolstart).

### The permission check

A protocol or an instance may name a permission. The check happens at `Connect`, and the connection is not checked again.

| Case | Check |
|---|---|
| No permission | Allowed. |
| An `admin.` permission | `Request` to the broker, with the reason `connect to <protocol>`. The user may be asked. |
| Another permission | `Check`, and only the decision `ALLOWED` passes. |
| `mikros.service.Control` | `Check` of `admin.power.control`, and when that is not `ALLOWED`, `Request` of `user.power.control` with the reason `connect to mikros.service.Control`. |
| No broker | Every permission is refused, and so is `Control`. |

A decision other than `ALLOWED` and a failed call to the broker count as a refusal. `List` applies `Check` to the permission of each instance, one call each, and leaves out the instances that fail. `Watch` is not checked: the events are, as below. The service manager's own calls pass through the same functions, with the identity of the service manager.

### Listing and watching

`List` returns the names of the instances of a protocol that the caller's permission allows, sorted by name. It does not look at the app IDs that an instance admits. It fails with `INVALID_ARGS` for a protocol that a manifest or the service manager provides and with `NOT_FOUND` for a protocol without instances.

`Watch` adds the protocol to the watchers of the connection, up to 256 for one connection, and reports nothing about the instances that exist already. It fails with `INVALID_ARGS` for a protocol that a manifest or the service manager provides, with no check of a permission. When an instance is registered or removed, the directory tells every watcher of its protocol whose identity passes the permission check of the instance, with `OnInstanceAdded` or `OnInstanceRemoved`. An instance without a permission is told to every watcher, and the `admits` list of an instance is not applied to the events. The events go out from separate tasks, each of which asks the broker when the instance has a permission, so the order of `OnInstanceAdded` and `OnInstanceRemoved` for one instance is not guaranteed. A watcher whose connection closed is dropped at the next event. The same protocol can be watched more than once, and each entry counts and sends its own event.

### Registering instances

`Connect` to `mikros.service.Registrar` starts a server for that connection. Before it reads a request it decides, once, whether the caller is privileged: it holds `system.services.create`, as `Check` says.

| Caller | May register |
|---|---|
| Privileged | Any protocol and instance name that is free, with a permission that the broker knows, or none. |
| An installed app: its app ID does not start with `system.` and it has no portable checksum | Only a protocol whose name starts with `<app ID>.`, and with no permission. When the install service lists the app as a package of the kind `driver`, the instance admits only that app and its owner package. When the install service is not available, or a page of its list fails before the page that holds the app, the list does not hold the app, and the instance admits every app, with no error. A page that fails after it leaves the restriction. |
| Any other process | Nothing: `ACCESS_DENIED`. |

The checks run in this order. The rules of the table come first, so a caller that is not privileged and names a protocol outside its app ID gets `ACCESS_DENIED` whether or not the name is taken. Then `ALREADY_EXISTS` for a protocol that a manifest or the service manager provides, or an instance that exists. Then, when a permission is named, the broker's answer: `INVALID_ARGS` when it does not know the permission, `ACCESS_DENIED` when it cannot be asked or there is no broker. Then `ALREADY_EXISTS` again, because an instance may have been registered while the broker answered. `Unregister` fails with `NOT_FOUND` for an instance that does not exist, and with `ACCESS_DENIED` for one that another pid registered. An accepted registration is told to the watchers, wakes the tasks that wait for the protocol, and starts a task that removes the instance when the provider channel closes.

An instance is removed in three ways: `Unregister` by the process that registered it, which is checked by pid; the close of the provider channel; and the close of any bound connection of the pid that registered it, which removes everything that pid registered. Each removal is told to the watchers. A protocol with no instance left disappears from the table.

### The control endpoint

The service manager serves `mikros.service.ProcessDirectory` on the startup handle with the `USER` id 0, until the process manager closes it.

`Bind(client, directory)` serves `directory` for the identity `client` and replies `OK`; it has no error. The connection is active before the reply. `RootAvailable(usr, etc, drivers, state)` hands the service manager the root file system's `/system`, `/system/config`, `/system/drivers` and the state folder of the service manager, read-only except the last. The first call wakes the root task. A second call fails with `BAD_STATE` and the new handles are closed.

## Implementation

`Dir` is shared by every connection through an `Rc`. Its tables are `RefCell`s: the protocols that manifests provide, the instances by protocol and name, the watchers, the disabled names, the identity of each pid, and the handoff of the root. No borrow is held across a wait for the broker. Each request on a connection runs on its own task, because it may wait for the broker, and `ServiceControl`, `Registrar`, `Control` and `Services` answer the requests of a connection one after the other. The asynchronous server that MIDL generates for each interface reads the next request only while fewer than 64 two-way requests of the connection wait for their reply (see [MIDL and the wire format](../midl/reference.md)); the directory adds no limit of its own.

The supervisor changes provider states through `running`, `stopped`, `idle` and `never`. `add_services` adds the protocols of services that were read later, and leaves a protocol that exists as it was. `withdraw` takes the protocols of a removed package service out of the table, and closes the connections that wait for them.

## Invariants

- The service manager runs on one thread, so a request that reads or changes a table is not interrupted before its next wait, and it looks the state up again after a wait.
- `Register` refuses a protocol that a manifest provides.
- Queued connections leave the queue in the order that they arrived, when the service runs, or are closed when it will not.
- The removal that follows the close of a provider channel removes the instance of its own number only, never a later instance of the same name.
- `Unregister` removes only what the same pid registered.

Deliberately absent: a limit on the connections that wait for a service, a timeout for them, a limit on the instances that are registered, a check of the names of protocols and instances beyond their length, and a snapshot of the existing instances in `Watch`.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A connection waits for ever | The service is `Waiting`, and its start never finishes, or a demand was dropped because a shutdown had begun | The end stays queued and the client's calls on its end wait. | Start or restart the service, or close the end. |
| A connection is closed | The service did not start, was withdrawn, or `never` ran | The queued ends are closed, and the clients see `PEER_CLOSED`. | Start the service with `ServiceControl`. |
| The forward fails | The `Provider` channel of a `Running` service closed before the supervisor saw the end | The reply was `OK`, the end is closed. | Connect again. |
| The broker does not answer | The broker is stopped, or waits for a user | The `Connect` of an `admin` permission waits. A client with 64 requests waiting cannot send more. | None. |
| No broker | It did not start, or its connection broke | Every permission is refused. The protocols without a permission still work. | None. |
| `List` has too many instances | More than 64 pass the check. `Dir::list` has no limit of its own. | The reply does not fit `vector<string<64>, 64>`: the encoder returns `TooLong`, nothing is sent, and the server ignores the error. The client waits for the reply. | None. |
| Too many watches | 256 on one connection | `Watch` returns `NO_RESOURCES`. | Close the connection, which also removes every instance that its pid registered. |
| A protocol has two providers | Two manifests of the boot image, or two services that are added in one later call, provide it | Neither provides it and `Connect` returns `NOT_FOUND`. A line is logged. A service that is added later and provides a protocol that is provided already does not replace the provider. | Correct the manifests. |
| The install service is missing | It is not provided, or a page of its list failed | An installed driver's instance admits every app. | Start the install service and register again. |
| An instance disappears | Its provider closed, or its registering process ended or lost its bound connection | The instance is removed and the watchers are told. | Register it again. |

## Security considerations

- The directory trusts the identity that `Bind` brings. A client cannot choose its identity: the process manager binds the connection that it gives a process, and the client end of the control endpoint is the process manager's. The identity goes to the providers, which decide from it.
- A protocol with no permission is open to every process. A permission and an `admits` list are decided once, at the first lookup of `Connect`, and the routing that follows the broker's answer does not decide them again.
- `List` leaves out instances whose permission fails, but lists instances that do not admit the caller. `Connect` to them fails with `ACCESS_DENIED`.
- A watcher learns of an instance only if it holds the instance's permission, and learns nothing of the instances that existed before. It can watch the protocol of any name that no manifest provides, with no permission check. The `admits` list is not applied: the name of a driver's instance goes to every watcher.
- An unprivileged process registers only protocols under its own app ID, and a system app, which has the prefix `system.`, cannot register without `system.services.create`. A process cannot remove another process's instance.
- The manager's own interfaces are served on the end that the client gave, and a manifest cannot replace them.

## Considerations

**Each request runs on its own task.** A request may wait for the broker, and one slow check must not hold the others of the connection back.

**The routing looks the provider up again after the broker answered.** The provider may have changed while the broker answered, and the connection goes to the one that exists then. The permission and the `admits` list are not decided again.

**A connection does not start a disabled service.** A connection to the idle protocol of a disabled service fails with `NOT_FOUND`. `ServiceControl` and the `after` of another service do start it, as [Service manager](index.md#the-disabled-list) says.

**Instances of a protocol live as long as their provider.** They go when a bound connection of the pid that registered them closes, when it unregisters them, and when their provider channel closes.
