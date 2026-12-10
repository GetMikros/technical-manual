---
title: Install service commands
description: How the install service decides which package owns a command that several have, which commands a user sees, CommandOwner, and the commands folder that Commands serves with its Node calls.
---

## Overview

A package lists commands in the `bins` of its manifest: a name and the path of an executable file in the package. The install service finds the commands of the installed packages, decides which package owns a name that several have, and tells the process manager both the owner of a command for a user, with `CommandOwner`, and a folder of the commands, with `Commands`. This page covers the owners, the rules of what a user sees, the file of owners, and the `Node` calls that the folder answers. The two `Installer` cards are in the [reference](reference.md). The process manager's use of the folder is in [Namespaces of a process](../../processmgr/namespaces.md).

## Model

### Commands and owners

A command of a package is a name and a file, `<place of the package>/<path>`. The commands of a scope are those of the manifests of every installed package of that scope, of any kind, whose folder name is a package ID. The manifests are read when asked for, and a manifest that cannot be read or parsed has no commands.

A name can belong to several packages of a scope. The package that owns it is, in this order:

1. the one that the file of owners names, as long as it still has the command, and
2. the one whose ID sorts first, by its bytes.

A user sees the commands of the scope for every user, and those of the user's own scope, and a name of the user's own scope hides the same name of the other. A call for user 0, or for a connection that is bound to no user, sees only the scope for every user.

### The file of owners

`state/pkgsvc/commands` is a text file, one line `<scope> <name> <id>` for each command that had more than one package when a package was installed, with `<scope>` as `global` or `user:<user ID>`. A line that has not exactly three words, a name that is not the name of a command, an ID that is not a package ID, or a scope that is neither, is skipped. It is replaced whole, under the lock for changes, as [Install service records and files](records.md#writing-a-state-file) describes.

## Behavior

### At install and removal

An install of a package records, for each of its commands that another package of the same scope has too, who keeps the name: this package when the call's `commands` names it, and otherwise the package that owns it already, which is the recorded one if it still has the command, else the first by ID. A name that no other package has gets no line. The packages that are compared are those of the scope before the install, without the package itself, so an update that does not name a command in `commands` gives up its ownership of it. A removal deletes every line whose owner is the removed package, and the next owner follows the rules above.

### CommandOwner

`CommandOwner(name, user)` returns the ID of the package that owns `name` for `user`, as the rules above decide. It is for the process manager only and reads the manifests of the packages for every user and of the user's. A user that the accounts service does not list gives `NOT_FOUND`, the same as a name that no package has.

### The commands folder

`Commands(server)` makes a folder of the commands on `server`, for the process manager only. The folder is a `Node` of a thread of its own, with the rights `READ` and `EXECUTE`, and it is served until its client closes it. A connection to it has no subject until it is bound with `Restrict`, and then it acts for that subject: the user decides which commands it sees.

```mermaid
sequenceDiagram
    participant M as Process manager
    participant P as pkgsvc
    participant F as Root file system
    M->>P: Commands(server)
    P-->>M: OK, the folder is served on server
    M->>P: Restrict(user, app, pid, koid, admin, portable_checksum, node)
    P-->>M: OK, a folder bound to the subject is served on node
    M->>P: Open("name", flags, rights, node2)
    P->>P: find the command that the subject's user sees
    P->>F: Open the command's file with NO_FOLLOW, on an endpoint of its own
    P->>F: Restrict that file to the subject, on node2
    P-->>M: OK and the type of the file
```

For a connection that has no subject, `Open` opens the command's file straight on the client's endpoint, as the service itself, with no check by the file system. For one that has a subject, the file is opened for the service and then bound to the subject with `Restrict`, so the file system checks the access of that subject. A command's file is opened with `NO_FOLLOW`, never a link to it.

## The Node calls

The folder answers every `Node` call. The calls that give data are:

### `Open`

```text
Open(path: string<4096>, flags: OpenFlags, mode: u32, rights: Rights, node: server_end<Node>) -> (type: NodeType, redirect: string<4096>?) error Error
```

Ordinal 20. The first component of `path`, leaving out empty ones and `.`, is the name of a command. No component opens the folder itself.

| Field | Value |
|---|---|
| Rights | The connection has to hold the rights that are asked for. |
| Effects | A new connection on `node`: to the folder with the rights asked for and the same subject, or to the file of the command. |

| Error | Returned when | State after |
|---|---|---|
| `READ_ONLY` | `flags` has `CREATE`, `TRUNCATE` or `APPEND`, or `rights` is not within the connection's, and `rights` has `WRITE`. | Nothing changed. |
| `ACCESS_DENIED` | The same conditions, and `rights` does not have `WRITE`. Or the file system refuses the file. | Nothing changed. |
| `NOT_FOUND` | No command of that name is seen by the subject's user. | Nothing changed. |
| `NOT_DIRECTORY` | `path` has a second component, or `flags` has `DIRECTORY`, for a command. | Nothing changed. |
| `IO` | The commands cannot be found, an endpoint cannot be made, or the file system fails with another error than the two above. An error of the file system's `Restrict` on the file is passed on as it is. | Nothing changed. |

The reply for a command is the type that the file system gives, and `redirect` is never set. Another error of the call that opens the file reaches the caller as `NOT_FOUND`, `ACCESS_DENIED` or `IO`.

### `ReadDirectory`

```text
ReadDirectory(cookie: u64, attributes: bool) -> (entries: vector<DirEntry, 64>, next: u64) error Error
```

Ordinal 21. Needs `READ` on the connection, else `ACCESS_DENIED`. It lists the commands that the subject's user sees, sorted by name, from the position `cookie`, at most 32 entries (`ENTRIES_MAX`) in a reply. Each entry has the type `FILE` and the inode `position + 2`. With `attributes` true each entry has the attributes of the command's file, or none when the file cannot be opened. `next` is `cookie` plus the number of entries, and an empty reply ends the listing. The list is made again for each call, so a cookie is a position in the list as it is then. A failure to find the commands is `IO`, or `NOT_FOUND` when the user is unknown.

### `Restrict`

```text
Restrict(user: u32, app: u32, pid: u32, koid: u64, admin: u32, portable_checksum: string<71>, node: server_end<Node>) -> () error Error
```

Ordinal 39. A connection with no subject serves `node` for the subject that the arguments describe, with its own rights, and answers `OK`. A connection that has a subject answers `BAD_STATE`. Any holder of an unbound connection can name any subject, and the service does not check it.

### The other calls

| Call | Answer |
|---|---|
| `GetAttributes` (1) | A directory: mode `0o555`, owner 0, size 0, 2 links, inode 1, all times 0. |
| `Clone` (3) | A new connection with the same subject on `node`, when the connection holds the rights asked for, else `ACCESS_DENIED`. |
| `Sync` (4) | `OK`. |
| `QueryFilesystem` (5) | The type `commands`, block size 4096, no space counted, `read_only` true, no label and no ID. |
| `Access` (41) | The rights of the connection. |
| `Read` (10), `ReadNext` (27), `Write` (11), `WriteNext` (28), `Append` (12), `Truncate` (13), `GetMemoryObject` (14), `GetRevocableMemoryObject` (33) | `IS_DIRECTORY`. |
| `Seek` (19), `ReadLink` (18) | `INVALID`. |
| `GetAcl` (37), `Lock` (16), `Unlock` (17), `Watch` (29), `Unwatch` (30) | `NOT_SUPPORTED`. |
| `SetAttributes` (2), `CloneRange` (15), `Unlink` (22), `GetToken` (23), `Rename` (24), `Link` (25), `CreateSymlink` (26), `BindSocket` (31), `ConnectSocket` (32), `SetOwner` (36), `SetAcl` (38), `Exchange` (40) | `READ_ONLY` when the connection holds `WRITE`, and else `ACCESS_DENIED`. A connection never holds `WRITE`, as it has at most the rights `READ` and `EXECUTE`, so it is always `ACCESS_DENIED`. |

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The owner file is unreadable | It is over 1 MiB or the file system fails | `CommandOwner`, the folder, `Install` and `Remove` fail with the status. | Repair the file. |
| The manifest of a package cannot be read | The package is damaged, or its manifest is over 1 MiB | The package has no commands: they are not in the folder, and `CommandOwner` gives `NOT_FOUND`. | Install the package again. |
| The user is unknown | The accounts service does not list the user | A call for that user fails with `NOT_FOUND` or `IO`: the user's commands cannot be found. | The accounts service lists the user. |
| The file of a command is gone | The package was removed meanwhile | The folder no longer lists it, and an `Open` of the old name gives `NOT_FOUND`. | None. |
