---
title: Install service components
description: How a package holds other packages as components, which an install takes or leaves out, the files of the left-out ones, and how AddComponent and InstallComponent install one later.
---

## Overview

A package can hold other packages, its components: `.mika` files that its manifest lists under `components`. A component is installed as a package of its own, in the place its own manifest names, and is recorded as owned by the package that holds it. A component that the manifest marks optional is installed only when the caller asks, or when it is installed already. This page covers which components an install takes, where the files of the others are kept, and `AddComponent` and `InstallComponent`, which install one later. The cards are in the [reference](reference.md), and the records in [Install service records and files](records.md).

## Model

A component is a package. Its ID is its owner's ID, a dot and more, and a component whose ID does not start so makes the install fail with `INVALID_ARGS`. Its own manifest decides its kind, its scope (`install`) and what it needs, and every check of a package applies to it ([Install service installing and updating](installing.md#checks-of-one-package)). A component's own `components` are not installed.

A record of a component has the owner's ID and, when the owner is installed in another scope than the component, the owner's scope ([Install service records and files](records.md#the-records-file)). That is how a global package finds a component that was installed for the caller's user, and how a removal finds the components of a package.

| Kind of component | Installed |
|---|---|
| Not optional | With every install of the package. |
| Optional, and `Install` names its path in `components` | With this install. |
| Optional, and already installed as a component of this package in the package's scope | Updated with this install, named or not. |
| Optional, otherwise | Left out. |

## Behavior

### Left-out components

An install keeps the file of each optional component that it leaves out, and those that it could not install because the broker did not allow it, in a folder of the package:

| Package for | Folder of the package's left-out components, below `state/pkgsvc/components` |
|---|---|
| Every user | `global/<id>` |
| A user | `user/<user ID>/<id>` |

Each file is `<component ID>.mika`, with the mode `0o644`, and holds the component as the package held it. An `Install` replaces the whole folder of its package: it removes the folder, ignoring a failure, and writes the files of the components it left out. An install that leaves nothing out leaves no folder. The folder goes away when the package is removed, and a file goes when its component is installed, together with the folder once it holds no file. The kept files are written after every package of the install, so a failure to write one fails the `Install` that has installed the packages.

### AddComponent and InstallComponent

`AddComponent(id, component)` installs the kept component whose ID is `component`, and `InstallComponent(id, package)` installs the package that the caller gives as a component of `id`, or updates the installed one to it. Both go through one function, which differs only in where the file comes from and in the version check.

```mermaid
flowchart TD
    A["AddComponent or InstallComponent"] --> B{"AddComponent: component is a package ID"}
    B -- "no" --> E1["INVALID_ARGS"]
    B --> C{"InstallComponent: the file is at most 1 GiB"}
    C -- "no" --> E1
    C --> D["find the owner: id installed for every user, else for the caller's user"]
    D -- "neither" --> E2["NOT_FOUND"]
    D --> F{"AddComponent: component already installed"}
    F -- "yes" --> E3["ALREADY_EXISTS"]
    F --> G["AddComponent: read the kept file"]
    G -- "missing or unreadable" --> E2
    G --> H["check the package, its ID starts with the ID of id and a dot"]
    H -- "fails" --> E1b["INVALID_ARGS, or IO for a file shorter than the header"]
    H --> I{"InstallComponent: a version that is the same or newer is installed"}
    I -- "yes" --> E4["BAD_STATE"]
    I --> J["the checks of one package"]
    J -- "fails" --> E5["the error of the check"]
    J --> K["ask the broker"]
    K -- "not allowed" --> E6["ACCESS_DENIED"]
    K --> L["take the lock for changes, find and check again"]
    L -- "fails" --> E5
    L --> M["write the component, remove its kept file, clean the kept libraries"]
    M --> N["OK"]
```

The owner is found first among the packages for every user, by the ID, of any kind. When the package is not installed for every user, the caller's own user scope is looked at, which fails with `NOT_FOUND` for user 0 and for an unknown user. An `InstallComponent` reads the whole file into memory before it looks for the owner, so a file that is not for an installed package is read first.

The question depends on where the component goes, which its own manifest decides: for every user, the broker's `Request` for `admin.packages.install` with the reason `install <name> (<id>) for every user`, and for the caller's user `user.components.install` with the reason `install the component <name> (<id>)`. The question is always asked and waits as long as the broker does ([Install service](index.md#asking-the-broker)). The lock for changes is taken afterwards, and the owner, the version check and the checks of the package are made again under it.

The component is written as a package of its own with the records of an owned component, without `dev`, as no dependency and with no commands taken over. Neither method compares the app ID of the caller with `id`.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A component is refused at an install | Its file is not a valid package, or its ID does not start with the package's ID and a dot | The whole `Install` fails with `INVALID_ARGS`, optional components too. | Repair the package. |
| The file of a left-out component cannot be written | The file system fails | The `Install` returns the error after its packages are installed. | Repeat the install. |
| A kept file is gone or unreadable | It was removed, or the file system fails | `AddComponent` returns `NOT_FOUND`. | Install the component with `InstallComponent`. |
| The broker does not allow | No broker, no answer, or a refusal | `ACCESS_DENIED`, nothing written. | Ask again. |
| A kept file stays after the component was installed | Its removal ignores a failure | The file stays until the next install or removal of the package. | None needed. |
