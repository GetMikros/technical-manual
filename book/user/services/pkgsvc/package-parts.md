---
title: Install service package parts
description: How the install service checks and lists the services of a package, checks a driver and writes the boot list, refuses a grant list, and hands the settings schema of a package to the settings service.
---

## Overview

A package can bring more than files: services that the service manager runs, a driver that the device manager runs, a grant list, and a settings schema. This page covers what the install service checks of each at install, what it does afterwards, and what it tells the other services. The order of an install is in [Install service installing and updating](installing.md), and the manifests that the parts name are in [Manifests](../../manifests/index.md).

## Behavior

### Services

A package lists services in the `services` map of its manifest: a key and the path of a service manifest in the package. At install every listed file is read and parsed as the service manifest of a package service for the package's ID and that key, which [the manifest reference](../../manifests/reference.md#mikros_manifestparse_package_service) describes. A file that is missing or does not parse is `INVALID_ARGS`, and a line `the service <key> of <id>` with the kind of error goes to standard error. The size of the file is not checked.

The service manager lists the services of the packages for every user, and reads them again each time the install service tells it that they changed. The listing covers the installed packages of every kind in `apps`, `libraries` and `drivers`, and not those of a user: a package for one user can have its service manifests checked, and none is listed. A service is named `<id>.<key>`. The manifest does not bound the key, and `PackageService.name` holds 255 bytes: a listing page that holds a longer name is never sent, and the service manager's call is never answered.

| Call | Who | Result |
|---|---|---|
| `Services(after)` | The service manager only | The services whose names sort after `after`, in the order of their names, at most 64, each with its name and the app ID, which is the package's ID. |
| `ServiceManifest(name)` | The service manager only | The bytes of the service manifest file, read from the package's subvolume, when they are at most 16384 bytes. |

When an install writes a package for every user that has services, it makes the folders `state/apps/<id>/data` and `state/apps/<id>/cache` first, and then it tells the service manager with `PackageServices.ServicesChanged`. The service manager is told too when the replaced version had services and the new one has none, and when a removal deletes a package that had services. The call has no time limit, and a failure of it is only written to standard error: the service manager then reads the packages at its next `ServicesChanged`. The folders are not removed with the package.

### Drivers

A driver package has the key `driver` in its manifest, which must name the file `driver.yaml`, and installs for every user only. At install the file is read and parsed as an installed driver's manifest with the package's ID as its folder, which [the manifest reference](../../manifests/reference.md#mikros_manifestparse_driver) describes: it must have no service key, needs neither `bus` nor `ioports`, and matches only the hardware IDs of the installed forms. A parse error is `INVALID_ARGS`, with a line on standard error that names the driver, the kind of error and the line of the file. A driver is also refused with `INVALID_ARGS` when its `permissions` has an `admin` name, or a `system` name other than `system.permissions.request` and `system.filesystems.mount`.

An installed driver is a package at `drivers/<id>`. The bootloader loads the drivers that the boot list `drivers/boot-modules` names ([Boot](../../../boot/index.md)), and the install service writes it:

| Part | Value |
|---|---|
| First line | `# The installed drivers that the bootloader loads, written by pkgsvc.` |
| Next lines | `<id>/` for each folder of `drivers` whose name is a package ID, in the order of the IDs, whose `driver.yaml` parses for that ID with `boot: true`. A folder whose file cannot be read or parsed is left out. |

After each install or removal of a driver the service builds the list again, and compares it with the file. It writes nothing when the file holds the same text, or when there is no readable file and the list has only its first line. Otherwise it writes the file in place, with the mode `0o644`, creating or truncating it, and syncing it, and then asks the boot attempts service for `StartTrying`, which starts a new try of the boot ([bootsvc](../bootsvc/index.md)), so that a boot that fails with the new list falls back. A failure of the write or of the call is the error of the `Install` or `Remove`.

### Grant lists

The install service reads the `permissions.yaml` of the package, if it has one, and gives it to `check_install` with the grant list of a base copy ([the manifest reference](../../manifests/reference.md#mikros_manifestcheck_install), [Manifests](../../manifests/index.md#grant-lists)). It looks for a base copy only for an ID that starts with `system.mikros.`: the file `manifest.yaml` in `system/apps/<id>` of the root file system, and its `permissions.yaml`, which may be missing. A refusal is `INVALID_ARGS`, with a line on standard error.

The check of a package's manifest refuses every ID that starts with `system.` before this runs. The base copy is therefore never looked for, `check_install` always gets none, and a package that holds `permissions.yaml` is refused.

### Settings

A package that holds `settings.yaml` at its root has a settings schema. After an install writes a package, whatever its kind and whether it is a component, the service hands the schema to the settings service with `Registry.RegisterSchema`, and a removal takes it back with `UnregisterSchema`. The settings service accepts these two calls only from `system.pkgsvc`.

| What is handed over | Rule |
|---|---|
| The files | `settings.yaml`, and each `l10n/<tag>.yaml` with a `<tag>` that is not empty and has no `/`, in the order of their paths. The schema is first. |
| The owner and the user | The package's ID, and the user ID `4294967295` for a package for every user and the caller's user ID for a package for one user. |
| A file's name | At most 64 bytes. A translation with a longer name is left out, with a line on standard error. |
| The number of files | At most 64 in a call, the schema one of them. A translation after the 63rd that counts is left out, with a line. A file that cannot be read does not count. |
| A file's size | At most 1 MiB. A schema that is bigger or cannot be read ends the hand-over, and nothing is registered, so an earlier registration stays. A translation that is bigger or unreadable is left out, with a line. |
| The name | The manifest's `name`, cut at a character boundary to 256 bytes. |
| The icon | The manifest's `icon`, or empty when it has none or has more than 256 bytes. |
| How a file is given | Copied into a memory object of whole pages, given with the rights to read, map, inspect and transfer it, and not to write it. |

Each call, the connection included, waits at most 10 seconds. A failure, a refusal or a timeout is written to standard error and does not fail the install.

When a package is replaced by a version that has no `settings.yaml` and the replaced one had it, the service calls `UnregisterSchema` with `keep_values` true. A removal calls it for a package whose subvolume held a schema, with `keep_values` true when the call has `keep_data`.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A service or driver manifest is refused | It is missing, invalid, or asks for what a package may not | The install fails with `INVALID_ARGS`. | Repair the package. |
| The service manager is not told | It does not answer or refuses | The install or removal succeeds. The service manager's list of services stays as it was until it is told again or reads again. | The next change of a service of a package. |
| The boot list cannot be written | The file system fails | The install of the driver returns the error with the driver installed. The list is as it was, or partly written when the write was cut. | Repeat the install. |
| `StartTrying` fails | The boot attempts service is missing or refuses, for example when the system has no booted version | The call returns the error, the driver is installed and the list is written. | None by the install service: a repeat of the install finds the list written and asks nothing. |
| The settings service fails | It is missing, refuses, or does not answer in 10 seconds | The package is installed without its schema registered, or stays registered with the old one. | Install the package again. |
