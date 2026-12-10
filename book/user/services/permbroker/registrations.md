---
title: Registered permissions and system grants
description: How manifests and grant lists give permissions to app IDs in the broker, what the broker trusts from its start, what ends the registrations, how they are listed, and the log lines about them.
---

## Overview

The broker does not read manifests of services, programs and drivers. Callers register their permissions: the broker's own start, `GrantSystem` and `GrantList`. This page covers what each registers, the rules that refuse a name, what `RegistrationsDone` ends, and `SystemGrants.List` and `ListPermissions`, which list them. The registrations are in memory only. How a registration enters a decision is in [Permission decisions and questions](decisions.md#check).

The service manager makes most calls ([Running and restarting services](../../servicemgr/supervisor.md#the-broker-and-the-grants) and [Service manager](../../servicemgr/index.md)), and the device manager makes `GrantSystem` for each driver it starts. [The manifests](../../manifests/index.md) say what a manifest may list.

## Model

| Source | Registers | For | Replaced or added |
|---|---|---|---|
| The broker's start | For `system.servicemgr`: `system.identity.set`, `system.permissions.read`, `system.permissions.request`, `system.permissions.set`, `system.devices.manage` and `admin.power.control`. For `system.permbroker`: the `permissions` of its own manifest. | Every user. | Fixed. |
| `GrantSystem` | Names of the scopes `system`, `admin` and `user` for an app ID. | Every user, installed apps and services. | Added, never removed. |
| `GrantList` | The grant list of an app ID that starts with `system.mikros.`. | Every user but user 0. | Replaces the earlier list of the app ID. |

A registration gives a permission only to a client whose `portable_checksum` is empty, so a portable app and a build have none. The same records decide who may call the broker: the caller's app ID must hold the permission that the method needs among the registrations of `GrantSystem` and the start, and a grant list or a stored grant does not count for it.

## Behavior

### The start

The broker's manifest comes from the `USER` startup handle 0, as [Permission broker](index.md#start-up) says, and its `permissions` must be known names of the scope `system` or `admin`. A name of the scope `user` or `default`, or an unknown one, ends the broker's start. The service manager's permissions are those in the table above.

### GrantSystem

`GrantSystem` checks every name first and adds none when one fails: an unknown name gives `NOT_FOUND` and a name of the scope `default` gives `INVALID_ARGS`, whichever comes first in the list. Names of the scopes `system`, `admin` and `user` are added to the set of the app ID. The call accepts any app ID and any such name, including the twelve that a grant list may not hold ([the reserved names](../../manifests/reference.md#reserved-names)), and it works after `RegistrationsDone`. A list longer than 32 names does not fit the call.

### Grant lists

`GrantList` fails with `BAD_STATE` once `RegistrationsDone` has succeeded. Then the app ID must start with `system.mikros.`, and every name must be known and be accepted by [`check_grant`](../../manifests/reference.md#mikros_manifestcheck_grant) as the entry of a list that is not a greeter's: a name of the scope `admin` or `user` that is not reserved, or one of `system.prompts.use`, `system.permissions.request` and `system.gpu_priority.use`. A name that fails gives `INVALID_ARGS` and registers none of the list. The list replaces the earlier one of the app ID, and an empty list is a list. The broker's own check of the app ID and of the names is the only one, so a list for an app ID that no package has is kept.

A list changes a decision in two ways, for a client of an app ID that has the list.

| Client | `admin` or `user` name of the list | `system` name of the list |
|---|---|---|
| Installed app, user other than 0 | `ALLOWED`. | `ALLOWED`. |
| Installed app, user 0 | Neither the list nor a manifest of the app ID gives it. | `DENIED`, even when a manifest registered the name. |
| Portable app or build | Neither the list nor a manifest gives it. | `DENIED`. |

A list does not change a stored grant. The list is looked at first, and a stored grant decides again when a later list no longer holds the name.

### RegistrationsDone

The first successful call closes the lists for good, logs each registered `admin` and `user` pair as granted, and makes the broker log the first `ALLOWED` that a process gets for a registered permission ([The log lines](#the-log-lines)). A second call fails with `BAD_STATE`. `GrantSystem` goes on working.

### Listing

`SystemGrants.List` gives the pairs of app ID and permission of every scope that the start, `GrantSystem` and the lists registered, sorted by app ID and then permission in byte order, 128 to a page, after the pair that the caller gives. Only a caller that holds `system.grants.manage` may call it. `ListPermissions` is open to every caller and gives the 68 names that the broker knows, in byte order, after the name given, 128 to a page. The service manager reads it before it registers a program manifest or a grant list, to leave out the names that the broker does not know. The names of a service manifest go to `GrantSystem` as they are, and the call fails for an unknown one.

### The log lines

| Line, at Info | When |
|---|---|
| `permbroker: <app ID> is granted <permission>` | For each `admin` and `user` name that `GrantSystem` registers after `RegistrationsDone`, and for each registered `admin` and `user` pair when `RegistrationsDone` succeeds. |
| `permbroker: allowed <permission> to process <pid> (<app ID>) of user <user>` | The first time that `Check`, `Request` or `Ask` answers `ALLOWED` for a process (a client with a kernel object ID) and a permission of the scope `admin` or `user` that a registration gives it, once the registrations are done. |
| `permbroker: allowed <permission> to process <pid> (<app ID>) by the elevation of user <admin>` | Every time an answer is `ALLOWED` only because the client is elevated. |

The second line is kept once for a process and permission in `logged`, by kernel object ID. When a new record is made and no sweep is under way, the broker starts one: it asks the process manager's `GetInfo` for the process ID of each recorded process and drops the records of a process that is not found or that has another kernel object ID. A call that fails some other way counts as alive. `Ask` makes a record but does not start a sweep.

## Invariants

- `GrantSystem` never removes a name, and `GrantList` replaces only the list of its own app ID, and only before `RegistrationsDone`.
- Lists are only for `system.mikros.` app IDs, and only before `RegistrationsDone`.
- A call that fails registers nothing.
- Registrations are not written to the grants file.

Deliberately absent: a call that removes a registration, a check that a registered app ID has a manifest, and a check that the caller registers for its own app ID. Whoever holds `system.permissions.set` may register any name for any app ID.

## Security considerations

- Only callers that hold `system.permissions.set` register: the service manager and the device manager. They register what a manifest of the system says, so the integrity of a registration is that of the manifest.
- A grant list cannot give the folder permissions, `user.volumes.access`, `user.network_volumes.access`, `admin.grants.manage` or `admin.settings.write`, and gives no `system` permission but three. A manifest registered through `GrantSystem` is not so limited: [the manifests](../../manifests/index.md#security-considerations) say which entries the readers refuse.
- A grant list gives nothing to user 0, to a portable app or to a build, and takes `system` names from them.
