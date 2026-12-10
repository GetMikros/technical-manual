---
title: User home folders
description: How the accounts service makes, completes, claims for the user and deletes a home folder, which is a subvolume of the root file system, and the file that records which users own all their files.
---

## Overview

Each user's home folder is `/users/<name>`, a subvolume `users/<name>` of the root file system with nine folders in it, all owned by the user. The accounts service makes it in `CreateUser`, deletes it in `DeleteUser` when asked, and at its start completes and claims the folders of the users it finds in its file. It works through two handles: the folder `/users` of its own namespace, for folders and owners, and the root file system's subvolume management, for making and deleting the subvolume. [Accounts service](index.md) has the requests and the [reference](reference.md) the errors.

## Model

A home folder has these folders, each made with mode `0o700`: `desktop`, `documents`, `downloads`, `pictures`, `music`, `videos`, `developer`, `libraries` and `apps`. The owner of the home folder and of each of them is the user's ID. Under `apps`, an app has a folder of its own, with folders in it, one of which is `package`.

The subvolume management is the instance `root` of the protocol `device.subvolumes`, which the service reaches through its directory when it needs it. The path it gives is relative to the root: `users/<name>`. A root file system that has no such instance makes `CreateUser` and a deletion with `delete_home` fail with `NOT_SUPPORTED`.

| Step | What it does | Used by |
|---|---|---|
| `create` | Makes the subvolume, then the home folder's folders, owned by the user. Deletes the subvolume if a folder fails. | `CreateUser`, `complete` |
| `complete` | Makes a missing home folder as `create` does, and the missing folders of an existing one. | Start-up |
| `own` | Makes the home folder, its nine folders, each folder in `apps`, and the folders in each of those the user's, where they have another owner. | Start-up |
| `own_all` | Makes everything below the home folder that user 0 owns the user's. | Start-up, once for each user |
| `delete` | Deletes the subvolume. | `DeleteUser` with `delete_home` |

## Behavior

### Making a home folder

`create` calls `Subvolumes.Create` with `users/<name>`. A refusal gives `ALREADY_EXISTS` for `EXISTS`, `NO_RESOURCES` for `NO_SPACE`, `NOT_SUPPORTED` for `NOT_SUPPORTED` and `IO` for every other error, and a call that does not complete gives `PEER_CLOSED`. The service then opens `/users/<name>` as a directory, sets its owner, and for each of the nine folders makes it with `CREATE`, `DIRECTORY` and `EXCLUSIVE` and sets its owner. A failure in this part is returned, after the service has asked to delete the subvolume again. The result of that deletion is not looked at, so a deletion that fails leaves the subvolume.

`CreateUser` first finds out whether `/users/<name>` exists, by opening it without following a link: an opened one is `ALREADY_EXISTS`, `NOT_FOUND` is free, and any other error is `IO`. The user ID that owns the folders is the one that the new record gets.

### At start-up

The service starts the task `own_homes` before it serves. It takes the users of its file, page by page, and the subvolume management once; a failure to reach that management is not an error, and `complete` then makes no missing home folder. Requests are served meanwhile, and the task does not take the lock of changes.

```mermaid
flowchart TD
    A["each user, by ID"] --> B["complete: open /users/name"]
    B -- "missing, subvolumes reachable" --> C["create it as CreateUser does"]
    B -- "missing, no subvolumes" --> D["log the error"]
    B -- "exists" --> E["make each missing folder, owned by the user"]
    C --> F["own"]
    D --> F
    E --> F
    F -- "fails" --> G["log the error, next user"]
    F --> H{"the user is in owned"}
    H -- "yes" --> I["next user"]
    H -- "no" --> J["own_all"]
    J -- "fails" --> K["log the error, not recorded"]
    J --> L["add the ID to owned, write the file"]
    L -- "fails" --> K
```

`complete` opens `/users/<name>` as a directory. When it exists, each of the nine folders is made with `EXCLUSIVE`: one that is there is left as it is, in its owner and content, and one that is made is owned by the user. `own` then sets the owner of the home folder, of each of the nine folders that exists, and, in `apps`, of each folder and each folder in those, when the owner is another. A folder that cannot be opened is skipped for the nine, and any other failure ends `own` with its status.

`own_all` is for the files that user 0 owns, which the installer or an earlier version of the system left in a home folder. It walks the home folder from the top, a folder at a time, reading each with its attributes. A file or link that user 0 owns is opened without following links and made the user's, and one that another user owns is left. A folder is opened and walked, and made the user's when user 0 owns it. The folder `package` of each app, in `apps/<app>`, is skipped, with what is in it. It is done once for each user: when it ends without failing, the ID is added to the file `owned`, which holds the IDs in decimal, one to a line. The IDs of deleted users stay in it.

A failure for one user is logged and the others go on, with these lines at Error:

| Line | When |
|---|---|
| `accounts: completing /users/<name> failed: <status>` | `complete` failed. `own` still runs. |
| `accounts: making /users/<name> the user's own failed: <status>` | `own` failed. `own_all` is not tried. |
| `accounts: making the files in /users/<name> the user's own failed: <status>` | `own_all`, or the write of `owned`, failed. The user is tried again at the next start. |

### Deleting

`delete` calls `Subvolumes.Delete` with `users/<name>`, with the status mapping of the creation, so that a subvolume that is not there gives `IO`. `DeleteUser` has written the users file before that, and the user is gone whatever the result.

## Implementation

The module `homes` has these functions and the nine names. A node is opened with rights `READ` and `WRITE`, and mode `0o700` for a folder it makes. The owner is set with `Node.SetOwner`, and the file system decides whether it is allowed. The walk of `own_all` keeps a stack of the folders to read with their paths below the home folder, and reads the entries in pages of up to 64 until a page is empty.

## Invariants

- A home folder that `create` made has the nine folders, all owned by the new user, or does not exist, unless the deletion of a subvolume that it asked for fails.
- An ID is in `owned` only after `own_all` completed for it and the file was written.
- A folder or file that exists is never replaced or emptied: the only changes are new folders and new owners.

Deliberately absent: the removal of a home folder by `own_homes`, a repair of a folder's mode, and an entry in `owned` when a user is created, so the next start walks the new user's home folder once.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The subvolume cannot be made | No subvolume management, no space, or the name exists | `CreateUser` fails with `NOT_SUPPORTED`, `NO_RESOURCES` or `ALREADY_EXISTS`. | Free space, or delete the folder. |
| A folder cannot be made or owned | The file system refuses | `CreateUser` fails and the subvolume is deleted again. | None needed. |
| The deletion of that subvolume fails | The file system refuses | The subvolume stays and keeps the name from being created. | Delete the subvolume. |
| A home folder is missing at start | The subvolume was deleted, or the image has the user and no folder | `complete` makes it when subvolumes are reachable, and otherwise logs an error. | Reach the subvolume management. |
| `own_all` fails part way | A read or an owner change fails | An error line. The files already changed stay changed, the ID is not recorded, and the next start walks again. | The next start. |
| The file `owned` cannot be written | The file system refuses | The same line, and the next start walks again. | The next start. |

## Security considerations

- The service sets owners only inside `/users`, the folder that its namespace holds, and only to the ID of the user whose home folder it is.
- A link is opened without following it, and is never walked: only the entries whose type is a directory are.
- The `package` folder of each app is the install service's, and `own_all` leaves it and what is in it.
- A folder that exists keeps its mode.

## Considerations

**The subvolume is deleted again when the folders fail.** No home folder is left that would keep the name from being used.

**`create` makes the folders before the record exists.** The user gets the ID that the next record will have, so that the folders are owned by the right user.
