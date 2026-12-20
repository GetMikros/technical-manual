---
title: Settings service values
description: How the settings service layers, resolves, changes and limits the values of keys for an app, including transient values and apps that have no schema.
---

## Overview

The settings service keeps values in layers and answers each `Get` with the first layer that holds a valid value. An app reaches only its own keys, through `mikros.settings.Preferences`. The rules here are those of the `engine` module of the `mikros-prefs` package, which the service links, and of the checks of `mikros-schema`. [Settings service](index.md) describes the service, [Settings service schemas](schemas.md) where the schema of a key comes from, [Settings service watches](watches.md) how a change is told, and the [reference](reference.md) the methods with their errors. An administrator reads and changes the same layers through [the administrator protocol](admin.md).

## Model

### Keys

A full key is an owner, `/` and a path. The owner of the keys that a client sees is its app ID, which the service manager forwarded with the connection. A client names a key by its path alone, and the service puts `app_id/` in front. A path is one to six segments of `a` to `z`, `0` to `9` and `_`, separated by `/`, of at most 64 bytes each and 120 bytes in all, and the full key is at most 256 bytes. A client key that makes a longer full key fails with `INVALID_VALUE`. A client whose app ID is empty or `system.cli`, which many programs share, is refused every method but `Unwatch` with `NOT_ALLOWED`.

### Layers

| Layer | Kept | `source` in a reply | Written by |
|---|---|---|---|
| Transient value | In memory, for a user and a key, held by one connection | `USER` | `Set` with `transient` true |
| User value | The `users` part of the store, by user ID | `USER` | `Set`, and `Admin.Set` for a key of scope user |
| System default | The `defaults` part of the store, for every user | `SYSTEM` | `Admin.SetDefault` |
| System value | The `system` part of the store | `SYSTEM` | `Admin.Set` for a key of scope system |
| Schema default | The schema | `DEFAULT` | Nothing |

A key of scope user resolves in the order transient, user value, system default, schema default. A key of scope system resolves to its system value, else its schema default. A stored value that does not pass the check of its setting, for example after a schema changed its bounds, counts as absent and the lookup goes on. The engine logs `the stored value of KEY is not valid: ignored` once for each user and key. The checks of a value are in [Settings service schemas](schemas.md#value-checks).

### Apps without a schema

When no schema applies to the app and user, the app stores text. `Get` reads the transient or stored text of the key. A value that is not text counts as absent, which is what a schema that was removed with its values kept leaves. `GetAll` lists the stored texts of the user under the app. A transient text is read by `Get` and not listed by `GetAll`. `Set` takes a key of the form above and a text value of at most 1024 bytes, and `Reset` takes a key of that form. There is no `UNKNOWN_KEY` on a write, no scope and no protection. The source is always `USER`.

### Transient values

A transient `Set` holds its values in memory for the connection that made it, for 5 seconds after the call (`HOLD`). A new transient `Set` of a key renews the hold and may move it to another connection. A transient value goes back to the stored layers when its time passes, when its connection closes, or when a durable `Set` or `Reset` of the key runs. Each of these produces a notice if the value the key resolves to changes. Transient values are not written to a generation and are not counted in the limits below. A connection may make 30 transient `Set` calls in any window of one second, counted after the kinds of its values are checked and before its changes are, so a call whose key or value is invalid counts too; a call beyond that fails with `NO_RESOURCES` and is not counted. The expiry is looked at by the maintenance task, at least once a second and at the first time a hold ends ([Settings service](index.md#maintenance)).

### Limits

The limits of the changes in a call, of the keys and bytes of an app and user, of the text of an app without a schema, of the hold and the rate of transient values, and of the entries in a reply are in the [limits table](reference.md#limits-and-constants), with the error beyond each. The bytes of an app and user are the keys and values that start with `app_id/` in the user's stored values: a key counts its length, and a value counts 1 for a bool, 8 for an int or a number, its length for a text, and for a list the sum of its items' lengths each plus 1.

They are counted after the change is applied, and include values that no schema declares any more. An administrator's `Set` checks them for the owner of each key it changes, against the user's values only: the system layer is not counted, but a change to it is checked against the same values of the user, which it does not change, and fails when they are already over the limit.

## Behavior

### A durable change

`Set` with `transient` false, and `Reset`, change the store as one durable step for all their keys or for none.

```mermaid
flowchart TD
    A["Set(changes)"] --> B{"Shared app ID?"}
    B -- "yes" --> E1["NOT_ALLOWED"]
    B -- "no" --> C{"Every change allowed?"}
    C -- "a key is too long, malformed, or a value is not valid" --> E2["INVALID_VALUE"]
    C -- "a key is not declared" --> E3["UNKNOWN_KEY"]
    C -- "a key is owner-backed, of scope system or of protection admin" --> E1
    C -- "yes" --> D["Copy the store, insert the values"]
    D --> F{"Over 1024 keys or 1 MiB?"}
    F -- "yes" --> E4["NO_RESOURCES"]
    F -- "no" --> G["Write a generation"]
    G -- "fails" --> E5["NO_SPACE or UNAVAILABLE, the store is as before"]
    G -- "durable" --> H["Swap the store, drop the transient values of the keys"]
    H --> I["Queue an event for every watcher whose value changed"]
    I --> J["Reply"]
```

The changes are checked in order and the first that fails decides the error. A `Set` writes a generation even when no value changes, and so does one with no changes at all; it sends events only for keys whose value or source is different afterwards. The events are queued before the reply.

`Reset` removes the user's stored value of each key and the transient value, so that the key falls back to the next layer. It checks its keys like `Set`, except for the value. When none of its keys had a stored value it writes nothing, answers `OK`, and still tells the watchers of the transient values it dropped. When a key had one, it writes a generation. A write that fails leaves the stored values as they were, and the transient values of its keys are already dropped, without an event.

A watcher of an app without a schema is told of a key that is gone with the empty text and the source `DEFAULT`.

### A transient change

`Set` with `transient` true checks the kinds of its values, then the rate, then each change like a durable one, then holds the values, and tells the watchers. It never writes. A key of protection admin or scope system is refused with `NOT_ALLOWED`, as for a durable change.

## Invariants

- A call changes the store as a whole or not at all; only `Reset` can drop transient values and fail.
- A client never reads or writes a key whose owner is not its app ID.
- An app cannot write a key that is of scope system, of protection admin, or kept by its owner, and cannot read a key that its owner keeps.
- The values that a connection holds transiently end when its connection ends.

Deliberately absent: a quota of the transient values, a separate limit for system values, and a check of a stored value when it is written by a path other than the engine (it is checked when it is read).

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A write is refused | The generation could not be written | `NO_SPACE` for a full or read-only file system or a quota, otherwise `UNAVAILABLE`. The store and the answers of later reads are as before. | Repeat when the disk allows. |
| A limit is reached | An app and user hold 1024 keys or 1 MiB | `NO_RESOURCES` for each `Set` that adds to it. A `Reset` still works. | `Reset` keys. |
| A stored value is not valid | A schema changed its bounds or options | The key reads as the next layer, with one log line. | Set the key again. |
| Transient calls are too fast | More than 30 in 1 s on a connection | `NO_RESOURCES` until the oldest call leaves the window. | Slow down. |
| A shared app ID connects | `system.cli` or no app ID | Every call but `Unwatch` returns `NOT_ALLOWED`. | Use an app ID. |

## Security considerations

- A key's owner is the app ID that the process manager gave the process and the service manager forwarded. An app cannot name another owner: its path is always put behind its own app ID.
- An app cannot change a key of scope `system` or of protection `admin`: `Set` and `Reset` answer `NOT_ALLOWED`, whatever the value. A key that its owner keeps is neither read nor written by the app through the service.
- A user's values are those of the user of the connection. One user's app never sees or writes the values of another user.
- The limits of keys, bytes, changes, watches and transient calls bound what one app and user can make the service keep or do in a second.
