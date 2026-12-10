---
title: The union service
description: The union service builds views that lay several directories over each other, copies files up into a writable layer, hides names with whiteouts, and makes views that can be revoked as a whole.
---

## Overview

The union service serves `mikros.fs.Union`. A view is a directory tree that a client sees as one, built from up to eight layer directories that other file systems serve: a name resolves to the first layer that has it, directories of one name merge across the layers, and the first layer may be writable. A change goes to that layer: a file of a lower layer is copied up before it is changed, and a name that is removed but still held below is hidden by a whiteout. A second kind of view forwards every call to one directory and can be revoked, with all connections that were reached through it.

The service starts after tmpfs and calls nothing of its own: it uses only the layer directories that clients give it. Its caller in the tree is the process manager, which makes views that merge directories, such as the folders of a live system, and revocable views of folders for permission grants, as [Namespaces of a process](../../processmgr/namespaces.md) and [Permissions in the process manager](../../processmgr/permissions.md) describe. [Union view operations](view-operations.md) has the cards of the calls on a view, [Union revocable views](revocable.md) describes revocable views, and [The union reference](reference.md) lists the service protocol, the limits and the names.

## Model

### Views and layers

A view has a list of layers, each the connection to a directory that a client gave with `Union.Create`. The first layer comes first in every lookup. Only the first layer can be writable, and a view whose first layer is not writable is read-only. A view also has the most rights that its connections can have, and a flag that says whether its layer connections are bound to a subject. It is served on the channel that the client gave, and each `Open` or `Clone` of a directory of the view is a connection of its own, served by a task.

A directory of a view is a path from the root of the view and, for each layer, the connection to the directory at that path in that layer, or none. A layer has none when it does not hold the directory or when an earlier layer hides it.

### Whiteouts and opaque directories

A layer holds a file named `.wh.` followed by a name to hide that name in the layers after it. A directory that holds a file named `.wh..wh..opq` hides the directories of its name in the layers after it, and is called opaque here. A name that starts with `.wh.` is never found, never listed, and cannot be made through a view. These files live in the layers: the writable layer holds the ones that the service makes.

### The manifest

| Key | Value | Effect |
|---|---|---|
| `name`, `binary` | `union`, `/system/services/system.union/union` | The app ID is `system.union`. |
| `start`, `after` | `boot`, `tmpfs` | The service manager starts it at boot, after tmpfs. |
| `provides` | `mikros.fs.Union`, with the permission `system.unions.create` | A client needs that permission to connect, as [the permission check](../../servicemgr/directory.md#the-permission-check) describes. |
| `permissions`, `restart`, `stop_timeout`, `boot_handles`, `priority` | Not set | No permission of its own, the default `never` for `restart`, the default stop timeout, no boot handle and the default priority, as [the manifest reference](../../manifests/reference.md) lists. |

The package is a service of the boot image that uses the runtime `mikros-rt` without the standard library. It exits for good when it ends: nothing restarts it, and every view ends with it.

### What is a layer's answer

Every question of the service to a layer is an ordinary `Node` call on the connection that the client gave, or on one opened from it, so the layer's own server decides the rights and the errors: `ACCESS_DENIED` and `NO_SPACE` from a layer are passed on as they come, and a failed channel call becomes `IO`.

## Behavior

### Looking up a name

`Dir::lookup` asks each layer that has the directory, in order, to open the name without following a link and with `READ`. A view whose rights include `EXECUTE` opens the directories of the layers with `EXECUTE` as well where the layer allows it, so that files below them can be opened to run.

```mermaid
flowchart TD
    A["lookup of a name"] --> B{"Does it start with .wh. ?"}
    B -- "yes" --> M["Missing"]
    B -- "no" --> C["Next layer that has this directory"]
    C -- "none left" --> R
    C --> D{"What does the layer have under the name?"}
    D -- "a directory" --> E["Keep it; is it opaque?"]
    E -- "yes" --> Z["Stop: the directory is the merge so far"]
    E -- "no" --> W{"Is there a whiteout of the name in this layer?"}
    D -- "nothing" --> W
    W -- "yes" --> Z
    W -- "no" --> C
    D -- "another kind, no directory kept before" --> O["Found: that kind, in that layer"]
    D -- "another kind after a directory" --> Z
    D -- "an error other than not found" --> X["The lookup fails with it"]
    Z --> R{"Any directory kept?"}
    R -- "yes" --> F["Found: a directory of the kept layers"]
    R -- "no" --> M
```

So the first layer that holds the name decides, unless an earlier layer holds a whiteout of it, which stops the search, and directories merge as far as the layers that hold directories of that name, up to a layer that holds anything else of that name, a whiteout, or an opaque directory. A whiteout in the same layer as a directory of its name also hides the later layers.

### Listing

`ReadDirectory` builds the whole list of the directory each time it is called: the first layer's entries in that layer's order, then each later layer's names that no earlier layer has or whites out, with the whiteouts and the marker left out. The cookie is the index into that list. A page is up to 64 entries from the cookie, and the next cookie is the index after the last. The attributes of an entry come from the layer that it was taken from.

### Opening

`Open` resolves the path over the view, and each component is a lookup. A directory becomes a connection of the view. A file, a link or a socket is opened in the layer that holds it, and the client's server end goes to that layer's server, so later calls on the file do not pass through the union service. When the call changes anything, which it does with `WRITE` in the rights or with `CREATE`, `TRUNCATE` or `APPEND`, the file is first copied up and then opened in the writable layer. A missing name is made in the writable layer, after the whiteout of that name is removed there.

### Changing a view

```mermaid
flowchart TD
    A["A call that changes an entry"] --> B{"WRITE on the connection and a writable layer?"}
    B -- "no WRITE" --> X1["ACCESS_DENIED"]
    B -- "no writable layer" --> X2["READ_ONLY"]
    B -- "yes" --> C["Make this directory in the writable layer, with the ones above it"]
    C -- "a layer call fails" --> X3["The error of the layer, or IO"]
    C --> D{"What kind of change?"}
    D -- "remove" --> E["Remove the entry from the writable layer if it is there; whiteout it if a lower layer still shows it"]
    D -- "create" --> F["Remove the whiteout of the name, make the entry in the writable layer"]
    D -- "rename" --> G["Copy the file up if a lower layer holds it, move it in the writable layer, whiteout the old name"]
    D -- "link" --> H["Copy the file up if a lower layer holds it, link it in the writable layer"]
```

- **Copying a directory up.** A directory that the writable layer does not have is made there with the mode of the first lower layer that has it, and with that layer's access lists. The owner and the times are not copied.
- **Copying a file up.** A file of a lower layer is made in the writable layer with its mode, filled by `CloneRange`, or when the layer refuses that with `CROSS_DEVICE` or `NOT_SUPPORTED`, by reading and writing 32768 bytes at a time, and given its access lists, its `accessed` and its `modified` time. A link is copied by making a link of the same target. A socket cannot be copied up and gives `NOT_SUPPORTED`. A failure in the middle leaves the partial copy in the writable layer, where it hides the complete file below.
- **Removing.** The entry must be empty as the view shows it, when it is a directory. A directory that the writable layer has loses its whiteouts and its marker and is then removed. A whiteout is made when a lower layer still shows the name.
- **Making a directory over a whiteout.** The directory is made opaque, so that the directories of its name below do not come back.
- **Renaming a directory** that a lower layer holds fails with `CROSS_DEVICE`, and so does a name from a token of another view.

### Binding to a subject

`Restrict` on a directory of an unbound view makes a view of its own: it restricts the root of every layer to the subject, makes the directory of the same path in the new view, and serves the new channel with it. The layers' connections of the new view are bound, and `Restrict` on it gives `BAD_STATE`. A view that is not bound calls its layers as the connections that the client gave them, with no subject of its own.

### Start-up

`main` makes the executor, receives the startup transfer, takes the `Provider` channel and loops on `Provider.Connect`. A connection for `mikros.fs.Union` without an instance gets a task that serves `Union`, and any other connection is closed. The `ClientIdentity` is not read. The exit code is -1 when the executor or the transfer fails, there is no `Provider` channel, or it closes.

## Implementation

The package is one binary, `no_std`, with `unsafe` forbidden, and it has no host build.

| Module | Holds |
|---|---|
| `main` | The `Provider` loop, `serve` of `Union`, and `create`. |
| `view` | `View`, `Dir`, the lookup and the listing. |
| `dir` | The task of a connection to a directory, and the resolution of paths. |
| `change` | Names, copy-up, whiteouts, removal, rename, link and the tokens. |
| `revocable` | Domains, and the task of a connection of a revocable view. |

A connection to a directory is a `Dir`, a rights value and a task. A `Dir` is cloned freely: it holds a shared pointer to its view, its path and shared pointers to its layer directories. Nothing is locked, because the executor has one thread, and calls of several connections interleave at each wait for a layer. A layer's answer is not cached.

## Invariants

- A name that starts with `.wh.` is never found, listed or made through a view.
- Only the first layer of a view is written to, and in a view whose first layer is not writable every change is refused.
- A connection's rights are the requested rights masked by the view's, and a connection made by `Open` or `Clone` has a subset of its parent's.
- A file that is opened without a change is served by the layer that holds it, and one that is opened to change is served by the writable layer.

Deliberately absent: case-insensitive lookup, watches, locks and memory objects on a directory, a lock around a change, and the undoing of a change that failed in the middle.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A layer call fails | A layer's channel is closed, or its server fails | `IO` for a closed channel, otherwise the layer's error | None. Make the view again. |
| A copy-up fails in the middle | A layer refuses a write, or runs out of space | The error is returned, and the partial file stays in the writable layer and hides the complete file below | Remove the partial file from the writable layer itself. A removal through the view would hide the file below with a whiteout. |
| A rename fails after its first steps | The writable layer refuses the move | The whiteout of the new name is gone, so a lower file of that name shows again, and a copy-up that was made stays | None. |
| A failed unlink makes directories | `Unlink` of a missing name, or of the wrong kind, first makes the directory in the writable layer | The directory chain stays there | None. |
| A view is not made | The layers are empty, a lower layer is writable, or the message has more than eight layers | `INVALID` for the first two. For more than eight the client's encoder fails and nothing is sent, and a message that carries more is invalid and closes the connection. | Give a valid list. |
| Concurrent changes meet | Two connections change one name at once | A step that expects the name to be missing or present fails with the layer's error, such as `EXISTS`. | Repeat the call. |

## Performance

A lookup costs, for each layer that has the directory, one `Open` of the name; for a directory one more of the marker, and one more of the directory with `EXECUTE` in a view that has it; and one more of the whiteout name unless the lookup ended at that layer. Each of these makes a connection at the layer's server and drops it again. A path costs that for each component and, for each link that it follows, two more calls to read it. A `ReadDirectory` reads every layer's whole directory each time, so a listing of many entries in pages of 64 costs the whole list for each page. A file that is opened to read is not proxied, and costs no more than the lookups.

## Security considerations

- The permission `system.unions.create` is checked by the service directory when a client connects to `Union`, as [the permission check](../../servicemgr/directory.md#the-permission-check) describes, and the service makes no check of its own. A holder can make views over any directory connection it owns, can revoke any key, including keys that others made, and can make views in the domain of a key.
- The service does not check access lists itself. A layer's server decides each call on the connection that was given to it, so a view over a layer that was given with more rights than the view allows is limited by the view's rights, and a view over a connection with fewer rights is limited by the connection.
- A view that is not bound uses its layer connections as they were given, with the subject that each has already, if any. `Restrict` binds them to a new subject.
- Names of whiteouts cannot be made through a view, but a client with its own connection to a layer can make them there.
- Revocation closes the connections of a domain, and its other effects are on [Union revocable views](revocable.md).

## Considerations

**A file is opened in its own layer.** The module comment gives the reason: the client then talks to that layer's server.

**Layers are searched with `EXECUTE` in a view that has it.** The code comment says that this lets the files of the layers be opened to run.

**`Exchange` is refused.** The code comment says that a view cannot swap names of several layers in one step.
