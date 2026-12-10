---
title: Manifests reference
description: Every manifest has fixed keys, defaults and errors. This page lists them for services, drivers, programs and grant lists, with the name forms, the YAML limits and the build errors of xtask.
---

## Overview

The functions of the libraries `mikros-yaml` and `mikros-manifest` that read manifests, the keys of every manifest, the limits and the keys of the Cargo metadata that xtask reads. How the manifests are used, who reads them and where they lie in the images is in [Manifests](index.md). The YAML dialect is in [Manifests](index.md#the-yaml-dialect).

Every parse function takes the bytes of one file and returns the typed manifest with the keys that it did not know, or the first error. An error holds a line and a column, from 1, and a kind. A function reads and checks the keys in a fixed order, which the key tables below give, so when a file breaks several rules the first one in that order is the error. An error of a key's value is at the value. `Missing` is at the first character of the root map, or at the item of `provides` or `namespace` that lacks the key. A YAML error is returned as `Yaml(kind)`, with the kinds of `mikros_yaml::parse`. A key that the manifest kind does not have is no error: a service, driver or program manifest returns it in `unknown`, `parse_profiles` returns its name, and `parse_grant_list` drops it. The exception is a driver manifest with a key that only a service manifest has, which is the error `ServiceKey`. No function changes anything outside its result, and on an error returns nothing.

## Operations

### `mikros_yaml::parse`

```text
parse(bytes: &[u8]) -> Result<Node, Error>
```

| Field | Value |
|---|---|
| Parameters | `bytes` is one file of at most `SIZE_MAX` bytes, a byte order mark counting. A byte order mark at its start is skipped, and `\r\n` is read as `\n`. |
| Effects | Returns the root `Node`, a map. Each `Node`, and each key of a map, has the line and column where it starts. Scalars keep their text and their `Style`: `Plain`, `Quoted` or `Block`. Lines and columns count from 1. A column counts bytes of the line, not characters, and the byte order mark is not counted, so on the first line the columns count from the first byte after it. `\r\n` is one line break, and a lone `\r` is an ordinary character. |

| Error | Returned when | State after |
|---|---|---|
| `TooLarge` | `bytes` is longer than `SIZE_MAX`. At 1:1. | No tree. |
| `NullByte` | `bytes` holds a 0 byte. At the byte. | No tree. |
| `NotUtf8` | `bytes` is not UTF-8. At the first byte that is not. | No tree. |
| `TooDeep` | Collections nest deeper than `DEPTH_MAX`, the root map counting as the first. At the start of the collection that is too deep: the colon after the first key of a block map, the dash of a block list, or the bracket of a flow collection. | No tree. |
| `RootNotMap` | The file holds no content, at its end, or its root is a scalar or a list, at the start of the root. | No tree. |
| `MultipleDocuments` | A second `---`, or content after a `...`. At the marker or the content. | No tree. |
| `Unsupported` | An anchor `&`, an alias `*` or a tag `!` where a key or value starts, an explicit key `?` followed by a space or a line break, or a `%` in column 0 of the first line that holds content, which blank and comment lines may precede. At the character. After a `---`, a `%` is `Syntax`. | No tree. |
| `NonScalarKey` | A key that is a flow collection, or a block scalar that is not the first key of its map. At the key. A block scalar as the first key is `Syntax`, at its colon. | No tree. |
| `DuplicateKey` | A key twice in one block or flow map. At the second. | No tree. |
| `Indentation` | A tab in the indentation of a line, at the first character after it, or a line indented where it does not belong. | No tree. |
| `BadEscape` | A `\` in a double-quoted scalar that no escape of the dialect follows, or `\x`, `\u` or `\U` without that many hexadecimal digits that make a character. At the backslash. | No tree. |
| `Unterminated` | The file ends inside a quoted scalar or a flow collection, or a document marker starts a line inside one. At the end of the file, at the line break before the marker in a quoted scalar, or at the marker in a flow collection. | No tree. |
| `Syntax` | Any other text that is not valid where it stands, such as `a: b: c`, `a: 1 b: 2`, a list on the line of its key, or a missing `:` after a key. | No tree. |

The kinds `WrongType` and `OutOfRange` of the same `ErrorKind` come from the typed reads of [Types](#types), not from `parse`.

### `mikros_manifest::parse`

```text
parse(folder: &str, bytes: &[u8]) -> Result<Manifest, Error>
```

| Field | Value |
|---|---|
| Parameters | `folder` is the name of the folder that holds `service.yaml`, which is `system.` and the `name` of the manifest. `bytes` is the file. |
| Effects | Returns a `Manifest` with the `Service`, whose `app_id` is `folder`, and the `unknown` keys of the file, those at the top and in the items of `provides` and `namespace`, each with its line and column. Keys that are absent take their defaults from [Types](#the-service-manifest). |

| Error | Returned when | State after |
|---|---|---|
| `Yaml(kind)` | A YAML error. `WrongType` for a key with a value of another type than its row says, or for an item of `provides` or `namespace` that is not a map. `OutOfRange` for a `stop_timeout` below 1 or a number that does not fit signed 64 bits. | No manifest. |
| `Missing("name")`, `Missing("binary")`, `Missing("start")` | The key is absent or its value is absent. Checked in that order. | No manifest. |
| `Missing("protocol")` | An item of `provides` has no `protocol`. At the item. | No manifest. |
| `Missing("path")`, `Missing("rights")` | An item of `namespace` lacks the key, `path` checked first. At the item. | No manifest. |
| `BadName` | `name` is not a name. | No manifest. |
| `FileName` | `folder` is not `system.` followed by `name`. At `name`. | No manifest. |
| `BadBinary` | `binary` does not start with `/system/`, or a component after it is empty, `.` or `..`. | No manifest. |
| `BadStart` | `start` is neither `boot` nor `on-demand`. | No manifest. |
| `BadRestart` | `restart` is none of `always`, `on-failure` and `never`. | No manifest. |
| `BadBootHandle` | An item of `boot_handles` is not one of the five names. | No manifest. |
| `BadScope` | A `permissions` entry starts with `user.`. | No manifest. |
| `ReservedPermission` | A `permissions` entry is `system.log_sources.create`. | No manifest. |

### `mikros_manifest::parse_package_service`

```text
parse_package_service(id: &str, key: &str, bytes: &[u8]) -> Result<Manifest, Error>
parse_installed_package_service(id: &str, key: &str, bytes: &[u8]) -> Result<Manifest, Error>
```

| Field | Value |
|---|---|
| Parameters | `id` is the ID of the package, and `key` the key of the service in the `services` map of its `manifest.yaml`. |
| Effects | Reads the keys of a service as `parse` does, with the service named `<id>.<key>` and run under the app ID `id`. The second function is for a service that is installed: it accepts the scoped permissions that the first refuses, and the caller leaves them out and logs them. |

The errors are those of `parse`, except these.

| Error | Returned when | State after |
|---|---|---|
| `FileName` | `name` is not `key`. | No manifest. |
| `BadBinary` | `binary` is not `/apps/<id>/` followed by at least one character. Nothing after the prefix is checked, so `..` and empty components pass. | No manifest. |
| `BadProtocol` | A `protocol` does not start with `<id>.`. At the item. | No manifest. |
| `Yaml(WrongType)` | `boot_handles` is a scalar or a map. `parse` reads it as a list first, so this comes before the next row. | No manifest. |
| `BadBootHandle` | An item of `boot_handles` is not one of the five names, at the item, which `parse` checks first. Then, whatever list it holds, even an empty list `[]`, the key `boot_handles` is there with a value that is not absent, at its value. | No manifest. |
| `ReservedPermission` | The first function only: a `permissions` entry starts with `system.`, `admin.` or `user.`, at the value of `permissions`. Both: an entry is `system.log_sources.create`, at the entry. | No manifest. |

`BadProtocol`, then the presence of `boot_handles`, then the scope check come after every check of `parse`, in that order. A `provides` item may also have `own_app` and `allow`. For `parse_package_service`, `permissions` entries are not checked for `user.` as `parse` does, because the scope check covers them. `parse_installed_package_service` has no scope check: it returns the entries of every scope, and its caller removes them.

### `mikros_manifest::parse_program`

```text
parse_program(file_name: &str, bytes: &[u8]) -> Result<ProgramManifest, Error>
```

| Field | Value |
|---|---|
| Parameters | `file_name` is the name of the file, which is the `app_id` and `.yaml`. |
| Effects | Returns the `Program` and the `unknown` keys. Whether the app ID is also that of a service is for the caller to check. |

The errors are listed in the order of the checks, which is the order of the keys in [the program manifest](#the-program-manifest), with the two `CommandKey` checks between `command` and `namespace`. A `WrongType` error is returned when its key is read, at the place of the key in that order.

| Error | Returned when | State after |
|---|---|---|
| `Yaml(kind)` | A YAML error, or `WrongType` for a key of the wrong type, `command` that is not `true` or `false` among them. | No manifest. |
| `Missing("app_id")` | The key is absent or its value is absent. | No manifest. |
| `BadAppId` | `app_id` does not start with `system.`, is `system.cli`, or starts with `system.driver.`. | No manifest. |
| `FileName` | `file_name` without its `.yaml` is not `app_id`. At `app_id`. | No manifest. |
| `Missing("binary")` | The key is absent or its value is absent. Checked after `BadAppId` and `FileName`. | No manifest. |
| `BadBinary` | `binary` is not a path below `/system` as for a service. With `command: true`, also when it does not start with `/system/bin/`. | No manifest. |
| `CommandKey("namespace")`, `CommandKey("spawned_by")` | `command` is `true` and the key is there. At its value, `namespace` first. | No manifest. |
| `Missing("path")`, `Missing("rights")` | An item of `namespace` lacks the key. | No manifest. |
| `TooManyPermissions` | `permissions` has more than `MAX_GRANTS` entries. At the first entry. | No manifest. |
| `BadScope` | An entry of `permissions` has a text before its first `.` other than `system`, `admin` and `user`. Every entry is checked for this before any is checked for `ReservedPermission`. | No manifest. |
| `ReservedPermission` | An entry is `system.log_sources.create`. | No manifest. |

### `mikros_manifest::parse_driver`

```text
parse_driver(directory: &str, bytes: &[u8]) -> Result<DriverManifest, Error>
```

| Field | Value |
|---|---|
| Parameters | `directory` is the name of the folder that holds `driver.yaml`. A driver of the system is in `system.driver.<name>` and has that app ID. An installed driver is in the folder of its package ID, and has the package ID as its `name` and app ID. |
| Effects | Returns the `Driver` and the `unknown` keys. `Driver::is_installed` says whether `name` is a package ID. |

| Error | Returned when | State after |
|---|---|---|
| `ServiceKey(key)` | A key of a service manifest has a value: `provides`, `after`, `start`, `restart` or `boot_handles`, the first of them in that order. At its value. Checked before every key below. | No manifest. |
| `Yaml(kind)` | A YAML error, or `WrongType` for a `boot` that is not `true` or `false`, or another value of the wrong type. `OutOfRange` for a `priority` that does not fit signed 64 bits. | No manifest. |
| `Missing("name")`, `Missing("binary")` | The key is absent or its value is absent. | No manifest. |
| `BadName` | In a folder `system.driver.<x>`, `name` is not a name. In another folder, `name` is not a package ID. | No manifest. |
| `FileName` | In a folder `system.driver.<x>`, `name` is not `<x>`. In another folder, `name` is a name, or is not the folder's name. | No manifest. |
| `BadBinary` | `binary` is not a path below `/system` as for a service. | No manifest. |
| `BadHardwareId` | A `match` entry is not a hardware ID. | No manifest. |
| `InstalledMatch` | An installed driver has a `match` entry that is none of the four forms of [Types](#installed-drivers). | No manifest. |
| `BadKind` | `kind` is neither `normal` nor `fallback`. | No manifest. |
| `BadNeed` | A `needs` entry is none of `dma`, `ioports` and `bus`. | No manifest. |
| `InstalledNeed` | An installed driver has `bus` or `ioports` in `needs`. At the entry. | No manifest. |
| `ReservedPermission` | A `permissions` entry is `system.log_sources.create`. | No manifest. |
| `BadScope` | A `permissions` entry starts with `user.`. | No manifest. |
| `Missing("path")`, `Missing("rights")` | An item of `namespace` lacks the key. | No manifest. |

The checks run in the order of the keys in [the driver manifest](#the-driver-manifest), after the check for service keys. `permissions` is checked entry by entry in file order, each entry first for `ReservedPermission` and then for `BadScope`, so the first bad entry decides. A service and a program check every entry for `BadScope` before any for `ReservedPermission`: for `[system.log_sources.create, user.a.b]` a driver gives `ReservedPermission` and a service `BadScope`.

### `mikros_manifest::choose`

```text
choose<'a>(drivers: &'a [Driver], hardware_ids: &'a [String]) -> Option<Choice<'a>>
```

| Field | Value |
|---|---|
| Parameters | `drivers` are the drivers known, and `hardware_ids` the IDs of one device, in the device's order. |
| Effects | Returns the `Choice`: the driver, the hardware ID that matched, and the names of the other drivers of its kind that list that ID and sort after it. A driver matches an ID when `match` lists exactly that text. The `normal` drivers are tried before the `fallback` drivers, and within a kind the first ID of the device that any driver lists decides. Of the drivers that list it, those of the system come before installed ones, and then the names in byte order. When one ID of the device starts with `usb:c03`, `usb:c08` or `usb:c09`, the installed drivers are left out before any ID is tried, so an ID that only installed drivers list matches nothing for that device and the next ID is tried. Returns `None` when no driver matches. |

### `mikros_manifest::parse_grant_list`

```text
parse_grant_list(bytes: &[u8], source: Source) -> Result<GrantList, Error>
```

| Field | Value |
|---|---|
| Parameters | `bytes` is the file `permissions.yaml`. `source` is `Source::List { greeter }` for a system app's list, `greeter` being whether the app provides the role `greeter`, or `Source::Program`. |
| Effects | Returns the `GrantList`, with the entries that `check_grant` accepts in `names` and those it rejects in `rejected` with the reason, each in the order of the file. Keys other than `permissions` are ignored and not reported. An absent `permissions` is an empty list. |

| Error | Returned when | State after |
|---|---|---|
| `Yaml(kind)` | A YAML error, including `RootNotMap` for an empty file, or `WrongType` for a `permissions` that is not a list or an entry that is not a scalar. | No list. |
| `TooManyPermissions` | `permissions` has more than `MAX_GRANTS` entries. At the start of the root map. | No list. |

### `mikros_manifest::check_grant`

```text
check_grant(name: &str, source: Source) -> Result<(), Rejected>
```

| Field | Value |
|---|---|
| Parameters | `name` is one entry of a list or of a program manifest's `permissions`. |
| Effects | None. The checks run in the order of the table. |

| Error | Returned when | State after |
|---|---|---|
| `BadName` | `name` does not have the form of a permission name. | Nothing changed. |
| `Reserved` | `name` is one of the twelve of [Types](#reserved-names). | Nothing changed. |
| `Greeter` | `source` is a list of a greeter, and `name` is an `admin` name, a `user` name other than `user.power.control`, or `system.users.authenticate`. | Nothing changed. |
| `Scope` | `source` is a list, and `name` is a `system` name other than `system.prompts.use`, `system.permissions.request` and `system.gpu_priority.use`, or has a scope other than `system`, `admin` and `user`. | Nothing changed. |

With `Source::Program` no `name` is rejected for `Greeter` or `Scope`.

### `mikros_manifest::check_install`

```text
check_install(new: Option<&[u8]>, base: Option<Option<&[u8]>>) -> Result<(), Refused>
```

| Field | Value |
|---|---|
| Parameters | `new` is the `permissions.yaml` of the package that is installed, or none. `base` is `None` when the package is neither a system app nor an update of one, `Some(None)` when its base copy has no list, and otherwise the base copy's list. |
| Effects | None. Every list is read as `Source::List { greeter: false }`, and the entries that it rejects count in its set of names. |

| Error | Returned when | State after |
|---|---|---|
| `Invalid` | `new`, or the base copy's list, is not a valid grant list. | Nothing changed. |
| `NotSystemApp` | `base` is `None` and `new` is there. | Nothing changed. |
| `Differs` | `base` is there and its set of names is not the set of `new`. A missing list is an empty set. | Nothing changed. |

### `mikros_manifest::names_role`

```text
names_role(manifest: &[u8], role: &str) -> bool
```

| Field | Value |
|---|---|
| Parameters | `manifest` is the `manifest.yaml` of an app. |
| Effects | Returns `true` when `shell_parts` is a list of maps and one `roles` list of them holds `role`. Returns `false` for a file that does not parse, and for a file where `shell_parts`, one of its items or one of the `roles` lists has another type, even after a part that names `role`. |

### `mikros_manifest::profiles::parse_profiles`

```text
parse_profiles(bytes: &[u8]) -> Option<ProfilesFile>
choose_cache(profiles: &[Profile], serial: Option<&str>, partition_guid: Option<&str>) -> Option<Cache>
```

| Field | Value |
|---|---|
| Parameters | `bytes` is the file `profiles.yaml`. `serial` and `partition_guid` are those of a disk or a partition. |
| Effects | `parse_profiles` returns the profiles in file order and the keys that it ignored, at the top and in the entries. It returns `None`, with no reason and no position, when the file does not parse, has no `profiles` or one that is not a list of maps, or an entry has no `cache` or one that is not `write-back` or `quick-disconnect`, or has both `serial` and `partition_guid`, or neither, or one that is not a scalar. `choose_cache` returns the `cache` of the first profile whose `serial` equals `serial`, or whose `partition_guid` equals `partition_guid` without regard to case, and `None` when none does. |

### `mikros_manifest::path`

```text
normalize(path: &str) -> Option<String>
overlaps(a: &str, b: &str) -> bool
```

| Field | Value |
|---|---|
| Parameters | `path` is the `path` of a namespace entry. `a` and `b` are normalized paths. |
| Effects | `normalize` returns the absolute path without empty and `.` components, with each `..` resolved lexically and never above `/`, and `None` for a path that is not absolute. `overlaps` is true when the paths are equal or one lies below the other, which it decides at component boundaries. |

The function `order` reads `name`, `after` and `start` of the services and returns the order that the boot services start in and the services that never start, with a reason. It is described in [Running and restarting services](../servicemgr/supervisor.md).

## Types

### Limits and constants

| Name | Value | Meaning |
|---|---|---|
| `SIZE_MAX` | 16 777 216 bytes | The largest file that the YAML reader takes. The service manager and the device manager read files up to this size. |
| `DEPTH_MAX` | 32 | The deepest nesting of collections of the YAML reader. |
| `SERVICE_PREFIX` | `system.` | The start of the app ID, and of the folder, of a system service. |
| `SERVICE_FILE` | `service.yaml` | The file of a service manifest in its folder. |
| `DRIVER_PREFIX` | `system.driver.` | The start of the app ID, and of the folder, of a system driver. |
| `GRANTS_FILE` | `permissions.yaml` | The file of a grant list. |
| `MAX_GRANTS` | 32 | The most entries of a grant list and of the `permissions` of a program manifest. |
| `PRIORITY_DEFAULT` | 16 | `priority` when the manifest has none. |
| `STOP_TIMEOUT_DEFAULT` | 10 seconds | `stop_timeout` when the manifest has none. |
| Process manager read limit | 65 536 bytes | The most that the process manager reads of a file when it makes a namespace or names an app ID: a manifest of the system, an installed driver's `driver.yaml`, and the `manifest.yaml` and service files of a package. For a manifest of the system, a longer file is not an error: the copy in the boot file system is used, which has no limit, or none. For the others the read fails. |
| Storage profiles limit | 65 536 bytes | The most that the device manager reads of `profiles.yaml`. |
| Service manifest of a package | 16 384 bytes | The most that the install service returns for a service manifest, as `INVALID_ARGS` beyond it. The install service does not check the size when it installs the package. |
| Permission name | 64 bytes | The longest permission name that `check_grant` accepts. |
| Package ID | 128 bytes | The longest package ID that a driver manifest accepts. |

### Typed reads

The reads of `Node` and `Map` that the parse functions use. A value that is quoted or a block scalar is never a boolean or an integer.

| Read | Accepts | Errors |
|---|---|---|
| `string` | Any scalar, with its text, so `12` and `true` are strings. | `WrongType` for a list or a map |
| `boolean` | The plain scalars `true` and `false` | `WrongType` |
| `integer(min, max)` | A plain scalar of decimal digits with an optional leading `-`, or `0x` and hexadecimal digits, from `min` to `max`. | `WrongType` for a quoted scalar, a `+`, a point, an underscore, a `-` before `0x` or a capital `0X`. `OutOfRange` outside the range or outside signed 64 bits: `0xFFFFFFFFFFFFFFFF` and `9223372036854775808` are out of range. Hexadecimal digits may be upper or lower case. |
| `list`, `map` | A block or flow list, a block or flow map | `WrongType` |
| `get(key)` | The value of the first entry of `key`, unless it is missing or absent. A plain `null`, `~` or empty value is absent. | None |

### Forms of names

| Form | Rule | Used by |
|---|---|---|
| Name | `[a-z][a-z0-9]*(-[a-z0-9]+)*` | `name` of a service, of a system driver and of a package's service key (`BadName`) |
| Package ID | At least two parts separated by `.`, each a lowercase letter followed by lowercase letters, digits and `_`. At most 128 bytes. Not starting with `system.`. | `name` of an installed driver (`BadName`) |
| Hardware ID | Only lowercase letters, digits, `:`, `-` and `_`, with at least one character before the first `:`, which must be there. Nothing is required after it. | An entry of `match` (`BadHardwareId`) |
| Permission name | Exactly three parts separated by `.`, each a lowercase letter followed by lowercase letters, digits and `_`. At most 64 bytes. | `check_grant`, which rejects a name of another form with `BadName`: an entry of a grant list goes to `rejected`, and an entry of a program manifest is dropped when the service manager registers it. The parsers do not check the form of the `permissions` of a service, a driver or a program manifest. |

### The service manifest

The keys in the order that they are read.

| Key | Type | Required | Default | Values and use |
|---|---|---|---|---|
| `name` | string | yes | | A name, which is the folder minus `system.`. Other services use it in `after`. |
| `binary` | string | yes | | The absolute path of the program, below `/system`. |
| `start` | string | yes | | `boot` or `on-demand`. An on-demand service starts at the first connection to a protocol that it provides, and at boot when a boot service lists it in `after`. |
| `restart` | string | no | `never` | `always`, `on-failure` or `never`. What the service manager does with each is in [Running and restarting services](../servicemgr/supervisor.md). |
| `provides` | list of maps | no | none | The protocols of the service: the keys below. |
| `boot_handles` | list of strings | no | none | Names of the handles of init that the service gets: the five below. |
| `priority` | integer | no | 16 | Any integer of 64 bits. Below 17 the service gets no `PRIORITY` resource. A start with 17 or more fails when the service manager has no `PRIORITY` resource to make it from, and a start above 31 fails. |
| `stop_timeout` | integer | no | 10 | At least 1: the seconds from `TERM` to `KILL`, as [Running and restarting services](../servicemgr/supervisor.md) describes. |
| `after` | list of strings | no | none | Names of services that start before this one. The parser does not check them. `order` adds the dependency of every service but `permbroker` on `permbroker`, and blocks at boot a service whose `after` names no manifest (`UnknownAfter`) or that shares its `name` with another (`DuplicateName`); see [Running and restarting services](../servicemgr/supervisor.md). |
| `permissions` | list of strings | no | none | Permissions registered for the app ID. A name is checked at parse time only for the scope `user` and for `system.log_sources.create`, and so every `BadScope` is reported before any `ReservedPermission`. The broker refuses a name that it does not know and a name of the scope `default` when the service starts. |
| `namespace` | list of maps | no | none | Entries of the process's namespace: the keys below. For a package service the keys are parsed and not used. |

An item of `provides`:

| Key | Type | Required | Default | Values and use |
|---|---|---|---|---|
| `protocol` | string | yes | | The protocol name. A package's service names it `<id>.…`. A protocol that two manifests list, or one manifest lists twice, has no provider. A manifest that is added later and lists a protocol that is provided already leaves the earlier provider as it is. See [The service directory](../servicemgr/directory.md). |
| `permission` | string | no | none | The permission that a caller needs to connect. |
| `own_app` | boolean | no | false | Package services only. With `true`, only the service's own app may connect, and `allow` is not used. |
| `allow` | list of strings | no | none | Package services only. When it is not empty and `own_app` is false, the service's own app and the listed apps may connect. With `own_app` false and no `allow`, any app may. |

An item of `namespace`, which a service, a program and a driver share:

| Key | Type | Required | Values and use |
|---|---|---|---|
| `path` | string | yes | A path in the process's namespace. Not checked when the manifest is read. See [Namespace entries](#namespace-entries). |
| `rights` | string | yes | `r`, `w` and `x`, each at most once and in that order, and at least one. Not checked when the manifest is read. |

The boot handles:

| Name | Startup handle id | Use |
|---|---|---|
| `root_resource` | 1 | The root resource |
| `log_manage` | 2 | The log handle of init |
| `root_budget` | 3 | The root budget |
| `framebuffer` | 4 | The framebuffer. Left out when init gave none. |
| `platform_info` | 5 | The platform information, without `WRITE` |

The service manager hands a duplicate of each as a startup handle with the role `USER` and that id. Any other handle missing fails the start with "init gave no <name>".

### Namespace entries

The process manager reads the `namespace` of a manifest when it makes the namespace of a process of a system service, a program or a driver, and only once the root file system is available. Before that a process has the root of the boot image and `/dev`, and no entry is read. How the namespace is made is in [Namespaces of a process](../processmgr/namespaces.md). An entry that fails a check stops the process from starting, with the status below, and the entries are checked in file order and each in the order of the table.

| Status | When |
|---|---|
| `NOT_FOUND` | The `path` is not absolute. For a process of a user other than 0, `<user>` in the path stands for the user's name first. For user 0 an entry with `<user>` is skipped. |
| `ACCESS_DENIED` | An app other than `system.accountsvc` lists `/system/state`, or `/system/state/accounts` or a path below it. |
| `INVALID_ARGS` | `rights` is not one or more of `r`, `w` and `x`, each at most once and in that order. |
| `INVALID_ARGS` | The path is `/system/tmp` or below it, and the manifest is not a service's, or the path is not exactly `/system/tmp/<name>` for the service `system.<name>`. A listed path of this kind gives the service a folder of temporary files. |
| `ACCESS_DENIED` | The path is `/`, or is `/@system` or below it. |
| `NOT_FOUND` | The path lies in none of the roots of the next table. |
| `ACCESS_DENIED` | `rights` has a right that the root of the path does not allow, as the next table says. |
| Another status | The folder cannot be opened, and is not made. A folder is made only below `/system/config`, `/system/state`, `/system/logs` and `/users`, and only when `rights` holds `w`. The status comes from the file system's error: `NOT_FOUND` for a folder that is missing, `ACCESS_DENIED` for a refusal and for a read-only file system, `NO_RESOURCES` for no space, `INVALID_ARGS` for an invalid name or one that is too long, and `INTERNAL` for any other. |

A path is looked up in the longest root that holds it. For the user 1, whose name is `greeter`, a path with `<user>` that comes to `/users/greeter` or below it is the same path below `/system/state/greeter`. For a user other than 0 the process manager looks the user's name up whether or not a path has `<user>`, and a failure stops the start.

| Root | Rights it allows |
|---|---|
| `/system` | `r`, `x` |
| `/system/config`, `/system/state`, `/system/logs`, `/apps`, `/users` | `r`, `w`, `x` |
| `/libraries` | `r`, `x` |
| `/public` | `r`, `w` |
| `/system/boot/efi`, when the boot partition is served | `r` and `w`, or only `r` when the server refuses writing |

A process also gets entries that no manifest lists, by the kind of its manifest.

| Manifest | Entries that the process manager adds |
|---|---|
| Program | `/system` with `r` and `x`. `/system/config` read only, unless the manifest lists it, and then with the listed rights. `/tmp`, a folder of temporary files of the app and the user in tmpfs, with `r` and `w`, charged to the app's budget. |
| Driver, a system one or an installed one | `/system/tmp/<app ID>`, a folder of temporary files of the driver in tmpfs, with `r` and `w`, charged to its budget. `/system/state/<app ID>`, with `r` and `w`, made when it is missing. |
| Service | None. |

The `namespace` of a manifest applies to the processes of system services, programs, system drivers and installed drivers. The process manager does not read the `namespace` of a package's service: its keys are parsed and unused. [Namespaces of a process](../processmgr/namespaces.md) describes the namespaces of apps and packages.

### The program manifest

The keys in the order that `parse_program` reads them.

| Key | Type | Required | Default | Values and use |
|---|---|---|---|---|
| `app_id` | string | yes | | `system.` followed by any text, not `system.cli` and not starting with `system.driver.`. The file is `<app_id>.yaml`. |
| `binary` | string | yes | | The program, below `/system`. With `command: true`, below `/system/bin/`. |
| `command` | boolean | no | false | Whether the program is a command. A command has no `namespace` and no `spawned_by`. |
| `namespace` | list of maps | no | none | As for a service. |
| `permissions` | list of strings | no | none | At most `MAX_GRANTS` names of the scopes `system`, `admin` and `user`. The scope is checked when the manifest is read. When the service manager registers the entries it tests each with `check_grant` and `Source::Program`, which accepts any scope and rejects a name of a bad form and the twelve reserved names, and against the names that the broker knows, and it logs and drops the entries that fail. |
| `spawned_by` | list of strings | no | none | App IDs of the processes that may start the program under its app ID. Not checked when read. |

### The driver manifest

The keys in the order that `parse_driver` reads them.

| Key | Type | Required | Default | Values and use |
|---|---|---|---|---|
| `provides`, `after`, `start`, `restart`, `boot_handles` | | | | Not allowed: a value gives `ServiceKey`, and they are checked before every other key. |
| `name` | string | yes | | A system driver's name, and the folder minus `system.driver.`. An installed driver's package ID, which is the folder. |
| `binary` | string | yes | | The program, below `/system`. |
| `match` | list of strings | no | none | Hardware IDs that the driver drives. |
| `kind` | string | no | `normal` | `normal`, or `fallback`, which is chosen only when no `normal` driver matches. |
| `needs` | list of strings | no | none | `dma`, `ioports` or `bus`. |
| `priority` | integer | no | 16 | As for a service. |
| `permissions` | list of strings | no | none | Registered for the app ID. Checked when read only for `system.log_sources.create` and the scope `user`. |
| `boot` | boolean | no | false | Whether the bootloader loads an installed driver. Read by the install service. |
| `namespace` | list of maps | no | none | As for a service. |

#### Installed drivers

An installed driver's `match` entries are exactly one of these forms, each `<n>` being n lowercase hexadecimal digits, with nothing after the form.

| Form | Meaning |
|---|---|
| `pci:v<4>d<4>` | A PCI function's vendor and device |
| `pci:v<4>d<4>sv<4>sd<4>` | And its subsystem's vendor and device |
| `pci:v<4>d<4>sv<4>sd<4>r<2>` | And its revision |
| `usb:v<4>p<4>i<2>` | A USB interface's vendor, product and interface number |

The install service refuses an installed driver that asks for a `system` permission other than `system.permissions.request` and `system.filesystems.mount`, or for an `admin` permission. The device manager does not start an installed driver that needs `dma` while no IOMMU isolates DMA.

### System and installed manifests

The rules differ for the manifests of a package, which `parse_installed_package_service`, `parse_package_service` and `parse_driver` apply by the folder and the key.

| Subject | System service or driver | Package service | Installed driver |
|---|---|---|---|
| App ID | `system.<name>` or `system.driver.<name>` | The package ID, with the service named `<id>.<key>` | The package ID |
| Folder or key | The folder is `system.<name>` or `system.driver.<name>`, and `name` is its last part | `name` is the key in the package's `services` map | The folder, `name` and the package ID are the same |
| `binary` | Below `/system` | Below `/apps/<id>/` | Below `/system` |
| `boot_handles` | Allowed in a service. Refused in a driver with `ServiceKey`. | Refused | Refused with `ServiceKey` |
| `provides` | Any `protocol`, and a `permission`. `own_app` and `allow` are unknown keys. Refused in a driver with `ServiceKey`. | A `protocol` that starts with `<id>.`, a `permission`, `own_app` and `allow` | Refused with `ServiceKey` |
| `permissions` | No `user` entry and not `system.log_sources.create` | None of the scopes `system`, `admin` and `user` when the install service checks it, and the same entries are dropped, with a log, when the service manager reads it. Not `system.log_sources.create`. | No `user` entry and not `system.log_sources.create`. The install service also refuses an `admin` entry and a `system` entry other than `system.permissions.request` and `system.filesystems.mount`. |
| `needs` | `dma`, `ioports`, `bus` | Not a key of a service | `dma` only |
| `match` | Any hardware ID | Not a key of a service | One of the four forms |
| `boot` | Accepted, and read by no consumer | Not a key of a service | Read by the install service |

### The grant list and the storage profiles

| Key | Type | Required | Default | Values and use |
|---|---|---|---|---|
| `permissions` | list of strings | no | none | At most `MAX_GRANTS` names. Each is accepted or rejected by `check_grant`. |

| Key | Type | Required | Values and use |
|---|---|---|---|
| `profiles` | list of maps | yes | The profiles in order. An empty list is valid. |
| `cache` | string | yes, in an entry | `write-back` or `quick-disconnect`. |
| `serial` | string | One of the two, in an entry | A disk's serial number, compared as it is. |
| `partition_guid` | string | One of the two, in an entry | A partition's GUID, compared without regard to case. |

#### Reserved names

Neither a grant list nor the `permissions` of a program manifest registers these twelve: `user.full_disk.access`, `user.desktop.access`, `user.documents.access`, `user.downloads.access`, `user.pictures.access`, `user.music.access`, `user.videos.access`, `user.developer.access`, `user.volumes.access`, `user.network_volumes.access`, `admin.grants.manage` and `admin.settings.write`.

### The Cargo metadata of a component

The table `[package.metadata.mikros]` of a package of the `user` workspace. A key that is not in the table fails the build, as `unknown key` of the package.

| Key | Type | Default | Values and use |
|---|---|---|---|
| `kind` | string | The package is not a component | `core`, `service`, `driver`, `program` or `test`; `app` makes a system app, see below. Another value fails the build. |
| `image` | string | None, and the build fails | `boot` installs it in the boot image and in the system image, `system` in the system image only, and `tests` in test images only. A `test` needs `tests`. |
| `manifest` | string | none | The file of the manifest in the package. Required for a service, optional for a program, refused for `core` and `test`. For a driver it must be a string and is ignored: the file is always `driver.yaml`. |
| `runtime` | string | `std` | `rt` builds on `mikros-rt` without the standard library, `std` with it. Another value fails the build, for any package with the table. |
| `kinds` | list of strings | every build kind | The kinds of build that install it: `production`, `debug`, `fuzz`, `diag`. The names are not checked, and `staging` matches nothing, as a `staging` image is built as `production` and `kinds` is matched against that, so a component with `kinds = ["staging"]` is installed nowhere. |
| `editions` | list of strings | every edition | `server`, `desktop`. Another name fails the build. |
| `stand_in` | boolean | false | `true` leaves it out of an image built with the kind `production`, and not out of one built with `staging`. |
| `path` | string | by `kind` | The path of the program in the image instead of the one that `kind` gives, for every kind. The manifest keeps its place. Init uses it. |
| `completions` | string | none | A file of the package that is installed as `system/share/msh/completions/<name>.msh`, `<name>` being the package's name. |
| `config` | list of strings | none | Files of the package installed as `config/<file>` in the root file system. |
| `share` | list of strings | none | Paths of the package installed as `system/share/<path>`. Desktop wallpapers need their licence file. |
| `cursors` | list of strings | none | Folders of cursor themes, each with a `cursors.toml`, that become `system/share/cursors/<last part of the folder>.curpack`. |
| `sdk` | table | none | A library built with the standard library (`runtime` is `std` or absent) that the SDK ships as a shared library for C: `library`, the name that `-l` takes, of lowercase letters, digits and `_`; `major`, a whole number from 1; and `headers`, paths below `include/`. The library is installed in every system image as `system/libraries/lib<library>.<major>.dlib`, and its headers are placed in the sysroot at the same paths. A package with it needs no `kind`. |

The build errors of the table, in the words of xtask, each with the package's name and `: ` before it. A key that is not in the table is refused before the other checks of the table.

| Message | When |
|---|---|
| ``unknown key `<key>` in [package.metadata.mikros]`` | A key that is not in the table above |
| ``unknown kind `<kind>` ``, ``unknown image `<image>` ``, `a component names its image` | A `kind` or `image` that is not a value above, or a component without `image` |
| ``a test is in test images only, `image = "tests"` `` | `kind = "test"` with another `image` |
| `unknown runtime <value>`, the value as JSON, such as `"fast"` | A `runtime` that is not `rt` or `std`, for any package with the table |
| ``unknown edition `<name>` ``, `` `editions` is not a list``, `` `editions` holds a non-string`` | A bad `editions` |
| `` `<key>` is not a string``, `` `kinds` is not a list``, `` `kinds` holds a non-string``, `` `stand_in` is not true or false``, `` `<key>` is not a list``, `` `<key>` holds a non-string`` | A value of the wrong type, the last two for `config`, `share` and `cursors` |
| `installs <path> without desktop/wallpapers/LICENSE.txt` | `share` has a `.png` below `desktop/wallpapers/` and not the licence file |
| `the service <name> names no manifest` | A service without `manifest` |
| `<name> cannot have a manifest` | A `core` or `test` component with `manifest` |

The errors of `sdk`, reported with the package's name before them, when the libraries of the SDK are listed:

| Message | When |
|---|---|
| ``a library of `sdk` is built with the standard library`` | `runtime` is `rt` |
| `` `sdk` is no table``, ``unknown key `<key>` in `sdk` `` | `sdk` is not a table, or has a key other than `library`, `major` and `headers` |
| `` `sdk` has no `library` ``, ``the library `<x>` of `sdk` is not a name for -l`` | No `library`, or one that is empty or has other characters than lowercase letters, digits and `_` |
| `` `sdk` has no whole `major` ``, ``the `major` of `sdk` is not 1 or more`` | `major` is not an unsigned whole number, or is 0 or does not fit 32 bits |
| `` `sdk` has no `headers` ``, `a header is no text`, ``the header <h> of `sdk` is not a path below include/`` | `headers` is missing, an item is no string, or a path is not `include/` and at least one more normal component |
| ``the library <x> of `sdk` is that of <package>`` | Two packages with the same `library` |
| ``the header <h> of `sdk` is missing`` | A named header is not a file of the package |

### The Cargo metadata of a system app

A package with `kind = "app"` in `user/apps/<name>`. It is not a component, and it is installed in the system image as `system/apps/system.mikros.<name>/`.

| Key | Type | Required | Values and use |
|---|---|---|---|
| `kind` | string | yes | `app`. |
| `name` | string | yes | The name shown. It holds no `"`, `\` or line break. |
| `description` | string | yes | The description, with the same rule. |
| `shell_parts` | list of tables | no | Each has `roles`, a list of at least one of `menubar`, `taskbar`, `start-menu`, `desktop`, `switcher`, `file-picker`, `capture-picker`, `greeter` and `prompts`; `executable`, the program or one of the app's `files`; and `arguments`, a list of strings. |
| `files` | list of tables | no | Each has `name`, the path in the app, `from`, the path in the package folder, and `executable`, a boolean, all three required. Both paths are relative, without `.` and `..`. |
| `editions` | list of strings | no | `server`, `desktop`. An app with `shell_parts` that has no `editions`, or whose `editions` name `server`, fails the build. |

The folder of the package is `user/apps/<name>`, `<name>` is one part of an ID of at most 114 bytes, and the package builds a program of that name. Each key of a table in `shell_parts` and `files` that is not listed above is refused. xtask adds `permissions.yaml`, `settings.yaml` and the files `l10n/*.yaml` of the folder when they are there.

xtask writes the `manifest.yaml` of the app with the keys `id`, `kind`, `version`, `name`, `description`, `checksum`, `executable`, `portable`, `installable` and `shell_parts`. The `id` is `system.mikros.<name>`, the `version` is the version of the Cargo package, which must have one, `executable` is the program's name, and `portable` and `installable` are `false`. The `checksum` covers the files of the app, the grant list among them.

xtask reads the `permissions.yaml` of the app with `parse_grant_list`, as a greeter's list when a `shell_parts` entry has the role `greeter`. A file that does not parse, or that has an entry that the list may not hold, fails the build.

The build errors of an app. The errors of reading the table, `parse_app`, have `the app <name>: ` before them, and the errors of installing the app, which come after the table, do not. The program prints a message followed by its causes, as `error: <message>: <cause>`.

| Message | When |
|---|---|
| ``unknown key `<key>` in [package.metadata.mikros]`` | A key other than `kind`, `name`, `description`, `shell_parts`, `files` and `editions` |
| `its folder must be user/apps/<name>` | The package is not in `user/apps/` under its own name |
| ``its name is not one part of an ID: lowercase letters, digits and `_` `` | The name is not a lowercase letter followed by lowercase letters, digits and `_`, in at most 114 bytes |
| `` no `<key>` in [package.metadata.mikros]``, `` `<key>` is not a string`` | `name` or `description` is missing, or is not a string |
| `it builds no program named <name>` | The package has no `bin` target of its name |
| `` `files` is not a list``, `` `shell_parts` is not a list``, `` `files` holds a non-table``, ``unknown key `<key>` in a file of `files` ``, ``a file without a `name` ``, ``a file without `from` ``, ``a file without `executable` `` | A bad entry of `files`. The last is also the message for an `executable` that is not `true` or `false`. |
| `a file is named <x>, which the app has already` | A `files` name that is the program's name, `manifest.yaml` or `permissions.yaml` |
| `a file is named <x>, which xtask adds from the folder of the app` | A `files` name that is `settings.yaml` or starts with `l10n/` |
| `the path "<p>" of a file is not a relative path inside the folder` | A `name` or `from` that is empty or has a component other than a plain name |
| `the file <from> is missing in <dir>` | `from` is not a file of the package |
| ``a shell part has no roles``, `a shell part has no role`, `a shell part has the role <r>, which is none` | `roles` is missing, is not a list of strings (the cause follows, such as `` `roles` is not a list``), is empty, or names a role that is not one of the nine |
| `` `arguments` is not a list``, `` `arguments` holds a value that is not a string`` | A bad `arguments` of a shell part |
| `` `editions` is not a list``, `` `editions` holds a value that is not a string`` | A bad `editions` |
| ``` `shell_parts` holds a non-table ```, ``unknown key `<key>` in a shell part``, ``a shell part without an `executable` `` | A bad entry of `shell_parts` |
| `the executable <x> of a shell part is neither the program nor a file` | `executable` is not the program's name or the path of a file of the app |
| ``unknown edition `<name>` `` | An `editions` name that is not an edition |
| ``an app with shell parts names its `editions`, without `server` `` | `shell_parts` with no `editions`, or with `server` among them |

The errors of installing the app, without that prefix:

| Message | When |
|---|---|
| `the shell parts of <package>` | The shell parts cannot be written as the text of the manifest (the cause follows) |
| `the name or description of <id> needs escaping` | `name` or `description` holds `"`, `\` or a line break |
| `the manifest of <id> is invalid: <error>` | The `manifest.yaml` that xtask wrote does not parse as the manifest of a package |
| `<id> is not the ID of a system app` | The ID does not start with `system.mikros.` or is not a valid ID |
| `the grant list of <id> is invalid: <error>`, `the grant list of <id> may not hold <name>: <reason>` | `permissions.yaml` does not parse, or has a rejected entry |
| `the app <package> and a stand-in have the same ID, <id>` | A stand-in adds an app with the ID of this app |
