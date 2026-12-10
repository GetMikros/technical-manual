---
title: Settings service catalog
description: What the catalog of settings holds, how the settings service builds it from the schemas for every user, how its version is chosen and written, and how GetCatalog and OnCatalogChanged serve it.
---

## Overview

The catalog is one message that lists the root pages, the sections, the expanders, the notes, the links, every setting of every schema for every user, and the languages, with a version number. The service builds it from the installed schemas, gives it to administrators with `Admin.GetCatalog`, and tells them with `OnCatalogChanged` that the version changed. The build is the `catalog` and `catalog_build` modules of the `mikros-prefs` package, and the message is made by the `catalog` module of the service. [Settings service schemas](schemas.md) describes where the schemas come from, [Settings service generations](generations.md) the version file, and [the administrator protocol](admin.md) the two methods.

## Model

### What the catalog holds

The message is the MIDL table `mikros.settings.Catalog`. Each list has the bound in the second column, and the whole catalog fits its message only when every list and every text is within its bound.

| Member | Bound | Each item has |
|---|---|---|
| `version` | `u64` | The version of the catalog. |
| `pages` | 512 | `id`, `label`, `description`, `icon`, `keywords`, `order`, `apps_page` |
| `sections` | 4096 | `page`, `id`, `label`, `order` |
| `expanders` | 4096 | `page`, `section`, `id`, `label`, `icon`, `open`, `summary_keys`, `enabled_when`, `order` |
| `notes` | 4096 | `page`, `section`, `id`, `level` (`INFO` or `WARNING`), `icon`, `label`, `order` |
| `links` | 1024 | `page`, `section`, `target`, `label`, `order` |
| `settings` | 65536 | `key`, `type`, `scope`, `protection`, `hidden`, `view`, `label`, `description`, `unit`, `min`, `max`, `step`, `max_length`, `min_count`, `max_count`, `options`, `custom`, `default`, `keywords`, `enabled_when`, `owner_method`, `page`, `section`, `expander`, `order`, `options_from` |
| `languages` | 64 texts of 16 bytes | A language tag. |

An option has `value`, `label`, `description`, `image`, `light` and `dark`. A condition has a `key` and one of `equals` and `not_equals`. An `options_from` has a `kind`, `FOLDER` with `path` and `pattern` or `OWNER` with `protocol` and `method`. The bound of each text is in the MIDL definition of the catalog.

### The message

Each member is copied from the engine's catalog. A text that is empty, a flag that is false and a list that is empty are left out of the table. `version` is always present, and so are `order` of a page, a section, an expander, a note and a link, and of a setting `type`, `scope`, `protection`, `view` and `default`. The bounds `min`, `max` and `step` of an int are written as `f64`. The message is encoded to bytes once for each version and kept: `State::catalog` builds it again only when the engine's version is not the one it was built for. When it does not encode, because a list or a text is over its bound, the service logs `the catalog does not fit its message` and keeps no bytes for that version.

### The version

The version of the catalog is a number that the service keeps in the file `catalog.version`, outside the generations, so that recovering an older generation or an empty store does not change it. A client that holds a catalog compares its version with the one that the service gives.

| Event | Version in use | Written |
|---|---|---|
| Start, and the file verifies | The file's version plus 1, saturating at the largest `u64` | The version file, and then a new generation |
| Start, no version file, and the folder is fresh | 1 | The same |
| Start, the version file is missing or does not verify, and the folder is not fresh | A random number from 4294967296 to 9223372036854775807 | The same |
| Start, the version file cannot be written | A random number of that range | The generation only. The file is not current until a change that grows the version writes it. |
| `RegisterSchema` or `UnregisterSchema` for every user | The version plus 1 | The version file first, and then the generation |
| `RegisterSchema` or `UnregisterSchema` for one user, `UserRemoved` | Unchanged | Nothing about it |

The random number comes from the system's random bytes, and from the clock's bytes when they fail, with a warning. The generation that the start writes holds the version in use. The version of a generation is not read again: the start takes it from the file, and the engine's first value, which is the generation's, is replaced.

A version that was written is not used again, also when the generation that follows it fails: the version stays grown and the schema stays as it was.

## Behavior

### Building the catalog

The catalog holds the schemas for every user that parsed, and none registered for one user. The engine builds it from these inputs.

1. The root pages of `pages.yaml` come first, in their order, and their sections. Each page and each section has an `order` that is its position, counted from 0.
2. The owners are sorted: the first-party ones by the file name `OWNER.yaml`, and then the third-party ones by owner, byte by byte.
3. Each third-party owner gets a page `apps/OWNER` after the root pages, in the order of the owners. Its `label` is the label of the `page` entry of its `layout`, else the `name` of its schema, else the name of its manifest (at most 160 bytes, cut at a character boundary), else the owner. Its `icon` is chosen the same way, from the `page` entry, the `icon` of the schema, and the icon of the manifest, and may be empty. Its description and keywords are empty and `apps_page` is false. The name and icon of the manifest are those that came with the registration, or those of the `manifest.yaml` of a base copy.
4. Its sections are those of its `page` entry, those with an `order` first by it, the others after them, in the order of the file, or, when there is none, one for each first segment of the path of a setting that is not hidden, in the order of first appearance, with the segment as id and label. The section `other`, labelled `Other`, comes last, when a setting is placed in it.
5. A setting is placed in a page and a section. A setting that joins an expander takes the `place` of the expander and ignores its own `place`; any other setting uses its own. A first-party `place` is `PAGE/SECTION` and counts only when `pages.yaml` was taken. A third-party `place` is a section of the owner's page `apps/OWNER`. A third-party setting that joins no expander and has no `place` is on the page of its owner, in the section of its first path segment when the schema has no `layout`, in `other` when it has one, and in no section when it is hidden. Any other setting with no usable `place`, a first-party one, or one whose expander has none, has no page and no section.
6. The expanders, notes and links of a `layout` are placed by their `place` by the same rule for a `place`, and have none of the fallbacks of a setting: an entry with no `place` has no page and no section.
7. The `order` of an item is its position among the items of its group: its page and section, and for a setting in an expander the owner and the expander. Items with an `order` of their own come first, by it, then the rest in the order of their owners and, within a file, the settings before the entries of its `layout`. A hidden setting has no `order`.
8. `languages` is the tags of the translation files of the system image and of the translations of the schemas registered for every user, each once, sorted. The translations of a schema registered for one user are not in it.

A setting is copied with its type, its scope and protection, its default, its bounds, its options (the listed ones, or the names of a color), its `options_from` and `enabled_when`, and its `owner_method`.

### Serving the catalog

`GetCatalog(version)` answers with the version in use. It sends no catalog, with `size` 0, when the version the caller names is the one in use and the version file holds it. Otherwise it makes a memory object of the message, rounded up to a page, and gives it with the size in bytes. The reply is `UNAVAILABLE` when the message does not fit, and `NO_RESOURCES` when the memory object cannot be made. The caller that names the version in use while the file does not hold it, which happens after a start that could not write the file, still gets the catalog.

### Telling administrators

```mermaid
flowchart TD
    A["Admin connection made"] --> B["told = the version in use"]
    C["A registry call ends, or the tick of the maintenance task"] --> D{"Connections with told below the version?"}
    D -- "none" --> Z["Nothing"]
    D -- "some" --> E["OnCatalogChanged(version) on each, in the order of the connections"]
    E -- "queued, or the channel is closed" --> F["told = version"]
    E -- "refused for another reason" --> G["told stays; the next call sends the latest version"]
```

A new connection is told only of the versions after the one in use when it connected. The event carries only the version. An event that cannot be queued is dropped, and the version that is sent later is the latest, with none of the versions between. A registry call ends with this step even when it failed, and the tick runs it at least once a second. The message is not sent: the administrator asks for it with `GetCatalog`.

## Invariants

- The version file is written before the generation that goes with a registration for every user, and before any administrator can be told.
- A catalog is built from schemas for every user only, and is the same for every administrator.
- The message of a version is built at most once.

Deliberately absent: the catalog of one user, a diff between two versions, a list of what changed, and a check that a first-party schema has a page.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The catalog does not fit | More items than a bound, or a text over its bound | `GetCatalog` returns `UNAVAILABLE`, and every registration fails with `INVALID_VALUE`, because the catalog with the new schema does not fit either. One line is logged for each version. | Remove schemas for every user, or change the image and restart. |
| The version cannot be written at start | The file or its folder fails | A random version, no `catalog.version`, and every `GetCatalog` sends the catalog until a registration for every user writes the file. | None. |
| The version file is lost | Deleted or damaged | The version is a random number of the range while any generation exists, and 1 only in a folder with no generation, bad generation or version file. A client that holds a catalog with the same number gets no catalog. | None. |
| An event is not queued | The administrator's channel refuses it | The administrator is told at the next call or tick, of the latest version only. | None. |
| No memory for the message | The kernel refuses the memory object | `GetCatalog` returns `NO_RESOURCES`. | Repeat. |

## Security considerations

- The catalog holds no value of any user. It holds the keys, their types, defaults, bounds and texts, which an administrator may also read as the text of the schema through `GetSchema`.
- Only a holder of `system.settings.manage` can ask for it. The memory object has no `WRITE` right and cannot be duplicated, and it is made for each call.

## Considerations

**The clock is not read at a start.** The standard library reads the clock through the time service, and the start must not wait for it or depend on it, as nothing tells whether it would answer at once. The start takes a version from the file, and the clock branch of `start::without_file` stays unused.

**A start whose version file cannot be written takes a random version.** A random number is one that a restart which starts from the file as it was does not give again.
