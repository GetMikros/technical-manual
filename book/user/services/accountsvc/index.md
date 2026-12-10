---
title: Accounts service
description: The accounts service keeps the users, checks passwords with delays after failures, creates, changes and deletes users, and makes their home folders. This page covers its model, behavior and failures.
---

## Overview

The accounts service, `accountsvc`, keeps the list of users: each one's ID, name, full name, kind, login mode and password hash. It serves `mikros.session.Accounts`, through which other components list the users, check a password, and create, change and delete a user. It makes the home folder of each new user, a subvolume of the root file system, and completes the folders of the users it finds at its start.

It depends on the permission broker for the permissions of its callers, on the file system for its data folder `/system/state/accounts` and for `/users`, and on the subvolume management of the root file system through the service directory. The session manager checks logins with it ([the session manager](../sessionmgr/index.md)). The calls are in the [reference](reference.md), and the folders in [User home folders](homes.md).

## Model

### The state

| State | Holds | Kept |
|---|---|---|
| The users | Records by ID, and the ID that the next user gets. | In the file `users`, read at the start, and in memory. |
| The owned users | The IDs of the users whose files all belong to them. | In the file `owned`. |
| The failures in a row | For each name, the failed attempts since the last success. | In memory. |
| The locks | One per name with an attempt under way, and one for all changes. | In memory. |
| The connection to the broker | Made on first use, dropped when a call fails. | In memory. |

A user's ID is at least 1000 and is never given again, even after the user is deleted. A name is a lowercase ASCII letter and then at most 31 lowercase letters, digits and `-`, and is unique. A user is `STANDARD` or `ADMIN`, and the last administrator can be neither deleted nor made standard. A login mode, `CONSOLE` or `DESKTOP`, is `DESKTOP` for a new user. The password is kept as an Argon2id hash only. The IDs below 1000, user 0 among them, are not records of the service.

### Who calls it

| Caller | Calls |
|---|---|
| The session manager | `Authenticate`, `ListUsers`, `GetLoginMode`. |
| The process manager, the package service, the C library, the commands `whoami` and `permissions`, and the library of commands | `ListUsers`. |
| The setup program, app ID `system.setup` | `CreateUser`, for the first administrator. |
| The command `accounts` | Every method but `Authenticate`. |

### The manifest

| Key | Value |
|---|---|
| `name`, app ID | `accountsvc`, `system.accountsvc`. |
| `start`, `after` | `boot`, `tmpfs`. |
| `restart` | Not given, so `never`. |
| Image | `system`, with the runtime `mikros-rt`. |
| `namespace` | `/system/state/accounts` and `/users`, both `rw`. |
| `permissions` | `system.permissions.read` and `system.permissions.request`, for `Check` and `Request`; `system.subvolumes.manage`, only to make and delete the subvolumes of home folders. |
| `provides` | `mikros.session.Accounts`, with no permission, so every process may connect and each method checks itself. |

[The manifests](../../manifests/index.md) say what these keys mean, [Namespaces of a process](../../processmgr/namespaces.md) why no other app has `/system/state/accounts`, and [Running and restarting services](../../servicemgr/supervisor.md) how the service is started. Like every service, it waits for the permission broker.

## Behavior

### Start-up

```mermaid
flowchart TD
    A["receive the startup message"] -- "fails" --> X["exit with -1"]
    A --> B["take the PROVIDER handle"]
    B -- "missing" --> X
    B --> C["take the entry for /system/state/accounts, open the folder"]
    C -- "no entry, or the folder cannot be opened" --> X
    C --> D["read users and owned"]
    D -- "unreadable, over 16 MiB, or not a file that the service wrote" --> X
    D --> E["take the entry for /users, keep it if it is that exact folder"]
    E --> F["start own_homes as a task"]
    F --> G["serve Provider.Connect"]
    G -- "the channel closes" --> X
```

A missing `users` file is an empty list and a missing `owned` file is an empty set. The entry for `/users` is kept only when it is the root of that path; another entry is dropped, and the service then has no home folders: `CreateUser` fails with `NOT_SUPPORTED`. The task `own_homes` and the file `owned` are in [User home folders](homes.md#at-start-up).

`Provider.Connect` is the only request. A connection for `mikros.session.Accounts` with no instance is served, and any other is dropped. Each connection has a task of its own. `ListUsers` and `GetLoginMode` are answered in it. Every other request runs as a task of its own, so that one that waits, such as a delayed attempt or an administrator's authorization, does not hold up the others. The session manager checks the name and password of an administrator, for an authorization that the broker asks of it, with `Authenticate` of this service, so a request that waits for such an authorization and that `Authenticate` are served together.

### Permissions

The service asks the broker through the connection `Checks` keeps, made through the directory to `mikros.permissions.Broker` on first use. A call that fails to complete drops the connection, and the next call makes a new one. An error status from the broker does not.

| Method | Rule |
|---|---|
| `ListUsers`, `GetLoginMode` | None. |
| `Authenticate` | `Check` of `system.users.authenticate` for the caller. |
| `CreateUser` | None for the first administrator, from `system.setup`; otherwise `Request` of `admin.accounts.manage`. |
| `DeleteUser`, `SetKind` | `Request` of `admin.accounts.manage`. |
| `SetPassword` | The caller's own account, with the old password; otherwise `Request` of `admin.accounts.manage`. |
| `SetFullName`, `SetLoginMode` | The caller's own account; otherwise `Request` of `admin.accounts.manage`. |

The reason of a `Request` names the action and the user, for example `Delete the user 1001`, and is what the administrator is shown. The broker allows `admin.accounts.manage` to an elevated caller and to one that an administrator allows for its process ([Permission broker](../permbroker/index.md)). Without a broker, or when it does not answer, a check is not allowed.

### Authenticating

```mermaid
sequenceDiagram
    participant C as Caller
    participant S as Accounts service
    participant B as Broker
    C->>S: Authenticate(name, password)
    S->>B: Check(system.users.authenticate)
    alt not allowed, or no broker
        S-->>C: ACCESS_DENIED
    else allowed
        S->>S: wait for the attempts for the name that came first
        S->>S: sleep for the delay of the failures in a row
        S->>S: verify the hash, or hash for a name that is unknown
        alt the password matches
            S->>S: clear the failures of the name
            S-->>C: the user's ID
        else it does not, or no user has the name
            S->>S: count one more failure
            S-->>C: ACCESS_DENIED
        end
    end
```

The attempts for one name run one at a time, in the order they came, under a lock that exists while an attempt is waiting or running. The delay is worked out when an attempt gets its turn from the failures in a row of the name: none while fewer than 5 have failed, then 1 second, and double for each failure after that, up to 300 seconds. It applies to the next attempt whatever its password. The failures are counted for a name that is unknown too, and `SetPassword` for the caller's own account counts and clears them in the same way. A restart of the service clears them.

### Changing the users

Every change takes the lock of changes, so they run one at a time. A change copies the users, applies the change to the copy, writes the file, and only then replaces the users in memory. A change that fails to write leaves the users as they were.

```mermaid
flowchart TD
    A["CreateUser"] --> B{"valid arguments"}
    B -- "no" --> E1["INVALID_ARGS"]
    B -- "yes" --> C{"no user yet, caller system.setup, kind ADMIN"}
    C -- "no" --> D{"the broker allows admin.accounts.manage"}
    D -- "no" --> E2["ACCESS_DENIED"]
    C -- "yes" --> L["take the lock of changes"]
    D -- "yes" --> L
    L --> M{"the name or /users/name is taken"}
    M -- "yes" --> E3["ALREADY_EXISTS"]
    M -- "no" --> N{"an ID is left, and /users and subvolumes exist"}
    N -- "no" --> E4["NO_RESOURCES or NOT_SUPPORTED"]
    N -- "yes" --> O["hash the password"]
    O --> P["make the subvolume and its folders"]
    P -- "fails" --> Q["delete the subvolume again, return the error"]
    P --> R["add the record, write the file"]
    R -- "fails" --> S["IO, the subvolume stays"]
    R --> T["reply with the ID"]
```

The first administrator is the only creation that asks no one: the caller's app ID is `system.setup`, the list is empty and the kind is `ADMIN`. The condition is tested again once the lock is held, so only one such call succeeds.

`DeleteUser` removes the record and writes the file. With `delete_home` it first makes sure that subvolume management is there, and after the file is written it deletes the subvolume `users/<name>`. Without it the folder stays. It does not look at the user's sessions or processes.

`SetPassword` hashes the new password before it takes the lock. For the caller's own account it checks the old password first, as `Authenticate` does.

## Implementation

The package has one binary of these modules: `main` for the start, `serve` for a connection, `service` for what each request does, `store` for the files, `checks` for the broker, `homes` for the folders and `lock` for a first-in first-out lock for the tasks of one executor, whose waiter that is dropped gives up its turn. `Service` holds the `Store`, the `Checks`, the handle of `/users`, the attempts, the map of locks by name and the lock of changes. The user records, the file format, the password hash and the delays are in the library `mikros-userdb`, which the build tool uses to write the file of an image too.

The `Store` writes a file by `<name>.new`: it makes the file with `CREATE` and `TRUNCATE` and mode `0o600`, writes it in pieces of 32768 bytes, calls `Sync` on it, and renames it over the old one. It does not call `Sync` on the folder. A password is a `Secret`, whose bytes are overwritten when it is dropped. The executor runs on one thread, so a task that computes a hash holds up every other task.

## Invariants

- The users file holds either the earlier users or the later ones.
- The users in memory are those of the last file that was written, and a change that failed to write is not in them.
- An ID is given once, and rises.
- The last administrator is never deleted or made standard.
- Attempts for one name are made one at a time, and changes one at a time.
- No password hash is in a reply.

Deliberately absent: a minimum for a password, a way to rename a user, the end of a deleted user's sessions or processes, a limit on attempts for different names, a re-read of the files after the start, and a retry of a failed write.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The service does not start | The users or owned file is unreadable or corrupt, the data folder cannot be opened, or a startup handle is missing | It ends with exit code -1, and nothing starts it again, as the manifest has no `restart`. | Repair the file or the folder, and start the service. |
| The broker cannot be reached | It does not run, or does not answer | Every method that needs a check or a request fails with `ACCESS_DENIED`. `ListUsers`, `GetLoginMode`, the first administrator and an own-account change that needs no check still work. | The broker answers again. |
| No subvolume management | The root file system has none | `CreateUser` and `DeleteUser` with `delete_home` fail with `NOT_SUPPORTED`. | Use a root with subvolumes. |
| The file cannot be written | The file system refuses or is full | `IO`, and nothing changes in memory. A `CreateUser` leaves the home subvolume it made. | Free space. A home folder that was left must be deleted before the name can be created. |
| The home folder is left over | A user deleted without `delete_home`, or a `CreateUser` whose file write failed | `CreateUser` of the name fails with `ALREADY_EXISTS` while `/users/<name>` exists. | None in the service: the subvolume `users/<name>` is deleted through the subvolume management of the root file system. |
| A user is deleted and the home stays | The file was written and the subvolume cannot be deleted | The reply is an error, and the user is gone. | As for a home folder that is left over. |
| Guessing a password | Many attempts for one name | After five failures in a row, each attempt waits up to 300 seconds, and only one runs at a time. | The delays end after a success or a restart. |

The folders' failures are in [User home folders](homes.md#failure-modes).

## Performance

A hash is Argon2id with 65536 KiB of memory, 3 passes and 4 lanes. It runs in the task that needs it, without a wait, so while it runs the service serves nothing else, `ListUsers` included. Each `Authenticate` makes one, even for a name that does not exist, a `SetPassword` for the caller's own account makes two, and a `CreateUser` or another `SetPassword` makes one. A change writes the whole users file. A name is looked up by a scan of the users.

## Security considerations

- A password is only ever checked against its Argon2id hash with a random 16-byte salt, and a hash with other parameters never matches. A wrong password, an unknown name and a missing permission give the same error.
- An attempt for an unknown name hashes too.
- A caller that holds `system.users.authenticate` can try passwords, and the delay slows only attempts for one name. The delay for a name also grows when a process of that user calls `SetPassword` for its own account with a wrong old password, so such a process can slow the user's next login.
- Only a caller whose app ID is `system.setup` can create an administrator without an administrator's approval, and only while no user exists.
- A change of another user's account, a deletion, and a change of kind need `admin.accounts.manage`, which the broker allows only for a manifest, an elevation or an administrator's answer for that process.
- `ListUsers` and `GetLoginMode` are open to every process.
- The users file has mode `0o600`, and [Namespaces of a process](../../processmgr/namespaces.md) refuses `/system/state/accounts` to every manifest but this service's.
- A password is held in a `Secret`, which overwrites its bytes when it is dropped.

## Considerations

**The record is added last.** A failure before it leaves no user, and `CreateUser` makes the folders first and deletes the subvolume again if they fail, so that no home folder is left that would keep the name from being used.

**Every request that may wait is a task of its own.** A delayed attempt, or an administrator's authorization that needs this service to check a password, would hold up the others.

**The home folder is a subvolume.** Only a file system with subvolumes makes one, so a root without them gives `NOT_SUPPORTED`.

**A file is replaced through a file of its own.** It always holds either the old contents or the new ones.
