---
title: Settings service reference
description: Every method and event of mikros.settings.Preferences and Registry with its access rule and errors, the SettingsError values, the types, limits, files and log lines of the settings service.
---

## Overview

The settings service serves `mikros.settings.Preferences` (7 methods and 1 event) and `mikros.settings.Registry` (3 methods) on the connections that the service manager forwards, and `mikros.settings.Admin` (13 methods and 2 events), whose cards are on [the administrator page](admin.md). [Settings service](index.md) describes the service. The pages on [values](values.md), [schemas](schemas.md), [the catalog](catalog.md), [watches](watches.md) and [generations](generations.md) describe how it works. The ordinal of a method is the number after `@` in its MIDL file.

The methods return the value of `SettingsError` that this page lists under Errors, not a `mikros.base.Status`. A connection that the service manager cannot make fails before the service sees it, as [the service directory](../../servicemgr/directory.md) says. In the rows `Access`, `public` is the policy of the method: any process that connects may call it, and the service looks at the app ID and the user of the identity that the service manager forwarded with the connection. A `Value` that holds a member that this version does not know is refused with `INVALID_VALUE` wherever a request carries one. A write that fails returns `NO_SPACE` or `UNAVAILABLE`, and the stored values are then as before.

## Operations

### `Preferences.Get`

```text
Get(key: string<256>) -> (entry: Entry) error SettingsError
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `key`, the path of a key of the caller's app. The full key is `app_id/key`. The reply has the key as asked, its value and the layer it came from. |
| Access | `public`. An app ID that is empty or `system.cli` is refused. |
| Effects | None. A stored value that is not valid is ignored, with one log line for each user and key. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_ALLOWED` | The app ID is shared, or the key is kept by its owner. | Unchanged. |
| `INVALID_VALUE` | The full key is over 256 bytes. | Unchanged. |
| `UNKNOWN_KEY` | The app has a schema for the user and does not declare the key, or has none and holds no text for the key. | Unchanged. |

### `Preferences.GetAll`

```text
GetAll(prefix: string<256>, after: string<256>) -> (entries: vector<Entry, 32>, last: bool) error SettingsError
```

Ordinal 2.

| Field | Value |
|---|---|
| Parameters | `prefix`, the start of the keys, which may be empty. `after`, a key of the app, or empty: only keys that sort after it. The reply has at most 32 entries in the order of the keys, without the keys that their owner keeps, and `last` is true when no entry follows. An app without a schema lists its stored texts. |
| Access | `public`, as `Get`. |
| Effects | None. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_ALLOWED` | The app ID is shared. | Unchanged. |
| `INVALID_VALUE` | `app_id/prefix` or `app_id/after` is over 256 bytes. | Unchanged. |

A client reads all of its keys by calling again with the last key of the reply as `after` until `last` is true.

### `Preferences.Set`

```text
Set(changes: vector<Change, 32>, transient: bool) -> () error SettingsError
```

Ordinal 3.

| Field | Value |
|---|---|
| Parameters | `changes`, at most 32 pairs of a key and a value, which are made together or not at all. `transient`, to hold the values for 5 seconds without writing them, [as the values page says](values.md#transient-values). |
| Access | `public`, as `Get`. A key of scope `system` or protection `admin` is refused to every client. |
| Effects | A durable call writes one generation and replaces the stored values and drops the transient ones of the keys. A transient call holds them for the connection. Watchers are told of each key whose value or source differs afterwards, the origin `SELF` for the caller's own watches, and the events are queued before the reply. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_ALLOWED` | The app ID is shared, or a key is kept by its owner, of scope `system` or of protection `admin`. | Unchanged. |
| `INVALID_VALUE` | A value has an unknown member or fails the check of its key. The full key is over 256 bytes. For an app without a schema, a key is malformed or a value is not a text of at most 1024 bytes. | Unchanged. |
| `UNKNOWN_KEY` | The app has a schema and a key is not declared. | Unchanged. |
| `NO_RESOURCES` | `transient` is true and the connection has made 30 transient calls in the last second; a refused call is not counted. Or the change would leave the app and user over 1024 keys or 1 MiB. | Unchanged. |
| `NO_SPACE`, `UNAVAILABLE` | The generation cannot be written. | Unchanged. |

The order of the checks is: the app ID, the kinds of the values, the rate of a transient call, and then each change in order, where a key is checked for its length, then that it is declared, then that it may be changed, then its value.

### `Preferences.Reset`

```text
Reset(keys: vector<string<256>, 32>) -> () error SettingsError
```

Ordinal 4.

| Field | Value |
|---|---|
| Parameters | `keys`, at most 32 paths. |
| Access | `public`, as `Set`. |
| Effects | The user's stored value of each key and its transient value are removed, so that the key falls back to the next layer. A generation is written only when a stored value was removed. Watchers are told as for `Set`. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_ALLOWED`, `INVALID_VALUE`, `UNKNOWN_KEY` | As `Set` for the key. | Unchanged. |
| `NO_SPACE`, `UNAVAILABLE` | The generation cannot be written. | The stored values are unchanged. The transient values of the keys are gone and no event was sent. |

### `Preferences.Watch`

```text
Watch(prefix: string<256>) -> (watch: u64) error SettingsError
```

Ordinal 5.

| Field | Value |
|---|---|
| Parameters | `prefix`, the start of the keys to watch, which may be empty. The reply is the number of the watch, which is unique in the service. |
| Access | `public`, as `Get`. |
| Effects | The reply comes first. Then every entry under the prefix is sent in `OnChanged` events of at most 32 with the origin `INITIAL`, and none when there is none. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_ALLOWED` | The app ID is shared. | Unchanged. |
| `INVALID_VALUE` | `app_id/prefix` is over 256 bytes. | Unchanged. |
| `NO_RESOURCES` | The connection has 64 watches open. | Unchanged. |

### `Preferences.Unwatch`

```text
Unwatch(watch: u64) -> ()
```

Ordinal 6.

| Field | Value |
|---|---|
| Parameters | `watch`, a number that `Watch` returned. |
| Access | `public`. The call is answered for a shared app ID too. |
| Effects | The watch is closed when it was opened on this connection. Any other number does nothing. |

The method has no error clause and no error.

### `Preferences.GetSchema`

```text
GetSchema() -> (schema: handle<MemoryObject, READ | MAP>, size: u64) error SettingsError
```

Ordinal 7.

| Field | Value |
|---|---|
| Parameters | None. The reply is a new memory object that holds the schema file of the caller's app that applies to its user, `size` bytes of it, with the rights transfer, read, map and inspect. |
| Access | `public`, as `Get`. |
| Effects | A memory object, rounded up to 4096 bytes, is made for each call. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_ALLOWED` | The app ID is shared. | Unchanged. |
| `UNKNOWN_KEY` | No schema of the app applies to the user. | Unchanged. |
| `NO_RESOURCES` | The memory object cannot be made. | Unchanged. |

### `Preferences.OnChanged`

```text
OnChanged(watch: u64, entries: vector<Entry, 32>, origin: Origin)
```

Ordinal 8, an event.

| Field | Value |
|---|---|
| Parameters | `watch`, the number that `Watch` returned. `entries`, at most 32 entries whose keys are relative to the app. `origin`, as [Settings service watches](watches.md#origins) says. |
| Effects | Sent on the connection of the watch, for the cases that [Settings service watches](watches.md#behavior) lists. |

### `Registry.RegisterSchema`

```text
RegisterSchema(owner: string<128>, user: u32, files: vector<File, 64>, name: string<256>, icon: string<256>) -> () error SettingsError
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `owner`, the app ID or package ID. `user`, a user ID, or `ALL_USERS` for every user. `files`, at most 64 files that each have a `name` of at most 64 bytes, a memory object `data` and its `size`. The file `settings.yaml` is the schema, and each `l10n/TAG.yaml` is a translation. `name` and `icon`, those of the package's manifest. |
| Access | The app ID of the caller is `system.pkgsvc`. Policy file: `data-dependent:settingsvc::service::registry::caller`. A caller whose app ID is neither that nor `system.accountsvc` has its connection closed with no reply. |
| Effects | The schema for `owner` and `user` is replaced in one durable change, as [Settings service schemas](schemas.md#registering-a-schema) says. For every user the version of the catalog grows by 1. The watchers and the administrators are told. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_ALLOWED` | The caller is `system.accountsvc`. | Unchanged. |
| `INVALID_VALUE` | A file's `size` is over 1 MiB or the memory object cannot be read for it. There is no `settings.yaml`, or it has an error, or a translation has one. A tag is empty or over 16 bytes. For one user, the user's schemas would pass 512 owners or 16 MiB of files. The catalog that would result does not fit its message. | Unchanged. |
| `NO_SPACE`, `UNAVAILABLE` | The version file or the generation cannot be written. | The schema and the stored values are unchanged. For every user, when the version file was written, the version of the catalog is the new one. |

### `Registry.UnregisterSchema`

```text
UnregisterSchema(owner: string<128>, user: u32, keep_values: bool) -> () error SettingsError
```

Ordinal 2.

| Field | Value |
|---|---|
| Parameters | `owner` and `user` as for `RegisterSchema`. `keep_values`, to keep the user values of the owner. |
| Access | The app ID of the caller is `system.pkgsvc`. The policy file and the closing of other connections are as for `RegisterSchema`. |
| Effects | The registration is removed, and unless `keep_values` is true so are the user values under `OWNER/`, of every user for `ALL_USERS` and else of that user. A generation is written even when nothing was registered. For every user, the version of the catalog grows by 1 and the base copy of the owner is read again, as [Settings service schemas](schemas.md#removing-a-schema-and-a-user) says. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_ALLOWED` | The caller is `system.accountsvc`. | Unchanged. |
| `NO_SPACE`, `UNAVAILABLE` | The version file or the generation cannot be written. | The registration and the values are unchanged. For every user, when the version file was written, the version is the new one. |

### `Registry.UserRemoved`

```text
UserRemoved(user: u32) -> () error SettingsError
```

Ordinal 3.

| Field | Value |
|---|---|
| Parameters | `user`, the ID of a user that was deleted. |
| Access | The app ID of the caller is `system.accountsvc`. The policy file and the closing of other connections are as for `RegisterSchema`. |
| Effects | Every stored value of the user, every schema registered for the user and the user's transient values are removed in one generation. No version changes and no event is sent. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_ALLOWED` | The caller is `system.pkgsvc`. | Unchanged. |
| `INVALID_VALUE` | `user` is `ALL_USERS`. | Unchanged. |
| `NO_SPACE`, `UNAVAILABLE` | The generation cannot be written. | Unchanged. |

## Types

| Name | Value | Meaning |
|---|---|---|
| `ALL_USERS` | 4294967295 (`u32`) | The user ID that stands for every user in `RegisterSchema` and `UnregisterSchema`. |
| `Value` | `boolean` (`bool`), `integer` (`i64`), `number` (`f64`), `text` (`string<1024>`), `list` (`vector<string<64>, 16>`) | A union of the members 1 to 5. A member with another number reads as an unknown member. |
| `Source` | `DEFAULT` 1, `SYSTEM` 2, `USER` 3 | The layer that gave a value. |
| `Origin` | `INITIAL` 1, `SELF` 2, `OTHER` 3 | Why an event was sent. |
| `Entry` | `key` (`string<256>`), `value`, `source` | A key of the app with its value. |
| `Change` | `key` (`string<256>`), `value` | A value to set. |
| `File` | `name` (`string<64>`), `data` (`handle<MemoryObject, READ \| MAP>`), `size` (`u64`) | A file of a registration. |
| `Scope`, `Protection` | `USER` 1, `SYSTEM` 2. `OPEN` 1, `ADMIN` 2 | Of a setting, in `KeyInfo`. |
| `ValueType` | `BOOL` 1, `INT` 2, `NUMBER` 3, `STRING` 4, `ENUM` 5, `MULTI_ENUM` 6, `COLOR` 7 | The type of a setting. |
| `KeyInfo` | `key`, `scope`, `protection`, `hidden`, `owner_backed`, `type`, optional `value`, `source` | What `Admin.Get` says of a key. |
| `AdminEntry` | `key` (`string<256>`), optional `value`, `source` | An entry of an event on `Admin`. |

### Limits and constants

| Name | Value | Limits | Error beyond it |
|---|---|---|---|
| Full key | 256 bytes | `app_id/key`, a prefix or an `after` that a client names | `INVALID_VALUE` |
| Changes or keys in a call | 32 | `Set`, `Reset`, `GetMany`, `SetDefault`, `ResetDefault` | `NO_RESOURCES`, in the engine's check behind the vector bound |
| Entries in a reply or an event | 32 | `GetAll`, `List`, `Owners`, `OnChanged` | `last` is false, or the event is split |
| Stored keys of an app and user | 1024 | `Set` | `NO_RESOURCES` |
| Bytes of those keys and values | 1 MiB | `Set` | `NO_RESOURCES` |
| Text of an app without a schema | 1024 bytes | `Set` | `INVALID_VALUE` |
| Hold of a transient value | 5 s | `Set` with `transient` | The value goes back |
| Transient calls | 30 in 1 s on a connection | `Set` with `transient` | `NO_RESOURCES` |
| Watches of a connection | 64 | `Watch` | `NO_RESOURCES` |
| Full prefix of a watch | 256 bytes | `Watch` | `INVALID_VALUE` |
| File of a registration | 1 MiB | `RegisterSchema` | `INVALID_VALUE` |
| Files of a registration | 64, each with a name of at most 64 bytes | `RegisterSchema` | The MIDL bound |
| Tag of a translation | 16 bytes | The name `l10n/TAG.yaml` in `RegisterSchema`; the MIDL bound of `GetL10n` | `INVALID_VALUE` for a registration |
| Owners registered for one user | 512 | `RegisterSchema` | `INVALID_VALUE` |
| Bytes of files registered for one user | 16 MiB | `RegisterSchema` | `INVALID_VALUE` |
| Reason of a protected change | 256 bytes | The question to the broker | Cut, ending in `...` |
| Name and icon of a base copy | 256 bytes each | The `manifest.yaml` | The name is cut, a longer icon is dropped |
| Name of a manifest in a page label | 160 bytes | The catalog | Cut |
| Generations kept, and bad ones kept | 2 and 4 | The state folder | The older are deleted |
| Random version of the catalog | 4294967296 to 9223372036854775807 | A start without a version file | |
| Maintenance tick | 1 s, never below 50 ms | Expiry, resend of lost events, announcements | |
| Stop poll | 100 ms | `TERM` | |

The limits of a schema file and of the root pages are in [Settings service schemas](schemas.md#limits-of-a-file), those of the catalog in [Settings service catalog](catalog.md#what-the-catalog-holds).

### Files

| Path | Rights | Holds |
|---|---|---|
| `/system/state/settingsvc` | read and write | The generations and the version file ([Settings service generations](generations.md)). |
| `/system/share/settings` | read | `pages.yaml`, `OWNER.yaml` for each first-party owner, and `l10n/TAG.yaml`. |
| `/system/apps/APP` | read | `settings.yaml`, `l10n/TAG.yaml` and `manifest.yaml` of the base copy of a system app. |

### Log lines

Every line starts with `settingsvc: `. The lines of the engine are kept until the maintenance task writes them, at a tick.

| Level | Line |
|---|---|
| Warning | `generation data.N is bad: REASON` and `no generation of the store verifies: starting empty` |
| Error | `the state folder cannot be opened: ERROR` |
| Warning | `pages.yaml: LEVEL CODE at line N`, with ` key KEY` when there is one, and `pages.yaml: error file_missing at line 0` |
| Warning | `schema of OWNER: LEVEL CODE at line N`, `l10n TAG of OWNER: LEVEL CODE at line N`, `l10n TAG of OWNER: ignored, not a tag or too many`, `l10n TAG of the system: LEVEL CODE at line N`, `l10n TAG of the system: ignored, not a tag` |
| Warning | `the stored value of KEY is not valid: ignored` |
| Warning | `the version of the catalog was not written: ERROR`, with the error in its debug form, and `no random number: using the clock` |
| Error | `the catalog does not fit its message` |
| Info | `APP of user USER: VERB KEYS: allowed`, `denied` or `not asked: the broker cannot be reached`, and `stopping` |
| Error | The text of a panic |

## Errors

`SettingsError` is the error type of every method that has an error clause. A write that fails returns `NO_SPACE` for the error kinds storage full, quota exceeded and read-only file system, and `UNAVAILABLE` for any other.

| Value | Name | Used for |
|---|---|---|
| 1 | `UNKNOWN_KEY` | A key, an owner, a schema or a translation that does not exist for the user. |
| 2 | `INVALID_VALUE` | A key, a value or an argument that is not valid, a `Value` of an unknown member, a file or catalog that is refused. |
| 3 | `NOT_ALLOWED` | A shared app ID, a key that the caller may not read or change, or a `Registry` caller of the other kind. |
| 4 | `DENIED` | The permission broker did not allow a protected change. |
| 5 | `NO_SPACE` | A write that failed because the file system is full, read-only or over a quota. |
| 6 | `UNAVAILABLE` | A write that failed for another reason, a broker that cannot be reached, a catalog that does not fit. |
| 7 | `NO_RESOURCES` | A limit, the rate of transient calls, or a memory object that cannot be made. |
