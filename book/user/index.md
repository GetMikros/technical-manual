---
title: User space
description: All of user space is one Cargo workspace that xtask turns into a boot image and a system image. This page explains the kinds of component, where each is installed and how the first programs start.
---

## Overview

User space is everything that runs in processes on top of the kernel: the first program, the managers that start the others, the services, the drivers, the programs and the apps. All of it is one Cargo workspace, `user`, and the build tool `xtask` turns the packages of the workspace into two images, the boot image and the system image.

The kernel starts one program, `init`, and everything else starts from it. This chapter says what kinds of component there are and in which order the first ones start. The programs that make the system start, and the mechanisms that all programs share, have chapters of their own: [Program start and the runtime](runtime/index.md), [MIDL and the wire format](midl/index.md), [Manifests](manifests/index.md), [Init](init/index.md), the [Process manager](processmgr/index.md) and the [Service manager](servicemgr/index.md). The [services](services/index.md) and the [drivers](drivers/index.md) have chapters of their own, and so have the [C library](runtime/libc/index.md) and the [Rust standard library](runtime/std/index.md) under the runtime chapter, and the [libraries](lib/index.md). The [programs](programs/index.md) and the [system apps](apps/index.md) have chapters of their own. The ports are not described yet.

## Model

### The kinds of component

A package of the workspace says what it is in its `[package.metadata.mikros]`, and the directory of the workspace that holds it follows the kind.

| Directory | Kind | Holds | Installed as |
|---|---|---|---|
| `core` | `core` | `init`, `processmgr` and `servicemgr`, which start the system before any service runs | `init` for `init`, which names its path, and `system/<name>` for the other two |
| `services` | `service` | 13 services, each with a service manifest, and the package `splash`, which has no install metadata and so is in no image | `system/services/system.<name>/<name>` with its `service.yaml` |
| `drivers` | `driver` | 16 drivers, each with a `driver.yaml` | `system/drivers/system.driver.<name>/<name>` with its `driver.yaml` |
| `bin` | `program` | 69 programs: the shell, the console, the compositor, setup and the command-line utilities | `system/bin/<name>`, and a program that names a manifest also gets it in `system/programs/` |
| `apps` | `app` | 3 system apps, found by their `kind` | `/system/apps/system.mikros.<name>/`, with a manifest that the build tool writes |
| `lib` | none | 34 libraries that two or more packages, or the build tool, use | not installed as programs; the settings library has an `sdk` table, which makes the build tool install its client library in `system/libraries/` |
| `runtime` | none | the packages of the C library and of the runtime `mikros-rt`, and the patches of the Rust standard library | not installed as programs |
| `ports` | none | 22 third-party sources, each pinned by a `port.toml` with its checksum and patches | built from their sources |
| `tests` | `test` | 55 packages: test programs, probes, system tests and the test `init` | the 23 system tests, which have the kind `test`, as `system/bin/tests/<name>`; the test images name the other packages in lists of the build tool |

A package with no `runtime` key, or with `runtime = "std"`, is built on the Rust standard library. A package with `runtime = "rt"` is built on `mikros-rt` without the standard library, as `init`, `processmgr` and `servicemgr` are.

### The two images

The `image` key of a package decides where it goes. `boot` puts it in the boot image, and in the system image too. The boot image is the set of modules that the bootloader loads with the kernel, from which the kernel builds the boot image object that `init` reads, as [Kernel start-up](../kernel/startup/reference.md#the-boot-image-object) describes. `system` puts it in the system image only, and `tests` in the images for tests only. The boot image holds the programs that have to run before the root file system exists: `init`, `processmgr`, `servicemgr`, the 16 drivers, and the six services `devicemgr`, `logsvc`, `permbroker`, `timesvc`, `tmpfs` and `union`, besides the DejaVu fonts with their license, a fontconfig file and the time zone data. The system image is the root file system, a btrfs file system whose system partition is described in [Boot](../boot/index.md#the-storage), and it also holds everything of the boot image.

Which editions of the system install a package, and which build kinds, are keys of the same table. [Manifests](manifests/index.md) describes the manifests and the keys that decide what an image holds.

## Behavior

### The start of user space

```mermaid
flowchart TD
    A["The kernel starts init from the boot image"] --> B["init loads processmgr from the boot image and starts it"]
    B --> C["init registers with processmgr as process 1"]
    C --> D["processmgr starts servicemgr at init's request"]
    D --> E["servicemgr reads the manifests of the boot image and starts the boot services, the permission broker first"]
    E --> F["The root file system becomes available: processmgr switches the namespaces to it and tells servicemgr"]
    F --> G["servicemgr reads the manifests of the system image and starts the services that are new"]
    B -- "fails" --> X["init logs it and sleeps for ever"]
    C -- "fails" --> X
    D -- "fails" --> X
    D -. "once both are started" .-> H["init watches processmgr and servicemgr: if one ends, init exits and the kernel panics"]
    F -- "no root file system" --> Y["processmgr logs it and carries on"]
```

The kernel step is in [Kernel start-up](../kernel/startup/index.md#loading-and-starting-init). Init and what it does when a step fails are in [Init](init/index.md), the loading of programs in [Launching and ending processes](processmgr/launcher.md), and the order of the services in [Running and restarting services](servicemgr/supervisor.md).

## Implementation

The workspace has its own `Cargo.toml` in `user/`, and every package under `user/` belongs to it. `cargo xtask` builds it with the flags that the standard library port needs, and no package sets up a workspace of its own. A component is one package with one binary. What runs only on Mikros is left out of the host build of a package, so that the rest of the package has host tests.

The build tool decides what goes where from the metadata and not from lists in its own code. A new component is added by putting a package in the directory of its kind, with the keys `kind` and `image`. An app is the exception: it lives in `user/apps/<name>`, takes no `image` key, and the build tool refuses one.

## Invariants

- Everything in the boot image is also in the system image.
- A component is installed at the path that its kind gives, unless its metadata names a path, as `init` does, so a program finds the manifest of a service by the name of the service.
- The kernel starts exactly one program of user space, `init`, and the end of `init` stops the kernel.

Deliberately absent: a second workspace, and installing a component from a list in the build tool.
