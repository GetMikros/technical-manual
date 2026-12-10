---
title: Install service places and kept libraries
description: Where each kind of package is installed for every user and for one user, which subvolumes are read-only, and how old versions of libraries are kept while a program names them, and cleaned.
---

## Overview

An installed package is a subvolume of the root file system, at a place that its kind and the scope of the install decide. This page lists the places, which subvolumes are made read-only, and the kept versions of libraries: an update of a library that removes a library that an installed program still names keeps the old version, and every change deletes the kept versions that nothing needs any more. The steps that write a package are in [Install service installing and updating](installing.md), and the way a process sees the places in [Namespaces of a process](../../processmgr/namespaces.md).

## Model

### The places

A place is a path from the root of the root file system. The user folders are named by the user's name, which the accounts service gives for the user's ID.

| Kind | Installed for every user | Installed for one user |
|---|---|---|
| App | `apps/<id>` | `users/<name>/apps/<id>/package` |
| Library | `libraries/<id>` | `users/<name>/libraries/<id>` |
| Driver | `drivers/<id>` | None: a driver for one user is not allowed |

The folders that hold the installed packages of a scope are `apps`, `libraries` and `drivers` for every user, and `users/<name>/apps` and `users/<name>/libraries` for one. An entry of such a folder is a package when its name is a package ID and, for an app of one user, the folder `package` below it holds a manifest. Another entry is not a package: for an app of one user the folder `users/<name>/apps/<id>` also holds the folders of the app that the process manager makes, which [Namespaces of a process](../../processmgr/namespaces.md) describes.

The service assumes that `apps`, `libraries`, `drivers`, `users`, `public` and `state` are folders at the top of the root file system, as the image builder makes them. It makes the folders between them and a package with plain folder calls when they are missing, and the package itself, the kept versions and the public folders with calls to the subvolume management.

### What is read-only

A library and a driver are made read-only once their files are written, and an app stays writable. An app's package is therefore not changed in place by a process that holds write access to it, while a library or a driver cannot be.

### The names next to a package

While an install writes a package it works in `.new-<name>`, a subvolume of the same folder, where `<name>` is the last component of the place. A package ID never starts with a dot. The listings of `List`, of the commands, of the services and of the scan for libraries skip a folder whose name is not a package ID, so they skip such a folder and `libraries/.kept`.

## Behavior

### When an old version is kept

Only the update of a library for every user keeps a version. When `Install` replaces a global library that is installed, the service compares the files of the old version with the files that the new package writes, without `include/` unless the call has `dev`. A file counts when it is a regular file, at any depth.

A program names a library in an ELF file by a `DT_NEEDED` entry. The entry `<id>:<path>` names the file `<path>.dlib` of the library package `<id>`. The service reads the `DT_NEEDED` entries of every regular file of every installed package, of any kind, among those for every user and those of each user, up to 64 MiB for a file. A file that is longer, cannot be read or is not an ELF64 little-endian image with a dynamic section gives no name.

The old version is kept when a file `<path>.dlib` that some entry names is in the old version and not in the new one. The old version's subvolume is then snapshotted, read-only, to `libraries/.kept/<id>/<version>` when it is replaced, and the old subvolume is deleted. The `<version>` is the text of the old version, a pre-release included. The old subvolume is not moved: a read-only subvolume cannot move to another folder and is not made writable while programs map its files, so a read-only snapshot of it, which shares its data, is kept and the old subvolume goes.

```mermaid
flowchart TD
    A["Install of a library for every user, an old version installed"] --> B["old files and new files"]
    B --> C["names in DT_NEEDED of every installed package"]
    C -- "a read or a listing fails" --> E1["the error, nothing of this package written yet"]
    C --> D{"a named library is in the old files and not in the new ones"}
    D -- "no" --> F["the old version is deleted after the swap"]
    D -- "yes" --> G["the old version is snapshotted to libraries/.kept after the swap, then deleted"]
    G -- "the snapshot or its folders fail" --> E2["the error, the new version is installed and the old is lost"]
```

The process manager adds the kept versions of a library to a process's `/libraries/<id>`, the current version over the kept ones ([Namespaces of a process](../../processmgr/namespaces.md)).

### Cleaning

The kept versions are cleaned at the end of `Install`, `Remove`, `AddComponent` and `InstallComponent`, with the lock for changes held. When `libraries/.kept` has no folder, nothing is read. Otherwise the service reads the names that programs need again, as above, and looks at each kept version: it is still needed when some entry names a library file that it holds and the current version of the library, at `libraries/<id>`, does not. A version that is not needed is deleted. When the folder of an ID holds no version any more, it is removed.

A library that was removed altogether has an empty current version, so its kept versions stay as long as some entry names one of their files. A failure to delete a kept version ends the clean at that version, and is the error of the call that ran it, although the call did its work.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The names cannot be read | A listing, a read of a folder or the accounts service fails during the scan | `Install` fails before the package is written. `Remove` and the others fail after they changed what is installed. | Repeat the call. |
| The old version cannot be kept | The folders or the snapshot fail after the swap, for example because `libraries/.kept/<id>/<version>` exists | The call returns the error. The new version is installed, the old one is deleted and nothing is kept. | None for the lost version. |
| A kept version cannot be deleted | The subvolume management fails | The clean stops, the call returns the error although its change is done, and the versions after it stay. | Repeat any change, which cleans again. |
| A kept version stays | A program of an installed package still names a library that only the kept version holds | It stays. | Remove or update the package that names it. |
