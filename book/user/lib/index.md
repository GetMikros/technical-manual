---
title: Libraries
description: The libraries under user/lib, the code that two or more packages share. This page lists all of them with the page that describes each, and groups them by subject.
---

## Overview

A library of user space is a crate under `user/lib` that two or more packages, or the build tool, use. A library has no program of its own: it is built into the packages that list it. This chapter describes what each library does, its formats and its limits; where a service or driver uses a library, the page of the service or driver says what it does with it. Many libraries were written for one subject and are described with it, so that this page links to them.

There are 34 libraries. The ones that file system and device drivers share are described with the [drivers](../drivers/index.md); the others are in six chapters of this part, below. The [C library](../runtime/libc/index.md) and the [runtime](../runtime/index.md) are not libraries of this directory and have chapters of their own.

## The libraries

| Library | Package | What it is | Described in |
|---|---|---|---|
| acl | `mikros-acl` | Access lists of nodes | [Boot image and file server libraries](images/index.md#access-lists-acl) |
| bootfs | `mikros-bootfs` | The boot image as a read-only file system | [The boot file system library](images/bootfs/index.md) |
| bootimage | `mikros-bootimage` | The index of the boot image | [Boot image and file server libraries](images/index.md#the-boot-image-bootimage) |
| casefold | `mikros-casefold` | Unicode simple case folding | [Text and data libraries](text/index.md#case-folding-casefold) |
| cli | `mikros-cli` | The base of the command-line programs | [Command line libraries](commands/index.md) |
| command | `mikros-command` | Reaching services from a command | [Command line libraries](commands/index.md) |
| curpack | `mikros-curpack` | Cursor theme files | [Wayland wire, keymap and cursor theme libraries](wire/index.md#cursor-themes-curpack) |
| display | `mikros-display` | The pixel conversion and the log screen of the display drivers | [Display drivers and the GPU protocols](../drivers/display/index.md) |
| evdev | `mikros-evdev` | The event model of input devices | [Shared driver code](../drivers/shared.md) |
| exfat | `mikros-exfat` | The volume code of exFAT | [File system drivers and the FAT server](../drivers/filesystems/index.md) |
| extract | `mikros-extract` | Safe extraction of archives | [Package and archive libraries](packages/index.md#extracting-safely-extract) |
| fat | `mikros-fat` | The volume code of FAT12, FAT16 and FAT32 | [File system drivers and the FAT server](../drivers/filesystems/index.md) |
| fatserver | `mikros-fatserver` | The file server of the FAT drivers | [File system drivers and the FAT server](../drivers/filesystems/index.md) |
| glob | `mikros-glob` | Wildcard patterns | [Text and data libraries](text/index.md#wildcard-patterns-glob) |
| gpudev | `mikros-gpudev` | The GPU device that GPU drivers publish | [Display drivers and the GPU protocols](../drivers/display/index.md) |
| inputdev | `mikros-inputdev` | The publication of keyboards, mice and pointers | [Shared driver code](../drivers/shared.md) |
| loader | `mikros-loader` | Loading ELF programs | [Boot image and file server libraries](images/index.md#loading-a-program-loader) |
| logview | `mikros-logview` | Log lines for the screen | [Text and data libraries](text/index.md#log-lines-logview) |
| manifest | `mikros-manifest` | Manifests, grants, profiles, paths and start order | [Manifests](../manifests/index.md) |
| mika | `mikros-mika` | The `.mika` package format | [Packages and the .mika format](packages/mika/index.md) |
| prefs | `mikros-prefs` | The settings service's engine and store | [Settings and account libraries](config/index.md) |
| printf | `mikros-printf` | The number conversions of `printf` | [Text and data libraries](text/index.md#number-conversions-printf) |
| runtrack | `mikros-runtrack` | The state of running files | [Boot image and file server libraries](images/index.md#files-that-run-runtrack) |
| schema | `mikros-schema` | Settings schemas | [Settings and account libraries](config/index.md) |
| settings | `mikros-settings` | The preferences client of apps | [The settings client library](config/settings/index.md) |
| storage | `mikros-storage` | The block protocols and the code of the disk drivers | [Shared driver code](../drivers/shared.md) |
| sums | `mikros-sums` | The checksum commands' core | [Command line libraries](commands/index.md) |
| tz | `mikros-tz` | Time zones | [Text and data libraries](text/index.md#time-zones-tz) |
| userdb | `mikros-userdb` | User records and password hashes | [Settings and account libraries](config/index.md) |
| virtio | `mikros-virtio` | The virtio transport | [Shared driver code](../drivers/shared.md) |
| wlwire | `mikros-wlwire` | Wayland messages | [Wayland wire, keymap and cursor theme libraries](wire/index.md#wayland-messages-wlwire) |
| xkb | `mikros-xkb` | The keyboard map wrapper | [Wayland wire, keymap and cursor theme libraries](wire/index.md#keyboard-maps-xkb) |
| yaml | `mikros-yaml` | The YAML reader | [Text and data libraries](text/index.md#the-yaml-reader-yaml) |
| zipfile | `mikros-zip` | The zip central directory reader | [Package and archive libraries](packages/index.md#the-zip-reader-zipfile) |

## Groups

- **Packages and archives:** mika, zipfile and extract, in [Package and archive libraries](packages/index.md).
- **Boot image and file servers:** bootimage, bootfs, loader, runtrack and acl, in [Boot image and file server libraries](images/index.md).
- **Settings, accounts and manifests:** manifest, schema, prefs, settings and userdb, in [Settings and account libraries](config/index.md).
- **Text and data:** yaml, glob, printf, casefold, tz and logview, in [Text and data libraries](text/index.md).
- **Command line:** cli, command and sums, in [Command line libraries](commands/index.md).
- **Graphics session:** wlwire, xkb and curpack, in [Wayland wire, keymap and cursor theme libraries](wire/index.md).
- **Drivers:** storage, virtio, gpudev, display, inputdev, evdev, fatserver, fat and exfat, in [Drivers](../drivers/index.md).
