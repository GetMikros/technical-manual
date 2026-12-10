---
title: The boot attempts service
description: The boot attempts service reads and writes the MikrosBoot firmware variable for the booted version and tells every process that version. This page explains its model, start-up and failures.
---

## Overview

`bootsvc` serves two protocols. `mikros.boot.Attempts` reports whether the booted system version is still being tried, how many boots it has left and whether the bootloader fell back to another version, marks the version good, and starts a new try of it. `mikros.boot.Version` gives the booted version to every process.

It keeps no state of its own besides the booted version, which it takes from the kernel command line at start. Everything else is in the firmware variable `MikrosBoot`, which the bootloader counts down at each boot of an untried version ([Boot](../../../boot/index.md)). The service reads and writes that variable with the kernel's firmware variable calls, through a `FIRMWARE` resource that it makes from the root resource at start. It calls no other service. [The boot attempts reference](reference.md) lists the cards of the four methods, the layout of the variable and the limits.

## Model

### The booted version and the variable

The booted version is the value of the last `system=` word of the command line, which the bootloader appends. A command line without that word gives no booted version.

`MikrosBoot` is a record of 80 bytes. It names one system version, says whether that version is `trying` or `good`, and holds the number of boots that the bootloader still allows while it is tried. The service never counts boots down: the bootloader does. The service writes the record in two cases only, and always for the booted version.

| Call | Record written |
|---|---|
| `MarkGood` | The booted version, `good`, with 0 boots left. |
| `StartTrying` | The booted version, `trying`, with 3 boots left. |

A variable that is missing, has other attributes or another size than the record, a version field other than 1, a state other than `trying` and `good`, or a name length outside 1 to 64 counts as missing. A variable larger than the 1024 bytes that the service reads at once counts as missing too.

### What `GetState` says

`GetState` compares the booted version with the record.

| Field | Value |
|---|---|
| `version` | The booted version. |
| `good` | True when the record names the booted version and is `good`. |
| `tries_left` | The boots left of the record when it names the booted version, otherwise 0. |
| `fell_back` | True when the record names another version, is `trying`, and has 0 boots left. |

### The manifest

| Key | Value | Effect |
|---|---|---|
| `name`, `binary` | `bootsvc`, `/system/services/system.bootsvc/bootsvc` | The app ID is `system.bootsvc`. |
| `start` | `boot` | The service manager starts it at boot, with no `after`. |
| `boot_handles` | `root_resource`, `platform_info` | The root resource, which the service turns into a `FIRMWARE` resource, and the platform information, which holds the command line. |
| `provides` | `mikros.boot.Attempts` with the permission `system.boot_state.set`, and `mikros.boot.Version` with no permission | A client needs the permission to connect to `Attempts`, as [the permission check](../../servicemgr/directory.md#the-permission-check) describes. |
| `restart`, `stop_timeout`, `priority`, `permissions` | Not set | The defaults of [the manifest reference](../../manifests/reference.md): `never`, 10 s and 16, and no permission of its own. |

The package is in the system image only, and it is a program of the standard library that uses the executor and the generated interfaces of `mikros-rt`. The service manager reads its manifest from the root file system, so it starts when the root file system is available, in the order of [the root task](../../servicemgr/index.md#root-manifests). A process that connects to its protocols earlier gets `NOT_FOUND`. Nothing restarts it when it ends, and a later connection fails with `NOT_FOUND`, as [the state of a provider](../../servicemgr/directory.md#the-state-of-a-provider) says.

## Behavior

### Start-up

The service takes the `PROVIDER` startup handle and the boot handles with `USER` ids 1 and 5. It makes a `FIRMWARE` resource from the root resource and closes the root resource. It reads the command line from the platform information, as the [startup message](../../../kernel/startup/reference.md#the-startup-message) lays out: the offset at `0x48` and the length at `0x4C`, with the length cut to 4096 bytes. A command line that cannot be read or is not UTF-8 counts as empty. The booted version is the last `system=` word of the words that are separated by ASCII white space. The platform information is then closed, and the loop on `Provider.Connect` starts.

```mermaid
flowchart TD
    A["Start"] --> B{"PROVIDER, root resource and platform information present?"}
    B -- "no" --> X1["Message on standard error, exit code 1"]
    B -- "yes" --> C["Make the FIRMWARE resource from the root resource"]
    C -- "fails" --> X2["Message on standard error, exit code 1"]
    C --> D["Close the root resource, read the command line, find system="]
    D --> E["Executor fails: exit code 1"]
    D --> F["Serve Provider.Connect"]
    F --> G["Attempts connection: one task per connection"]
    F --> H["Version connection: one task per connection"]
    F --> I["Any other protocol, or an instance name: closed"]
    F -- "the provider channel closes" --> J["Exit code 0"]
```

### Marking the version good

`MarkGood` reads the variable first, so that it never replaces the record of another version. It writes only when the variable is missing, or names the booted version.

```mermaid
flowchart TD
    A["MarkGood"] --> B{"A system= word?"}
    B -- "no" --> X1["NOT_SUPPORTED"]
    B -- "yes" --> C["Read MikrosBoot"]
    C -- "kernel: NOT_SUPPORTED" --> X1
    C -- "any other failure" --> X2["IO"]
    C -- "read, or missing or invalid" --> D{"Booted name empty or over 64 bytes?"}
    D -- "yes" --> O1["OK, nothing written"]
    D -- "no" --> E{"The record names another version?"}
    E -- "yes: a version that the bootloader fell back from stays failed" --> O1
    E -- "no" --> F["Write: booted version, good, 0 boots left"]
    F -- "kernel: NOT_SUPPORTED" --> X1
    F -- "any other failure" --> X2
    F --> O2["OK"]
```

`StartTrying` has no read and no check of the record: it writes the booted version as `trying` with 3 boots left, whatever the variable holds, unless the name is empty or longer than 64 bytes, when it replies `OK` and writes nothing. `GetState` reads once and writes nothing.

### Callers in the tree

| Caller | Call | When |
|---|---|---|
| The session manager | `MarkGood` | Once the text console has started. |
| The install service | `StartTrying` | After it changed the list of boot drivers. |
| `uname` | `Version.Get` | To print the version. |

Both services that call `Attempts` list `system.boot_state.set` in their manifests.

## Implementation

| Module | Holds |
|---|---|
| `main` | The program entry. The host build has an empty `main`. |
| `attempts` | The record: decoding and encoding the 80 bytes, finding the booted version, `state`, `mark_good` and `start_trying`. It has no Mikros calls. |
| `service` | Mikros only: the startup handles, the firmware calls, the command line and the two servers. |

The program runs on one executor and one thread. One `Boot` value holds the `FIRMWARE` resource and the booted version, shared by `Rc`. Each connection is a task that handles its requests one at a time, and no request waits for anything: a call reads and writes the variable with blocking kernel calls and replies. Calls of different connections therefore never interleave.

## Invariants

- The service writes only `MikrosBoot`, only with attributes 7 and 80 bytes, and only with the name of the booted version.
- `MarkGood` never replaces a record that names another version.
- A record that the service cannot decode is treated as missing, never as an error.
- The service changes nothing in a call that fails.

Deliberately absent: counting boots down, choosing or switching a version, a check of the caller's identity in the service, a cache of the variable, and a retry of a failed firmware call.

## Failure modes

The exact state after each call is in the error tables of the [reference](reference.md#operations).

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| No booted version | The command line has no `system=` word | `GetState`, `MarkGood` and `StartTrying` reply `NOT_SUPPORTED`. `Version.Get` replies with an empty version. | None until the next boot. |
| No firmware variable service | The kernel returns `NOT_SUPPORTED` for the call | The same status, from the first read or write. | None. |
| A variable call fails | The firmware refuses the read or the write, or is out of resources | `IO`. | The caller may repeat the call. |
| The record is not valid | Another size, attributes, version, state or name length | It counts as missing: `GetState` says not good, 0 boots left, no fall back, and `MarkGood` writes a new record. | None needed. |
| The service does not start | A startup handle is missing, or the `FIRMWARE` resource cannot be made | A line on standard error and exit code 1. Nothing restarts it, and connections to its protocols fail with `NOT_FOUND`. | The next boot. |
| The version name is over 64 bytes | The `system=` word is longer than the interface allows | `GetState` and `Version.Get` cannot encode the reply, so the call stays unanswered. `MarkGood` and `StartTrying` reply `OK` and write nothing. | None. |

## Security considerations

- The permission `system.boot_state.set` is checked once, when the client connects to `Attempts`. The service does not read the identity that `Provider.Connect` carries, and every method of a connection is allowed.
- A holder of the permission can mark the booted version good, and can start a new try of it, which makes the bootloader count the boots again. It cannot name a version: the service always writes the booted one.
- `Version` is open to every process and gives only the booted version.
- The service keeps the `FIRMWARE` resource and not the root resource. The kernel restricts the variable calls to variables of the Mikros vendor, and the service uses one name.
- The booted version comes from the command line in the platform information, which the kernel makes from what the bootloader passes. The service does not take it from the variable.

## Considerations

**`MarkGood` does not replace another version's record.** The code comment gives the reason: a version that the bootloader fell back from stays failed.
