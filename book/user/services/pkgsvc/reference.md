---
title: Install service reference
description: Every method of mikros.packages.Installer with its access rule and errors, the message types, the limits and constants, the statuses of file system errors, and the permissions the service asks for.
---

## Overview

The install service serves `mikros.packages.Installer`, 13 methods and no events, on every connection that the service manager forwards, and `mikros.fs.Node` on the folders that `Open` and `Commands` hand out, which [Install service package folder](package-folder.md) and [Install service commands](commands.md) list. [Install service](index.md) describes how it works. The ordinal of a method is the number after `@` in its MIDL file, and every method returns a value of `mikros.base.Status` as its error.

In the rows `Access`, `Request` is a call of the broker's `Request` for the identity of the caller, with the reason given, which allows only the decision `ALLOWED`: a broker that cannot be reached, an error and any other decision count as not allowed, and a reason of more than 256 bytes cannot be sent and counts so too ([Permission broker](../permbroker/reference.md)). The caller's `app_id` and `user` are those of the identity that the service manager forwarded. A status named `the status of a file system error` is one of the table under Types. Every error of a call that reads the root file system can also be `OUT_OF_RANGE`, for a file of more than 1 MiB, `INTERNAL`, for a lock of the service that a failed thread poisoned, and `NO_RESOURCES`, for a channel that cannot be made.

## Operations

### `Installer.Inspect`

```text
Inspect(package: client_end<mikros.fs.Node>) -> (manifest: vector<u8, 32768>) error Status
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `package`, the `Node` of a package file. The service reads it with `GetAttributes` and `Read`. |
| Access | None. Policy file: `public`. |
| Blocks | On each read of the package file, with no time limit. |
| Effects | None. The reply is the package's `manifest.yaml`. |

| Error | Returned when | State after |
|---|---|---|
| `IO` | A read of the package file fails or returns nothing, or the file is shorter than its 32-byte header. | Unchanged. |
| `INVALID_ARGS` | The package breaks a rule of [the checks of a package](installing.md#what-is-checked-of-a-package), or its manifest is longer than 32768 bytes. | Unchanged. |

### `Installer.Install`

```text
Install(package: client_end<mikros.fs.Node>, components: vector<string<255>, 32>, dependency: bool, dev: bool, commands: vector<string<255>, 32>) -> () error Status
```

Ordinal 2.

| Field | Value |
|---|---|
| Parameters | `package`, as for `Inspect`. `components`, the paths in the package of the optional components to install, each of which must be a path in the manifest's `components`. `dependency`, to record the package as installed only because others need it. `dev`, to write `include/` too, for the components as well. `commands`, the names of the package's commands that it takes over from other packages that have them. |
| Access | Data-dependent. For the package, and for each component that is installed with it, that goes for every user (its `install` is `global`, which is the default): one `Request` of `admin.packages.install` for all of them, with the reason `install <name> (<id>), ... for every user`, asked while no lock is held. Nothing is asked for a package that goes for the caller's user. Policy file: `data-dependent:pkgsvc::service::install::install`. |
| Blocks | On the reads of the package file, on the question, with no time limit, on the lock of another change, and on each call to the root file system, the subvolume management and the services of the call. |
| Effects | Each package and component is written into a subvolume next to its place, which takes its place, and its record, its commands, its boot list entry, its services and its settings follow ([Install service installing and updating](installing.md#writing-a-package)). The left-out components are kept and the kept libraries cleaned. Packages are written one after the other, and an error leaves those written. |

| Error | Returned when | State after |
|---|---|---|
| `IO` | The package cannot be read or is shorter than its header, a component is shorter than its header, or a call to a service does not complete. | Unchanged before the first write. After it, what was written stays. |
| `INVALID_ARGS` | The package or a component breaks a rule of the checks; a name in `components` is not a path in the manifest's `components`; the ID of a component does not start with the package's ID and a dot; the driver, a service manifest or a grant list is refused; `installable` is `false`; a file of the package cannot be read as it is checked or written. | As above. |
| `NOT_FOUND` | The package goes for the caller's user and the accounts service does not list the user, user 0 included; a package in `needs` has no installed version in its range, among those for every user, the caller's user's and those this install brings. | As above. |
| `ALREADY_EXISTS` | A name in `bins` is a file in `system/bin`, or the ID is installed, as a package of any kind, in the other scope: for a package for every user in the caller's, for one for the caller's user for every user. | As above. |
| `ACCESS_DENIED` | The package, or a component that is not optional, goes for every user and is not granted: the question was not allowed, or the second plan found a package that the first did not. | Nothing written by this call. |
| `NOT_SUPPORTED` | The root file system has no subvolume management. | Folders above the package may be made. |
| The status of a file system error | A step of the write fails, as the table under Types maps it. | The packages written before stay. The package of the step stays as it was, unless the step is after its swap. |
| The status of a service | The call to the boot attempts service for a driver fails, with its status or that of the directory. | The driver is installed and its boot list written. |

### `Installer.Remove`

```text
Remove(id: string<128>, global: bool, keep_data: bool) -> () error Status
```

Ordinal 3.

| Field | Value |
|---|---|
| Parameters | `id`, the ID of the installed package, which is not checked to be a package ID. `global`, true for the package for every user and false for the caller's user. `keep_data`, to keep the values of its settings and the folders of the app, for the package and its components and not for the packages that the removal brings with it. |
| Access | Data-dependent. For a package for every user, one `Request` of `admin.packages.install` with the reason `remove <name> (<id>) for every user`; the same for each component for every user of a package for one user. Nothing is asked for a package of the caller's user, nor for a package that is removed only as a dependency. The question is asked while no lock is held. Policy file: `data-dependent:pkgsvc::service::remove::remove`. |
| Blocks | On each question, with no time limit, on the lock of another change, and on the calls to the root file system, the accounts service and the subvolume management. |
| Effects | The package and its components are deleted, then the packages installed only as dependencies that nothing needs, then the kept libraries that nothing needs, as [Install service removals](removing.md) says. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_FOUND` | `global` is false and the accounts service does not list the caller's user, or no app, library or driver of that ID is installed in the scope. | Unchanged. |
| `BAD_STATE` | Another installed package, of any user, names `id` in its `needs`. | Unchanged. |
| `ACCESS_DENIED` | `global` is true and the question was not allowed. | Unchanged. |
| The status of the accounts service | It cannot be reached, or fails: the plan of every `Remove` lists the users. | Unchanged. |
| Another status | A step failed: a file system error as the table under Types maps it, `NOT_SUPPORTED` when there is no subvolume management, or the status of a service. | The steps before it are done, as [Install service removals](removing.md#the-steps-of-one-deletion) says. |

### `Installer.List`

```text
List(after: string<128>) -> (packages: vector<PackageInfo, 64>) error Status
```

Ordinal 4.

| Field | Value |
|---|---|
| Parameters | `after`, the ID of the last package of the previous reply, or empty for the first page. |
| Access | None. Policy file: `public`. |
| Blocks | On the root file system and the accounts service. |
| Effects | None. The reply holds the installed packages whose IDs sort after `after`, those for every user and, for a caller that is not user 0, those of the caller's user, sorted by ID, at most 64. A page of fewer than 64 is the last. `owner` is the ID of the package that owns a component, and empty otherwise. A package whose `name` is over 128 bytes, or whose version text is over 64, cannot be encoded: a reply that holds it is not sent, and the call is never answered. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_FOUND` | The caller is not user 0 and the accounts service does not list the caller's user. | Unchanged. |
| Another status | The root file system or the accounts service fails. | Unchanged. |

### `Installer.CreatePublic`

```text
CreatePublic() -> () error Status
```

Ordinal 5.

| Field | Value |
|---|---|
| Parameters | None. The folder is that of the caller's own app ID. |
| Access | Data-dependent: the caller's own app, not a portable one, not an ID that starts with `system.`, installed as an app for every user or for the caller's user. Policy file: `data-dependent:pkgsvc::service::public::create`. |
| Blocks | On the root file system, the accounts service, the app numbers of the broker and the subvolume management. |
| Effects | A subvolume `public/<id>` owned by user 0, with the access list and the default list of [Install service public folders](public-folders.md). |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The caller is a portable app, has an ID that starts with `system.` or is not a package ID, or is not installed as an app for the scope. | Unchanged. |
| `ALREADY_EXISTS` | `public/<id>` opens as a folder, or the subvolume management says it exists. | Unchanged. |
| `NOT_FOUND` | The caller is not user 0 and not installed for every user, and the accounts service does not list the user. | Unchanged. |
| `NOT_SUPPORTED` | The root file system has no subvolume management. | Unchanged. |
| Another status | The app numbers, the creation of the subvolume, `SetOwner` or `SetAcl` fails. | A subvolume that was made is deleted again. |

### `Installer.CommandOwner`

```text
CommandOwner(name: string<255>, user: u32) -> (id: string<128>) error Status
```

Ordinal 6.

| Field | Value |
|---|---|
| Parameters | `name`, a command. `user`, the user whose view of the commands is meant. |
| Access | The caller's app ID is `system.processmgr`. Policy file: `data-dependent:pkgsvc::service::commands::command_owner`. |
| Blocks | On the root file system and the accounts service. |
| Effects | None. The reply is the ID of the package that owns `name` for `user` ([Install service commands](commands.md#commandowner)). |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The caller is not the process manager. | Unchanged. |
| `NOT_FOUND` | No package has the command in the scopes that `user` sees, or `user` is not 0 and the accounts service does not list it. | Unchanged. |
| Another status | The root file system, the owners file or the accounts service fails. | Unchanged. |

### `Installer.Commands`

```text
Commands(server: server_end<mikros.fs.Node>) -> () error Status
```

Ordinal 7.

| Field | Value |
|---|---|
| Parameters | `server`, the end on which the folder is served. |
| Access | The caller's app ID is `system.processmgr`. Policy file: `data-dependent:pkgsvc::service::commands::commands`. |
| Blocks | No. |
| Effects | A thread serves the folder of commands on `server` with the rights `READ` and `EXECUTE`, until the client closes it ([Install service commands](commands.md#the-commands-folder)). The root file system is not used by the call. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The caller is not the process manager. | `server` is closed. |

### `Installer.Open`

```text
Open(package: client_end<mikros.fs.Node>, server: server_end<mikros.fs.Node>) -> (manifest: vector<u8, 32768>) error Status
```

Ordinal 8.

| Field | Value |
|---|---|
| Parameters | `package`, the `Node` of a package file, read by the service for as long as the folder lives. `server`, the end on which the files of the package are served. |
| Access | The caller's app ID is `system.processmgr`. Policy file: `data-dependent:pkgsvc::service::open_package`. |
| Blocks | On the reads of the package file, with no time limit. |
| Effects | A thread serves the root of the package on `server`, read and execute ([Install service package folder](package-folder.md)). The root file system is not used. The reply is the package's `manifest.yaml`. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The caller is not the process manager. | `package` and `server` are closed. |
| `IO`, `INVALID_ARGS` | As `Inspect`. | `server` is closed. |

### `Installer.OpenPublic`

```text
OpenPublic(id: string<128>, server: server_end<mikros.fs.Node>) -> () error Status
```

Ordinal 9.

| Field | Value |
|---|---|
| Parameters | `id`, the ID of the app. `server`, the end on which the folder is served. |
| Access | `Request` of `admin.public.write`, with the reason `write to the public folder of <id>`. Policy file: `data-dependent:pkgsvc::service::public::open`. |
| Blocks | On the question, with no time limit, and on the root file system. |
| Effects | `public/<id>` is opened as a folder on `server` with `READ` and `WRITE`, through the service's own connection, not bound to the caller. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `id` is not a package ID. | `server` is closed. |
| `ACCESS_DENIED` | The question was not allowed, or the file system refuses. | `server` is closed. |
| `NOT_FOUND` | `public/<id>` does not exist. | `server` is closed. |
| Another status | The root file system fails. | `server` is closed. |

### `Installer.Services`

```text
Services(after: string<255>) -> (services: vector<PackageService, 64>) error Status
```

Ordinal 10.

| Field | Value |
|---|---|
| Parameters | `after`, the name of the last service of the previous reply, or empty. |
| Access | The caller's app ID is `system.servicemgr`. Policy file: `data-dependent:pkgsvc::service::services::list`. |
| Blocks | On the root file system. |
| Effects | None. The reply holds the services of the installed packages for every user, named `<id>.<key>`, whose names sort after `after`, in the order of the names, at most 64, each with the package's ID as `app_id`. A name over 255 bytes cannot be encoded: a reply that holds it is not sent, and the call is never answered. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The caller is not the service manager. | Unchanged. |
| Another status | The root file system fails. | Unchanged. |

### `Installer.ServiceManifest`

```text
ServiceManifest(name: string<255>) -> (manifest: vector<u8, 16384>) error Status
```

Ordinal 11.

| Field | Value |
|---|---|
| Parameters | `name`, a service as `Services` names it. |
| Access | The caller's app ID is `system.servicemgr`. Policy file: `data-dependent:pkgsvc::service::services::manifest`. |
| Blocks | On the root file system. |
| Effects | None. The reply is the service manifest file of the package, as it is stored. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The caller is not the service manager. | Unchanged. |
| `NOT_FOUND` | No installed package for every user has a service of that name. | Unchanged. |
| `INVALID_ARGS` | The file is longer than 16384 bytes. | Unchanged. |
| Another status | The root file system fails, or the file is over 1 MiB. | Unchanged. |

### `Installer.AddComponent`

```text
AddComponent(id: string<128>, component: string<255>) -> () error Status
```

Ordinal 12.

| Field | Value |
|---|---|
| Parameters | `id`, the installed package. `component`, the ID of a component that an install left out. `id` is not checked to be a package ID, and the caller's app ID is not compared with it. |
| Access | `Request` for the caller of `admin.packages.install`, with the reason `install <name> (<id>) for every user`, when the component goes for every user, and of `user.components.install`, with the reason `install the component <name> (<id>)`, when it goes for the caller's user, asked while no lock is held. Policy file: `data-dependent:pkgsvc::service::components::add`. |
| Blocks | On the question, with no time limit, on the lock of another change, and on the file system calls. |
| Effects | The kept file of the component is installed as a package, owned by `id`, and deleted, as [Install service components](components.md) says. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `component` is not a package ID; the kept file is not a valid package, or its ID does not start with the ID of `id` and a dot; a check of the package fails. | Unchanged. |
| `NOT_FOUND` | `id` is not installed for every user or for the caller's user, the accounts service does not list the caller's user, or there is no readable kept file of the component. A package in `needs` is not installed. | Unchanged. |
| `ALREADY_EXISTS` | The component is recorded as installed, or the ID is installed in the other scope, or a name in its `bins` is a file in `system/bin`. | Unchanged. |
| `ACCESS_DENIED` | The question was not allowed. | Unchanged. |
| Another status | The file system or a service fails, or the kept file is shorter than its header (`IO`). | As for `Install`. |

### `Installer.InstallComponent`

```text
InstallComponent(id: string<128>, package: client_end<mikros.fs.Node>) -> () error Status
```

Ordinal 13.

| Field | Value |
|---|---|
| Parameters | `id`, the installed package. `package`, the file of a component, read whole into memory, at most 1 GiB (`PACKAGE_MAX`). `id` is not checked to be a package ID, and the caller's app ID is not compared with it. |
| Access | As `AddComponent`. Policy file: `data-dependent:pkgsvc::service::components::install_given`. |
| Blocks | As `AddComponent`, and on the reads of the file. |
| Effects | The component is installed as a package owned by `id`, or replaces its installed version, and its kept file, if there is one, is deleted. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | The size of the file is over `PACKAGE_MAX`, or the errors of `AddComponent`. | Unchanged. |
| `IO` | A read of the file fails, or it is shorter than the 32-byte header. | Unchanged. |
| `NOT_FOUND`, `ALREADY_EXISTS`, `ACCESS_DENIED` | As `AddComponent`, except that an installed component is not `ALREADY_EXISTS`. | Unchanged. |
| `BAD_STATE` | A version of the component that is the same or newer is installed in its place. | Unchanged. |
| Another status | The file system or a service fails. | As for `Install`. |

## Types

### The messages

| Type | Fields |
|---|---|
| `PackageInfo` | `id` (`string<128>`), `kind` (`string<16>`: `app`, `library` or `driver`), `version` (`string<64>`, empty for none), `name` (`string<128>`), `global` (`bool`, true for a package for every user), `owner` (`string<128>`, the owner of a component, else empty). |
| `PackageService` | `name` (`string<255>`, `<id>.<key>`), `app_id` (`string<128>`, the package's ID). |

### Limits and constants

| Name | Value | Meaning |
|---|---|---|
| Package ID | 128 bytes | The longest ID of a package, and the bound of the strings that carry one. |
| `components` and `commands` of `Install` | 32 strings of 255 bytes | The bound of the MIDL vectors. A longer one is not sent, and one that arrives is invalid. |
| `MANIFEST_MAX` | 32768 bytes | The longest manifest that `Inspect` and `Open` return, `INVALID_ARGS` beyond. |
| Service manifest | 16384 bytes | The longest that `ServiceManifest` returns, `INVALID_ARGS` beyond. |
| `LIST_MAX` | 64 packages | One page of `List`. |
| `SERVICES_MAX` | 64 services | One page of `Services`. |
| `ENTRIES_MAX` | 32 entries | One reply of `ReadDirectory` on the package folder and the commands folder. |
| `FILE_MAX` | 1048576 bytes | The longest file that the service reads: the records, the owners, a manifest, a boot list, a grant list. `OUT_OF_RANGE` beyond. |
| `IMAGE_MAX` | 67108864 bytes | The longest file that is read for its `DT_NEEDED` entries. A longer file gives no names. |
| `PACKAGE_MAX` | 1073741824 bytes | The longest component file of `InstallComponent`. |
| Pieces | 32768 bytes | The size of a read of a package file, a read of a file of the root file system and a write to it. |
| `WAIT` | 10 seconds | How long a connection or a call to the settings service waits. |
| Settings file name | 64 bytes | The longest path of a file handed to the settings service. |
| Settings files | 64 files | The most in one `RegisterSchema`. |
| Settings name, icon | 256 bytes each | The name is cut to it, and a longer icon is dropped. |
| Settings file | 1048576 bytes | The longest file handed over. |
| A reason of a question | 256 bytes | The bound of the broker's `reason`. |
| Name of a command | letters `a` to `z`, digits, `.`, `_`, `+`, `-` | A command starts with a letter or digit. |

### The permissions

| Permission | Asked for |
|---|---|
| `admin.packages.install` | A package or component for every user, in `Install`, `Remove`, `AddComponent` and `InstallComponent`. |
| `user.components.install` | A component for the caller's user, in `AddComponent` and `InstallComponent`. |
| `admin.public.write` | `OpenPublic`. |

### The statuses of the file system

The calls to the root file system and the subvolume management return a `mikros.fs.Error`, which the service turns into a status. A call that does not complete is `IO`.

| `mikros.fs.Error` | Status |
|---|---|
| `NOT_FOUND` | `NOT_FOUND` |
| `EXISTS` | `ALREADY_EXISTS` |
| `ACCESS_DENIED`, `READ_ONLY` | `ACCESS_DENIED` |
| `NO_SPACE` | `NO_RESOURCES` |
| `INVALID`, `NAME_TOO_LONG` | `INVALID_ARGS` |
| Any other | `IO` |

A connection to the root file system fails with the status of the directory, with the status of the error of `GetRoot` as the table maps it, or with `IO` when the call does not complete. A connection to the subvolume management fails with `NOT_SUPPORTED` for any status of the directory, and with `IO` when the call does not complete.
