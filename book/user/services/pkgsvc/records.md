---
title: Install service records and files
description: The files that the install service keeps in state/pkgsvc, the line formats of the records and the command owners, how they are replaced whole, the lock for changes and the root file system connection.
---

## Overview

The install service keeps what the file system does not say about installed packages in two small text files in `state/pkgsvc` of the root file system. The `records` file says which package owns a component and whether a package was installed only as a dependency, and the `commands` file says which package owns a command that several have. This page covers the two files, how they are replaced, the lock that every change of them takes, and the connection to the root file system that all calls of the service go through. The owners of commands are described in [Install service commands](commands.md), and the kept components in [Install service components](components.md).

## Model

### The files of the service

| File or folder | Holds | Written by |
|---|---|---|
| `state/pkgsvc/records` | One line for each package with an owner or a dependency mark | Each install and removal, under the lock |
| `state/pkgsvc/commands` | The owners of the commands that more than one package has | Each install and removal, under the lock |
| `state/pkgsvc/components/` | The files of left-out components ([Install service components](components.md#left-out-components)) | `Install`, removals, `AddComponent`, `InstallComponent` |
| `libraries/.kept/` | The kept versions of libraries ([Install service places and kept libraries](places-and-kept-versions.md)) | `Install` of a library, every clean |
| `drivers/boot-modules` | The boot list ([Install service package parts](package-parts.md#drivers)) | Installs and removals of drivers |
| `public/<id>` | The public folders of apps ([Install service public folders](public-folders.md)) | `CreatePublic`, removals |
| `state/apps/<id>/data`, `cache` | Folders for the services of a package ([Install service package parts](package-parts.md#services)) | `Install` of a package with services |

The files `records` and `commands`, when missing, are read as empty.

### The records file

A line has the form `<scope> <id>` followed by words, each after a single space: `owner=<id>`, `owner-in=<scope>` and `dependency`. A `<scope>` is `global` for a package installed for every user and `user:<user ID>` for a package of one user, and the `<id>` is a package ID. The lines are in the order of the scope, `global` first and then the user IDs, and then of the ID.

| Word | Meaning |
|---|---|
| `owner=<id>` | The package is a component of the package `<id>`. |
| `owner-in=<scope>` | The scope of that owner, written only when it is not the line's own scope. |
| `dependency` | The package was installed only because others need it, and goes when nothing needs it any more ([Install service removals](removing.md#the-cascade)). |

A package with none of the three has no line. A line whose scope or ID is not valid is skipped, and so is a word that the service does not know, an `owner=` that is not a package ID and an `owner-in` that is not a scope or is the line's own. What is skipped is gone when the file is next written. The text is read as UTF-8 with the invalid bytes replaced.

An `Install` writes the record of the package it installs in place of the old one, so the `dependency` word and the owner of the last install are the ones that stay. The components of a package are found through the lines whose owner is that package, in the package's scope or in the scope of `owner-in`.

### The root file system

All calls of the service to the root file system go through one connection, made when first needed with `Filesystem.GetRoot` on the instance `root` of `device.filesystem` and the rights `READ`, `WRITE` and `EXECUTE`. The execute right is for the files that the folder of commands opens. The `Open` calls on the root node go one at a time, under a mutex, and each node that one returns is a channel of its own, so the reads and writes on it are not held back by the others. The connection is never made again once it works. Its answers are turned into statuses of the service as [the reference](reference.md#the-statuses-of-the-file-system) lists.

The service reads a file whole in pieces of 32768 bytes, and a file of more than 1048576 bytes, the limit for the records, the owners and every manifest it reads, is `OUT_OF_RANGE`. It lists the folders in a folder, and finds the regular files below a folder at any depth, in the order of their paths, both with `ReadDirectory` and without the names `.` and `..`. A folder that is missing is an empty one for these two. It makes a folder and the folders above it with the mode `0o755` and `CREATE`, writes a file with `CREATE` and `TRUNCATE` in pieces of 32768 bytes and syncs it, and removes a folder with everything below it, first with one `Unlink` and, when that fails, entry by entry.

### The lock for changes

`Root` holds a mutex, the lock for changes. `Root.begin()` waits for it and returns a `Txn`, which gives the calls of the root and the only functions that write the two state files: `update_records` and `update_owners`. Each reads the file, applies a change to the parsed text and writes the file again, and only when the text of the result differs from the text that the parsing gives of the old one. A file that has lines that do not parse, or that is out of order, is written at the next change that differs.

## Behavior

### Writing a state file

```mermaid
sequenceDiagram
    participant P as pkgsvc
    participant F as Root file system
    P->>F: make state/pkgsvc, with the folders above it
    P->>F: write state/pkgsvc/records.new, mode 0o600, sync
    P->>F: take the token of state/pkgsvc
    P->>F: rename records.new over records
    P->>F: sync state/pkgsvc
    Note over P,F: a failure ends the call and the old file stays, with records.new if it was written
```

The old file is replaced by one rename, so a reader finds all of the old text or all of the new. The file `records.new` stays when the service ends or a step after the write fails, and the next write truncates it.

### The names of users

The folders of a user's packages are named by the user's name. The service asks the accounts service each time: it connects to `mikros.session.Accounts` and calls `ListUsers`, once with the ID before the user's to find one user, and page after page, 64 users to a page, until a page is empty to list all of them. A user that is not listed, user 0 among them, gives `NOT_FOUND`. The connection is made again for each lookup, and the directory's lock is held for it.

## Invariants

- The records and the owners are written only through a `Txn`.
- A state file is replaced by a rename of a complete file.
- A record that says nothing is not stored.
- Reading is not locked: `List` and the plans that run before a question see the files as the last complete write left them.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A state file is too big | The text of `records` or `commands` is over 1 MiB | Every call that reads it fails with `OUT_OF_RANGE`: `List`, `Install`, `Remove` and the components for `records`, and `CommandOwner`, the folder of commands, `Install` and `Remove` for `commands`. | Reduce the file by hand. |
| A state file cannot be written | The file system is full or fails | The call returns the error, after the packages it changed. The old file stays. | Repeat the call. |
| The records name a package that is not installed | A removal failed after its subvolume was deleted | The line stays. A component with such an owner is not found by a removal, and a later install of the same ID replaces the line. | Install and remove the package again. |
| The accounts service does not answer | It is missing or fails | Calls that need a user's name fail: `NOT_FOUND`, `IO` or the status of the directory. | The accounts service answers. |
