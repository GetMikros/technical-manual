---
title: Install service public folders
description: How CreatePublic makes the public folder of an installed app with its access lists, how OpenPublic gives a holder of admin.public.write a connection to write one, and when a removal deletes it.
---

## Overview

An installed app can have a public folder, `public/<id>` in the root file system, that everyone can read and only the app can write. The app makes it with `CreatePublic`, and a process that holds the permission `admin.public.write` can write it with a connection from `OpenPublic`. The folder is a subvolume of its own, and an update of the package does not touch it. This page covers the two calls and the lists that the folder gets. How the process manager puts the folder into the namespace of a process is in [Namespaces of a process](../../processmgr/namespaces.md). The cards are in the [reference](reference.md).

## Behavior

### Making the folder

`CreatePublic` takes no arguments: the folder made is the caller's own app's. The service works from the identity that the service manager forwarded, which a request cannot change.

```mermaid
flowchart TD
    A["CreatePublic"] --> B{"a portable app, an ID that starts with system., or not a package ID"}
    B -- "yes" --> E1["ACCESS_DENIED"]
    B --> C{"installed as an app for every user, or for the caller's user"}
    C -- "no" --> E1
    C --> D{"public/id opens as a folder"}
    D -- "yes" --> E2["ALREADY_EXISTS"]
    D --> F["ask the broker's AppNumbers for the number of the app ID"]
    F -- "fails" --> E3["the status of the directory, IO, or the broker's status"]
    F --> G["create the subvolume public/id"]
    G -- "fails" --> E4["the status of the subvolume management"]
    G --> H["set the owner to user 0, then the access list, then the default list"]
    H -- "fails" --> I["delete the subvolume again, return the error"]
    H --> J["OK"]
```

A caller is installed for itself when a package of the kind app with its ID is installed for every user, or, for a caller that is not user 0, for the caller's user. A lookup of the user's name that fails is `NOT_FOUND`. Only an app counts: a library or a driver with the ID does not.

The access list and the default list of the folder are the same five entries:

| Entry | ID | Rights |
|---|---|---|
| `OWNER` | 0 | `READ`, `WRITE`, `EXECUTE` |
| `GROUP` | 0 | `READ`, `EXECUTE` |
| `APP` | The app's number | `READ`, `WRITE`, `EXECUTE` |
| `MASK` | 0 | `READ`, `WRITE`, `EXECUTE` |
| `OTHER` | 0 | `READ`, `EXECUTE` |

The app's number is the number that the broker gives its ID. The owner of the folder is user 0. The call takes no lock for changes, so two calls for the same ID can run at once, and the second one's creation of the subvolume fails.

### Opening it for writing

`OpenPublic(id, server)` checks that `id` is a package ID, asks the broker's `Request` for the caller and the permission `admin.public.write`, with the reason `write to the public folder of <id>`, and then connects `server` to `public/<id>` as a directory with the rights `READ` and `WRITE`. The question waits as long as the broker does ([Install service](index.md#asking-the-broker)). The call does not look for an installed package, and does not bind the connection to the caller with `Restrict`: the node is opened through the service's own connection to the root file system.

### When it goes

`Remove` deletes `public/<id>` for every package it removes, whatever its kind and scope, and ignores a failure ([Install service removals](removing.md#the-steps-of-one-deletion)). An update of a package does not. The folder is named by the ID alone, so a removal of one user's copy of an app deletes the folder that another user's copy of the same ID uses.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The folder cannot be made | The subvolume management is missing, or the file system is full or fails | The call returns the error. | Repeat the call. |
| The lists cannot be set | The file system refuses `SetOwner` or `SetAcl` | The subvolume is deleted again, and the call returns the error. A failure of that delete is ignored. | Repeat the call. |
| The broker has no number for the ID | The broker is missing or fails | The call returns the status of the directory, `IO` or the broker's status. | The broker answers. |
| The broker does not allow the write | No broker, no answer or a refusal | `OpenPublic` returns `ACCESS_DENIED`. | Ask again. |
