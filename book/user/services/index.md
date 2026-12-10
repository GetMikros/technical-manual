---
title: Services
description: The thirteen services of the system are six in the boot image and seven in the system image. This page lists them with their start, their protocols and the pages that describe each.
---

## Overview

A service is a program that the service manager starts from a service manifest and that other programs reach by the name of a protocol. The thirteen services of the system are the packages under `user/services` that carry the metadata of a service. They keep the system's files in memory, decide permissions, start the drivers, log, tell the time, run login sessions and terminals, install packages and keep settings.

This page depends on the [service manager](../servicemgr/index.md), which starts and restarts them, the [manifests](../manifests/index.md), which define what a service declares, and the [process manager](../processmgr/index.md), which gives each one its namespace. Each service has a page of its own, and each of those pages ends in a reference of its protocols.

## Model

### The services

| Service | Start | Image | Protocols that it provides | What it is |
|---|---|---|---|---|
| [tmpfs](tmpfs/index.md) | boot | boot | `mikros.fs.Filesystem`, `mikros.fs.TemporaryFilesystem` | The in-memory file system and the temporary file system. |
| [union](union/index.md) | boot, after `tmpfs` | boot | `mikros.fs.Union` | Composes directory views from layers. |
| [permbroker](permbroker/index.md) | boot | boot | `mikros.permissions.Broker`, `AppNumbers`, `Permissions`, `SystemGrants` | Grants, checks and asks for permissions. |
| [logsvc](logsvc/index.md) | boot | boot | `mikros.log.Writer`, `OwnReader`, `Reader`, `Sources`, `ProcessSources` | Stores log records and the output of processes. |
| [devicemgr](devicemgr/index.md) | boot | boot | `mikros.driver.Removal`, `Shutdown`, `RootDrivers`, `Devices`, and `device.volumes` | Starts and supervises the drivers and publishes devices and volumes. |
| [timesvc](timesvc/index.md) | boot | boot | `mikros.time.Clock` | The system clock and the setting of the time. |
| [accountsvc](accountsvc/index.md) | boot, after `tmpfs` | system | `mikros.session.Accounts` | User accounts and their home folders. |
| [bootsvc](bootsvc/index.md) | boot | system | `mikros.boot.Attempts`, `mikros.boot.Version` | The record of boot attempts and the system version. |
| [sessionmgr](sessionmgr/index.md) | boot, after `devicemgr` and `accountsvc` | system | `mikros.session.Authorization`, `Elevation`, `Desktop`, and the forwarded `wayland`, `mikros.desktop.Opener` and `FilePicker` | Login sessions, seats, the greeter, elevation and the desktop. |
| [settingsvc](settingsvc/index.md) | boot, after `permbroker` and `logsvc`, restart `always` | system | `mikros.settings.Preferences`, `Registry`, `Admin` | Preferences and the registry of settings. |
| [pkgsvc](pkgsvc/index.md) | on demand | system | `mikros.packages.Installer` | Installs, updates and removes packages. |
| [termsvc](termsvc/index.md) | on demand | system | `mikros.terminal.Factory`, `Terminal` | Terminals with line discipline and job control. |
| [diagsvc](diagsvc/index.md) | boot | system, in diagnostic builds only | `mikros.diag.Overview` | A snapshot of processes and permissions for the console. |

The package `splash` under `user/services` is not a service: it has no install metadata, so no image holds it.

### Where a service lives

A service is installed as `system/services/system.<name>/<name>` with its manifest `service.yaml`. The six services of the boot image are all that the service manager can start before the root file system exists. The seven others are on the root file system. The [user space page](../index.md) lists the keys of a package that decide this. Ten of the thirteen are built on `mikros-rt` (`runtime = "rt"`); `bootsvc`, `pkgsvc` and `settingsvc` are built on the standard library.

### Groups

The services fall into six areas, and the reference of each service names the callers of its protocols.

- **Files:** tmpfs and union. Every other service that keeps state in a file reaches a file system through the protocols of `mikros.fs`.
- **Identity and permissions:** permbroker, accountsvc and sessionmgr. permbroker decides permissions, sessionmgr answers the broker's questions that need a person, and accountsvc holds the users.
- **Devices, time and boot state:** devicemgr, timesvc and bootsvc.
- **Logs and diagnostics:** logsvc and diagsvc.
- **Sessions and terminals:** sessionmgr and termsvc.
- **Packages and settings:** pkgsvc and settingsvc.

## Behavior

### Start

```mermaid
flowchart TD
    A["The service manager reads the manifests of the boot image"] --> B["permbroker starts first, then tmpfs"]
    B --> C["The rest of the boot-image services start in the order that the after lists give"]
    C --> D["The root file system becomes available"]
    D --> E["The service manager reads the manifests of the system image"]
    E --> F["accountsvc, bootsvc, settingsvc and sessionmgr start as the manifests order them, and diagsvc in diagnostic builds"]
    E --> G["pkgsvc and termsvc wait for the first connection"]
    B -- "permbroker does not start" --> X["The service manager marks every service as never starting"]
```

The service manager orders the boot services by their `after` lists and puts `permbroker` first and `tmpfs` early, as [Running and restarting services](../servicemgr/supervisor.md) describes. The manifests declare these dependencies besides those two: `union` and `accountsvc` come after `tmpfs`, `sessionmgr` after `devicemgr` and `accountsvc`, and `settingsvc` after `permbroker` and `logsvc`. An on-demand service starts at its first connection, or at boot when a boot service lists it in `after`; no `after` list of the thirteen names `pkgsvc` or `termsvc`.

## Invariants

- Every service is one package with one binary and one service manifest, installed at the path that its name gives.
- The services of the boot image start from the boot image, before the root file system exists.
- The boot image holds tmpfs, union, permbroker, logsvc, devicemgr and timesvc, and no other service.
