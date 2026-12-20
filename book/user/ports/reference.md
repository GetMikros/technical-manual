---
title: Port file reference
description: The tables and keys of a port.toml, the folders and stamp files that xtask makes for a port, the versions of the tools it pins, and the error texts of the checks on ports and prebuilt libraries.
---

## Overview

This page lists what xtask reads from `user/ports/NAME/port.toml` and what it writes while it builds a port. The [ports chapter](index.md) explains what xtask does with a port. A key that is not listed is refused, and so is a table that is not listed, with the text in the [errors](#errors).

## Types

### The files of a port

| File | Meaning |
|---|---|
| `user/ports/NAME/port.toml` | The pin and the settings of the port |
| `user/ports/NAME/patches/NNNN-NAME.patch` | A change to the source. Only files whose name ends in `.patch` count, in the order of their names, so the number sets the order. A port without the folder has no patches. |
| The license files of the port | Kept beside `port.toml`: `acpica` (`LICENSE.BSD-3-Clause`), `freetype` (`FTL.TXT`, `LICENSE.TXT`, `ZLIB-LICENSE.txt`), `musl` (`COPYRIGHT`), `tzdata` (`LICENSE`), `xkbcommon` (`LICENSE`), `wayland-protocols` (`COPYING`) and `xkeyboard-config` (`COPYING`); xtask reads none of them |

The file has the tables `source`, `build`, `tests`, `editions` and `prebuilt`; any other top-level key is refused. A port has either `source` or `prebuilt`, and a prebuilt port has none of `source`, `build` and `tests`.

### The table `[source]`

Required for a port that is not prebuilt. All three keys are required strings, and no other key is accepted.

| Key | Meaning |
|---|---|
| `url` | Where the archive is downloaded from |
| `sha256` | The SHA-256 of the archive, as a text; the comparison is case-sensitive |
| `dir` | The folder that the archive unpacks to; it is also the name of the folder in `target/sources/NAME`, and of the archive, `DIR.tar.gz`, for most ports |

These three values are not checked for form: an empty or malformed value is accepted and fails when the archive is downloaded. A few ports read the folder name for another purpose: `wayland-protocols` takes its version from it, and `acpica` and `tzdata` take the name of the release.

### The table `[build]`

Optional. The one key is `options`, a list of strings, empty by default: the options that a Meson or CMake project is configured with, such as `-Dbrotli=disabled` for Meson or `-DSDL_X11=OFF` for CMake. A port that is built by a module of its own, or only unpacked, has no table.

### The table `[tests]`

Optional. The one key is `data`, a list of the folders of the source, relative to it, that the tests read; empty by default. Only `xkbcommon` has it, with `test/data`.

### The table `[editions]`

Optional. Each key is a path under `/system`, such as `libraries/libvulkan.dlib`, and its value is a list of edition names, each `server` or `desktop`. The edition names are checked. A path that no table names is installed in every edition. Only the ports `wayland`, `vulkan-loader`, `mesa` and `llvm` have the table, besides the prebuilt `elegance`, and a test refuses it on any other port.

### The table `[prebuilt]`

Replaces `[source]`. All seven keys are required, non-empty strings, and no other key is accepted.

| Key | Meaning | Checked |
|---|---|---|
| `url` | Where the package is downloaded from | That it names a file |
| `sha256` | The SHA-256 of the package | Against the download |
| `repository` | The project's repository | No |
| `commit` | The commit that the package was built from | 40 lowercase hexadecimal digits |
| `workflow` | The run of the continuous integration that built it | No |
| `sysroot` | The sysroot release that it was built against | No |
| `toolchain` | The toolchain archive that it was built with | No |

### Folders and stamps

| Path | Holds |
|---|---|
| `target/sources/NAME/` | The archive and the unpacked, patched source `DIR`; the exceptions are `musl` (`target/musl`), `tzdata` (`target/tzdata`) and `llvm` (the archive in `target/llvm`, shared with the toolchain, and the source in `target/sources/llvm`); `acpica` keeps its libraries in `target/acpica`, and `elegance` its archive in `target/sources/elegance` and its unpacked tree in `target/prebuilt/elegance/tree` |
| `target/ported/NAME/build`, `target/ported/NAME/install` | The build folder and the staging folder of a Meson or CMake port; what it installed is `install/system` |
| `target/sysroot/` | The headers and libraries that programs are built against |
| `target/wayland-protocols/` | The protocol files that the compositor serves |
| `.mikros-patches` | In the unpacked source: a hash of the names and the contents of the patches |
| `.mikros-configured` | In `target/ported/NAME`: the configure command, the cross or toolchain file, the patch stamp and the soname of the C library |
| `ARCHIVE.verified` | Next to an archive: its size and time, which tell that its checksum was checked |

`cargo xtask image` prints the commit of each prebuilt library that the image holds.

### Pinned versions

| Tool | Version |
|---|---|
| LLVM, which builds everything | 23.1.4 |
| Meson | 1.12.1 |
| CMake | 4.4.5 |
| glslang, on the build host, for Mesa's shaders | 16.6.0 |

The pins of LLVM, Meson, CMake and glslang are in xtask itself and not in a `port.toml`, except the pin of the source of LLVM, which `user/ports/llvm/port.toml` repeats and xtask compares with its own.

## Errors

| Text | When it appears |
|---|---|
| `reading PATH`, `in PATH` | A `port.toml` cannot be read, or has a TOML error, which follows |
| `the file has an unknown key K` | A top-level key other than the five tables |
| `no [source] table` | A port with neither `[source]` nor `[prebuilt]` |
| `no string K` | A key of `[source]` that is missing or not a string |
| `[source] has an unknown key K`, `[build] has an unknown key K`, `[tests] has an unknown key K` | A key that the table does not have |
| `[build] is not a table`, `[tests] is not a table`, `[editions] is not a table`, `[prebuilt] is not a table` | A key of that name that is not a table |
| `[editions] names the unknown edition E for PATH` | An edition other than `server` and `desktop` |
| `[prebuilt] has no K`, `[prebuilt] has an empty K`, `[prebuilt] has an unknown key K` | A key missing, empty or not known |
| `the commit of [prebuilt] is not 40 lowercase hexadecimal digits` | A malformed commit |
| `a prebuilt library has no [source] table` (and the same for `[build]` and `[tests]`) | A prebuilt port with a table of a source port |
| `NAME is a prebuilt library, which has no source`, `the url of NAME names no file` | A source asked of a prebuilt port, or a URL without a file name |
| `checksum mismatch for URL: expected PIN, got ACTUAL` | The download does not have the pinned checksum |
| `failed to download URL`, `failed to create DIR`, `failed to move download to PATH` | A download or its files fail |
| `extracting ARCHIVE`, `applying PATCH` | The unpacking fails, or a patch does not apply; the status of `patch` follows |
| `user/ports/llvm/port.toml pins another release than LLVM X of xtask/src/llvm.rs` | The two pins of LLVM differ |
| `NAME: the entry X is outside include/, libraries/ and share/` | A prebuilt archive holds a file elsewhere |
| `NAME: the entry X is in the archive twice`, `NAME: the entry X is neither a file nor a folder`, `NAME: cannot read the archive entry L` | A duplicate name, a link or device, or a listing line that cannot be read |
| `NAME: the file X would replace a file of the system or of another port`, `NAME: the file X would replace a file of the port Y` | A file of a prebuilt archive clashes with an installed one |
| `PATH has the soname S, not N`, `PATH has no FILE`, `LINK in DIR is not a link to TARGET` | A built port whose installed library has another soname, lacks a file that xtask expects, or has a link that does not point where expected |
| `the [editions] table of NAME names PATH, which is not a file of the port` | An edition entry for a path that the port does not install |
| `configuring NAME`, `building NAME`, `installing NAME` | A Meson or CMake step fails; the tool's own error follows |
| `NAME: listing ARCHIVE failed` | The `tar` listing of a prebuilt archive fails |
| `NAME: the soname of F is S, not B` | A library whose `DT_SONAME` is not its file name |
| `NAME: F needs the ABI level N, and the C library of the sysroot gives M` | A library built for a newer ABI than the sysroot's |
| `NAME: X needs Y, which is in neither the sysroot nor the archive` | A needed library that is nowhere |
| `NAME: S needs the symbol Y, which none of its libraries defines` | An undefined symbol that no library of its needed closure defines |
