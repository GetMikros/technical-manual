---
title: Install service installing and updating
description: How Inspect and Install check a package, ask the permission broker, write the package into a new subvolume, replace the installed version and record the result, with the failing branches.
---

## Overview

`Install` writes a package into the root file system and `Inspect` only checks it. An install replaces the installed version of the same ID in the same place, so installing and updating are the same call. This page covers the checks of a package, the order of an install, the question to the broker, the write into a new subvolume and what is recorded. The packages inside a package are in [Install service components](components.md), the places in [Install service places and kept libraries](places-and-kept-versions.md), and the steps for the services, the driver and the settings in [Install service package parts](package-parts.md). The cards are in the [reference](reference.md).

## Model

### What is checked of a package

`Inspect`, `Install`, `Open`, `AddComponent` (for the kept file) and `InstallComponent` check a package with the same function, which is in the library that [Packages and the .mika format](../../lib/packages/mika/index.md) describes, with the [layout of the file](../../lib/packages/mika/reference.md#the-header). A failure to read the package is `IO`, a package that breaks a rule is `INVALID_ARGS`. A file shorter than the header, and a read of the client's file that returns nothing, are `IO`.

| Checked | Refused when |
|---|---|
| The header | The magic is not `MIKAPKG1`, or the version is not 1. |
| The index | It lies outside the file, or the string table starts outside it. |
| Each path | It lies outside the file, is not UTF-8, is absolute, or has an empty, `.` or `..` component. |
| The order | Paths are not in strictly increasing byte order, which also refuses a path that is there twice. |
| Each entry | Its type is not file, folder or link, its compression is not none or one zstd frame, the data of a file or link lies outside the file, a folder has a checksum, or an uncompressed file does not start at a multiple of 4096 or has a stored size that is not its size. |
| The manifest | There is no file `manifest.yaml` at the root. |
| Each link | Its target is not UTF-8, is empty or absolute, or leads out of the package by `..`. |
| The manifest's contents | It is not YAML with a map at its root, a key has a form that the table below says is wrong, `kind`, `version`, `name`, `description` or `checksum` is missing, an app has no `executable`, a driver no `driver`, or its ID starts with `system.`. |
| The checksum | `checksum` is not the content checksum of the index: every entry but `manifest.yaml` and the file that `signature` names. |
| The files that the manifest names | The `icon`, `screenshots`, `recordings`, `signature`, `executable`, a path of `components`, `bins` or `services`, or `driver` is not a file or link of the package, or is `manifest.yaml`. |

The index is read and checked as the package is opened. The contents of a file are checked against its `sha256` when the service reads the whole file with the function `read`, which also decompresses it. A manifest that is longer than 32768 bytes is `INVALID_ARGS` for `Inspect` and `Open`, because their reply cannot hold it.

### The keys of a manifest that the service reads

| Key | Form | Use |
|---|---|---|
| `id` | A package ID: two or more parts separated by `.`, each a lowercase letter and then lowercase letters, digits and `_`, at most 128 bytes in all | Required. The place, the record and the name of a question. |
| `kind` | `app`, `library` or `driver` | Required. Decides the place. |
| `version` | `<major>.<minor>.<patch>`, and `-<pre-release>`, ordered as Semantic Versioning orders versions | Required. |
| `name`, `description` | Strings | Required. `name` is in the text of a question and is handed to the settings service. |
| `icon` | A path in the package | Handed to the settings service. |
| `install` | `global` or `local`, `global` when absent | Whether the package is installed for every user or for the caller's user. A driver may not be `local`, which the parser refuses. |
| `installable` | A boolean, `true` when absent | `false` makes `Install` refuse the package. |
| `needs` | A map from a package ID to a range of versions: comparisons `>=`, `<=`, `>`, `<` or `=` with a version, separated by `,` | Packages that must be installed. |
| `components` | A list of paths, or of maps with `path` and `optional` | The packages inside. |
| `bins` | A list of maps with `name` and `path` | The commands of the package. A name has lowercase letters, digits, `.`, `_`, `+` and `-`, and starts with a letter or digit. |
| `services` | A map from a key to a path | The service manifests of the package. |
| `driver` | A path | The driver manifest, which must be `driver.yaml`. |
| `checksum`, `signature`, `executable`, `screenshots`, `recordings` | As the checks above say | Checked and not otherwise used. |

A key that is not in the table is not read. `portable` must be a boolean and has no other effect on the install service.

## Behavior

### The steps of an install

```mermaid
flowchart TD
    A["Install"] --> B["check the package"]
    B -- "fails" --> E1["IO or INVALID_ARGS"]
    B --> C{"every name in components is a path of the manifest's components"}
    C -- "no" --> E1b["INVALID_ARGS"]
    C --> D["the scope of the package"]
    D -- "install: local, and the caller's user is unknown" --> E2["NOT_FOUND, or the status of the accounts connection"]
    D --> F["read and check each component package"]
    F -- "fails" --> E1b
    F --> G["plan: which components, and the checks of each package"]
    G -- "a check fails" --> E3["the error of the check"]
    G --> H{"does anything go for every user"}
    H -- "yes" --> I["ask admin.packages.install, no lock held"]
    H -- "no" --> J
    I --> J["take the lock for changes and plan again"]
    J -- "a check fails" --> E3
    J --> K{"a package that is not optional goes for every user, and was not granted"}
    K -- "yes" --> E4["ACCESS_DENIED, nothing written"]
    K --> L["write the package, then each component"]
    L -- "a step fails" --> E5["the error, and what was written stays"]
    L --> M["keep the left-out components, clean the kept libraries"]
    M -- "fails" --> E5
    M --> N["OK"]
```

The scope of the package is the caller's user when `install` is `local`, and every user otherwise. The lookup of the user's name is a call to the accounts service, and it fails with `NOT_FOUND` for user 0 and for a user that the service does not list. A package for every user needs no lookup.

### Checks of one package

The plan runs these for the package and for each component that is installed with it, in this order, and the first failure is the error. A driver package also has its driver manifest checked, and a package with services has each service manifest checked ([Install service package parts](package-parts.md)).

| Check | Error |
|---|---|
| A driver: `driver` is `driver.yaml`, and the driver manifest is valid and asks for nothing an installed driver may not have | `INVALID_ARGS` |
| Every service manifest named in `services` is valid for a package service | `INVALID_ARGS` |
| A `permissions.yaml` in the package is refused as [Install service package parts](package-parts.md#grant-lists) says | `INVALID_ARGS` |
| `installable` is `false` | `INVALID_ARGS` |
| A name in `bins` is a file in `system/bin` of the root file system | `ALREADY_EXISTS` |
| The ID is installed, as a package of any kind, in the other scope: for a global package in the caller's own user scope, for a local one for every user | `ALREADY_EXISTS` |
| A package in `needs` has no installed version in its range, among the packages for every user, those of the caller's user and those that this install brings | `NOT_FOUND` |

A package that needs another is satisfied by an installed package of any kind, in either scope, including the caller's own user scope when the package itself goes for every user. Only the ID and the range are compared.

### Asking and checking again

The plan is made once before the question and once after the lock for changes is taken. Between them another change may have changed what is installed, and the question may have stayed open for a long time.

After the first plan, the packages of the plan that go for every user are collected: the package itself, when `install` is `global`, and the components of that kind that are installed with it. When there are any, the service calls the broker's `Request` for the caller, for `admin.packages.install`, once, with the reason `install <name> (<id>), <name> (<id>) for every user` for all of them. A broker that is missing, refuses or does not answer `ALLOWED` is the same as no: nothing is granted. A reason of more than 256 bytes cannot be sent and also counts as not allowed.

After the second plan, a package of the plan that goes for every user is permitted only when its ID was in the list that was asked. The install is refused with `ACCESS_DENIED` when the package itself, or a component that is not optional, is not permitted. An optional component that goes for every user and is not permitted is left out: a line `the optional <id> is left out` goes to standard error, and its file is kept as a left-out component ([Install service components](components.md#left-out-components)). A package for the caller's user is asked for nothing.

### Writing a package

The write of each package, the main one first and then each component, runs these steps while the lock is held. The files are read from the client's file as they are written.

```mermaid
sequenceDiagram
    participant P as pkgsvc
    participant F as Root file system
    participant S as Subvolume management
    P->>F: make the folders above the place
    P->>S: Delete .new-name, a left-over, result ignored
    P->>S: Create .new-name
    loop each entry of the package, in the order of its paths
        P->>F: make the folder, or write the file and sync, or make the link
    end
    P->>S: SetReadOnly, for a library or a driver
    alt no package at the place
        P->>F: rename .new-name to the place
    else a package at the place
        P->>F: exchange .new-name with the place
        alt no version is kept
            P->>S: Delete .new-name, which holds the old version
        else a version is kept
            P->>S: Snapshot the old version, read-only, to its kept path, and delete it
        end
    end
    Note over P,S: a failure anywhere deletes .new-name
```

An entry named `include` or below `include/` is left out unless the call has `dev`. A file is written with the mode `0o755` when its entry is executable and `0o644` otherwise, a link is made to its target, and a folder is made only for an entry that is a folder of the package, so a package lists the folders of its files. A file that is written is synced.

A library or a driver is made read-only before it takes its place, and an app stays writable ([Install service places and kept libraries](places-and-kept-versions.md)). After the swap, the old version, now at `.new-name`, is deleted. A failure at any step of the write deletes `.new-name`, and the package that was installed is not touched unless the failure came after the swap: a failure of the snapshot or of the delete of the old version comes after it, so the new version is in place, `.new-name`, which then holds the old version, is deleted by the failure handling, and nothing is kept.

Once the files are in place, the service takes these steps for the package, in order:

1. It sets the record of the package: its owner when it is a component, and whether it was installed as a dependency. The record is the one of this install: the `dependency` flag of the last `Install` is the one that stays.
2. It records which package owns each command that another package of the scope has too ([Install service commands](commands.md)). The commands that the call's `commands` names are taken over by this package. An update keeps a command only when `commands` names it again.
3. For a driver, it writes the boot list and starts a new try of the boot ([Install service package parts](package-parts.md#drivers)).
4. For a package for every user with services, or whose replaced version had services, it makes the folders `state/apps/<id>/data` and `state/apps/<id>/cache`, when the package has services, and tells the service manager.
5. It hands the settings schema to the settings service, or takes the old one away ([Install service package parts](package-parts.md#settings)).

When every package is written, the components that were left out are kept and the kept versions of libraries that nothing needs any more are deleted ([Install service components](components.md#left-out-components), [Install service places and kept libraries](places-and-kept-versions.md#cleaning)). The first failure of any of these steps ends the call with its error. Only the folders of step 4 can fail the call: telling the service manager and the settings service write to standard error when they fail, and nothing more.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The package is refused | It breaks a rule above, or a check of one package fails | Nothing is written. | Repair the package. |
| The broker does not allow | No broker, no answer, a refusal, or a reason over 256 bytes | `ACCESS_DENIED`, nothing is written, when the package or a required component goes for every user. An optional component that goes for every user is left out. | Ask again. |
| The packages changed during the question | Another change ran between the plan and the lock | The second plan decides. A package that goes for every user and was not in the first plan is not granted: `ACCESS_DENIED`. | Repeat the call. |
| A write fails before the swap | The file system is full, a call fails or the client's file cannot be read | `.new-<name>` is deleted, and the installed version stays. The packages written before it, in the same call, stay. | Repeat the call. |
| A step fails after the swap | The records, the owners of commands, the boot list, `StartTrying`, a later component, the kept components or the clean-up fail | The error is returned, the new version is installed and the steps after it are skipped. | Repeat the call. |
| The service ends in the middle | A crash or a shutdown | A subvolume `.new-<name>` stays. The next write of the same package deletes it first. | None needed. |
| An update changes the kind | The new package has another `kind` than the installed one of the same ID | It is written at the place of its own kind, and the old one stays. A removal finds the first of app, library and driver that is installed. | Remove one of them. |
