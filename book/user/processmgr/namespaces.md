---
title: Namespaces of a process
description: Each process sees a file system namespace that the process manager builds for it. This page explains the entries each kind of process gets, the /dev and /volumes directories, and portable apps.
---

## Overview

The process manager builds the namespace of every process it starts: a list of entries, each a path and a directory connection with rights, which the child receives in its startup transfer. It keeps a `Programs` value for the same namespace, which says where the programs below each entry come from, and resolves the paths of `Spawn` and `Exec` against it and against the `Programs` of the caller. It serves `/dev` and `/volumes` itself over `mikros.fs.Node`.

Until the root file system is published, every namespace is the boot file system as `/`, and `/dev`. From then on a namespace is built from a table of folders of the root file system, from tmpfs, and from the union, install and accounts services, and each entry is bound to the identity of the process with `Restrict`. The kind of process decides which entries it gets.

The folder grants and prompts that some entries carry are in [Permissions in the process manager](permissions.md). Starting a process, the startup transfer and the arguments are in [Launching and ending processes](launcher.md). The manifests that list entries are in [Manifests](../manifests/index.md).

## Model

### Entries, rights and programs

An entry has an absolute path, a connection to a directory, and rights that are a subset of `READ`, `WRITE` and `EXECUTE`. The connection has exactly the requested rights, never more than the table of the root file system allows.

`Programs` is a list of entry paths, each with an `Origin`. `find` returns the entry with the longest path that holds a path and the rest below it: `/` holds every path, and another entry holds its own path and the paths below it by whole components. The process manager keeps the `Programs` in the record of the process. A `Spawn` or `Exec` looks its program up in up to two `Programs`. The first is the new process's own, which is used for every path when the namespace was built for an installed app, a system app with a base copy, a portable app or a build, and otherwise, for a program that the device manager spawns, the `Programs` of the root file system with the installed drivers, which is used for paths under `/system` only. The second is the caller's, which decides when the first has no entry that holds the path (`NOT_FOUND`); any other error of the first is the result. [Launching and ending processes](launcher.md#loading-the-program) has the steps of the load.

| `Origin` | Meaning | A program below it |
|---|---|---|
| `None` | An entry that no program is looked up in: `/dev`, `/tmp`, `/system/tmp/<name>`, `/volumes`, the views and pending entries of folder grants, `/apps/<id>/cache`, the merged `/libraries` of a user and the views `/libraries/<id>` of kept versions. The merged `/libraries` falls back to the system's own `/libraries`, an entry with the origin `Dir`, when the user has no `libraries` folder or opening it fails, with a warning in the log. | `ACCESS_DENIED`. |
| `Folder` | A folder of the root file system at its real path, with the rights of the entry, from which nothing runs. | `ACCESS_DENIED`. |
| `Boot` | A directory of the boot file system. | Looked up in the boot file system. |
| `Dir` | A directory on a file system server, reached through a connection of the process manager's own with the entry's rights; `system` says whether the entry lies in the root's `/system`; `real` is the path of the entry in the root table, set for every entry that `entry` opens with `EXECUTE`, the live views and `/system/boot/efi` included, and for `/` of the root file system's `Programs`, and not set for the entries that are views or connections of other services (`/apps/<id>`, `/system/commands`, a portable app's package, `/system/drivers`). | Opened with `READ` and `EXECUTE` through that connection. |

`Programs` also answers four questions for the launcher:

- `real_path` gives the path on the root file system of the file a path names, when the entry is a `Dir` with a `real` path.
- `folder_of` gives that folder and the rights of the entry, for a `Dir` with a `real` path and for a `Folder`.
- `package_of` gives the app ID of the installed app whose package holds the file. A package lies below `/apps/<id>/`, below `/users/<user>/apps/<id>/package/`, or, for an ID that starts with `system.mikros.`, below `/system/apps/<id>/`; the ID must be valid and a path below the package must remain.
- `command_of` gives the command name when the path is a single name below `/system/commands`, the namespace has an entry at `/system/commands`, and no longer entry overlaps the path.

### The root table

`entry` opens a folder of the root table for a path and rights. The table is fixed, and the entry takes the longest root that holds the path.

| Root | Source on the root file system | Most rights |
|---|---|---|
| `/system` | `system` | `READ` `EXECUTE` |
| `/system/config` | `config` | `READ` `WRITE` `EXECUTE` |
| `/system/state` | `state` | `READ` `WRITE` `EXECUTE` |
| `/system/logs` | `logs` | `READ` `WRITE` `EXECUTE` |
| `/apps` | `apps` | `READ` `WRITE` `EXECUTE` |
| `/libraries` | `libraries` | `READ` `EXECUTE` |
| `/public` | `public` | `READ` `WRITE` |
| `/users` | `users` | `READ` `WRITE` `EXECUTE` |
| `/system/boot/efi` | The root of the EFI system partition's file system, once connected. | The rights it was connected with. |

On a live system (the word `live` on the kernel command line) `/system/config`, `/system/state`, `/system/logs` and `/users` are views of the union service: tmpfs's `live/config`, `live/state`, `live/logs` or `live/users`, writable, over the root's subvolume of that name, read only, with the rights `READ` `WRITE` `EXECUTE`. The root file system is then connected with `READ` and `EXECUTE` only.

| `entry` fails with | When |
|---|---|
| `ACCESS_DENIED` | The path is empty after trailing slashes are removed (so `/`), or overlaps `/@system`; or the rights exceed the maximum of the root. |
| `NOT_FOUND` | No root holds the path, or the folder does not exist and may not be made. |
| Another status | The file system server's error, mapped as in [Implementation](#implementation). |

A folder that does not exist is made, with its parents and mode `0o755`, only below `/system/config`, `/system/state`, `/system/logs` and `/users`, and only when the rights contain `WRITE`.

tmpfs gives the folders for `/tmp` and for the temporary folders of services and drivers. Each is made when missing and gets a budget, set with `SetBudget`: the budget of the process's user and app, and for `system.cli` that of the user.

| Path in the namespace | Directory of tmpfs |
|---|---|
| `/tmp` of an installed app, a program, a portable app or a build | `apps/<user>/<app ID>` |
| `/tmp` of `system.cli` | `cli/<user>` |
| `/system/tmp/<name>` of a service, `<name>` being its app ID without `system.` | `system/<name>` |
| `/system/tmp/<app ID>` of a driver | `drivers/<app ID>` |

All have `READ` and `WRITE`.

### What each kind of process gets

The kind comes from the app ID the namespace is built for and the user. For a command, that app ID is not always the process's own: a command of a package gets the package app's namespace, plus an entry for the folder of its spawner's that holds its working folder, at its real path and with the rights of the entry it lies in, unless the namespace has an entry at that path. A command of the system keeps the namespace of the app that started it, and its own app ID names it elsewhere. A portable app or a build that starts a binary that is a command of the system, by its path in the system, gets no namespace for it: the namespace is built for the portable app's ID, which has no installed package, and the start fails with `NOT_FOUND`. A command reached through `/system/commands` is another case: the install service names its owning package, and the namespace is that package's. Every namespace ends with `/dev`.

**Before the root file system.** `/` is the boot file system with `READ` and `EXECUTE`, and `/dev`. Nothing is bound to the process.

**The service manager** (the one init asked for). `of` builds `/system` with `READ` and `EXECUTE`, `/system/config` with `READ`, `/dev`, the `/system/drivers` union when it exists, and `/volumes` when the broker grants it, for it. The service manager is started before the root file system serves, so it runs with the boot namespace, and these entries are used only for its `Programs`, when the root file system becomes available.

**System programs, services and drivers.** The manifest of the app ID decides, read from the root file system's `/system` and, when it has no such file, from the boot file system's: for an ID that starts with `system.driver.` the driver's, from `drivers/<app ID>/driver.yaml`; for another ID that starts with `system.` the service's, from `services/<app ID>/service.yaml`, and when there is no service file, the program's, from `programs/<app ID>.yaml`. For user 0 and an ID that does not start with `system.`, an installed driver's, from the root's `drivers/<app ID>/driver.yaml`.

- A program gets `/system` (`READ` `EXECUTE`), `/system/config` (`READ`, unless its manifest lists the path) and `/tmp`.
- A driver gets `/system/tmp/<app ID>` and `/system/state/<app ID>`, both `READ` `WRITE`, without listing them.
- A service gets no entry of its own. A manifest entry `/system/tmp/<name>` gives it its tmpfs folder.
- Every kind gets the entries its manifest lists, each as listed. In a listed path `<user>` stands for the name of the process's user, and an entry that has it is left out for user 0. The rights are `r`, `w` and `x`, each at most once and in that order, else the start fails with `INVALID_ARGS`. A listed path that is not absolute fails with `NOT_FOUND`.
- A listed path in `/system/tmp` fails with `INVALID_ARGS`, unless the app is a service and the path is `/system/tmp/<name>` for its own name.
- A listed path at or below `/system/state` that overlaps `/system/state/accounts` fails with `ACCESS_DENIED`, unless the app is `system.accountsvc`. A path above `/system/state`, such as `/system`, is not refused.
- An app ID without a valid manifest gets none of these: its namespace is `/dev` and what the rest of this section adds.

**`system.cli`** (command-line tools, any user). `/system` (`READ` `EXECUTE`), `/system/config` (`READ`), `/apps` (`READ` `EXECUTE`), `/libraries` (`READ` `EXECUTE`), `/system/commands` when the install service gives it, and `/tmp`. A user other than 0 also gets `/users/<name>` (`READ` `WRITE` `EXECUTE`) with `/users/<name>/apps` over it (`READ` `EXECUTE`), and `/libraries` is the system's merged with the user's `libraries` folder, the system's first. `/volumes` is always there.

**Installed apps** (a global package in `/apps`, a package of the user in `/users/<name>/apps`, or a system app, whose ID starts with `system.mikros.` and which the system version has a base copy of). For user 0 only the service of a global package that the service manager starts is allowed, else the start fails with `ACCESS_DENIED`. The check reads the manifest and the service manifests of the package in `/apps/<id>` only, so a system app that has only a base copy in the system version cannot start for user 0. Portable apps and builds, which user 0 cannot run, fail the same way.

- `/system` (`READ` `EXECUTE`) and `/libraries` (`READ` `EXECUTE`; for a local install the user's `libraries` folder is merged over it, the user's first), and `/system/commands`.
- `/apps/<id>` (`READ` `WRITE` `EXECUTE`), a view with the app's `data` folder first, writable, over the installed package, read only. The `data` and `cache` folders are below the app's folder: `/users/<name>/apps/<id>` for a user, `/system/state/apps/<id>` for user 0. They are made when missing, and the three folders are owned by the user. For a user other than 0 on a system that is not live, a missing app folder is made as a subvolume of the root file system when it has subvolumes, and as a plain folder otherwise.
- `/apps/<id>/cache` (`READ` `WRITE` `EXECUTE`), `/apps/<id>/package` (the installed package, `READ` `EXECUTE`, and `WRITE` for a local install or when the app holds `admin.apps.write`, never for a system app's base copy).
- `/public` (`READ`), `/public/<id>` (`READ` `WRITE`, only when it exists) and `/tmp`.
- Then the folder grants and `/volumes` ([Permissions in the process manager](permissions.md#folder-grants)).

The package is the selected copy of a system app: the global package when its version is higher than the base copy's, else the base copy. Otherwise it is the global package of the ID, and when there is none, the user's own.

**Portable apps and builds** ([below](#portable-apps-and-builds)). `/system`, `/libraries` (both `READ` `EXECUTE`), `/system/commands`, for a portable app `/apps/<id>` with the package's files (`READ` `EXECUTE`), `/public`, `/public/<id>` when it exists, `/tmp`, and the app's own folder at its real path with the rights recorded for it, unless an entry has that path. The folder grants and `/volumes` follow, as for installed apps. A build has no `/apps/<id>`.

**Added to every namespace built from the root file system.**

- An elevated process (admin flag not 0) gets, unless an entry has the path already, the home folder `/users/<name>` (`READ` `WRITE`, for a user other than 0) with `/users/<name>/apps` (`READ` `EXECUTE`) over it, and `/apps` (`READ`), with no check of a permission ([Permissions in the process manager](permissions.md#folder-grants)). An entry has the path already when the process holds full disk and `grant_entries` ran.
- `/volumes` (see [`/volumes`](#volumes)).
- When the namespace has `/libraries`, for each library with kept versions an entry `/libraries/<id>`: the current version over the kept ones, newest first, `READ` `EXECUTE`. A library that cannot be merged is left out.
- `/system/drivers` (`READ` `EXECUTE`), the union of the version's `drivers/` over the root's `drivers` subvolume, when the namespace has `/system`, no entry has that path and the union service made the view.

### Binding to the process

Once namespaces come from the root file system, the launcher replaces each entry with the result of `Restrict` on it, one after the other, and the first entry that fails ends the start ([Launching and ending processes](launcher.md#the-startup-transfer) has the step and its errors). The subject that `Restrict` carries is the user, the number of the process's app ID, the process ID, the kernel object ID, the admin flag and the portable checksum. The number comes from the broker's `AppNumbers`, 0 when it gives none, and the app ID is the process's own, which for a command is the command's. Before the root file system serves namespaces, the entries are not bound.

What a server does with the subject is its own: `/dev` only remembers that it has one, `/volumes` passes it to the nodes of volumes, a permission gate keeps a state for it, and the union service passes it to the directories behind a view. The file systems check the connection's rights first. For a subject of a user other than 0, they also check the node's access list when it has an extended one (`mikros_acl::permits`). A connection without a subject, or of user 0, has its rights alone.

## Operations

`/dev` and `/volumes` are served over `mikros.fs.Node`, each connection by a task of its own until the client closes it or sends a message that does not decode. `Rights` below are those of the connection, which a `Clone` or an `Open` can only narrow. A new `/dev` connection has `READ` and `WRITE`, and so has a new `/volumes` connection. A reply that cannot be sent is dropped.

### `GetAttributes`

```text
GetAttributes() -> (attributes: Attributes)
```

Message 1. No rights are needed and no error is returned. `/dev` reports a directory with mode `0o555`, 2 links and inode 1, and the files with mode `0o666`, 1 link and inode 2 (`null`), 3 (`zero`), 4 (`random`) and 5 (`urandom`). `/volumes` reports a directory with mode `0o755`, 2 links and inode 1. Owner, size, allocated size and all times are 0.

### `Clone`

```text
Clone(node: server_end<Node>, rights: Rights) -> ()
```

Message 3. The new connection serves the same node with `rights` and keeps the subject, if any.

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | `rights` has a bit that the connection lacks. | Nothing changed. |

### `Open`

```text
Open(path: string, flags: OpenFlags, mode: u32, rights: Rights, node: server_end<Node>) -> (type: NodeType, redirect: string?)
```

Message 20. `path` is at most 4096 bytes, as the message bounds it. Empty components and `.` are skipped. `/dev` checks in this order: the rights, then that the connection is the directory, then each component in turn (a component after a file, then a name that is not a file of `/dev`), then `CREATE` with `EXCLUSIVE`, then `DIRECTORY` on a file, then `TRUNCATE` on the directory. On `/dev`, `mode` and the flags `APPEND`, `NO_FOLLOW` and `CASE_INSENSITIVE` are ignored; `/volumes` passes the flags and the mode on to the volume.

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | `rights` has a bit that the connection lacks. `EXECUTE` is never held, so nothing in either directory opens for execution. | Nothing changed. |
| `/dev`: `NOT_DIRECTORY` | The connection is a file, a component follows a file, or `DIRECTORY` names a file. | Nothing changed. |
| `/dev`: `NOT_FOUND` | A component is not `null`, `zero`, `random` or `urandom`, which includes `..`. | Nothing changed. |
| `/dev`: `READ_ONLY` or `ACCESS_DENIED` | A component is missing and `CREATE` is set: `READ_ONLY` with `WRITE`, else `ACCESS_DENIED`. | Nothing changed. |
| `/dev`: `EXISTS` | Every component exists, and `CREATE` and `EXCLUSIVE` are both set. | Nothing changed. |
| `/dev`: `IS_DIRECTORY` | `TRUNCATE` is set on the directory. | Nothing changed. |
| `/volumes`: `EXISTS`, `IS_DIRECTORY` | The path names the directory itself and `CREATE` with `EXCLUSIVE`, or `TRUNCATE`, is set. | Nothing changed. |
| `/volumes`: `NOT_FOUND` | No entry has the first component as its name or ID. With `CREATE`: `READ_ONLY` with `WRITE`, else `ACCESS_DENIED`. | Nothing changed. |
| `/volumes`: file system errors | The rest of the path is opened on the volume, whose server answers. `IO` when a channel failed. | As the volume's server leaves it. |

On `/dev` a file opened with `TRUNCATE` is unchanged. On `/volumes` the first matching entry in order wins, by name or by ID. The rest of the path is passed on with its empty components and `.` dropped and the others joined with `/`, `..` kept, with the flags, mode and rights; an empty rest becomes `.` and opens the root of the volume. With no subject, the server of the volume gets `node` itself. With a subject, the node is opened for the process manager and then bound to the subject with `Restrict`; a reply with `redirect` binds nothing and drops `node`.

### `ReadDirectory`

```text
ReadDirectory(cookie: u64, attributes: bool) -> (entries: vector<DirEntry>, next: u64)
```

Message 21. Needs `READ`, else `ACCESS_DENIED`. `/dev` also fails with `NOT_DIRECTORY` on a file. `cookie` is the index of the first entry: `/dev` lists `null`, `zero`, `random`, `urandom` (inodes 2 to 5) and `/volumes` lists the volumes in the order they were added, at most 64 per reply, as directories with the inode of the position plus 2. `next` is `cookie` plus the number returned. There are no `.` and `..` entries. With `attributes` each entry carries its attributes. An entry that is removed shifts the later ones, so a cookie held across a removal skips an entry.

### `Read` and `ReadNext`

```text
Read(offset: u64, count: u32) -> (data: vector<u8>)
ReadNext(count: u32) -> (data: vector<u8>)
```

Messages 10 and 27. `/dev` needs `READ`, else `ACCESS_DENIED`, and ignores the offset. At most 32768 bytes come back: `null` gives none, `zero` gives `count` zero bytes, `random` and `urandom` give bytes of the kernel's random number generator, fetched in chunks of at most 4096 bytes, and `IO` when the kernel refuses. The directory gives `IS_DIRECTORY`. `/volumes` gives `IS_DIRECTORY` without checking rights.

### `Write`, `WriteNext`, `Append` and `Truncate`

Messages 11, 28, 12 and 13. On a `/dev` file they need `WRITE`, else `ACCESS_DENIED`, and take every byte and discard it: `Write` and `WriteNext` report the whole length as written, `Append` reports offset 0 and `Truncate` succeeds. The `/dev` directory and `/volumes` give `IS_DIRECTORY`. Nothing is stored.

### `Seek` and `ReadLink`

Messages 19 and 18. `Seek` on a `/dev` file gives position 0, and on a `/dev` directory or on `/volumes` `INVALID`. `ReadLink` gives `INVALID`.

### `Restrict`

```text
Restrict(user: u32, app: u32, pid: u32, koid: u64, admin: u32, portable_checksum: string, node: server_end<Node>) -> ()
```

Message 39. Binds a new connection to the subject. `/dev` serves `node` as a connection of the same kind and rights that remembers it is bound, and keeps nothing of the subject. `/volumes` serves `node` with the same rights and the subject.

| Error | Returned when | State after |
|---|---|---|
| `BAD_STATE` | The connection has a subject already. | Nothing changed. |
| `/volumes`: `INVALID` | `portable_checksum` is longer than 71 bytes, which the bound of the message does not let through. `/dev` never returns it. | Nothing changed. |

### The other operations

| Operations | `/dev` | `/volumes` |
|---|---|---|
| `Sync` (4) | Succeeds. | Succeeds. |
| `QueryFilesystem` (5) | Type `devfs`, block size 512, sizes 0, read only. | Type `volumes`, the same values. |
| `Access` (41) | The connection's rights. | The connection's rights. |
| `GetAcl` (37) | The entries of the mode: owner, group, other. With `default`: none for the directory, `NOT_DIRECTORY` for a file. | The same for mode `0o755`, and none with `default`. |
| `SetOwner` (36), `SetAcl` (38) | `ACCESS_DENIED` without `WRITE`, else `NOT_SUPPORTED`. | The same. |
| `GetMemoryObject` (14), `GetRevocableMemoryObject` (33) | `NOT_SUPPORTED`. | `IS_DIRECTORY`. |
| `Lock` (16), `Unlock` (17), `Watch` (29), `Unwatch` (30) | `NOT_SUPPORTED`. | `NOT_SUPPORTED`. |
| `SetAttributes` (2), `CloneRange` (15), `Unlink` (22), `GetToken` (23), `Rename` (24), `Link` (25), `CreateSymlink` (26), `BindSocket` (31), `ConnectSocket` (32), `Exchange` (40) | `READ_ONLY` with `WRITE`, else `ACCESS_DENIED`. | The same. |

## Behavior

### The root file system becomes available

init's `StartServiceManager` starts the tasks that connect the process manager to the root file system, the EFI system partition and the volumes through directories of its own. The task for the root file system runs `prepare_root`.

```mermaid
sequenceDiagram
    participant P as Process manager
    participant D as Its own Directory
    participant F as Root file system
    participant U as Union service
    participant T as tmpfs
    P->>D: Watch device.filesystem
    D-->>P: closed, PEER_CLOSED, return without a log line
    loop until the instance root is listed
        P->>D: List device.filesystem
        D-->>P: instances, NOT_FOUND counts as none
        D-->>P: OnInstanceAdded
    end
    P->>D: Connect to the instance root
    P->>F: GetRoot with RWX, or RX when live
    F-->>P: any other error, log Error and return, no namespace comes from the root file system
    opt live system
        P->>T: serve tmpfs, asking every 20 ms
        P->>U: make the four views over tmpfs and the root
        U-->>P: failure, log Error and return, no namespace comes from the root file system
    end
    P->>P: apply, namespaces now come from the root file system
    P->>P: announce_root to the service manager
    opt not a live system
        P->>T: serve tmpfs, asking every 20 ms
    end
```

`announce_root` opens `/system` and `/system/config` with `READ`, the `/system/drivers` union (or the version's `/system/drivers` while there is none) and `/system/state/servicemgr` (`READ` `WRITE`, made when missing). It gives the service manager's record the `Programs` of a namespace built from the root file system for the app `system.servicemgr`, so that the service manager starts services from there, and then gives the four folders to the service manager with `RootAvailable` of its control endpoint. The entries of the service manager's own namespace are not replaced: they stay the boot file system's. It returns at once, without a log line, when the service manager has no control endpoint. A failure to open one of the four folders is logged and ends it before the `Programs` are changed and before `RootAvailable`. The update of the `Programs` is skipped silently when no process ID is set as the service manager's or its record is gone, and a failure to build the namespace for it is logged and `RootAvailable` is still sent. A failed `RootAvailable` is logged. Nothing is retried.

`prepare_esp` runs once. It waits, with no limit, for the instance `esp` of `device.filesystem` to be published, connects to it with `READ` and `WRITE`, and from then on `/system/boot/efi` is in the table with those rights. When that attempt fails with `ACCESS_DENIED`, it makes a second attempt with `READ` only, which waits for the instance in the same way. A failure of the end of the directory (`PEER_CLOSED`) ends it without a log line, and any other failure of the attempt that ends it is logged as an error.

### Choosing the entries of a process

```mermaid
flowchart TD
    A["of: app ID, user, admin"] --> B{"root file system serves namespaces"}
    B -- "no" --> C["boot file system as slash, and dev"]
    B -- "yes" --> D{"which kind"}
    D -- "service manager" --> E["system, system config"]
    D -- "system.cli" --> F["cli entries, tmpfs, users of the user"]
    D -- "installed app or portable" --> G{"user 0"}
    G -- "yes, not a package service" --> H["ACCESS_DENIED"]
    G -- "no or service" --> I["app or portable_app, then the folder grants"]
    D -- "otherwise" --> J["manifest entries and the automatic ones"]
    I -- "no name for the user, no union, manifest unreadable" --> K["the start fails, NOT_FOUND or INVALID_ARGS"]
    E --> L["elevated entries, volumes, kept libraries, system drivers, dev"]
    F --> L
    I --> L
    J --> L
```

The condition for the installed or portable kind is: the ID does not start with `system.`, or it is a system app with a base copy, and not (user 0 and an installed driver of that ID). A user other than 0 needs a name from the accounts service, so a start fails with `NOT_FOUND` when the service cannot be reached or has no such user. The greeter account, user 1, has no record: where the namespace code asks for the name through `user_name`, the name is `greeter`, and its paths below `/users/greeter` are the same paths below `/system/state/greeter`. Five places ask the accounts service directly instead: the `system.cli` entries of a user other than 0, the entries of an elevated process of a user other than 0, the folder grants, the check of whether a program is an installed app of a user other than 0 and the check of the home folder of a portable package. The folder grants are never reached for user 1, and the other four fail for user 1 with `NOT_FOUND`. So the greeter's `system.cli` commands, its elevated processes, and every portable app or build that the greeter starts, fail to start.

### One entry

```mermaid
flowchart TD
    A["entry: path and rights"] --> B{"empty or overlaps the system versions"}
    B -- "yes" --> X["ACCESS_DENIED"]
    B -- "no" --> C{"a root holds the path"}
    C -- "no" --> Y["NOT_FOUND"]
    C -- "yes" --> D{"rights within the root's maximum"}
    D -- "no" --> X
    D -- "yes" --> E["open the folder with the rights"]
    E -- "opened" --> F{"EXECUTE in the rights"}
    F -- "yes" --> G["Dir origin, a connection of the process manager's own"]
    F -- "no" --> H["Folder origin"]
    E -- "NOT_FOUND, creatable root and WRITE" --> I["make the folders, open again"]
    E -- "any other error" --> Z["the status of the error"]
```

### Portable apps and builds

A program that no app ID names, that is not a command and does not lie in an installed package can start as a portable app or a build. The launcher asks `portable::package`, then `portable::build`.

`package` applies to a path that ends in `.mika` and lies in a folder of the caller's namespace that is a folder of the root file system. It opens the file with the entry's `READ` and `EXECUTE` (falling back to `READ` only when the file answers `ACCESS_DENIED`), and returns no app when the file does not start with the package magic. A file that cannot be opened, a missing one included (`NOT_FOUND`), and a read of the magic that fails are errors that fail the start, not the absence of an app. Otherwise it gives the file to the install service's `Open`, which checks it and serves its files.

| Failure | Status |
|---|---|
| The install service cannot be reached | `NOT_FOUND` |
| The call to the install service does not complete | `PEER_CLOSED` |
| The install service refuses the package | The status it returns |
| The manifest cannot be parsed | `INVALID_ARGS` |
| The manifest does not say `portable` | `NOT_SUPPORTED` |
| The manifest has no `executable` | `INVALID_ARGS` |
| A package with the ID is installed for every user or for the user | `ALREADY_EXISTS` |
| The file is in the user's home folder and its name without `.mika` is `desktop`, `documents`, `downloads`, `pictures`, `music`, `videos`, `developer`, `libraries` or `apps` | `ACCESS_DENIED` |
| The app's own folder exists and is not a directory | `ALREADY_EXISTS` |

The app's own folder is the folder next to the file with the name without `.mika`. It is made when missing, with the entry's rights without `EXECUTE`, and owned by the user (a failure to set the owner is ignored). The program runs as `/apps/<id>/<executable>`, from the package's files.

`build` applies to any other program that lies in a folder of the root file system outside `/system`, and whose folder holds a `manifest.yaml` that is a file and parses, read with one `Read` of at most 32768 bytes. The program runs as the app that the manifest names, with that folder as its own with the rights of the entry, and the portable checksum `build`. It fails with `ALREADY_EXISTS` when a package with that ID is installed. A manifest that is missing, is not a file or does not parse makes it an ordinary program, but a `Read` that fails fails the start. The one `Read` returns at most 32768 bytes, so a longer manifest is cut off, and the start goes on with what was read: it is a build when that part parses, and an ordinary program when it does not.

### `/volumes`

A namespace has `/volumes` in one of three ways. `system.cli` gets the directory itself (`READ` `WRITE`), with no check. Any other namespace gets a revocable view (`READ` `WRITE`) when the broker says that its process holds `user.volumes.access`, whatever the kind of process and the user. Otherwise a namespace that is built for an installed app, a portable app or a build, or a system app that has a base copy, of a user other than 0 and the greeter, gets a pending entry that asks on first use, and every other namespace has none. When the broker allows it but the view cannot be made (the union service cannot make it, or the grant was revoked meanwhile), the namespace has no `/volumes` and no pending entry. The view and the pending entry are in [Permissions in the process manager](permissions.md).

The volumes are the instances of `device.filesystem` whose names start with `volume-`. The task that watches the process manager's directory sets the watch, lists the instances, adds each, and follows `OnInstanceAdded` and `OnInstanceRemoved`. It adds an instance by connecting to its file system with `READ` and `WRITE` and reading its label. When the connection fails it logs an error and does not try again. When the watch cannot be set the task ends and no volume is listed.

An entry is named by its file system's label, or by the volume ID when the label is empty, is `.` or `..`, contains `/` or NUL, or would exceed 255 bytes. When an earlier entry has the name, or it is another volume's ID, the smallest number from 2 is appended after a space. A volume ID that is used as the fallback name is not checked for `.`, `..`, `/`, NUL, emptiness or length, and a label that cannot be read falls back to the ID without a log line. An entry opens by its name and by its ID, and the first entry in order that matches either wins, so an earlier entry's name hides a later volume's ID when they are equal.

## Implementation

The `namespace` module holds `Namespaces`, which the process manager shares: the `live` flag, the `Ready` state once the root file system serves (the `Roots` of the root file system, or of a live system the root with its four views), the EFI system partition's root and rights, tmpfs's root and `TemporaryFilesystem`, the tasks waiting for tmpfs, the connection to the install service's folder of commands, and the `/system/drivers` view. The connection to the commands is kept once it is made, and made again once within the same build when a connection from it fails. The view is kept only once the union service has made it, and every build asks again while there is none. The `devfs` module holds `Dev`, the `volumes` module `Volumes` with its list of entries, and `portable` the `Portable` that a record keeps for a portable app or a build. `users` is the process manager's side of the accounts, union, install and subvolume services, all reached through its own directory.

`of` reads `Ready` once, as an `Rc`, so a namespace is built from one state, and then awaits for each entry in turn. A start for an installed app makes two or more accounts lookups (each a new connection and as many `ListUsers` calls as it takes to find the user), up to ten sequential `Check` calls of the broker (the app's write permission, full disk, the seven folders and volumes), and one union connection per view.

The status of a file system error: `NOT_FOUND` for `NOT_FOUND`, `ACCESS_DENIED` for `ACCESS_DENIED` and `READ_ONLY`, `NO_RESOURCES` for `NO_SPACE`, `INVALID_ARGS` for `INVALID` and `NAME_TOO_LONG`, `INTERNAL` for every other error.

| Constant | Value | Meaning |
|---|---|---|
| `SYSTEM_FILE_MAX` | 65536 bytes | The most that is read of a manifest, entry or app file of the root file system. A larger file reads as an error, and counts as missing. |
| `RETRY` | 20 000 000 ns (20 ms) | How long tmpfs is left before it is asked for again. |
| `MANIFEST_MAX` | 32768 bytes | The one read of a build's `manifest.yaml`. |
| `ENTRIES_MAX` (`/volumes`) | 64 | Entries in one `ReadDirectory` reply. |
| `NAME_MAX` (`/volumes`) | 255 bytes | The longest entry name. |
| `READ_MAX` (`/dev`) | 32768 bytes | The most one read returns. |
| `RANDOM_MAX` (`/dev`) | 4096 bytes | The most one call for random bytes gives. |
| Layers of a view | 8 | The union service's bound. The process manager does not count: a kept library whose layers exceed it makes the call fail to encode in the client, so nothing reaches the union service, and the library gets no view. Kept versions that cannot be opened are dropped before the layers are counted. |
| Portable checksum | 71 bytes | The longest that `Restrict` carries. |
| Entries of a namespace | 32 | The bound of the `Namespace` message of the startup transfer. `of` does not count them, and a namespace with more makes the transfer fail with `PEER_CLOSED`. |

## Invariants

- No entry opened from the root table reaches `/`, the root file system's root, or `/@system`.
- No entry opened from the root table has rights beyond the maximum of its root.
- A namespace built from the root file system has every entry bound to the process, or its start fails.
- Every namespace has `/dev`. The directories `/dev` and `/volumes` and their entries are fixed, and no process can change them. What is inside a volume follows the rights of the connection: a connection with `WRITE` on `/volumes` can create, write and remove files in a volume.
- No manifest but `system.accountsvc`'s lists a path at or below `/system/state` that overlaps `/system/state/accounts`.

Deliberately absent: an operation that adds or removes an entry of a running process, and an entry for `/@system`.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| Namespaces stay the boot file system's | Watching, listing or connecting to the root file system's instance fails with a status other than `PEER_CLOSED`, the root cannot be opened, or making a live view fails | An error is logged and `prepare_root` returns without making namespaces come from the root file system. | None. A restart of the system. |
| Namespaces stay the boot file system's, silently | The process manager's own directory closes (`PEER_CLOSED`) while `prepare_root` waits or connects | `prepare_root` returns without a log line. | None. |
| Namespaces wait | The root file system's instance never appears | `prepare_root` waits for the event for ever, and logs nothing. Every namespace is the boot file system's. | The instance appears. |
| A start waits for ever | tmpfs does not serve and the namespace needs `/tmp` or a service's temporary folder | The `Spawn` or `Exec` does not reply. tmpfs is asked every 20 ms. | tmpfs starts serving. |
| A start fails | An entry cannot be opened, the entries that a manifest lists are invalid, the manifest of an installed or portable app is unreadable or invalid, the accounts service has no name for the user, or a folder cannot be made | The status of the failing step: for the manifest of an installed or portable app, `NOT_FOUND` when it is missing and `INVALID_ARGS` when it does not parse or its ID does not match; no process is created. A system manifest of a program, service or driver that is missing or does not parse is not a failure: the namespace has `/dev` and the entries that every namespace gets. | Fix the cause, start again. |
| An installed app fails to start | The union service cannot be reached, which its view of `/apps/<id>` needs | `NOT_FOUND`. | Start the union service. |
| A start with a local install or `system.cli` fails | The union service cannot be reached, and the user has a `libraries` folder to merge over the system's | The status of the union, `NOT_FOUND`. | Start the union service. |
| An entry is left out | The union service cannot make a grant view or a view of kept libraries, or the install service gives no commands | The namespace goes without it. A missing install service is silent, another failure is a warning. | None. |
| A start fails after the process is created | An entry cannot be bound, or the namespace has more than 32 entries | The process is killed. The status is returned, or the transfer fails as [Launching and ending processes](launcher.md#the-startup-transfer) says. | Start again; for too many entries, fewer kept libraries or grants. |
| No `/system/commands` | The install service is missing (silent) or gives an error (a warning), or a connection from its folder fails twice in the same build (silent) | The namespace goes without it. | None. The next build asks again. |
| No volume | The connection to a volume's file system failed, or the watch of `device.filesystem` failed | The volume is never listed; a failed watch lists none. | None. |
| The EFI system partition is not served | Its instance never appears, the directory closes, or connecting fails after the second attempt | `prepare_esp` waits for the instance with no limit and logs nothing, and ends silently on `PEER_CLOSED` and with a logged error on another failure. `/system/boot/efi` falls under `/system`, whose folder `boot/efi` is looked up there. | None. |

## Security considerations

- The root table is the only source of entries, and its maximum rights, the refusal of `/` and `/@system`, and the refusal of `/system/state/accounts` to any manifest but the accounts service's keep a manifest from reaching what its app does not own.
- The identity bound to an entry comes from the process manager's own record of the process, never from the child.
- Programs are loaded through connections of the process manager's own, which carry no subject, so no node's access list decides whether a program starts: the entry's `EXECUTE` right and the mode's execute bits do. The entry `/system/commands` is the exception, since the process manager's connection to it is bound to the user.
- `system.cli` gets `/volumes`, its home folder and `/apps` without a permission check in the namespace build. Which program may start as `system.cli` is decided in the launcher, where `user.full_disk.access` covers only the spawn of a program of `system/bin`.
- An elevated process gets its home folder (`READ` `WRITE`) and `/apps` (`READ`) as plain entries that the admin flag alone gives, unless the namespace has the paths already. Only a namespace that holds full disk has them as revocable views, because `grant_entries` runs first.
- The files of `/dev` accept every write and discard it, and no connection of `/dev` or `/volumes` can have `EXECUTE`.
- A volume's label, which comes from the volume, decides its entry's name; a label cannot be `.`, `..` or contain `/`, and cannot take the name of an earlier entry.

## Considerations

**Bind every entry or none.** The first entry that cannot be bound fails the start, so that no entry is ever given unbound or bound to another process. Entries are bound only when namespaces come from the root file system, because the broker gives numbers only once it has read the stored ones there.

**A bound connection for commands.** The process manager's connection to the commands folder is bound to the user, so that the user's own commands are found.
