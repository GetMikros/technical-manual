---
title: Accounts service reference
description: Every method of mikros.session.Accounts with its access check and errors, the types it uses, the layout of the users file, the password hash and the limits.
---

## Overview

The accounts service serves `mikros.session.Accounts`, 9 methods, on the connections that the service manager forwards. It calls the permission broker, the subvolume management of the root file system and the folders of `/users`. [Accounts service](index.md) describes how it works and [User home folders](homes.md) the folders.

The ordinal of a method is the number after `@` in its MIDL file. A method with an error clause returns a value of `mikros.base.Status`. In the rows `Access`, `Check` is a call of the broker's `Check` for the caller's identity, which allows only the answer `ALLOWED`, and `Request` is a call of its `Request`, with the reason given, which an administrator may allow ([Permission broker](../permbroker/index.md)). A broker that cannot be reached, a refusal and an error all count as not allowed. The caller's `user` is the user in the `ClientIdentity` that the service manager forwarded, which a request cannot change. Each method but `ListUsers` and `GetLoginMode` runs as a task of its own.

## Operations

### `Accounts.ListUsers`

```text
ListUsers(after: u32) -> (users: vector<User, 64>)
```

Ordinal 1. No error clause.

| Field | Value |
|---|---|
| Parameters | `after`, the ID of the last user that the caller has, or 0. |
| Access | None. Policy file: `public`. |
| Blocks | No. |
| Effects | None. The reply holds the users with an ID above `after`, by increasing ID, at most 64. A page of fewer than 64 is the last. `User` has no password hash. |

### `Accounts.Authenticate`

```text
Authenticate(name: string<32>, password: string<1024>) -> (user: u32) error Status
```

Ordinal 2.

| Field | Value |
|---|---|
| Parameters | `name` and `password` of a user. |
| Access | `Check` of `system.users.authenticate`. Policy file: `permission:system.users.authenticate`. |
| Blocks | While attempts for the same name that came first are done, for the delay of the name's failures in a row (none until five attempts in a row have failed, then 1 second before the next attempt, doubling with each further failure up to 300 seconds), and while the hash is computed. Nothing else is served during the hash. |
| Effects | A failure adds to the failures in a row of `name`, and a success clears them. They are in memory only. The password bytes are overwritten when the request ends. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The caller lacks the permission, no user has the name, or the password does not match. The three cases are not told apart, and an unknown name costs a hash as well. | A failure is counted for the name, except when the caller lacks the permission. |

### `Accounts.CreateUser`

```text
CreateUser(name: string<32>, full_name: string<128>, kind: UserKind, password: string<1024>) -> (user: u32) error Status
```

Ordinal 3.

| Field | Value |
|---|---|
| Parameters | `name` of the form that [Types](#types) gives, a `full_name` that is not empty, `kind` `STANDARD` or `ADMIN`, and a `password` that is not empty. |
| Access | Data-dependent. No check when the user list is empty, the caller's app ID is `system.setup` and `kind` is `ADMIN`. Otherwise `Request` of `admin.accounts.manage`, with the reason `Create the user <name>`. Policy file: `data-dependent:accountsvc::service::Service::create_user`. |
| Blocks | On the broker, which may wait for an administrator, then on the other changes (one at a time), the file system calls and the hash. |
| Effects | A subvolume `users/<name>` with the folders of [User home folders](homes.md) is made, owned by the new ID, then the user is added with the login mode `DESKTOP` and the next ID, and the file is written. The reply is the ID. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `kind` is not one of the two values, `name` is not a valid name, or `full_name` or `password` is empty. | Unchanged. |
| `ACCESS_DENIED` | The access check fails, or the first administrator was created by another call while this one waited for the lock. | Unchanged. |
| `ALREADY_EXISTS` | A user has the name, `/users/<name>` exists, or the file system answers that the subvolume exists. | Unchanged. |
| `NOT_SUPPORTED` | The service has no `/users` folder, the root file system has no subvolume management, or it answers `NOT_SUPPORTED`. | Unchanged. |
| `NO_RESOURCES` | Every ID up to `LAST_ID` has been assigned, the file system has no space for the subvolume or a folder, or channel endpoints cannot be made. | Unchanged. A subvolume that was made is deleted again. |
| `INTERNAL` | The kernel gives no random bytes for the salt. | Unchanged. |
| `NO_MEMORY` | The memory for the hash cannot be had. | Unchanged. |
| `IO` | The existence of `/users/<name>` cannot be told, the subvolume or a folder cannot be made or owned for another reason, or the users file cannot be written. | Unchanged. When a folder failed, the subvolume that was made is deleted again, and when the file write failed it stays. |
| `PEER_CLOSED` | The call to the subvolume management does not complete. | Unchanged. |

### `Accounts.DeleteUser`

```text
DeleteUser(user: u32, delete_home: bool) -> () error Status
```

Ordinal 4.

| Field | Value |
|---|---|
| Parameters | `user`, and whether to delete the home subvolume too. |
| Access | `Request` of `admin.accounts.manage`, with the reason `Delete the user <user>`. Policy file: `permission:admin.accounts.manage`. |
| Blocks | As `CreateUser`. |
| Effects | The user is removed and the file written. With `delete_home` the subvolume `users/<name>` is deleted after that. The ID is not given again. Without `delete_home` the folder stays, and the name cannot be created again while it exists. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The access check fails. | Unchanged. |
| `NOT_FOUND` | No user has the ID. | Unchanged. |
| `BAD_STATE` | The user is the only administrator. | Unchanged. |
| `NOT_SUPPORTED` | `delete_home` is set and the root file system has no subvolume management. | Unchanged. |
| `IO` | The file cannot be written. | Unchanged. |
| `IO`, `NO_RESOURCES`, `NOT_SUPPORTED`, `PEER_CLOSED` | The file was written, and the deletion of the subvolume fails or does not complete. `IO` includes a subvolume that is not there. | The user is gone and the home stays. |

### `Accounts.SetPassword`

```text
SetPassword(user: u32, old_password: string<1024>, new_password: string<1024>) -> () error Status
```

Ordinal 5.

| Field | Value |
|---|---|
| Parameters | `user`, the old password (read only when the caller is `user`), and a new password that is not empty. |
| Access | Data-dependent. When the caller's user is `user`: the old password must match, and no permission is needed. Otherwise `Request` of `admin.accounts.manage`, with the reason `Change the password of the user <user>`, and the old password is not read. Policy file: `data-dependent:accountsvc::service::Service::set_password`. |
| Blocks | As `Authenticate` for the own account, as `CreateUser` otherwise. |
| Effects | The hash of the new password replaces the old one, and the file is written. A wrong old password counts as a failed attempt of the user's name, as in `Authenticate`. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | The new password is empty. | Unchanged. |
| `NOT_FOUND` | No user has the ID. For another user's account this is found after the access check and the hash. | Unchanged. |
| `ACCESS_DENIED` | The old password does not match, or the administrator's request is not allowed. | Unchanged; a failure is counted when the old password was wrong. |
| `INTERNAL`, `NO_MEMORY` | As in `CreateUser`. | Unchanged. |
| `IO` | The file cannot be written. | Unchanged. |

### `Accounts.SetKind`

```text
SetKind(user: u32, kind: UserKind) -> () error Status
```

Ordinal 6.

| Field | Value |
|---|---|
| Parameters | `user`, and `kind` `STANDARD` or `ADMIN`. |
| Access | `Request` of `admin.accounts.manage`, with the reason `Change the kind of the user <user>`. Policy file: `permission:admin.accounts.manage`. |
| Blocks | As `CreateUser`. |
| Effects | The kind is set and the file written. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `kind` is not one of the two values; checked before the access. | Unchanged. |
| `ACCESS_DENIED` | The access check fails. | Unchanged. |
| `NOT_FOUND` | No user has the ID. | Unchanged. |
| `BAD_STATE` | The user is the only administrator and `kind` is `STANDARD`. | Unchanged. |
| `IO` | The file cannot be written. | Unchanged. |

### `Accounts.SetFullName`

```text
SetFullName(user: u32, full_name: string<128>) -> () error Status
```

Ordinal 7.

| Field | Value |
|---|---|
| Parameters | `user`, and a name that is not empty. |
| Access | Data-dependent. None when the caller's user is `user`. Otherwise `Request` of `admin.accounts.manage`, with the reason `Change the full name of the user <user>`. Policy file: `data-dependent:accountsvc::service::Service::set_full_name`. |
| Blocks | As `CreateUser`. |
| Effects | The full name is set and the file written. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `full_name` is empty. | Unchanged. |
| `ACCESS_DENIED` | The access check fails. | Unchanged. |
| `NOT_FOUND` | No user has the ID, which is found after the access check. | Unchanged. |
| `IO` | The file cannot be written. | Unchanged. |

### `Accounts.GetLoginMode`

```text
GetLoginMode(user: u32) -> (mode: LoginMode) error Status
```

Ordinal 8. Access: none, policy file `public`. It does not block. The reply is `CONSOLE` or `DESKTOP`.

| Error | Returned when | State after |
|---|---|---|
| `NOT_FOUND` | No user has the ID. | Unchanged. |

### `Accounts.SetLoginMode`

```text
SetLoginMode(user: u32, mode: LoginMode) -> () error Status
```

Ordinal 9.

| Field | Value |
|---|---|
| Parameters | `user`, and `mode` `CONSOLE` or `DESKTOP`. |
| Access | Data-dependent. None when the caller's user is `user`. Otherwise `Request` of `admin.accounts.manage`, with the reason `Change the login mode of the user <user>`. Policy file: `data-dependent:accountsvc::service::Service::set_login_mode`. |
| Blocks | As `CreateUser`. |
| Effects | The mode is set and the file written. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `mode` is not one of the two values; checked before everything else. | Unchanged. |
| `NOT_FOUND` | No user has the ID; checked before the access. | Unchanged. |
| `ACCESS_DENIED` | The access check fails. | Unchanged. |
| `IO` | The file cannot be written. | Unchanged. |

## Types

`User` is `id: u32`, `name: string<32>`, `full_name: string<128>` and `kind: UserKind`. `UserKind` is `STANDARD` 1 and `ADMIN` 2, and `LoginMode` is `CONSOLE` 1 and `DESKTOP` 2. A user created by the service has the mode `DESKTOP`.

A name has a lowercase ASCII letter first, then at most 31 lowercase ASCII letters, digits and `-`.

| Name | Value | Meaning |
|---|---|---|
| `FIRST_ID` | 1000 | The ID of the first user. IDs rise by 1 and are never given again. |
| `LAST_ID` | 2147483647 | The highest ID. After it, `CreateUser` fails with `NO_RESOURCES`. |
| `NAME_MAX`, `FULL_NAME_MAX` | 32, 128 bytes | The longest name and full name. |
| `LIST_MAX` | 64 | Users in one reply of `ListUsers`. |
| Free attempts, `DELAY_MAX` | 5, 300 s | Failures in a row before attempts are delayed, and the longest delay. The delay is 1 second after the fifth failure and doubles with each failure after it. |
| `FILE_MAX`, `WRITE_MAX` | 16 MiB, 32768 bytes | The largest file that the service reads, and the size of each write. Each read asks for 32768 bytes too. |
| Folders of a home folder | 9 | `desktop`, `documents`, `downloads`, `pictures`, `music`, `videos`, `developer`, `libraries`, `apps`. |

### The password hash

A hash is Argon2id, version 0x13, with a 16-byte random salt, 65536 KiB of memory, 3 iterations, 4 lanes and a 32-byte output, as a PHC string. A hash is checked only when it starts with `$argon2id$v=19$m=65536,t=3,p=4$`, so a hash with other parameters never matches.

### The users file

The file `users` in the folder of the service's data. Numbers are little-endian. A string is a `u16` length in bytes and then its UTF-8 bytes.

| Offset | Size | Field |
|---|---|---|
| 0 | 8 | Magic `MIKUSER2`. A file with the magic `MIKUSER1`, whose records lack the login mode byte, is read with the mode `DESKTOP`, and is written in the new form. |
| 8 | 4 | `next`, the ID of the next user, from `FIRST_ID` to `LAST_ID` + 1. |
| 12 | 4 | The number of records. |
| 16 | | The records, by increasing ID. |

| Offset in a record | Size | Field |
|---|---|---|
| 0 | 4 | The ID, from `FIRST_ID` and below `next`, above that of the record before. |
| 4 | 1 | The kind: 1 `STANDARD`, 2 `ADMIN`. |
| 5 | 1 | The login mode: 1 `CONSOLE`, 2 `DESKTOP`. |
| 6 | 2 and bytes | The name, a valid and unique one. |
| | 2 and bytes | The full name, at most 128 bytes. |
| | 2 and bytes | The password hash, at most 1024 bytes. |

A file with another magic, a value out of range, a name used twice, a string that is not UTF-8 or bytes after the last record is refused whole, and the service does not start. The file `owned` has the ID of each user whose files are all theirs, in decimal, one to a line. Both files are written through `<name>.new` and a rename, with mode `0o600`.
