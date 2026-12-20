---
title: Settings service schemas
description: Where the settings service takes schemas and translations from, how it loads, registers and removes them, what it checks in a schema file, and how it answers GetSchema and GetL10n.
---

## Overview

A schema declares the settings of one owner: each key with its type, bounds, scope, protection and default, and where the Settings app draws it. The service reads schemas from three sources, the system image, the registry and the base copies of system apps, checks every file when it takes it, and keeps the valid ones. It also keeps the translations that go with them, and the root pages of the Settings app. The checks are those of the `mikros-schema` package, which the service links. [Settings service](index.md) describes the service, [Settings service values](values.md) how the declared keys are read and changed, [Settings service catalog](catalog.md) how the schemas become the catalog, and [Install service](../pkgsvc/index.md) how a package's schema reaches the registry.

## Model

### Where schemas come from

| Source | Files | Owner | First-party | For | Taken |
|---|---|---|---|---|---|
| System image | `/system/share/settings/OWNER.yaml`, with `l10n/TAG.yaml` for the strings of every first-party owner and `pages.yaml` for the root pages | The file name without `.yaml` | Yes | Every user | At start |
| Registry | The files of `Registry.RegisterSchema`, kept in the generations | The `owner` argument | No | The user of the call, or every user | At start from the store, and at each registration |
| Base copy | `/system/apps/APP/settings.yaml`, with `l10n/TAG.yaml` and `manifest.yaml` in the same folder | The folder name `APP` | No | Every user | At start, and after `UnregisterSchema` for every user |

`pages.yaml` is never read as a schema. A base copy is not read when `/system/share/settings/APP.yaml` exists, even if that file was not valid, and not when a schema for every user is installed already for `APP`. A schema from the system image is first-party and one from the other sources is third-party. A base copy is the schema file that a system app carries in its own folder.

### Which schema applies to a user

For an owner and a user the service uses the schema registered for that user when there is one, and otherwise the schema for every user. The service never merges two schemas. A registration for the same owner and user replaces the one that is installed, whatever its source, and a registration for every user replaces a first-party schema of the system image too: the replacement is third-party.

### First-party and third-party

| Rule | First-party | Third-party |
|---|---|---|
| Scope `system`, protection `admin`, `read_permission`, `owner_method` | Allowed | `third_party_scope_not_allowed` |
| Label and description, in bytes | 256 and 512 | 160 and 480 |
| A `page` entry in `layout` | `page_entry_in_first_party` | Allowed |
| `place` | `PAGE/SECTION` of `pages.yaml` | A section of its own page |
| A setting that is not hidden and has no `place` or `expander` | `key_not_in_layout`, an error, while `pages.yaml` was read | A warning, and only when the file has a `layout` |
| Strings | The translation files of the system image | Its own `l10n/TAG.yaml` files |

## The schema file

A file is YAML, at most 1 MiB. Its members are `version`, which is 1, `owner`, which must be the owner that the service takes the file for, `name`, `icon`, `schema_version`, `option_sets`, `settings` and `layout`. A member that the file format does not list is a warning, `unknown_member`.

A setting has a `key`, a `type` and a `default`, and may have `scope` (`user`, the default, or `system`), `protection` (`open` or `admin`), `hidden`, `read_permission`, `owner_method`, `view`, the texts `label`, `description`, `unit` and `keywords`, the bounds `min`, `max`, `step`, `max_length`, `min_count` and `max_count`, the choices `options`, `options_from`, `names` and `custom`, and the placement `enabled_when`, `place`, `expander` and `order`, with `since`, `renamed_from` and `deprecated`. The types are `bool`, `int`, `number`, `string`, `enum`, `multi_enum` and `color`. A key is written in full or relative to the owner, and must be of the owner. A setting of scope `system` has protection `admin` without saying so, and one that says `open` is `protection_conflict`. A setting with an `owner_method` is owner-backed: its owner keeps the value, and the service neither reads nor writes it. The `view` must be one that the type allows, and the first of them is the default.

### Value checks

A value is valid for a setting when:

| Type | Valid when |
|---|---|
| `bool` | It is a bool. |
| `int` | It is an `i64` of at most 2^53 in size, within `min` and `max`, and, when `step` is given, a whole number of steps from `min`. A `step` that is not above 0, or that has no `min`, makes the schema `invalid_bounds`. |
| `number` | It is finite, within `min` and `max`, and, when `step` and `min` are given, within 1e-9 times the larger of 1 and the number of steps of a whole number of steps from `min`. A `step` that is not above 0, or that has no `min`, makes the schema `invalid_bounds`, so a number that is checked against a `step` always has a `min`. |
| `string` | It is text of at most `max_length` bytes, which is at most 1024. |
| `enum` | It is text of at most 128 bytes and, when the options are listed, one of them. A setting that takes its options from a folder or its owner accepts any text of that size. |
| `multi_enum` | It is a list of at most 16 items, between `min_count` and `max_count`, of at most 64 bytes each, with no item twice and each a listed option, or any text for a setting that takes its options from a folder or its owner. |
| `color` | It is a listed name, or, when `custom` is true, `#` and six hexadecimal digits. |

A value of another type is invalid. The same checks decide whether a stored value counts, and whether a `Set` is accepted.

### Limits of a file

| Limit | Value | Problem beyond it |
|---|---|---|
| Bytes of a schema file, of a translation file and of `pages.yaml` | 1 MiB each | `limit_exceeded`, or `invalid_l10n` for a translation |
| Settings in a schema | 1024 | `limit_exceeded`, and none is taken |
| Owner of a third-party schema | 122 bytes | `limit_exceeded` |
| Full key | 256 bytes: an owner, `/`, and a path of one to six segments of `a` to `z`, `0` to `9` and `_`, at most 64 bytes each and 120 in all | `invalid_key`, `key_outside_owner_namespace` |
| Options of a setting or of an option set | 256 | `limit_exceeded` |
| Bytes of an option value | 128 for an enum or a color, 64 for a multi enum | `invalid_bounds` |
| Keywords of a setting | 16 of 64 bytes | `limit_exceeded` |
| Unit | 16 bytes | `limit_exceeded` |
| Items on the page of a third-party schema: the settings that are not hidden and not in an expander, and the expanders, notes and links | 60 | `layout_too_many_rows` |
| Pages in `pages.yaml`, and sections in all of them | 64 and 512 | `limit_exceeded` |

### What is checked

The service logs each problem of a file as `schema of OWNER: LEVEL CODE at line N`, with ` key KEY` when it concerns a key, where the level is `error` or `warning`. A file with one error is taken for nothing: no setting of it is kept. A warning is logged and the file is taken. The codes are `yaml_parse_error`, `yaml_not_allowed`, `invalid_type`, `missing_field`, `invalid_key`, `owner_mismatch`, `key_outside_owner_namespace`, `duplicate_key`, `default_out_of_range`, `default_step_mismatch`, `default_not_in_options`, `view_not_allowed`, `third_party_scope_not_allowed`, `third_party_root_page`, `unknown_page_or_section`, `enabled_when_unknown_key`, `unknown_key_in_layout`, `unknown_option_set`, `layout_too_many_rows`, `invalid_bounds`, `invalid_options`, `protection_conflict`, `limit_exceeded`, `schema_version_decreased`, `invalid_l10n`, `renamed_from_collision`, `since_exceeds_schema_version`, `key_not_in_layout`, `hidden_key_in_layout`, `l10n_unknown_id`, `page_entry_in_first_party`, `unknown_member`, `invalid_page_id`, `invalid_section_id`, `several_apps_pages` and `file_missing`.

The checks that look at the whole file are these. A `version` that is not 1 is reported as `owner_mismatch`, like an `owner` that is not the owner of the file. A key declared twice is `duplicate_key`. A `renamed_from` that names a declared key is `renamed_from_collision`, an `enabled_when` whose key is not declared is `enabled_when_unknown_key`, and a `since` above `schema_version` is `since_exceeds_schema_version`. For a registration, a `schema_version` below the one of the schema installed for the same owner and user, with 0 for a file that has none, is `schema_version_decreased`. A first-party file is checked for `unknown_page_or_section` and `key_not_in_layout` only while `pages.yaml` was taken. The log lines wait for the next tick of the maintenance task.

### The root pages

`pages.yaml` is a map with `pages`, a list. Each page has an `id` of at most 128 bytes of `a` to `z`, `0` to `9` and `_`, not used by another page, a `label`, an `icon` and an `order` and a `keywords` list and a `sections` list, all required, and may have a `description` and `apps_page`. A section has an `id` of at most 64 such bytes, a `label` and an `order`. At most one page has `apps_page`. The service logs each problem as `pages.yaml: LEVEL CODE at line N`. A file with an error is ignored as a whole and the service has no root pages. A missing file gives the line `pages.yaml: error file_missing at line 0` and no root pages. The pages are kept in the order of `order`, and ties keep the order of the file.

## Behavior

### Loading at start

```mermaid
flowchart TD
    A["Disk opened"] --> B["pages.yaml: read, checked, kept unless it has an error"]
    B --> C["Translations: each l10n/TAG.yaml of the share folder: kept unless it has an error or its tag is empty or over 16 bytes"]
    C --> D["Each OWNER.yaml of the share folder in the order of its path, except pages.yaml: a file with an error is ignored"]
    D --> E["The registered schemas of the store: settings.yaml of each, a file that no longer verifies is skipped"]
    E --> F["Each folder of /system/apps in name order: the base copy, unless a share file or a schema for every user of the owner exists"]
    F --> G["Version of the catalog"]
    B -- "missing or an error" --> B1["No root pages: first-party files are not checked for pages"]
    B1 --> C
```

The root pages and the translations come first because the `place` of a first-party file names the pages. The problems of `pages.yaml` are logged at once, and those of schemas and translations are kept in the engine's log and written by the next tick. A registered schema is read as third-party and with no earlier version, so the rule on `schema_version` does not apply. A base copy has its translations read and checked with it, and its name and icon taken from its `manifest.yaml`: the `name`, at most 256 bytes cut at a character boundary, and the `icon`, dropped when longer; both are empty when the manifest is missing or invalid.

### Registering a schema

`RegisterSchema` is one durable change. The checks run in this order, and the first failure returns `INVALID_VALUE` with nothing changed.

```mermaid
flowchart TD
    A["RegisterSchema"] --> B{"Each file at most 1 MiB and readable from its memory object?"}
    B -- "no" --> X["INVALID_VALUE"]
    B -- "yes" --> C{"A file named settings.yaml, and at most 64 files?"}
    C -- "no" --> X
    C -- "yes" --> D{"The file has no error?"}
    D -- "no" --> X
    D -- "yes" --> E{"Every l10n/TAG.yaml is a valid translation of it?"}
    E -- "no" --> X
    E -- "yes" --> F{"For one user: within 512 owners and 16 MiB of files?"}
    F -- "no" --> X
    F -- "yes, or for every user" --> G["Move the values of renamed_from keys in every layer"]
    G --> H{"The catalog that would result fits its message?"}
    H -- "no" --> X
    H -- "yes" --> I["For every user: write the version file, the catalog's plus one"]
    I --> J["Write the generation"]
    J -- "fails" --> Y["NO_SPACE or UNAVAILABLE"]
    J -- "durable" --> K["Install the schema, its translations, name and icon; tell the watchers and the administrators"]
```

The files `l10n/TAG.yaml` of a registration are its translations: the tag is the part of the name between `l10n/` and `.yaml`. An empty tag or a tag over 16 bytes is an error for a registration, and the file is ignored for a base copy and for a stored registration, which also ignores a file after the 63rd that it keeps. A translation file has `version: 1`, a `locale` text and a `strings` map of ids to maps of texts. An id is a key, `page:ID`, `section:PAGE/SECTION`, `expander:KEY`, `note:KEY`, `link:KEY` or `app:OWNER`; an id or a field that the schema does not have is a warning. Every other file of the registration is stored and not read.

A key with `renamed_from` moves the old key's value to the new key in the system defaults, the system values and every user's values; where the new key has a value, that value stays and the old one is dropped. This runs at registration only. The version file is written before the generation, so a registration whose generation fails has changed the version of the catalog, as [the catalog page](catalog.md#the-version) says.

### Removing a schema and a user

`UnregisterSchema` removes the registration of an owner for a user from the store and, unless `keep_values` is true, the user values under `OWNER/` of that user, or of every user when the call is for every user. The system defaults and the system values stay. It writes a generation even when nothing was registered. For every user it also writes the next version of the catalog first. Then the base copy of the owner is read again, when its folder in `/system/apps` has a `settings.yaml`, and no share file of the owner exists. The removal for every user drops whatever schema is installed for that owner and every user, a first-party one of the system image included, and reads no base copy for an owner that has a share file: that owner has no schema until the next start.

`UserRemoved` removes every value of the user, every schema registered for that user, and the transient values of the user. It changes no version and sends no event. The user ID of every user, `ALL_USERS`, is refused.

### Translations and `GetL10n`

The service keeps each translation file whole with its schema, and a system translation file by tag. `GetL10n` answers for an owner that has a schema that applies to the caller's user, and for `system.mikros.settings`, whether or not it has one. The source is the system translation file of the tag for a first-party owner and for the Settings app, and the schema's own file of the tag for a third-party owner. The reply is a new file with `version: 1`, the `locale` of the source, and the strings of the ids that belong to the owner: its keys, `expander:`, `note:` and `link:` of its keys, `app:OWNER`, `page:apps/OWNER` and the sections `section:apps/OWNER/...`. For the Settings app the ids of the root pages, `page:ID` and `section:PAGE/SECTION`, are kept as well. A source without any such id gives `strings: {}`. The reply is `UNKNOWN_KEY` when no owner matches, when the tag has no file, and when the source is not a translation file.

## Implementation

The package `mikros-schema` is `no_std` and holds the readers and the checks: `file` (the file as a whole), `setting`, `kinds` and `options` (types, bounds and choices), `value` (the value checks), `layout`, `pages`, `l10n` and `l10n_text` (the translations and their selection). The package `mikros-prefs` has the engine's `schemas` module, which installs, registers, removes and migrates, and keeps for each owner the list of its installed schemas with their text, translations, name, icon and whether they are first-party.

## Invariants

- At most one schema is installed for an owner and a user, and a file with an error installs nothing.
- A registration is all or nothing: the schema, its translations, the version and the generation change together or not at all, except that a generation that fails after the version file was written leaves the version changed.
- A schema registered for one user is never in the catalog.
- A third-party schema never has a key outside its owner, a scope `system`, or an owner-backed key.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A schema file has an error | A rule above | At start the file is ignored and the owner has no schema from it: its keys are `UNKNOWN_KEY` and the app stores text only. At registration, `INVALID_VALUE`. | Correct the file. |
| `pages.yaml` is missing or has an error | The image has none, or a bad one | No root pages. First-party files are not checked for pages, and their settings have no page in the catalog. | Correct the file. |
| A registration is refused for the catalog | Its catalog would not fit the message ([the catalog page](catalog.md#the-message)) | `INVALID_VALUE` for every registration while the catalog that is installed does not fit, per-user ones included. | Unregister schemas for every user until the catalog fits, or change the files of the image and restart. |
| A stored registration no longer verifies | The rules changed, or the files are damaged | At start the schema is skipped and logged. It stays in the store. | Register a valid one. |
| A base copy is hidden | A share file of the owner exists, or a schema for every user | The base copy is not read. | None. |

## Security considerations

- Only the install service registers and removes schemas, and only the accounts service removes users. The service takes the identity from the connection and closes the connection of any other caller.
- A third-party schema cannot declare a setting that only an administrator may change, a setting whose read needs a permission, or a setting that its owner keeps. A schema that does is refused whole.
- The text of every schema and translation is bounded before it is read, and a file with an error is dropped, so a package cannot make the service keep a malformed schema.
- A registration for every user replaces a first-party schema of the owner it names, and the service does not check that the caller owns the owner.
