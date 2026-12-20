---
title: Settings and account libraries
description: The libraries behind manifests, user accounts and settings. This page covers the manifest, user database, schema and preferences libraries and points to the pages that describe their use.
---

## Overview

Five libraries hold the data of the system's configuration. `mikros-manifest` reads the manifests of services, programs and drivers, the grant lists and the storage profiles, and orders the services of the boot image. `mikros-userdb` is the record of the user accounts. `mikros-schema` reads and checks the schemas that owners declare for their settings. `mikros-prefs` is the engine and the store of the settings service. [`mikros-settings`](settings/index.md) is the library that apps use to read and change their settings. Each of the first four was written for one service or for the build tool, and the page of that service describes it; this page says what the library holds and where.

All of them are `no_std` with `alloc` apart from `mikros-prefs` and `mikros-settings`, which use the standard library, and build on the host and on Mikros: the build tool and the tests use them. The page depends on the [manifests](../../manifests/index.md), the [account service](../../services/accountsvc/index.md) and the [settings service](../../services/settingsvc/index.md), which describe the behavior.

## Manifests: manifest

`mikros-manifest` reads YAML with [`mikros-yaml`](../text/index.md#the-yaml-reader-yaml). It is the library that the [Manifests chapter](../../manifests/index.md) describes: every item of it is in that chapter, and its [reference](../../manifests/reference.md) has the card of each function.

| Module | Reads or does | Described in |
|---|---|---|
| The crate root | The service manifest `service.yaml` of a system service (`parse`), and of a service of a package (`parse_package_service`, `parse_installed_package_service`) | [The service manifest](../../manifests/reference.md#the-service-manifest) |
| `program` | A program manifest (`parse_program`) | [The program manifest](../../manifests/reference.md#the-program-manifest) |
| `driver` | A driver manifest (`parse_driver`) and the choice of a driver for hardware IDs (`choose`) | [The driver manifest](../../manifests/reference.md#the-driver-manifest) |
| `grants` | The grant list `permissions.yaml` (`parse_grant_list`, `check_grant`, `check_install`, `names_role`) | [The grant list and the storage profiles](../../manifests/reference.md#the-grant-list-and-the-storage-profiles) |
| `profiles` | The storage profiles (`parse_profiles`, `choose_cache`) | The same section |
| `path` | The normalization of a namespace path and whether two overlap | [`mikros_manifest::path`](../../manifests/reference.md#mikros_manifestpath) |
| `order` | The start order of the boot services | [The service manager's supervisor](../../servicemgr/supervisor.md) |

The users of the library are the service manager, the process manager, the device manager, the permission broker, the install service and the `pkg` program, and the build tool and the fuzzing tool.

## User accounts: userdb

`mikros-userdb` holds the users of the account service as a table in memory, the file that stores it, the password hash and the delay after failed attempts. The file format, the hash and the delay are on the [account service's reference](../../services/accountsvc/reference.md), and the service's behavior on its [page](../../services/accountsvc/index.md). What the library adds is the set of rules of the table:

| Item | Value |
|---|---|
| `FIRST_ID`, `LAST_ID` | 1000 and 2^31 - 1 |
| `NAME_MAX`, `FULL_NAME_MAX` | 32 and 128 bytes |
| `LIST_MAX` | 64 users in one `list` |
| `HASH_MAX` | 1024 bytes, which the reader of the file enforces |

A name is valid when it starts with a lowercase ASCII letter and has at most 31 more lowercase letters, digits and `-`.

| Operation | Behavior |
|---|---|
| `create(name, full_name, kind, hash)` | Checks, in this order, that the name is valid and the full name is at most 128 bytes (`Invalid`), that the name is not used (`Exists`), and that the next ID is not above `LAST_ID` (`Exhausted`); then gives the user the next ID, makes it the `Desktop` login, and counts the next ID up. IDs are never reused. The hash is not checked. |
| `delete(id)` | `NotFound`, or `LastAdmin` for the only administrator |
| `set_kind(id, kind)` | `NotFound`, or `LastAdmin` when the only administrator would become a standard user |
| `set_full_name(id, name)` | `Invalid` for a name over 128 bytes, checked first, then `NotFound` |
| `set_login_mode(id, mode)`, `set_hash(id, hash)` | `NotFound`; the hash is not checked |
| `list(after)` | The users with an ID above `after`, in ID order, at most 64 |
| `get(id)`, `by_name(name)` | The user, or nothing |

`Attempts` counts the failed attempts by name in memory, for any name, whether the user exists or not. `failed` counts one (saturating), `succeeded` removes the count, and `delay(name)` is 0 below five failures, 1 second at five, and doubles with each failure after, up to 300 seconds. The counts are lost when the service restarts. `hash(password, salt)` is Argon2id, version 0x13, with 65536 KiB, 3 passes, 4 lanes, a 16-byte salt and a 32-byte output, as a PHC string that starts with `$argon2id$v=19$m=65536,t=3,p=4$`; `verify` is false for any string that does not start with it.

## Schemas: schema

`mikros-schema` reads and checks the files that an owner of settings ships: the schema `settings.yaml`, the translation files and the root pages `pages.yaml`. The files, their keys and their limits are described in [Schemas](../../services/settingsvc/schemas.md); the library is where they are enforced. A schema file with any error is taken for nothing: `parse` returns no schema and the list of problems, each with a code, a line, a key and whether it is only a warning.

| Item | Behavior |
|---|---|
| `parse(bytes, source)` | The schema of the file for the owner, the first-party flag, the registered version and the root pages of the `source`, and the problems. The version must be 1 and the owner must be the source's. |
| `Key::parse(text, owner)`, `Key::new(owner, path)` | A key is the owner and a path, at most `MAX_KEY` = 256 bytes in all. `parse` takes a text that starts with `owner/` as a full key, and any other text as a path of the owner; `new` refuses an empty owner or an owner with a `/` (`Owner`), a bad path (`Path`) and a key that is too long (`TooLong`). |
| `Definition::check(value)` | Whether a value suits the setting: an integer within 2^53, a text of at most 1024 bytes and the setting's `max_length`, a list of at most 16 items of at most 64 bytes with no duplicate and within its count, an enum text of at most 128 bytes, a color from the names or `#` and six hexadecimal digits when it may be custom. A number with a step is checked within 1e-9 times the larger of 1 and the number of steps. |
| `check_l10n(bytes, owner, against)` | The problems of a translation file, at most 1 MiB, whose version must be 1; ids that do not exist give a warning |
| `select_l10n(bytes, keep)` | A translation file reduced to the ids that are kept, as version 1 text |
| `check_pages(bytes)` | The root pages, at most 64 pages and 512 sections, whose ids are 1 to 128 bytes of `a-z`, `0-9` and `_` for a page and at most 64 bytes for a section; at most one page is the apps page; pages are in the order of `order`, ties in file order |
| `split_place(place, first_party)` | A first-party `place` as page and section, a third-party one as a section only |

A file has at most 1024 settings and 1 MiB. A first-party label has at most 256 bytes and a description 512; a third-party label 160 and description 480. A third-party owner name has at most 122 bytes. A third-party layout has at most 60 items that are visible settings outside expanders, expanders, notes and links.

## Preferences engine: prefs

`mikros-prefs` is the engine of the settings service, and the memory backend of the client uses it. It holds the store of values in layers, installs and registers schemas, builds the catalog, keeps the watches, and applies the rate limit; the [settings service](../../services/settingsvc/index.md) adds the files on disk and the connections. What the service does with each of its methods is on the pages [Values](../../services/settingsvc/values.md), [Schemas](../../services/settingsvc/schemas.md), [The catalog](../../services/settingsvc/catalog.md), [Watches](../../services/settingsvc/watches.md) and [Administration](../../services/settingsvc/admin.md).

| Item | Behavior |
|---|---|
| `Engine::get(client, key)`, `get_all(client, prefix, after)` | The value of a key, and a page of at most `PAGE` = 32 entries in key order; the value is the transient one first, then the user's, then the system's, then the schema default. A stored value that fails its check is taken as absent, and logged once. |
| `set(client, changes)`, `reset(client, keys)` | At most `MAX_CHANGES` = 32 changes; each key is checked for length, declaration, protection and value; the store is written before it is swapped in, and notices are made only for keys whose value or source changed |
| `set_transient(client, connection, now, changes)` | Holds a value for `HOLD` = 5 seconds; nothing is written. `expire`, `next_expiry` and `connection_closed` end the holds. |
| `register`, `unregister`, `user_removed` | Install and remove the schemas of an app for a user or for every user, in the order the [schemas page](../../services/settingsvc/schemas.md) lists; the catalog version is written before a change that applies to every user. A registration has at most 64 files with names of at most 64 bytes and a translation tag of 1 to 16 bytes; a user has at most 512 owners and 16 MiB of registered schemas. |
| `admin_*`, `set_default`, `reset_default` | The calls of an administrator on the layers of any user, and on the system defaults |
| `Rate::allow(now)` | At most 30 calls in a sliding second; a refused call is not counted |
| `Watches` | A watch prefix is the app's own with `app/` put before it and taken away again on delivery; the full prefix has at most 256 bytes (`InvalidValue`) and a connection has at most 64 watches (`NoResources`); an event holds at most 32 entries |
| `catalog()`, `catalog_at(version)` | The catalog of a user, with the first-party owners in the order of their file names and the third-party ones in the order of their names |

The limits that a store keeps for each app and user are `MAX_KEYS` = 1024 and `MAX_BYTES` = 1 MiB. An app that has no schema may keep text of at most `MAX_TEXT` = 1024 bytes. The error type is `UnknownKey`, `InvalidValue`, `NotAllowed`, `NoSpace`, `Unavailable` and `NoResources`; a seventh, `Denied`, is never produced by the library.

## Invariants

- A user's ID is at least 1000 and is never given again.
- The last administrator cannot be deleted or demoted.
- A file written by `encode` keeps the records in increasing ID.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A user cannot be made | The name is invalid or used, or the IDs are used up | `Invalid`, `Exists` or `Exhausted` | Choose another name |
| The last administrator is changed | `delete` or `set_kind` on it | `LastAdmin` | Make another administrator first |
| A user file is refused | It breaks a rule of the format | The whole file is refused, and the service does not start | Restore the file |
