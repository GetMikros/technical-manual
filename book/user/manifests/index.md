---
title: Manifests
description: Manifests describe the services, drivers and programs that the system runs. This page explains the YAML dialect, where each manifest is read and by whom, and how Cargo metadata places a component.
---

## Overview

A manifest is a YAML file that tells the system what a component is. A service has `service.yaml`, a driver has `driver.yaml`, a program that runs under its own app ID has `<app-id>.yaml` in `/system/programs`, and a system app may have a grant list `permissions.yaml`. The storage profiles file uses the same reader. The library `mikros-yaml` reads the text into a tree, and `mikros-manifest` turns the tree into a typed manifest, or into the first error with its line and column.

xtask puts the files into the boot image and the system image, as the `[package.metadata.mikros]` table of each package says. The [service manager](../servicemgr/index.md), the device manager, the [process manager](../processmgr/index.md) and the install service read them. Of the manifests on this page xtask reads only the grant lists, besides the Cargo metadata. The [reference](reference.md) lists every key with its type, default and error.

## Model

### The manifests

| Manifest | File | App ID | Read by |
|---|---|---|---|
| Service | `service.yaml` in the folder `system.<name>` of `/system/services` | `system.<name>` | Service manager, process manager, and the permission broker for its own |
| Service of a package | The file that the `services` map of the package's `manifest.yaml` names for a key | The package ID. The service is named `<id>.<key>` | Install service, service manager, process manager |
| Driver | `driver.yaml` in the folder `system.driver.<name>` of `/system/drivers` | `system.driver.<name>` | Device manager, process manager |
| Driver of a package | `driver.yaml` at the root of the package, in the folder `<id>` of `/system/drivers` | The package ID | Install service, device manager, process manager |
| Program | `<app-id>.yaml` in `/system/programs` | Its `app_id`, which starts with `system.` | Service manager, process manager |
| Grant list | `permissions.yaml` at the root of the base copy `/system/apps/system.mikros.<name>` of a system app | The app's ID | Service manager, install service, xtask |
| Storage profiles | `config/storage/profiles.yaml` of the root file system | None | Device manager |

A service or program is a component with a binary under `/system`. A package service has its binary under `/apps/<id>/`. The manifest of a package is a different file, `manifest.yaml`, whose `services` map gives each service key a path in the package, and whose `driver` key names `driver.yaml`. The keys that the package library reads are in [Keys of manifest.yaml](../lib/packages/mika/reference.md#keys-of-manifestyaml).

### Names and files

A manifest names itself, and the parser checks the name against the folder or file that holds the manifest, so that a file cannot take the identity of another.

- A service's `name` is the folder's name without `system.`. A package service's `name` is its key in the package's `services` map.
- A system driver's `name` is the folder's name without `system.driver.`. An installed driver's `name` is the folder's name, and a package ID.
- A program manifest's `app_id` is the file's name without `.yaml`. It starts with `system.`, is not `system.cli`, and does not start with `system.driver.`.
- A manifest of a service that is in a folder named another way, or a program manifest in a file named another way, is refused with `FileName`.

### Terms

- **Forms.** The forms of a name, a package ID, a hardware ID and a permission name are in [Forms](reference.md#forms-of-names).
- **Unknown key.** A key that the manifest kind does not have. It is no error. A service, driver or program manifest returns it with its line and column, and a consumer may log it. The storage profiles return the key's name without a place, and a grant list returns none.
- **Absent value.** The plain scalars `null` and `~`, or nothing after the colon. A key with an absent value reads as a missing key.

### The Cargo metadata

The table `[package.metadata.mikros]` of a package under `user/` is read by xtask. It names what the package is (`kind`), which image holds it (`image`), the file of its manifest (`manifest`), and which builds and editions install it (`kinds`, `editions`, `stand_in`). Five more keys install files besides the program: `completions`, `config`, `share`, `cursors` and `sdk`, which the [reference](reference.md#the-cargo-metadata-of-a-component) lists with the places they install to. The Cargo metadata is a manifest of the build and the YAML manifests are manifests of the running system. xtask does not read a service, driver or program manifest: it copies the file, so an invalid one is found when a consumer reads it at boot.

## Behavior

### The YAML dialect

The reader takes one document. It keeps every value as text, and the reader of each key picks the type (see [Types](reference.md#types)).

| Subject | Read | Refused |
|---|---|---|
| Document | One document whose root is a block or flow map. A `---` may open it and a `...` may close it. | An empty file, a file of comments only, a scalar or list at the root (`RootNotMap`). A second document (`MultipleDocuments`). |
| Block collections | `key: value` maps and `- item` lists, nested by indentation with spaces. A list under a key may be indented as far as the key. | A tab in the indentation of a line that does not continue a plain scalar, and a line indented where it does not belong (`Indentation`). A list that starts on the line of its key, and a continuation line of a plain value that holds `: ` (`Syntax`). |
| Flow collections | `[a, b]` and `{k: v}`, over several lines, with comments and a trailing comma. `[k: v]` is a list of one map, and `{k}` a key with an empty value. | `[a, , b]` (`Syntax`). A collection that the file ends inside (`Unterminated`). |
| Scalars | Plain, whose continuation lines, which may start with a tab, fold to one space. Single-quoted, with `''` for a quote. Double-quoted, with the escapes `\0 \a \b \t \n \v \f \r \e \" \/ \\ \N \_ \L \P \xHH \uHHHH \UHHHHHHHH`, an escaped space and an escaped line break. Literal and folded block scalars, with `-`, `+` and an indentation digit from 1 to 9. | Another escape, or a bad hexadecimal one (`BadEscape`). A plain scalar that starts with `%`, `@`, a backtick, `,`, `]` or `}` (`Syntax`). |
| Keys | A plain or quoted scalar on one line, followed by `:` and a space or the end of the line. | A flow collection as a key, and a block scalar as a key after the first of its map (`NonScalarKey`). A block scalar as the first key of a map (`Syntax`, at its colon). A key twice in one map (`DuplicateKey`). |
| Comments | `#` at the start of a line or after a space. | |
| Unsupported | | Anchors, aliases, tags, explicit keys `?`, and a `%` in column 0 on the first line that holds content (`Unsupported`). |
| Text | UTF-8. A byte order mark at the start is skipped. `\r\n` is read as `\n`. | A NUL byte (`NullByte`). Bytes that are not UTF-8 (`NotUtf8`). |

A file may have `SIZE_MAX` bytes and collections may nest `DEPTH_MAX` deep, the root map counting as the first, and a deeper one is `TooDeep`. A column counts bytes, not characters. Where an error is reported is in [`mikros_yaml::parse`](reference.md#mikros_yamlparse). A value that is quoted or a block scalar is never a boolean, an integer or absent, so `"true"` is not `true` and `"null"` is not absent.

### Reading a manifest

A parse function runs the YAML reader and then reads the keys in a fixed order. The first violation is the error, with the line and column of the value that broke the rule. A missing key is reported at the first character of the root map, or at the item of `provides` or `namespace` that lacks it.

```mermaid
flowchart TD
    F["the bytes of a file"] --> Y{"mikros_yaml::parse"}
    Y -- "too large, NUL, not UTF-8, bad syntax, root not a map" --> E1["Error: line, column, Yaml(kind)"]
    Y -- "a tree" --> K["read the keys in the order of the key table"]
    K -- "missing, wrong type, out of range, a value or a file name that is not allowed" --> E2["Error: line, column, kind"]
    K -- "every key valid" --> M["the manifest, and the unknown keys with their places"]
```

The consumers report an error differently.

| Reader | Reads | At most | An invalid or unreadable file | Unknown keys |
|---|---|---|---|---|
| Service manager | Each folder `system.*` of `/system/services`, from the boot image and from the root | 16 MiB (`SIZE_MAX`) | Error log `<path>:<line>:<column>: <kind>`. The service does not exist. A folder not named `system.*` is logged and left out. | Warning log `<path>:<line>:<column>: unknown key <key>` |
| Service manager | `/system/programs/*.yaml`, once the root file system is available and only while the broker runs | 16 MiB | Error log `...; ignored` | Not logged |
| Service manager | `permissions.yaml` of each `system.mikros.*` in `/system/apps`, once the root file system is available and only while the broker runs | 16 MiB | Error log `...; ignored` | Not collected |
| Service manager | Service manifests of packages, from the install service, which returns at most 16384 bytes of one | 16384 bytes, applied by the install service | A file that the install service refuses or cannot read: Error log `service <name>: no manifest: <result>`. An invalid file: Error log `service <name>: <line>:<column>: <kind>`. The service is left out. | Not logged |
| Device manager | `driver.yaml` of each folder of `/system/drivers` | 16 MiB | Error log `device-manager: <path>:<line>:<column>: <kind>`. The driver does not exist. | Warning log |
| Device manager | `config/storage/profiles.yaml` | 64 KiB | Warning log that the file is invalid, so the defaults apply. No position. | Warning log |
| Process manager | The manifest of an app ID, for its namespace and for naming the app ID, and the program manifests of commands | 64 KiB, see [Types](reference.md#limits-and-constants) | For a namespace and for commands, silently as no manifest. For naming an app ID, Error log `/<path>:<line>:<column>: <kind>`, and as no manifest. | Ignored |
| Install service | The service manifests and the driver manifest of a package, at install | The file in the package, with no limit. Only the reply that carries a service manifest to the service manager has the limit of 16384 bytes. | The package is refused with `INVALID_ARGS`, and the kind is printed | Ignored |

A file larger than the limit of a reader is a read failure of that reader, not a YAML error, so `TooLarge` of the YAML reader is only returned to a caller that passes a longer slice.

### From the image to the readers

```mermaid
sequenceDiagram
    participant X as Boot image
    participant S as Service manager
    participant D as Device manager
    participant R as Root file system
    S->>X: list /system/services and read each service.yaml
    S->>S: parse, order, start. An invalid file is logged and the service is left out
    D->>X: list /system/drivers and read each driver.yaml
    D->>D: parse_driver and bind. An invalid file is logged and the driver is left out
    Note over S,R: the process manager tells the service manager that the root file system is available
    S->>R: read the service manifests that are not known yet
    S->>R: read /system/programs and register the permissions of valid files
    S->>R: read permissions.yaml of each base copy of a system app
    S->>D: RootAvailable with the root's /system and /system/drivers
    D->>R: read the drivers of the root, skipping a name that is known
    S->>S: read the services of installed packages from the install service
```

xtask lays a component out the same way in the boot image and the system image, so a manifest has one name in both: `system/services/system.<name>/service.yaml`, `system/drivers/system.driver.<name>/driver.yaml` and `system/programs/<file>`. Until the root file system is available the root of a process's namespace is the boot image. The service manager reads `/system/services`, and the device manager reads `/system/drivers`, from the namespace they get at start. Once the root file system exists, the service manager reads its `services` folder again and starts only the services whose names it does not know. The device manager reads the root's `/system/drivers` once, and a driver whose name it knows already is not used.

The process manager reads a manifest of the system when it makes a namespace and when a caller names an app ID: from the root file system when that is available, and otherwise from the boot image, and from the boot image also when the read on the root fails. A read on the root has a limit of 64 KiB, and the copy in the boot image has none. It reads the `namespace` entries of a manifest only once the root file system is available. Before that, a process gets the root of the boot image and `/dev`. The paths and rights of the entries are checked then, and an entry that fails the checks stops the process from starting: [Namespace entries](reference.md#namespace-entries) lists the checks, and [Namespaces of a process](../processmgr/namespaces.md) describes how the namespace is made.

### Services

`name`, `after` and `start` are what `order` reads to decide which services start at boot and in which order: see [Running and restarting services](../servicemgr/supervisor.md) for the algorithm. Every service but `permbroker` waits for `permbroker`, whatever its `after`. At boot, an `after` name that no manifest has blocks the service, and so does a name that a service that never starts has. A service that is added later is started after the services of its `after`, and an `after` name that no manifest has is skipped. The other keys have these readers.

| Key | Used by |
|---|---|
| `binary` | The service manager spawns it, with the app ID of the manifest |
| `provides` | The [service directory](../servicemgr/directory.md): each `protocol` has one provider and the `permission` is what a caller needs to connect. A protocol that more than one manifest lists, or one manifest lists twice, is logged and has no provider, and the services still start. A service that is read later does not take over a protocol that is provided already. A protocol that the service manager serves itself stays its own, and the manifest's entry is logged and ignored. |
| `restart`, `stop_timeout` | The service manager, in [Running and restarting services](../servicemgr/supervisor.md) |
| `boot_handles` | The service manager hands a duplicate of each named handle of init to the service as a startup handle. A `framebuffer` that init did not give is left out, and any other handle that init did not give fails the start. |
| `priority` | Up to 16 the service gets no `PRIORITY` resource. From 17 to 31 it gets one that covers 17 to its value, made from the one that the service manager keeps for 17 to 31, which it makes from the root resource that init gave it. Above 31, or from 17 when the service manager has no such resource, the start fails. |
| `permissions` | The service manager registers them with the permission broker for the app ID before it starts the service, as one call. A name that the broker does not know, and a name of the scope `default`, fail the call: nothing is registered, the start fails and is logged as `service <name> did not start: registering <app ID>: <status>`. |
| `namespace` | The process manager, when it makes the namespace of the process of a system service. A package service's `namespace` is parsed, and the process manager does not read it. |

The broker starts with its own manifest: the service manager gives it a copy sealed against writes as a startup handle, and the broker reads `permissions` from it.

A package's service differs in what it may ask. It has the app ID of its package, and its `binary` starts with `/apps/<id>/` and has at least one more character: the parser does not look at the rest, so a `..` passes it. When the service manager spawns the service, the process manager normalizes the path and refuses the spawn with `ACCESS_DENIED` unless the normalized path lies in the package's folder. It names protocols that start with `<id>.`, may restrict who connects with `own_app` and `allow` on a `provides` item, has no `boot_handles`, and may not list a permission of the scopes `system`, `admin` or `user`. The install service refuses a package whose service manifest asks for one. The service manager reads the manifests of the global packages again whenever the install service says the services changed, with the leniency of `parse_installed_package_service`: it accepts such a permission, logs it and registers none of them. A package service whose manifest cannot be read or is invalid at such a re-read counts as removed: if it runs, the service manager stops it and withdraws its protocols, and a read that works later starts it again.

### Drivers

`binary`, `permissions`, `namespace` and `priority` are used as for a service, and the device manager registers `permissions` with the broker when it starts the driver. `needs` decides what the device manager gives the driver. `Start` carries copies of the device's resources, without its `IOPORT` ones unless the driver lists `ioports`, and a new `DMA` resource when it lists `dma`. A driver that does not list `bus` gets `ACCESS_DENIED` from every `RequestResource` call that it makes to the device manager. An installed driver that needs `dma` is not started when no IOMMU isolates DMA.

`choose` picks the driver for a device from the `match` and `kind` of the manifests and the hardware IDs of the device, in the order the device lists them, which it treats as the most specific first.

1. The `normal` drivers are tried first. The first hardware ID of the device that a `normal` driver lists in `match`, by equal text, decides.
2. Among the drivers that list that ID, a driver of the system comes before an installed one, and then the name that sorts first wins. The others are returned as passed over, and the device manager logs a warning that names them.
3. Only when no `normal` driver matches any ID, the same is done for the `fallback` drivers.
4. A device with a hardware ID that starts with `usb:c03`, `usb:c08` or `usb:c09`, which are the interface classes HID, mass storage and hub, is never given an installed driver.

After the root file system is available and its drivers have been read, a `normal` driver that now matches a device that runs a `fallback` driver takes the device over.

An installed driver comes from a driver package that is installed for every user. Its folder, its `name` and its app ID are the package ID. For a driver with `boot: true` the install service writes the folder into the boot list `drivers/boot-modules` of the root file system, and asks the boot attempts service to start a new try of the boot whenever an install or a removal changes the list.

### Programs

A program manifest gives a program that is neither a service nor a driver an app ID and what it may do.

- The service manager registers its `permissions` with the broker for the `app_id`. Before that it tests every entry, whatever its scope, with `check_grant` and `Source::Program`, and against the permissions that the broker knows. An entry that is of a bad form, is reserved or is not known is dropped and logged as `<path>: <name> is ignored: <reason>`, and the manifest is still registered with the other entries. A manifest whose app ID is that of a service is ignored.
- The process manager lets a caller that holds `system.identity.set` give a new process the app ID only when the program is the `binary` and the caller's own app ID is in `spawned_by`. A manifest that is invalid counts as none, and so does the manifest of a service's app ID. With no manifest the holder of `system.identity.set` may name the app ID for any program.
- A manifest with `command: true` makes the program a command: a process that starts its binary without naming an app ID runs it under the manifest's app ID, and a process with such an app ID starts no other. The binary of a command is under `/system/bin/`, and a command manifest has no `namespace` and no `spawned_by`.

### Grant lists

A grant list is `permissions: [...]` in the file `permissions.yaml` of a system app, installed with the app's base copy. `check_grant` decides each entry in this order, and a rejected entry is not an error of the file: `parse_grant_list` returns it in `rejected` with its reason, and the other entries in `names`.

1. A name that does not have the form of a permission name is `BadName`, and one of the twelve reserved names is `Reserved`.
2. `admin` and `user` names pass, and of the `system` names only `system.prompts.use`, `system.permissions.request` and `system.gpu_priority.use` pass. Any other name is `Scope`.
3. For the app that provides the role `greeter`, which its `manifest.yaml` says by naming `greeter` in the `roles` of one of its `shell_parts`, an `admin` name, a `user` name other than `user.power.control` and `system.users.authenticate` are `Greeter`.

The service manager registers the names of each list with the broker for the app ID of the folder, after it logs the rejected ones and drops the names that the broker does not know. The source `Program` has no scope rules: `check_grant` rejects with it only a name of a bad form and a reserved name. A list of more than `MAX_GRANTS` names is an error.

The install service refuses a package whose ID starts with `system.` before it looks at a grant list, so it never has a base copy to compare with: a `permissions.yaml` of any package that it can install gives `Invalid` from `check_install` when it does not parse and `NotSystemApp` otherwise, and the package is refused with `INVALID_ARGS`. The case `Differs`, for the update of a system app whose set of names is not the base copy's, is not reached from the install service. xtask reads the list of each system app it installs with `parse_grant_list`, and fails the build for a list that is invalid or has a rejected entry.

### Placing a component in an image

```mermaid
flowchart TD
    P["a package of the user workspace"] --> T{"its table [package.metadata.mikros]"}
    T -- "there is none" --> N["not a component"]
    T -- "kind = app" --> A["a system app, with the rules of apps"]
    T -- "any other table" --> U{"its keys"}
    U -- "a key that xtask does not know" --> X["the build fails"]
    U -- "known keys" --> K{"kind"}
    K -- "absent" --> N
    K -- "not core, service, driver, program or test" --> X
    K -- "core, service, driver, program or test" --> I{"image"}
    I -- "absent, another value, or a test that is not in tests" --> X
    I -- "boot" --> B["the boot image, and the system image with it"]
    I -- "system" --> S["the system image"]
    I -- "tests" --> W["the test images"]
    B --> F{"the build kind is in kinds and the edition is in editions"}
    S --> F
    W --> F
    F -- "yes" --> M["the program and its manifest become members of the image"]
    F -- "no" --> L["left out"]
```

The `kind` of a component says where the program and its manifest go.

| `kind` | Program | Manifest |
|---|---|---|
| `core` | `system/<name>` | None. A `manifest` key fails the build. |
| `service` | `system/services/system.<name>/<name>` | `system/services/system.<name>/service.yaml`, from the file named by `manifest`. Without `manifest` the build fails. |
| `driver` | `system/drivers/system.driver.<name>/<name>` | `system/drivers/system.driver.<name>/driver.yaml`, from the file `driver.yaml` of the package. A `manifest` key must be a string and is ignored. |
| `program` | `system/bin/<name>` | `system/programs/<file>` from `manifest`, when the key is there |
| `test` | `system/bin/tests/<name>`, in test images only: a test without `image = "tests"` fails the build | None. A `manifest` key fails the build. |

`<name>` is the name of the package. The key `path`, for any kind, names the program's place in the image instead of the one in the table, and the manifest keeps its place. The file name in `system/programs` is that of `manifest`, so a program manifest that is not named `<app-id>.yaml` in the package is refused by the readers with `FileName`. For a service or a program, a file `<stem>.diag.yaml` beside the manifest replaces it in the diagnostic build, and a driver has no such file.

The `image` says which images hold it. The boot image holds what runs before the root file system is available: in the workspace, init, the process manager, the service manager, the drivers, and the services devicemgr, logsvc, permbroker, timesvc, tmpfs and union. The system image holds the boot image's members and the components of `image = "system"` and the system apps. Test images add the components of `image = "tests"`. The images of the integration tests are the exception: the build lists their members and manifests by name.

`kinds` limits a component to the build kinds that it names, among `production`, `debug`, `fuzz` and `diag`. The names are not checked. A `staging` image is built as `production`, and `kinds` is matched against that, so a component whose `kinds` is only `staging` is in no image. A component with `stand_in = true` is left out of an image of the kind `production` only, so a `staging` image holds it. `editions` limits it to the editions `server` and `desktop`: the server edition is built with the edition `server`, and the desktop edition and the test images with `desktop`. A system app is a package of `user/apps/<name>` with `kind = "app"`, installed in the system image as `/system/apps/system.mikros.<name>/` together with a `manifest.yaml` that xtask writes, its `permissions.yaml` and its settings schema, if the folder has them.

`runtime` says how a program is built. `rt` builds it on `mikros-rt` with `core` and `alloc` only, see [Program start and the runtime](../runtime/index.md), and `std` builds it on the Rust standard library. A package without the key is built with `std`.

## Implementation

`mikros-yaml` is a recursive-descent reader over the text, in the modules `block`, `flow`, `plain`, `quoted` and `block_scalar`, with one cursor that keeps the line and the offset of the line start. It builds a `Node` tree. A `Node` is a `Value` (`Scalar` with its `Style`, `List` or `Map`) with the line and column where it starts, and a map keeps its entries in file order with each key's own position. `Map::get` returns the first entry of a key and hides an absent value. The typed reads are methods of `Node`.

`mikros-manifest` has one module per manifest: the service manifest in the crate root, `program`, `driver`, `grants`, `profiles`, `path`, and `order`. Both crates are `no_std` with `alloc`, so a program on `mikros-rt` and xtask on the host use the same code. Each parse function returns the typed manifest and the `unknown` keys, which it collects with `Map::unknown` against a fixed list of the keys of the kind and of the items of `provides` and `namespace`.

## Invariants

- A parse function returns a manifest only when every key is valid, and returns no part of an invalid file.
- The manifest of a service, driver or program is checked against the name of the folder or file that holds it, so a file cannot take the app ID of another.
- No service, driver or program manifest lists `system.log_sources.create`. The manifest of a system service or of a driver lists no `user` permission.
- The permissions of a manifest are registered with the broker for the app ID of that manifest and no other: by the service manager for a service, a program and a grant list, and by the device manager for a driver.

Deliberately absent: a version key in any manifest, YAML anchors, aliases, tags and includes, a re-read of the manifests of the system after the root file system is available (the service manager reads the root's `services` folder once, and the device manager the root's `drivers` once), and a check of service, driver and program manifests by xtask.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A service manifest is invalid, unreadable, or in a folder not named `system.*` | A violation of its key rules, a read failure, or more than 16 MiB | The error is logged with its place and the service does not exist: it does not start and provides no protocol. At boot, a service whose `after` names it is blocked. | Correct the file and build the image again |
| A service cannot start | `priority` above 31 or without a `PRIORITY` resource to make it from, a boot handle other than `framebuffer` that init did not give, or a `permissions` name that the broker does not know or that has the scope `default` | The start fails and is logged as `service <name> did not start: <why>`, and the protocols of the service have no provider | Correct the manifest, build again |
| A protocol is listed by two services or twice by one | Two `provides` items with the same `protocol` | The protocol has no provider, the service manager logs it, and the services still start | Remove one of the items |
| A package's service manifest is longer than 16384 bytes | The install service does not check the size at install, and returns at most that to the service manager | The package installs, the service manager logs `service <name>: no manifest: <result>` at each read, and the service never runs | Keep the manifest below 16384 bytes |
| A package's service manifest cannot be read or is invalid when the service manager reads the packages again | A failed `ServiceManifest` call for it, or a manifest that does not parse | The service counts as removed: a running one is stopped and its protocols are withdrawn. A later read that works starts it again. | Correct the package, or read again |
| A driver manifest is invalid | A violation of its key rules, or a service key in it | Logged, and the driver is never bound to a device | Correct the file |
| The root has a driver of a name that the boot image has | Same `name` in both | The boot image's driver is used, the root's is not, and the device manager logs it | Rename the driver |
| A program manifest is invalid | A violation of its key rules, or an `app_id` that is a service's | The service manager registers no permissions for it. The process manager counts it as no manifest, so `binary` and `spawned_by` are not checked for a caller that holds `system.identity.set`. | Correct the file |
| A manifest is longer than 64 KiB | The process manager reads at most that | For the manifests of the system the copy in the boot image is used when it has one, which has no limit, and otherwise the manifest counts as none: its `namespace` is not applied and a program manifest does not restrict naming the app ID. The manifest of an installed driver, and the `manifest.yaml` and the service files of an installed package (not the `manifest.yaml` of a build, which [Namespaces of a process](../processmgr/namespaces.md) says is read with one read of at most 32768 bytes), are only read from the root file system, so the process of such a driver or package service does not start. | Keep manifests below 64 KiB |
| A namespace entry is not valid | An entry that [Namespace entries](reference.md#namespace-entries) lists | The process manager does not start the process and returns the status of the entry | Correct the entry |
| A package is refused | Its service manifest, driver manifest or grant list is invalid, or breaks the rules for packages | The install fails with `INVALID_ARGS` | Correct the package |
| The Cargo metadata is invalid | A key, `kind`, `image`, `runtime` or `editions` value that xtask does not know, or a missing `image` | The build fails and names the package | Correct the metadata |
| The storage profiles are invalid | Any other shape than the file allows | The device manager logs it and the default cache policy applies | Correct the file |

## Security considerations

- The manifests of the system are part of the image, so a manifest has the integrity of the image. The service manager hands the broker its own manifest in a memory object sealed against writes, and the broker uses the manifest only from an object that is write-sealed and without the `WRITE` right.
- A manifest decides what a process may do, so each parser narrows what a kind may ask: a service, program or driver manifest cannot list `system.log_sources.create`, a service or driver manifest no `user` permission, and a program manifest only the scopes `system`, `admin` and `user` and at most 32 names.
- The manifest of a package is untrusted. Its service has the package's app ID, protocols named under the package's ID, and a binary that starts with the package's folder, which the process manager checks again, once normalized, when it spawns the service. It has no boot handles and, at install, no scoped permission. An installed driver has the package ID as its name and folder, needs neither `bus` nor `ioports`, matches only the four forms of [Installed drivers](reference.md#installed-drivers) (a PCI function's vendor and device, with its subsystem and revision, and a USB interface's vendor, product and interface number), is never chosen for a device of the classes HID, mass storage and hub, and must be installed for every user. `parse_driver` itself refuses of the permissions only `system.log_sources.create` and the `user` scope. The rule that an installed driver asks for no `admin` permission and for no `system` permission but `system.permissions.request` and `system.filesystems.mount` is enforced by the install service alone, at install.
- The rules on `admin` names and the twelve reserved names are in `check_grant`, which grant lists and program manifests go through. The parsers of service and driver manifests refuse only `system.log_sources.create` and the `user` scope, and the broker's `GrantSystem` accepts any name that it knows of the scopes `system`, `admin` and `user`. A system service or driver manifest that lists `admin.settings.write`, which is reserved, is therefore read and registered.
- A program manifest cannot take the app ID of a service, and `system.cli` and the `system.driver.` prefix cannot be named by one. A grant list can only be that of a system app, and an update of the app may not change its set of names. The grant list of a greeter holds no `admin` permission and no `user` permission but `user.power.control`. Neither a grant list nor a program manifest registers one of twelve reserved names, among them `user.full_disk.access` and `admin.settings.write`.
- A program manifest that is invalid is not refused by the process manager but counts as none, which relaxes the checks for a caller that holds `system.identity.set`.
- The limits of the YAML reader, 16 MiB of size and 32 levels of nesting, bound the size of the tree and the recursion that a hostile file can cost.

## Considerations

**Which manifests list which permissions.** No manifest may list `system.log_sources.create`. A comment of the parser says that the service manager uses the permission without a manifest, and the service manager does connect to `mikros.log.Sources` through the log service's provider channel, without the directory's permission check, while the log service lists the permission as the one that its `mikros.log.Sources` protocol needs. A system service's manifest lists no `user` permission because only program manifests and grant lists may grant those, and a driver manifest refuses them too.
