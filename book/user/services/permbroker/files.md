---
title: Permission broker files and app numbers
description: The two files in which the broker keeps users' grants and the numbers of app IDs, where they are, their line formats, when they are read and written, and what happens when they cannot be.
---

## Overview

The broker keeps two text files, `grants` and `app-numbers`. It reads them once, after the root file system is published, and writes the one that changed a second after each change. The decisions that its other records hold, that is, registrations, held `admin` permissions and a build's answers, are never written. This page covers the files, the numbers of app IDs that `AppNumbers` serves, and the failures of reading and writing.

It depends on the service directory for the file system and on the file system's `Filesystem` and `Node` for the files. [Permission decisions and questions](decisions.md) and [Grants, revocation and confirmation](grants.md) say which calls change the grants.

## Model

### Where the files are

The folder is `state/permissions` below the root of the root file system, which a process sees as `/system/state/permissions` ([Namespaces of a process](../../processmgr/namespaces.md)). The broker makes the folders that are missing, with mode `0o700`, and the files have mode `0o600`.

When the root file system answers `GetRoot` with `READ_ONLY`, as a live system's does, the broker uses the temporary file system instead: the folder `live/state/permissions` of the `mikros.fs.Filesystem` instance that has no name, which processes of a live system see in the place of the first. Its files are lost when the machine stops. Any other error of the root, or no connection, ends the broker's use of files for the rest of its run.

### The lines

Both files are UTF-8, with one record to a line, and an empty line is ignored.

| File | A line | Written for |
|---|---|---|
| `grants` | `<user> <app ID> <permission> allowed` or `denied`, followed by ` <checksum>` for a portable app | Each stored grant, by user, app ID, checksum and permission. A build's answers are never stored. |
| `app-numbers` | `<number> <app ID>` | Each app ID that has a number, by number. |

The words are separated by one space. An app ID or checksum that is empty or holds a space or a control character cannot be written as a word, and its record is left out of the file. The permission of a line must be a known permission of the scope `user` or `default`, with `allowed` or `denied`.

### The numbers

A number is a `u32` from 1, never 0. `AppNumbers.Number` gives the number of an app ID: the number it has, or the first time it is asked, the lowest from 1 that no app ID has. A number is never taken back while the broker runs. `AppId` gives the app ID of a number. Every string of at most 128 bytes is an app ID to `Number`: it does not check the form, and the number of an app ID that cannot be written as a word is kept in memory only. The process manager puts the numbers into the subjects of namespace entries ([Binding to the process](../../processmgr/namespaces.md#binding-to-the-process)).

## Behavior

### Loading

The task `keep` starts with the broker. It watches `device.filesystem`, lists its instances, and waits for an `OnInstanceAdded` of that protocol until the instance `root` is listed. The broker answers `Check`, `Request` and the rest meanwhile from the records it has.

```mermaid
flowchart TD
    A["watch device.filesystem"] --> B{"instance root listed"}
    B -- "no" --> C["wait for an instance, list again"]
    C --> B
    B -- "yes" --> D["connect, GetRoot with read and write"]
    D -- "ok" --> G["make state/permissions"]
    D -- "READ_ONLY" --> E["connect to the temporary file system, make live/state/permissions"]
    D -- "another error, or no connection" --> F["log: the folder cannot be reached, and stop"]
    E -- "fails" --> F
    G -- "fails" --> F
    G --> H["read app-numbers"]
    E --> H
    H -- "an error, a missing file is not one" --> I["log, and stop: numbers wait"]
    H --> J["read grants"]
    J -- "an error" --> K["log, and go on with none"]
    J --> L["load both, mark loaded and changed"]
    K --> L
```

A file is read in pieces of 32768 bytes until a read returns nothing, and a file larger than 16 MiB is an error (`TOO_BIG`). A missing file is empty. The lines are then loaded:

- A line of `app-numbers` that has no number or a number of 0, whose app ID cannot be written, or whose number or app ID the store has already, is skipped.
- A line of `grants` is skipped when it has fewer than four words or more than five, when the fifth word is `build`, when its user is not a number, its decision is not `allowed` or `denied`, its permission is not a known one of the scope `user` or `default`, or the store has a grant for the same user, app ID, checksum and permission already. A grant that the broker made before the file was read is not replaced by the file.
- A file that is not UTF-8 has no lines. Nothing is skipped and nothing is logged.

A count of skipped lines is logged for each file as `permbroker: <n> lines of <file> were left out` at Warning. The broker then marks the files loaded and changed, so that what it kept and what it read are written once, as the next section says.

### Saving

Each change of the grants or the numbers calls `changed`, and the task `keep` then waits `SAVE_DELAY`, one second, so that the changes of that while go out together. It encodes both records and writes each file whose bytes differ from what it last read or wrote.

A file is written through `<name>.new`: the broker makes it, with `CREATE` and `TRUNCATE`, writes it in pieces of `WRITE_MAX` bytes, calls `Sync` on it, takes the folder's token, `Rename`s the new file over the old one, and calls `Sync` on the folder. A write of 0 bytes is an error. The numbers file is written first. A file thus holds either the old contents or the new ones.

A write that fails is logged as `permbroker: writing <file> failed: <error>` at Error. The change flag was cleared before the write, so the file is written again only at the next change, which writes every file that differs.

### Waiting for the numbers

`AppNumbers.Number` waits, after its permission check, until the files are loaded, so that no number is given that a stored one has. The task that serves a connection handles its requests one after the other, so the connection serves nothing else while it waits. `AppId` does not wait, and answers `NOT_FOUND` for a number that is stored and not loaded yet. A new number marks the numbers file as changed.

## Implementation

`Files` holds the `loaded` and `changed` flags and the wakers of the tasks that wait for each: the requests that wait in `loaded`, and the writer that waits in `next_change`. `keep` owns the connection to the folder and the bytes that it last read or wrote for each file. The store encodes and decodes the lines, in `encode_numbers`, `load_numbers`, `encode_grants` and `load_grants`.

## Invariants

- A file always holds a whole earlier state of the records: it is replaced by a rename of a file that was synced.
- No number is given before the stored ones are loaded, and an app ID has one number while the broker runs.
- A file whose bytes did not change is not written again.

Deliberately absent: a copy of a file that cannot be read or parsed, a retry of a failed write before the next change, and files for the registrations, the held permissions and the build's answers.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The folder cannot be reached | The root file system answers with an error other than `READ_ONLY`, the connection fails, or a folder cannot be made | The error `the folder of its grants cannot be reached`. Nothing is read or written for the rest of the run, and `Number` never replies. | Start the broker again. |
| The numbers file cannot be read | An error other than a missing file, or a file over 16 MiB | The same, and the grants are not read. | The same. |
| The grants file cannot be read | An error, or a file over 16 MiB | The grants start empty. The file is replaced the first time a grant is stored. | None; the old file is lost. |
| A line is left out | It does not parse, or was refused | A warning with the count. The file is written a second after the load, without the line. | None. |
| A file is not UTF-8 | Corruption | It loads as empty, with no warning, and is replaced a second after the load. For the numbers, new numbers start from 1. | None. |
| A write fails | The file system refuses, or is full | One error line. The file is written again at the next change. | A later change. |
| The broker ends within a second of a change | Any | The change is not written. | None. |
| A live system | The root answers `READ_ONLY` | The files are in memory, and are lost at shutdown. | None. |

## Performance

A change costs at most one write of each file that differs, a second later, and the whole file is written each time, in pieces of 32768 bytes with a `Sync` of the file and the folder. The broker reads each file once.

## Security considerations

- The folder has mode `0o700` and the files `0o600`. The broker reaches the root file system and the temporary file system with `system.filesystems.mount`, which its manifest lists.
- The broker trusts the content of the files as a record of what users decided. A line that does not pass the checks of `SetGrant` for its permission is not loaded, but the file is not otherwise authenticated.

## Considerations

**The files are written a second after a change.** The changes of that second go out together, as each file that is written commits the file system.

**A root that cannot be written is left as it is.** On a live system the files go to the temporary file system instead.

**No number is given before the stored ones are read.** So that no number is given that a stored one has.
