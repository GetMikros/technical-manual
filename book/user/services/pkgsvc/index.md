---
title: Install service
description: The install service installs, updates and removes packages on the root file system and answers what is installed. This page covers its model, start-up, concurrency, invariants, failures and security.
---

## Overview

The install service, `pkgsvc`, installs, updates and removes packages, the `.mika` files, on the root file system, and tells the rest of the system what is installed: the packages, the commands they have, the services they run and the files of a package that is run from its file. It serves `mikros.packages.Installer`, 13 methods, on every connection that the service manager forwards, and `mikros.fs.Node` on the two kinds of folder that it hands out, which [Install service commands](commands.md) and [Install service package folder](package-folder.md) describe. It is an on-demand service: the first connection starts it.

It keeps no copy of what is installed. Every answer is read from the root file system, from the subvolumes of the packages and from a few files of its own ([Install service records and files](records.md)). It depends on the root file system and its subvolume management, the accounts service, the [permission broker](../permbroker/index.md), the boot attempts service ([bootsvc](../bootsvc/index.md)), the service manager and the settings service. The methods are in the [reference](reference.md).

## Model

### The parts

| Part | Holds | Page |
|---|---|---|
| Installing | `Inspect`, `Install`, the checks, the write into a new subvolume and its replacement, the questions to the broker | [Install service installing and updating](installing.md) |
| Components | Packages inside a package, the optional ones that an install leaves out, `AddComponent`, `InstallComponent` | [Install service components](components.md) |
| Removing | `Remove`, the questions, the packages that were there only for others | [Install service removals](removing.md) |
| Places | Where each kind of package lives, the kept versions of libraries | [Install service places and kept libraries](places-and-kept-versions.md) |
| Package parts | The services, the driver and the boot list, the grant list and the settings schema of a package | [Install service package parts](package-parts.md) |
| Commands | Which package owns a command, the folder of commands | [Install service commands](commands.md) |
| Package folder | `Open`: the files of a package, served as a folder | [Install service package folder](package-folder.md) |
| Public folders | `CreatePublic`, `OpenPublic` | [Install service public folders](public-folders.md) |
| Records and files | The files in `state/pkgsvc`, the lock for changes, the connection to the root file system | [Install service records and files](records.md) |

### Who calls it

| Caller | Calls |
|---|---|
| The `pkg` program | `Inspect`, `Install`, `Remove`, `List`. |
| The process manager | `Commands`, `Open`, `CommandOwner`: the only caller that these three accept. |
| The service manager | `Services` and `ServiceManifest`: the only caller that they accept. `List`, to find the drivers and the owners of packages. |
| The log service, and the library of commands | `List`. |
| An installed app, through the C library | `CreatePublic` for its own app, `OpenPublic`, `AddComponent` and `InstallComponent` for its own app ID. |

### Calls it makes

The connections of the first eight rows go through the service directory, as `Directory.Connect`, with no deadline unless the table says one.

| To | Protocol and instance | Calls | Needs the permission |
|---|---|---|---|
| The root file system | `device.filesystem`, instance `root`: `Filesystem` and then the `Node` of its root, with `READ`, `WRITE` and `EXECUTE` | `GetRoot`, then the node calls of [Install service records and files](records.md#the-root-file-system) | `system.filesystems.mount` |
| Its subvolume management | `device.subvolumes`, instance `root`: `mikros.fs.btrfs.Subvolumes` | `Create`, `Snapshot`, `Delete`, `SetReadOnly` | `system.subvolumes.manage` |
| The accounts service | `mikros.session.Accounts` | `ListUsers` | None |
| The permission broker | `mikros.permissions.Broker` | `Request` | `system.permissions.request` |
| The app numbers of the broker | `mikros.permissions.AppNumbers` | `Number` | `system.permissions.read` |
| The boot attempts service | `mikros.boot.Attempts` | `StartTrying` | `system.boot_state.set` |
| The service manager | `mikros.service.PackageServices` | `ServicesChanged` | The directory lets only `system.pkgsvc` call it. |
| The settings service | `mikros.settings.Registry`, 10 seconds a call | `RegisterSchema`, `UnregisterSchema` | The registry accepts these two calls only from `system.pkgsvc`. |
| The client that gave a package | The `Node` of the package file | `GetAttributes`, `Read`, `GetMemoryObject` | None |

### The manifest

| Key | Value | Effect |
|---|---|---|
| `name`, `binary` | `pkgsvc`, `/system/services/system.pkgsvc/pkgsvc` | The app ID is `system.pkgsvc`. |
| `start` | `on-demand` | The first connection to `mikros.packages.Installer` starts it. |
| `permissions` | `system.filesystems.mount`, `system.subvolumes.manage`, `system.permissions.read`, `system.permissions.request`, `system.boot_state.set` | Registered for the app ID. The manifest's comment gives them as: to reach the root file system and make the subvolumes of packages there, to ask the broker for the permissions that installs need, and to start a new try of the boot when the drivers loaded at boot change. `system.permissions.read` is for `AppNumbers.Number`. |
| `provides` | `mikros.packages.Installer`, with no permission | Every process can connect, and each method decides for itself. |
| `after`, `restart`, `namespace`, `boot_handles` | Not set | No dependency of its own, the default restart `never`, no namespace entry of its own and no boot handle. The service reaches the root file system through the service directory. |

The package is a service of the system image. It uses the Rust standard library: its metadata does not say `runtime = "rt"`. [The manifests](../../manifests/index.md) say what the keys mean and [Running and restarting services](../../servicemgr/supervisor.md) how an on-demand service is started and what happens when it ends. Its standard error goes to the [log service](../logsvc/index.md).

## Behavior

### Start-up and connections

```mermaid
flowchart TD
    A["process starts"] --> B{"PROVIDER handle, id 0"}
    B -- "missing" --> X["message on standard error, exit with the failure code"]
    B --> C{"duplicate the directory handle"}
    C -- "fails" --> X
    C --> D["wait for Provider.Connect"]
    D --> E{"protocol is mikros.packages.Installer, no instance"}
    E -- "no" --> F["drop the server end, which closes the connection"]
    E -- "yes" --> G["start a thread for the connection"]
    G --> D
    D -- "a request that is not Connect, or the channel fails" --> H["exit with the success code"]
```

The service has no code for `TERM` or for a shutdown. It runs until the service manager ends the process, or until the provider channel fails, when `main` returns and ends the process, whatever the threads of the connections are doing.

The service connects to nothing at start. The root file system and its subvolume management are connected to when a request first needs them, and kept. A failed connection is tried again by the next request that needs it, but a connection that was made and later broke is never made again ([Failure modes](#failure-modes)). `Inspect`, `Open` and `Commands`, when they are called, use neither.

Each connection has a thread of its own, which reads a request, serves it and replies, one request after the other. A connection never serves two requests at once, and a client that waits for a long call, such as a question to the broker, holds only its own thread. There is no limit on the connections or the threads: any process can connect, and each `Open`, `Clone` or `Restrict` on a handed-out folder starts another thread ([Install service package folder](package-folder.md)).

### One change at a time

Every change of what is installed runs while one lock is held: `Install`, `Remove`, `AddComponent` and `InstallComponent`. `Install`, `AddComponent` and `InstallComponent` take it after their checks and their question and release it when the call ends, and `Remove` takes it for each plan and releases it before each question. Reads, such as `List`, `Services` and the folder of commands, do not take it, so they can see a change half done. [Install service records and files](records.md#the-lock-for-changes) has the rule for what is written under it.

### Asking the broker

The service asks the broker's `Request` for the identity of the caller, which the service manager forwarded with the connection, and not for its own. A permission is allowed only when the answer is `ALLOWED`. A broker that cannot be connected to, an error, a call that fails, and any other decision all count as not allowed, and the method returns `ACCESS_DENIED`. `Request` has no time limit: while an administrator or a user is asked, the call waits and so does the thread of the connection. The lock for changes is never held during a question, and `Install`, `Remove`, `AddComponent` and `InstallComponent` check again after the answer, as [Install service installing and updating](installing.md#asking-and-checking-again) and [Install service removals](removing.md#questions-and-plans) describe.

The text of a question is `install <packages> for every user` or `remove <name> (<id>) for every user`, with the `name` and `id` of the manifest of each package, or `write to the public folder of <id>`, or `install the component <name> (<id>)`. The reason of `Request` is a string of at most 256 bytes. A longer text cannot be sent, the call fails, and that counts as not allowed.

## Implementation

The package has one binary. The modules `place`, `records`, `commands`, `kept` and `settings` hold the rules that are plain data and text and are built on the host too. The module `service` is built only for Mikros and holds the rest. `service::mod` has the start, the connection loop, the shared state `Shared`, the broker question `request` and the check of a package (`open`, `check`, `Given`). `files` has `Root`, `Txn` and `Subvolumes`, and the lookups in the accounts service. `install`, `remove`, `components`, `kept`, `list`, `public`, `commands`, `package`, `services`, `drivers`, `grants` and `settings` hold the methods and their parts, as the pages above say.

`Shared` holds three mutexes: the directory client, the root file system and the subvolume management, the last two as an `Option` that is filled when first needed. The directory mutex is held for the length of a connect, and for the length of the lookups in the accounts service, never during a question or a call to the root file system. `Root` serializes its `Open` calls on the root node with a mutex, and each node that returns is a channel of its own. `Subvolumes` has one mutex, so its calls go one at a time. The lock for changes is `Root.changes`.

`Given` is a package that a client gave: a `Node` that the service reads with `Read` in pieces of at most 32768 bytes, and whose size comes from `GetAttributes`. Every read waits without a time limit.

## Invariants

- A package's subvolume is never seen half written: its files are written into a new subvolume next to it, which takes its place in one step.
- The files `records` and `commands` hold either the old text or the new, and are written only while the lock for changes is held.
- Two changes of what is installed never run at once.
- A driver is never installed for one user.
- The ID of an installed component starts with its owner's ID and a dot.

Deliberately absent: a check that an `Install` brings a newer version than the installed one (`InstallComponent` makes it), a rollback of an install that fails after it wrote the first package, a limit on connections, threads or the size of a package, a deadline on a call to the client's file server or to any service but the settings service, and a signature check: the package's `signature` key only names a file that the content checksum leaves out.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The service does not start | The `PROVIDER` handle is missing, or the directory handle cannot be duplicated | The process ends with the failure code. The manifest has no `restart`, and an on-demand service that ended is `Idle`, so the next connection starts it again. | The next connection. |
| The root file system is missing | `device.filesystem` has no `root` instance yet, or the connection fails | The methods that need the root fail with the status of the directory, or `IO`. `Inspect`, `Open` and `Commands` still work. | The next request tries again. |
| The connection to the root file system broke | The file system server ended after the service connected | Every call through the connection fails with `IO`, for ever. | Restart the service, which makes new connections. |
| No subvolume management | `device.subvolumes` is not provided, as on a root without subvolumes | `Install`, `Remove` and `CreatePublic` fail with `NOT_SUPPORTED`. The connection is tried again by the next request. | Use a root with subvolumes. |
| The accounts service is missing | It does not run, or does not know the user | A request for the caller's own scope fails with `NOT_FOUND`, `IO` or the status of the directory. `Remove` needs the users for every call. | The accounts service answers. |
| The broker is missing or refuses | It does not run, does not answer, or the answer is not `ALLOWED` | `ACCESS_DENIED` for what needs a question. | The broker answers `ALLOWED`. |
| A write step fails in an install | The file system is full, a call fails, or the client's file server fails | The new subvolume is deleted and the old package stays. | Repeat the call. |
| A step fails after the package is replaced | The records, the owners of commands, the boot list, `StartTrying`, a component, the kept components or the cleaning of kept libraries fail | The call returns the error, and the new package stays installed. The steps after it are skipped. | Repeat the call, which replaces the package again. |
| A removal fails halfway | A subvolume cannot be deleted or a later step fails | The packages whose steps ran are gone. The records of a package whose `delete` stopped early stay. | Repeat `Remove`. |
| A change is cut short | The service ends during a change | A subvolume `.new-<name>` may stay. Files of the records may stay as `records.new` or `commands.new`. | The next install of the same name deletes the subvolume first. The next write replaces the `.new` file. |
| A call to the settings service or to the service manager fails | The service does not answer, refuses, or takes more than 10 seconds (settings) | The failure is written to standard error. The install or removal does not fail. | The next install or removal of the package registers again. |
| A package has a name or version that does not fit a reply | `name` over 128 bytes or the version text over 64 bytes in `PackageInfo`, a service name over 255 bytes in `PackageService`: the manifest bounds none of them | The reply that holds it cannot be encoded and is never sent. A `List` or `Services` that reaches it is not answered, and a caller that waits with no deadline waits for ever. | Remove the package, or install a version that fits. |
| The client does not answer | The file server of the package, or the process that gave it, stops reading or answering | The thread of the connection waits for ever. During an install it holds the lock for changes, so every change of every user waits. | The client answers, or closes its file. |

## Performance

A call that lists or looks up installed packages reads their manifests from the root file system each time: `List` reads one for each package and the folder of commands reads one for each package of the scope at each `Open` and `ReadDirectory`. `Remove` reads the manifest of every package of every user. The update of a global library, and each change while a kept version exists, read every file of every installed package up to 64 MiB, to find the libraries that programs name ([Install service places and kept libraries](places-and-kept-versions.md#cleaning)). A package is read through the client's node in pieces of 32768 bytes, a round trip each, and written through `Write` calls of the same size. The `Open` calls on the root node go one at a time.

## Security considerations

- Every process can connect. What a method needs is decided by the method, from the app ID and the user of the identity that the service manager forwarded, which a request cannot change.
- Installing or removing for the caller's own user asks no one: any process of a user can install any package for that user, and remove one of its user's. A global install, removal or component asks the broker for `admin.packages.install`.
- `Open`, `Commands` and `CommandOwner` accept only the process manager, and `Services` and `ServiceManifest` only the service manager.
- `Inspect` and `List` are open to every process. `List` shows a caller the global packages and those of its own user, and no other user's.
- A package is untrusted. Its format and manifest are checked, its service manifests may not ask for a `system`, `admin` or `user` permission, a driver may ask for only two `system` permissions and no `admin` one, a grant list is refused, and a command may not take the name of a program in `/system/bin`. The content checksum covers the index of the package. A file is checked against its own `sha256` when the service reads it as a whole, as the write of an install does, and the package folder returns an uncompressed file as stored ([Install service package folder](package-folder.md#reading-files)).
- The `id` of `Remove`, `AddComponent` and `InstallComponent` is not checked to be a package ID. The paths it makes are checked by the root file system, which refuses `..` and an empty component.
- A package's `name` and `id` are in the text of the question that the broker shows, as the package author wrote them.
- `AddComponent` and `InstallComponent` take the app ID `id` as an argument and do not compare it with the caller's. The broker's decision about the caller is the only check: `user.components.install` for a component of the caller's user, `admin.packages.install` for every user.
- The connection that `OpenPublic` gives, and the one that the commands folder gives for a connection with no subject, is the service's own, not bound to the caller by `Restrict`.
- A client that gives a package file and stalls holds its connection's thread, and during an install the lock for changes too.

## Considerations

**A change is checked before the question and again under the lock.** A question can stay open for a long time, and another change may meanwhile change what is installed. The lock is therefore not held during it, the whole install is planned once, the question is asked for everything that goes for every user, and the plan is made again with the lock held. An answer covers only the packages that were asked for.

**A package is written next to where it goes, and swapped in.** The new files go into `.new-<name>` in the folder of the package. When the old version exists, the two are exchanged in one step and the old one is deleted, so the package is never half written.

**The settings hand-off cannot fail an install.** The settings service is told after the package is written, its failure is only written to standard error, and each call waits at most 10 seconds for a service that does not answer.

**A boot list change starts a new try of the boot.** The list is written and committed first, and then the boot attempts service is asked to start a new try, so that a boot that fails with the new list falls back.
