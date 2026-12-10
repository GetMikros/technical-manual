---
title: Install service removals
description: How Remove plans a removal, asks the broker outside the lock for each package that goes for every user, removes components and unneeded dependencies, and what each deletion does.
---

## Overview

`Remove` deletes an installed package, the components that it owns, and the packages that were installed only because others needed them and that nothing needs any more. It plans the removal from what is installed, asks the broker when something goes for every user, and then takes the steps. This page covers the plan, the questions, the cascade and the steps of one deletion. The card is in the [reference](reference.md), the places in [Install service places and kept libraries](places-and-kept-versions.md), and the records that name owners and dependencies in [Install service records and files](records.md).

## Behavior

### Questions and plans

A question for the broker can stay open for a long time, and the lock for changes must not be held that long. `Remove` therefore plans while the lock is held and stops the plan at the first question that has no answer. It releases the lock, asks, and plans again from the start with the answers it has. The answers are kept by the package or component that the question was about. A plan that is whole is carried out under the same hold of the lock in which it was made, so what it saw is what it changes.

```mermaid
sequenceDiagram
    participant C as Caller
    participant P as pkgsvc
    participant B as Broker
    C->>P: Remove(id, global, keep_data)
    loop until the plan is whole
        P->>P: take the lock for changes, plan with the answers so far
        alt the plan reaches a question without an answer
            P->>P: release the lock
            P->>B: Request(admin.packages.install, remove name and ID for every user)
            B-->>P: a decision, or a failure, which counts as no
            P->>P: note the answer
        else the plan is whole
            P->>P: take the steps and clean the kept libraries
            P-->>C: OK
        end
    end
```

The scope is the caller's user for `global` false, which needs a lookup in the accounts service, and every user for `global` true. The plan has these parts, in this order:

```mermaid
flowchart TD
    A["plan"] --> B{"installed in the scope: an app, a library or a driver, the first found"}
    B -- "none" --> E1["NOT_FOUND"]
    B --> C["read every installed package of every user, and the records"]
    C --> D{"another installed package names the ID in its needs"}
    D -- "yes" --> E2["BAD_STATE"]
    D --> F{"a package for every user"}
    F -- "yes, no answer yet" --> Q["a question: remove the package"]
    F -- "yes, answer no" --> E3["ACCESS_DENIED"]
    F --> G["plan the deletion of the package and of its components"]
    G -- "a global component of a local package, no answer yet" --> Q2["a question: remove the component"]
    G --> H["plan the deletion of each package with the dependency mark that nothing needs"]
    H -- "a global component without an answer" --> Q2
    H --> I["the steps"]
```

The deletion of a package is planned after the deletions of the components that it owns, in the scope of the records ([Install service components](components.md#model)). A component that goes for every user, of a package for one user, needs `admin.packages.install`: when the broker does not allow it, the component stays installed and its record loses its owner, as a step of its own. A package for every user that is the target of `Remove` has the question first, and a refusal is `ACCESS_DENIED` with nothing changed. A removal for the caller's user asks nothing for the package itself.

### The cascade

After the target and its components, the plan looks for installed packages, of any scope and any user, whose record has the dependency mark and which no installed package names in `needs`. It plans their deletion one after the other, each time with the packages already planned left out of what is installed, until none is left. The packages that it removes are removed with `keep_data` false, and no question is asked for them, whatever their scope. A global component of one of them that is a package for one user can raise a question, as above.

The test of a need compares only the ID: a package that names an ID in `needs` keeps the package of that ID, whatever the version range, the scope or the user.

### The steps of one deletion

Each package of the plan is deleted by these steps, in order, while the lock is held. A step that fails ends the call with its error, and the later steps do not run.

| Step | What it does |
|---|---|
| 1 | Reads whether the package has `settings.yaml`, and deletes its subvolume. |
| 2 | Removes the owners of commands that this package held, so that another package of the scope that has the command takes it over ([Install service commands](commands.md)). |
| 3 | Deletes the folder of its kept components ([Install service components](components.md#left-out-components)). |
| 4 | For a driver, writes the boot list again and starts a new try of the boot ([Install service package parts](package-parts.md#drivers)). |
| 5 | For a package for every user that had services, tells the service manager. A failure is written to standard error. |
| 6 | Deletes the subvolume `public/<id>`, ignoring a failure ([Install service public folders](public-folders.md)). |
| 7 | When step 1 found a schema, tells the settings service to forget it, and the values too unless `keep_data` is true. A failure is written to standard error. |
| 8 | For an app, unless `keep_data` is true, deletes `users/<name>/apps/<id>` of the user of a package for one user, and of every user for a package for every user. It tries to delete a subvolume, and removes a folder with everything below it when that fails. A failure of the removal is ignored. |
| 9 | Removes the record of the package. |

When every step of every package is done, the kept versions of libraries that nothing needs any more are deleted ([Install service places and kept libraries](places-and-kept-versions.md#cleaning)), and a failure of that is the error of the call. The folders `state/apps/<id>/data` and `cache`, which an install makes for a package with services, are not removed. A step of the kind `Keep`, for a global component that was not allowed, only removes the owner from its record.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The package is needed | An installed package of any user names its ID in `needs` | `BAD_STATE`, nothing changed. | Remove the package that needs it first. |
| The broker does not allow | No broker, no answer, a refusal, or a question text of more than 256 bytes | `ACCESS_DENIED` for the target, nothing changed. A component stays installed without an owner. | Ask again. |
| The accounts service fails | It is missing, or lists no user | The plan fails with `NOT_FOUND`, `IO` or the status of the directory before anything changes. The deletion of an app for every user can fail at step 8, when the package is gone already. | The accounts service answers, then repeat `Remove`. |
| A step fails | A subvolume cannot be deleted, the file system or a service fails | The steps before it are done. A package whose step 1 ran is gone, and what its later steps would have done stays: owners of commands, kept components, the boot list, the public folder, the app's folders, the record. | A repeat of `Remove` removes the packages that are left, and gives `NOT_FOUND` for the one that is gone. A new install of the same ID replaces its record. |
