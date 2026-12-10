---
title: Settings service
description: The settings service keeps the preferences of apps and the system settings as generations on disk, serves them with watches, takes schemas from packages and answers administrators. Model and failures.
---

## Overview

The settings service, `settingsvc`, keeps the values that apps and the system settings hold, in layers, in the state folder `/system/state/settingsvc`, and serves them. It serves `mikros.settings.Preferences` to every app, `mikros.settings.Registry` to the install service and the accounts service only, and `mikros.settings.Admin` to holders of `system.settings.manage`. It takes the schemas that declare the settings from the system image, from the registry and from the base copies of system apps, builds the catalog of them for the Settings app, and tells watchers of changes.

It depends on the [service manager](../../servicemgr/index.md), which starts it and forwards each connection with the identity of the client, on the [permission broker](../permbroker/index.md), which it asks before it applies a protected change, and on the [log service](../logsvc/index.md). The [install service](../pkgsvc/index.md) registers the schemas of packages. [Generations](generations.md) describes the files, [values](values.md) the layers and limits, [schemas](schemas.md) the schema files and the registry, [the catalog](catalog.md) its build and version, [watches](watches.md) the events, [the administrator protocol](admin.md) the changes that ask the broker, and the [reference](reference.md) the methods of `Preferences` and `Registry` with the types, limits and log lines.

## Model

### What it owns

| State | Where | Page |
|---|---|---|
| The values of the layers: the defaults, the system values and the values of each user | The store in memory, and a generation of it on disk | [Values](values.md), [Generations](generations.md) |
| The schemas, their translations, and the root pages | The engine's table of owners, from files and from the store | [Schemas](schemas.md) |
| The catalog, its version and its message | The engine and `State`, with the file `catalog.version` | [Catalog](catalog.md) |
| Transient values | The engine, until they expire | [Values](values.md#transient-values) |
| Connections, watches, lost events, the versions told to administrators | `State` | [Watches](watches.md) |

### Who connects

| Protocol | Who may connect | Identity |
|---|---|---|
| `mikros.settings.Preferences` | Every process. | The app ID names the keys that the client sees, and the user the values. An app ID that is empty or `system.cli` is refused. |
| `mikros.settings.Registry` | Any process may connect, and the service closes the connection of every caller but the install service and the accounts service. | The app ID `system.pkgsvc` or `system.accountsvc`. |
| `mikros.settings.Admin` | A process that holds `system.settings.manage`, which the service manager checks with `Check` when it makes the connection. | The user whose values the connection reads and changes. |

A client finds the service through the directory by the name of the protocol. The service answers a connection to one of the three names and drops the end of any other protocol and of any named instance, which closes it. The client library of an app connects to `mikros.settings.Preferences` and opens a watch of the empty prefix.

### The manifest

The manifest `settingsvc.yaml` is installed in the system image as `system/services/system.settingsvc/service.yaml`, so the service manager reads it from the root file system, once `RootAvailable` arrived, with the other services that are not in the boot image ([Service manager](../../servicemgr/index.md#root-manifests)). The keys are [those of every service manifest](../../manifests/index.md).

| Key | Value | Effect |
|---|---|---|
| `start` | `boot` | Started with the services of the root file system, in the order that `order` gives. |
| `after` | `permbroker`, `logsvc` | Both are started before it, when they are not running. |
| `restart` | `always` | Started again each time its process ends, with no delay. When it ends with five restarts in the last 60 seconds already, the state is `FAILED` ([Running and restarting services](../../servicemgr/supervisor.md#watching-and-the-restart-policy)). |
| `permissions` | `system.permissions.request` | Registered with the broker for the app ID `system.settingsvc`. The service needs it for `Broker.Request`. |
| `namespace` | `/system/state/settingsvc` with `rw`, `/system/share/settings` and `/system/apps` with `r` | Its folder of generations, the schemas of the system image, and the base copies of the system apps. The process manager makes the state folder when it is missing ([Namespaces of a process](../../processmgr/namespaces.md)). On a live system `/system/state` is a view of the union service whose writable part is in tmpfs, so the generations are written there. Without the live views the folder is in the `state` folder of the root file system. |
| `provides` | `Preferences` and `Registry`, with no permission, and `Admin` with `system.settings.manage` | Connections to `Admin` fail for a client without the permission, and every connection waits in the directory while the service starts. |

There is no `boot_handles`, `priority` or `stop_timeout`, so the service gets no boot handle and a stop gives it 10 seconds after `TERM`.

## Behavior

### Start-up

```mermaid
flowchart TD
    A["The service manager starts the process"] --> B["Keep TERM pending"]
    B --> C{"Provider handle, directory handle, executor?"}
    C -- "one is missing" --> X1["Exit with failure, no log line"]
    C -- "all there" --> D["Connect to the log service, set the panic hook"]
    D --> E["Open the state folder"]
    E -- "cannot be opened" --> F["Log an error: empty store that cannot be written, a random version, no schema, no pages and no translation loaded"]
    E -- "opened" --> G["Log the recovery lines, take the store"]
    G --> H["Load pages, translations, share schemas, registered schemas and base copies"]
    H --> I["Choose the version of the catalog; write the version file and a generation"]
    I -- "a write fails" --> I1["Log a warning; the version is random when the file failed"]
    I --> J["Start the maintenance and stop tasks; serve Provider.Connect"]
    I1 --> J
    F --> J
    J -- "the Provider channel closes" --> K["Exit with success"]
```

The service holds `TERM` as its first act, so the signal stays pending for the stop task and does not end the process wherever it is. The file loads are in [Settings service schemas](schemas.md#loading-at-start), the choice of the version in [Settings service catalog](catalog.md#the-version) and the recovery in [Settings service generations](generations.md#opening-the-folder). The start reads no clock, waits for no other service, and connects to the broker only for the first protected change. It serves requests only after the whole start has finished, because one thread does both.

For each `Provider.Connect` the service starts one task that serves the connection until it closes. A `Registry` task ends at once for a caller that is not allowed, which drops the connection.

### Maintenance

A task sleeps until the first transient value expires, at most one second and at least 50 milliseconds, and then does four things in order: it gives back the transient values that nobody renewed and tells the watchers, with the origin `OTHER`; it sends the lost events again; it tells administrators that the version of the catalog changed; and it writes the log lines that the engine kept.

### Stop

The stop task looks every 100 milliseconds for a pending `TERM`. When it finds one it logs `settingsvc: stopping` and ends the process with status 0. The executor has one thread and a change is built and written without waiting, so the task runs only between two changes: a change that is being written is finished, and a request that was not started is not applied. A change that waits for the broker is not yet being written, and ends with its connection. Ending the process closes every connection. The service manager then starts it again, because the manifest says `restart: always`, unless it was stopped on purpose or the system is shutting down ([Running and restarting services](../../servicemgr/supervisor.md#stopping-a-service)).

After a restart, the clients of the old process see `PEER_CLOSED`. The client library connects again. Watches, transient values and lost marks are gone, and the version of the catalog is one greater.

## Implementation

The package `settingsvc` is one program for Mikros. It uses the Rust standard library and `mikros-rt` for the interfaces, the executor, the log and the memory objects. It links `mikros-prefs`, which holds the engine, the store, the watches and the rate limit, `mikros-schema`, which holds the checks of schema files, and `mikros-mika`, which reads `manifest.yaml`. The code that needs Mikros is the module `service`.

| Module | Holds |
|---|---|
| `service` | The start, the loading of schemas, the maintenance task, and the loop that takes connections. |
| `service::preferences`, `registry`, `admin` | The servers of the three protocols. |
| `service::state` | `State`: the connections, the watches, the lost events, the cached catalog message and the versions told to administrators, and the delivery of events. |
| `service::broker` | `Asker`: the connection to the broker, made when needed and again after it failed. |
| `service::convert`, `catalog`, `memory` | The conversion between the wire types and the engine's, the catalog message, and the memory objects of files. |
| `service::stop` | The held `TERM` and the stop task. |
| `disk`, `codec`, `crc` | The state folder, the format of a generation, and the checksum. |
| `start`, `announce`, `reason`, `manifest`, `translations` | The version of a start, which administrators were told of which version, the text of a question, the name and icon of a manifest, and the translation files of a folder. |

The service runs on one executor and one thread. `State` is behind an `Rc` and a `RefCell` that no task holds across a wait, so a request reads and changes the store without another request in between. A request that waits for the broker holds no borrow. Each connection has one task that serves its requests one after another. The writes of files are synchronous, so the service answers nothing else while a generation is written.

## Invariants

- A durable change is answered only after its generation is durable, and the store in memory is replaced only after that.
- A client of `Preferences` reads and writes only the keys of its own app ID.
- A caller of `Registry` is the install service or the accounts service, or its connection is closed.
- A change is applied after its checks and, for a protected one, after the broker's answer, and the checks are made again at the point of applying.
- The service never logs a value.

Deliberately absent: a time limit on the broker's answer, a limit on the number of connections, a cache of resolved values, a per-call check of `system.settings.manage`, and a check that a caller of `UserRemoved` names a user that existed.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The state folder cannot be opened | It cannot be made, or listing it fails | The service logs an error and runs with an empty store that cannot be written. Every durable change fails with `UNAVAILABLE`. No schema, page or translation is loaded, so no app has a declared key and each holds text only, as an app without a schema does. A random version is used. | Restart the service. |
| No generation verifies | Damaged files, or none | The store is empty, and the registered schemas are gone ([Generations](generations.md#failure-modes)). | Install the packages again. |
| A write fails | Disk full, read-only, or an I/O error | The change returns `NO_SPACE` or `UNAVAILABLE`. | Repeat later. |
| The broker cannot be reached | It is not running, or its channel failed | A protected change returns `UNAVAILABLE`, and the next call tries to connect again. | Start the broker. |
| The broker does not allow | The administrator or the session manager refused | The change returns `DENIED`. | Ask again. |
| The broker does not answer | A question stays open | The `Admin` connection that asked serves nothing else. Other connections work. | Close the connection. |
| The process ends | A panic, `TERM`, or a crash | Every connection closes, and the manager starts it again, up to five times in 60 seconds. After that the state is `FAILED`, and `ServiceControl.Start` starts it. | The client library connects again. |
| An event is not queued | A client's channel refuses it | The watch is marked lost and resent at the next tick ([Watches](watches.md#lost-events)). | Automatic. |
| A schema file is not valid | A package or the image has an error in it | The file is ignored and logged, at start, and refused at registration ([Schemas](schemas.md#what-is-checked)). | Correct it. |
| A memory object cannot be made | The kernel has no memory for the reply | `GetSchema`, `GetL10n` and `GetCatalog` return `NO_RESOURCES`. | Repeat. |

## Performance

- A read, `Get` or `GetAll`, runs in memory on one message and one reply. It copies the app's declared settings for the call, which grows with the size of its schema.
- A durable change writes the whole store to a file, syncs the file, renames it, and syncs the folder, whatever the size of the change. With a large store, a registration with its files, or many users, each change costs the size of the store, and the service is blocked meanwhile. Transient values cost no write.
- Each start writes one generation and the version file.
- The message of the catalog is built once for each version and copied into a new memory object for each `GetCatalog` that sends it. `GetSchema` and `GetL10n` make a memory object for each call.
- The maintenance task wakes at least once a second.
- Every limit and its value is in the [limits table](reference.md#limits-and-constants).

## Security considerations

- The service trusts the identity that the service manager forwards with a connection. A client cannot name its own app ID or user, and a client of `Preferences` cannot name another owner than its own.
- `Preferences` refuses the app IDs that many programs share, and refuses every change of a key that is of scope `system`, of protection `admin` or kept by its owner. It never gives the value of a key that its owner keeps.
- `Registry` takes its calls from two app IDs and drops the connections of all others. The service does not check that the owner a caller names is its own.
- `Admin` is open to a client that holds `system.settings.manage` when it connects. A change that only an administrator should make asks the broker with `Request` and never `Check`, so that an administrator is asked each time and the answer is for that one call. The client is told only `DENIED` or `UNAVAILABLE` of the broker's state. [The administrator page](admin.md) has the rules.
- The values of keys are never in a log line, and are left out of the reason of a question when a permission protects reading the key.
- Every list and file that a client or a package gives is bounded before it is kept: files, translations, schemas, keys, watches and calls, as the [limits table](reference.md#limits-and-constants) lists.

## Considerations

**`TERM` is held pending and taken by a task.** A `TERM` that ended the process wherever it ran could end it in the middle of a change. The task takes it only between changes.

**A protected change asks with `Request`, once for each call, before anything is written.** The broker asks an administrator each time and the answer is for this call only, so that no earlier answer authorizes a later change.
