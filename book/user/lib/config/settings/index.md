---
title: The settings client library
description: The mikros-settings library gives an app its settings with a cache that never waits, listeners, durable and transient changes, a memory backend for tests and a C interface.
---

## Overview

An app reads and changes its settings through `mikros-settings`. The library connects to the settings service on the protocol `mikros.settings.Preferences`, watches the app's own settings, and keeps the values that the service reports in a cache. A read answers from the cache and never waits or fails. A change is sent to the service and takes effect in the cache only when the service reports it. The library also holds typed keys, a memory backend that runs the service's engine in the test process, and the C interface of the package's `sdk` metadata (`settings_client`, header `mikros/settings_client.h`).

The library uses the standard library and the libraries `mikros-prefs` and `mikros-schema`; on Mikros it also uses `mikros-rt` for the connection. Off Mikros the connection does not exist and a C call gives `UNAVAILABLE`. The [settings service](../../../services/settingsvc/index.md) describes what the other end does, its [values](../../../services/settingsvc/values.md) and its [watches](../../../services/settingsvc/watches.md). The C functions, the types and the constants are in the [reference](reference.md). The only package that uses it in the snapshot is a test client, and a C test.

## Model

### The handle

`Settings` is a shared handle: copies share the connection, the cache and the listeners; `WeakSettings` is the weak form. Behind it are the `Core` (the defaults, the cache, the listeners, the link state and the outbox of transient values) under a lock, and a backend, which is the connection on Mikros (`Remote`) or the memory backend. A driver thread of the backend calls the handle when the connection comes up or goes down, when an event arrives, and when a timer is due.

### Defaults

The defaults are the schema of the app's `settings.yaml`, read with `mikros-schema` as a third-party file, with the owner-backed keys removed. The package reads `<root>/apps/<id>/package/settings.yaml`, and any failure to read or parse it gives no schema. With a schema a key must be declared and its value must pass the schema's check; without one every key is text of at most 1024 bytes.

### The cache

The cache holds the last value that the service reported for each key. `value(key)` is the cached value, else the schema's default, else nothing. An event updates the cache: an entry that fails the schema's check, or that is undeclared when there is a schema, is skipped; in an app without a schema, an entry whose source is `Default` removes the value. After a reconnect the initial events replace the cache by telling only the entries that changed, with the origin `Other`.

### Listeners and delivery

`on_change(key, function)` registers a listener for a key and returns a `Subscription` that removes it when dropped. Listeners of a key run in the order they were registered, and the changes of one event in the order of the event. A call runs outside the lock, one at a time in order, on the thread that delivered the event (the connection thread on Mikros). A listener that changes a setting, or that triggers another delivery, is queued behind the call that is running, and a read inside a listener sees the value just reported. The origin that a listener gets is `Initial` for the first values, `SelfMade` for a change made over this connection and `Other` for any other.

### Typed keys

A type that implements `Key` names a key, its value type and the conversions from and to `Value`. `Setting<K>` has `get` (the default when the value is missing or does not convert), `set`, `reset`, `transient` and `on_change`; a listener gets the default for a value that does not convert. `Batch` collects typed sets and sends them as one `Set`.

### The link

The link to the service is tried at once at the start. After a close the next try is 100 ms later; after each failure the wait doubles from 200 ms up to 5 s, and a connection that is up resets it. A refused watch (`NotAllowed`) counts as a failed try, and is the answer of the first connection.

## Behavior

### Reading

`value` takes the lock and answers from the cache; it never connects. `connected` says whether the link is up.

### Changing

| Call | Behavior |
|---|---|
| `set(changes)` | At most 32 changes, else `NoResources`; each key must be declared and its value valid. With no connection the reply is `Unavailable`. Otherwise it drops the held transient values of those keys and sends one `Set`. The cache changes only with the service's event. Returns a `Reply`. |
| `reset(keys)` | At most 32 keys, declared when there is a schema; one `Reset`. |
| `transient(changes)` | Needs a connection (`Unavailable` without), then the checks of `set`, then holds the values and wakes the sender. It returns at once. The cache is not changed by it; the service's event is. |

A `Reply` is a future and a blocking wait with a timeout; a timeout gives `Unavailable` whether or not the change was applied, and a reply whose sender is dropped is `Unavailable`.

### Transient values

A transient value is held for the service for a short time, and the library keeps it alive: the outbox holds each key's latest value and sends at most 32 keys in one `Set` with the flag `transient`, one `Set` for each 34 ms, the new ones first and then the held ones whose 3 seconds have passed. A durable change or a reset of a key drops its held value. When the service answers `NoResources` or the connection is down, the values are queued again; any other error drops the key. After a reconnect all held values are sent again.

### The connection on Mikros

One thread named `settings`, with a stack of 256 KiB and an executor, serves each app ID in a process: a map of weak handles gives the same handle to a second opener. The thread finds the service through the process's directory, calls `Preferences.Watch` with an empty prefix, and reads the events (`OnChanged`). `Set` and `Reset` run in tasks of their own, so that events keep being read. The library never calls `Get`, `GetAll` or `GetSchema`: the values come from the watch's first events.

`open` waits at most 5 seconds for the first answer. `NotAllowed` is returned; any other failure is taken as success and the link keeps trying. Wire values map as follows: an error that the library does not know is `Unavailable`, an origin other than `Initial` and `Self` is `Other`, a source other than `System` and `User` is `Default`, and an `Unknown` value in an entry drops the entry.

### The memory backend

`Memory::new(app_id, yaml)` reads the schema and registers it with the engine of `mikros-prefs` for every user, and `handle()` makes a connection with its own cache and listeners, watching everything. The user is always 1. A change by a handle is `SelfMade` for it and `Other` for the others. `stored(key)` shows what is stored, and `advance(to)` moves a simulated clock, which sends the held transient values and expires them. Transient changes are limited to 30 in a second for each handle. A failed registration gives an empty list of problems.

## Invariants

- A read never waits for the service and never fails.
- The cache changes only with an event of the service, never with a call of the app.
- The calls of listeners are one at a time and in order.
- A transient value is dropped when a durable change of its key is sent.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| No connection | The service is not reachable, or the app has no permission | `set`, `reset` and `transient` give `Unavailable`; reads give the last values | The link tries again with its waits |
| The service refuses the watch | The app may not use the service | `open` returns `NotAllowed`; the C functions fail | None |
| A change is invalid | More than 32 changes, an undeclared key, or a value that fails the schema | `NoResources`, `UnknownKey` or `InvalidValue`, with nothing sent | Correct the call |
| A reply times out | The service does not answer in time | `Unavailable`, though the change may have been applied | Read the value again |
| A listener panics | The listener's code | The delivery of that handle stops: later events queue and do not run, and on Mikros the connection thread ends | Do not panic in a listener |

## Security considerations

The library has the permissions of its app. The service decides what the app may read and change; the library's checks only save a round trip. A schema that the app ships is read as a third-party schema: it cannot declare system scope or admin protection.
