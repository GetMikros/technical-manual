---
title: Settings service administrator protocol
description: The administrator protocol of the settings service, mikros.settings.Admin, with its access rule, the changes that ask the permission broker, and a card for each of its methods and events.
---

## Overview

`mikros.settings.Admin` lets a holder of `system.settings.manage` read the keys of every owner, change the values of the system layers, change the system defaults, read schemas and translations, and get the catalog. The service manager checks the permission once, when it connects a client, and the service does not check it again. A change of a protected key or of the defaults also asks the permission broker for `admin.settings.write`, once for each call and before anything is written. The service is [Settings service](index.md), the errors are the `SettingsError` values that [its reference](reference.md#errors) lists, and the other pages say how [values](values.md), [schemas](schemas.md), [the catalog](catalog.md) and [watches](watches.md) work.

## Model

### The connection

The service serves an `Admin` connection for any client that the service manager connects, and takes the user and the app ID from the identity it forwards. Every call works on the values of that user: a key of scope user is read and changed in the user's layer, a key of scope system in the system layer, and no call reaches another user. The keys are full keys, with their owner. The ordinal of a method is the number after `@` in its MIDL definition. Its policy file gives `permission:system.settings.manage` for every method, and the manifest of the service gives the same permission to the protocol, which is the check that runs: the service manager asks the broker with `Check` when it connects a client, and only the decision `ALLOWED` lets the connection through ([the service directory](../../servicemgr/directory.md#the-permission-check)). The `Admin` connection has no rate limit and no refusal of shared app IDs.

A connection serves one request at a time, in the order they arrive. While a request waits for the broker, the later requests of that connection wait too, `Get` included. Other connections are served meanwhile.

### Protected changes

A key is protected when its protection is `admin` or its scope is `system`. `Set` and `Reset` of a call that names a protected key ask the broker; a call of unprotected keys does not. `SetDefault` and `ResetDefault` ask in every call that names a key, because a default is for every user.

| Step | What happens |
|---|---|
| 1 | The service checks the call as the change would be applied: the keys are declared, none is kept by its owner, each value is valid, and for the defaults no key is of scope system. The first failure is returned, and nobody is asked. |
| 2 | When a key is protected, the service calls `Broker.Request` for the identity of the client, with `admin.settings.write` and a reason. The reason is `Set KEY = VALUE`, `Reset KEY`, `Set the default of KEY = VALUE` or `Reset the default of KEY`, with the first key that needs it and its new value. A reason of more than 256 bytes is cut to 256 at a character boundary and ends with `...`. The value is left out when reading the key is protected by a permission. |
| 3 | The service logs, at Info, `settingsvc: APP of user USER: VERB KEYS: allowed`, `denied` or `not asked: the broker cannot be reached`, with every key of the call, joined by commas, and no value. |
| 4 | When the answer is `ALLOWED` the service checks the call again and applies it as one durable change, and tells the watchers. |

The broker allows `admin.settings.write` for one request only: it asks the session manager each time, and an answer is not held ([Permission broker reference](../permbroker/reference.md)). The call waits for the answer with no time limit. The decisions `DENIED` and `UNDETERMINED`, and an error from the broker, are `DENIED`. A broker that cannot be connected, or a channel that fails, is `UNAVAILABLE`, and the next call connects again.

```mermaid
flowchart TD
    A["Set, Reset, SetDefault or ResetDefault"] --> B{"Value of an unknown kind?"}
    B -- "yes" --> X1["INVALID_VALUE"]
    B -- "no" --> C{"Keys declared, not kept by their owner, values valid?"}
    C -- "no" --> X2["UNKNOWN_KEY, NOT_ALLOWED or INVALID_VALUE"]
    C -- "yes" --> D{"A protected key, or a default?"}
    D -- "no" --> G["Apply"]
    D -- "yes" --> E["Request admin.settings.write"]
    E -- "denied" --> X3["DENIED"]
    E -- "no broker" --> X4["UNAVAILABLE"]
    E -- "allowed" --> G
    G --> H{"Over the limits, or the write fails?"}
    H -- "yes" --> X5["NO_RESOURCES, NO_SPACE or UNAVAILABLE"]
    H -- "no" --> I["Events, then the reply"]
```

## Operations

An error of the reference's list that a method can also return is `INVALID_VALUE` for a `Value` of a member that this version does not know. The errors of a write are `NO_SPACE` and `UNAVAILABLE` as [the reference](reference.md#errors) says. Only the four methods that change values wait, and only for the broker.

### `Admin.Get`

```text
Get(key: string<256>) -> (info: KeyInfo) error SettingsError
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `key`, a full key. The reply has `scope`, `protection`, `hidden`, `owner_backed`, `type`, and `value` and `source`. The value is absent, with the source `DEFAULT`, when the owner keeps the key or reading it needs a permission. |
| Access | `system.settings.manage`, at connect. |
| Effects | None. A stored value that is not valid logs one line, as for a client. |

| Error | Returned when | State after |
|---|---|---|
| `UNKNOWN_KEY` | No schema of the owner (the part before the first `/`) applies to the user, or it does not declare the key. | Unchanged. |

### `Admin.GetMany`

```text
GetMany(keys: vector<string<256>, 32>) -> (keys: vector<KeyInfo, 32>) error SettingsError
```

Ordinal 13.

| Field | Value |
|---|---|
| Parameters | `keys`, at most 32. The reply has one `KeyInfo` for each, in the order asked. |
| Access | As `Get`. |
| Effects | None. |

| Error | Returned when | State after |
|---|---|---|
| `UNKNOWN_KEY` | Any key is unknown, as for `Get`. No entry is returned. | Unchanged. |
| `NO_RESOURCES` | More than 32 keys, which the vector bound makes unreachable. | Unchanged. |

### `Admin.List`

```text
List(owner: string<128>, after: string<256>) -> (keys: vector<KeyInfo, 32>, last: bool) error SettingsError
```

Ordinal 2.

| Field | Value |
|---|---|
| Parameters | `owner`, whose schema that applies to the user is listed. `after`, a full key, or empty: only keys that sort after it. The reply has at most 32 keys in the order of the keys, hidden ones included, and `last` is true when no key follows. |
| Access | As `Get`. |
| Effects | None. |

| Error | Returned when | State after |
|---|---|---|
| `UNKNOWN_KEY` | No schema of `owner` applies to the user. | Unchanged. |

### `Admin.Owners`

```text
Owners(after: string<128>) -> (owners: vector<string<128>, 32>, last: bool)
```

Ordinal 7.

| Field | Value |
|---|---|
| Parameters | `after`, an owner or empty. The reply has the owners, in byte order after `after`, that have a schema registered for the user or for every user, at most 32, and `last`. |
| Access | As `Get`. |
| Effects | None. |

The method has no error clause and no error.

### `Admin.Set`

```text
Set(changes: vector<Change, 32>) -> () error SettingsError
```

Ordinal 3.

| Field | Value |
|---|---|
| Parameters | `changes`, at most 32 pairs of a full key and a value. |
| Access | As `Get`, and `admin.settings.write` by `Request` when a key is of protection `admin` or scope `system`. |
| Blocks | While the broker is asked, with no time limit. |
| Effects | A key of scope user is stored in the user's layer, a key of scope system in the system layer, all in one generation. The transient values of the user for the keys are dropped. Watchers are told, and a system key goes to the watchers of every user. The generation is written even when nothing changes. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_VALUE` | A value is of an unknown kind, or invalid for its key. | Unchanged. |
| `UNKNOWN_KEY` | A key is not declared for the user. | Unchanged. |
| `NOT_ALLOWED` | A key is kept by its owner. | Unchanged. |
| `DENIED` | The broker's answer is not `ALLOWED`. | Unchanged. |
| `UNAVAILABLE` | The broker cannot be reached, or the generation cannot be written. | Unchanged. |
| `NO_RESOURCES` | The user's keys of an owner of the call pass 1024 or 1 MiB of key and value bytes, in the user's layer; a change of a key of the system layer is checked against the same user values. | Unchanged. |
| `NO_SPACE` | The file system is full, read-only or over a quota. | Unchanged. |

### `Admin.Reset`

```text
Reset(keys: vector<string<256>, 32>) -> () error SettingsError
```

Ordinal 4.

| Field | Value |
|---|---|
| Parameters | `keys`, at most 32 full keys. |
| Access | As `Set`. |
| Blocks | As `Set`. |
| Effects | The stored value of each key is removed from the user's layer or the system layer, so that the key falls back to the next layer, and the transient values of the user are dropped. One generation is written, even when no key had a value. |

| Error | Returned when | State after |
|---|---|---|
| `UNKNOWN_KEY`, `NOT_ALLOWED`, `DENIED`, `UNAVAILABLE`, `NO_SPACE` | As `Set`. `INVALID_VALUE` and `NO_RESOURCES` cannot occur. | Unchanged. |

### `Admin.SetDefault`

```text
SetDefault(changes: vector<Change, 32>) -> () error SettingsError
```

Ordinal 11.

| Field | Value |
|---|---|
| Parameters | `changes`, at most 32 keys of scope user and their values. The keys are checked against the schema for every user. |
| Access | As `Get`, and `Request` of `admin.settings.write` for every call that names a key. |
| Blocks | As `Set`. |
| Effects | The values are stored as the system defaults, which every user without a value of its own sees with the source `SYSTEM`. Every watcher of a key is sent that key with its own user's value, whether or not it changed. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_VALUE` | A value is of an unknown kind or invalid, or a key is of scope system. | Unchanged. |
| `UNKNOWN_KEY`, `NOT_ALLOWED`, `DENIED`, `UNAVAILABLE`, `NO_SPACE` | As `Set`. | Unchanged. |

### `Admin.ResetDefault`

```text
ResetDefault(keys: vector<string<256>, 32>) -> () error SettingsError
```

Ordinal 12.

| Field | Value |
|---|---|
| Parameters | `keys`, at most 32 keys of scope user. |
| Access | As `SetDefault`. |
| Blocks | As `Set`. |
| Effects | The system default of each key is removed, and one generation is written. Watchers are sent the keys as for `SetDefault`. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_VALUE` | A key is of scope system. | Unchanged. |
| `UNKNOWN_KEY`, `NOT_ALLOWED`, `DENIED`, `UNAVAILABLE`, `NO_SPACE` | As `Set`. | Unchanged. |

### `Admin.Watch`

```text
Watch(prefix: string<256>) -> (watch: u64) error SettingsError
```

Ordinal 5.

| Field | Value |
|---|---|
| Parameters | `prefix`, the start of the full keys to watch, which may be empty. |
| Access | As `Get`. |
| Effects | The reply comes first. Then every key under the prefix that the user's schemas declare is sent in `OnChanged` events with the origin `INITIAL`, as [Settings service watches](watches.md#opening-a-watch) says. |

| Error | Returned when | State after |
|---|---|---|
| `NO_RESOURCES` | The connection has 64 watches open. | Unchanged. |
| `INVALID_VALUE` | The prefix is over 256 bytes, which the string bound makes unreachable. | Unchanged. |

### `Admin.Unwatch`

```text
Unwatch(watch: u64) -> ()
```

Ordinal 6.

| Field | Value |
|---|---|
| Parameters | `watch`, a number that `Watch` returned. |
| Access | As `Get`. |
| Effects | The watch is closed when it belongs to this connection. Another number does nothing. |

The method has no error clause and no error.

### `Admin.GetSchema`

```text
GetSchema(owner: string<128>) -> (schema: handle<MemoryObject, READ | MAP>, size: u64) error SettingsError
```

Ordinal 8.

| Field | Value |
|---|---|
| Parameters | `owner`. The reply is a new memory object that holds the schema file as it was taken, `size` bytes of it, with the rights transfer, read, map and inspect. |
| Access | As `Get`. |
| Effects | A memory object, rounded up to a page of 4096 bytes, is made for each call. |

| Error | Returned when | State after |
|---|---|---|
| `UNKNOWN_KEY` | No schema of `owner` applies to the user. | Unchanged. |
| `NO_RESOURCES` | The memory object cannot be made. | Unchanged. |

### `Admin.GetL10n`

```text
GetL10n(owner: string<128>, tag: string<16>) -> (text: handle<MemoryObject, READ | MAP>, size: u64) error SettingsError
```

Ordinal 9.

| Field | Value |
|---|---|
| Parameters | `owner` and a language `tag`. The reply is a memory object with the translation of that language for the ids of the owner, as [Settings service schemas](schemas.md#translations-and-getl10n) says. |
| Access | As `Get`. |
| Effects | A memory object for each call. |

| Error | Returned when | State after |
|---|---|---|
| `UNKNOWN_KEY` | The owner has no schema for the user and is not `system.mikros.settings`, or there is no file for the tag, or the file is not a translation file. | Unchanged. |
| `NO_RESOURCES` | The memory object cannot be made. | Unchanged. |

### `Admin.GetCatalog`

```text
GetCatalog(version: u64) -> (version: u64, catalog: handle<MemoryObject, READ | MAP>?, size: u64) error SettingsError
```

Ordinal 14.

| Field | Value |
|---|---|
| Parameters | `version`, the version the caller holds. The reply has the version in use. `catalog` is absent and `size` is 0 when the caller's version is the one in use and the version file holds it, as [Settings service catalog](catalog.md#serving-the-catalog) says. |
| Access | As `Get`. |
| Effects | A memory object of the encoded catalog for each call that sends one. |

| Error | Returned when | State after |
|---|---|---|
| `UNAVAILABLE` | The catalog does not fit its message. | Unchanged. |
| `NO_RESOURCES` | The memory object cannot be made. | Unchanged. |

### `Admin.OnChanged`

```text
OnChanged(watch: u64, entries: vector<AdminEntry, 32>, origin: Origin)
```

Ordinal 10, an event.

| Field | Value |
|---|---|
| Parameters | `watch`, the number of the watch. Each entry has the full `key`, a `value` that is absent for a key whose reading is protected, and the `source`. `origin` is `INITIAL`, `SELF` or `OTHER`. |
| Effects | Sent on the connection that opened the watch, as [Settings service watches](watches.md#a-change) says. |

### `Admin.OnCatalogChanged`

```text
OnCatalogChanged(version: u64)
```

Ordinal 15, an event.

| Field | Value |
|---|---|
| Parameters | `version`, the version in use. |
| Effects | Sent to each connection that was not told of it, as [Settings service catalog](catalog.md#telling-administrators) says. |

## Security considerations

- The permission is checked once, when the connection is made. A connection that exists when the permission is revoked keeps its access, which the service manager does not close.
- An administrator reads every owner's keys and schemas, and the values of its own user for keys that no permission protects. It reads no value of a key that an owner keeps or that a permission protects, in a reply or in an event, and the service never logs a value or puts it into the reason of a key whose reading is protected.
- A change of a protected key or of a default is asked of the broker for the identity of the client, once for each call, and the client is told `DENIED` when the broker does not allow it. A call of unprotected keys is applied with no question.
- The service logs who asked and what the answer was, without values.
