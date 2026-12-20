---
title: Packages and the .mika format
description: The mikros-mika library reads, checks and writes .mika packages, reads their manifest.yaml, checks package IDs and versions, and reads the library names of ELF images. This page explains how.
---

## Overview

A `.mika` file is one package: an index of entries sorted by path, a string table of the paths, and the data of the files. The library `mikros-mika` reads a package from any source of bytes, checks that it keeps the rules of the format, reads the entries with their contents checked against a checksum, writes a package from a tree, and reads and checks the package's `manifest.yaml`. It also holds the rules for package IDs and versions, the names that an ELF image's dynamic section carries, and the reasons that an app gives for its permissions.

The library is `no_std` with `alloc`. It depends on [`mikros-yaml`](../../text/index.md#the-yaml-reader-yaml) for the manifest, a zstd decoder for compressed entries, and SHA-256. The [install service](../../../services/pkgsvc/installing.md), the process manager, the settings service, the `pkg` program and the build tool use it. The layouts, the keys of `manifest.yaml` and the reasons for a refusal are in the [reference](reference.md).

## Model

### A package

| Part | Holds |
|---|---|
| The header | The magic `MIKAPKG1`, the version 1, the number of entries, and the offsets of the index and of the string table |
| The index | One entry of 80 bytes for each file, folder and link, in strictly increasing byte order of their paths |
| The strings | The paths of the entries, one after the other, in the order of the index |
| The data | The contents of the files and the targets of the links |

An entry has a kind (file, folder or symbolic link), the offset, the size and the stored size of its data, whether the data is compressed, the flags, and the SHA-256 of its contents. A folder has no data and a checksum of zeros. The only flag is `executable`. The data of a file that is not compressed starts at a multiple of 4096, so that a reader can map it from the package, and its stored size equals its size. A compressed entry holds one zstd frame that decompresses to exactly its size. A symbolic link's data is its target, in UTF-8.

The package must hold the file `manifest.yaml` at its root.

### The content checksum

The checksum of a package is a SHA-256 over every entry in the order of the index, except `manifest.yaml` and the file that the manifest's `signature` names. For each entry it takes the path, a zero byte, the kind (1 file, 2 folder, 3 link), the flags as two bytes little-endian, and the entry's SHA-256. The manifest gives it as `sha256:` and 64 lowercase hexadecimal digits. The manifest is left out so that it can hold the checksum, and the signature file so that it can sign it.

### IDs and versions

A package ID has two or more parts separated by `.`; each part starts with a lowercase ASCII letter and continues with lowercase letters, digits and `_`. An ID is at most 128 bytes. An ID that starts with `system.` belongs to the system and no package may use it. A component of a package has the package's ID followed by `.` and at least one more character.

A version is `<major>.<minor>.<patch>`, each a decimal number without leading zeros, optionally followed by `-` and a pre-release of letters, digits, `.` and `-` with no empty part between dots. Versions are ordered as Semantic Versioning 2.0.0 orders them: by the three numbers, a pre-release before its release, and pre-releases part by part, the numeric parts by value and before the others, the others by their bytes. A range is one or more comparisons separated by `,`, each `>=`, `<=`, `>`, `<` or `=` followed by a version; a version is in the range when it satisfies all of them. A comparison with no operator is not a range.

## Behavior

### Opening a package

`Package::open` reads the index from a source of bytes (a slice, or anything that reads at an offset) and checks it, in this order:

1. The header: the magic and the version. The index must lie in the file, and the string table must not start after its end.
2. Each entry: its path lies in the file, is UTF-8, is relative with no empty, `.` or `..` part, and comes after the path before it in byte order; its kind and its compression are known; the data of a file or link lies in the file; a folder has a checksum of zeros; an uncompressed file starts on a 4096 boundary and has its stored size equal to its size.
3. The manifest: the entry `manifest.yaml` exists and is a file.
4. Each link: the target is UTF-8, is relative, and does not lead out of the package by `..`.

A failure is `Invalid` with the reason that [the reference](reference.md#reasons-for-a-refusal) lists, or `Io` when a read fails. The contents of the files are not read until `read` is called, apart from the links', which are read with `read`, so that `open` can also fail with the reasons about contents and compression.

### Reading an entry

`read` returns the contents of an entry: a folder gives nothing; other entries are read from their data offset for the stored size, decompressed when compressed, and checked: the length must equal the size and the SHA-256 must equal the entry's. A compressed entry must be one zstd frame that is complete, with no bytes after it, and of exactly the stated size.

### Checking a manifest

`Manifest::parse` reads the manifest as YAML with a map at its root and takes the keys that the [reference](reference.md#keys-of-manifestyaml) lists, with their forms. It needs only `id`. `check` then requires what a package that is installed or run needs: a kind, a version, a name, a description and a checksum, an executable for an app, a driver file for a driver, and an ID that does not start with `system.`. `check_package` runs `check`, compares the manifest's checksum with the one of the package, and requires every file that the manifest names (icon, screenshots, recordings, signature, executable, components, commands, services and driver) to be a file or link of the package other than `manifest.yaml`. A manifest that a build folder holds, or that `pkg pack` fills in, may lack what `check` needs; `parse` accepts it.

### Writing a package

The `Builder` collects folders, files (with an executable flag) and links, sorts them by path, and writes the package with no compression, each file's data on a multiple of 4096, and the strings after the index. The `Builder` checks no path and no duplicate, so it can write a package that `open` refuses. Its `checksum` gives the content checksum that the written package will have, so that a manifest can name it before the package is written.

### Library names of an ELF image

`elf::names` reads a little-endian ELF64 image and returns the libraries that its dynamic section needs (`DT_NEEDED`) and its own name (`DT_SONAME`), read from the string table that `DT_STRTAB` and `DT_STRSZ` give inside a loadable segment. A file that is not such an image, or has no dynamic section, or a malformed one, gives nothing.

### The reasons of an app

`entry::reason` reads the `reasons` map of an app's `app.yaml` and gives the reason for one `user.` permission: a string of 1 to 256 bytes with no control character. A permission that is not a `user.` permission, a missing key, an empty, too long or malformed reason, and a file that is not a YAML map give nothing.

## Implementation

The library has the modules `format` (the layout, `Package`, `Builder`, the checksum), `manifest` (`Manifest`, `check`, `check_package`), `id`, `version`, `elf` and `entry`. A package is read through the trait `Source`, with the size and a read at an offset, which a byte slice implements.

## Invariants

- The entries of a package are in strictly increasing byte order of their paths, so a path is there once, and a binary search finds it.
- No path is absolute or has an empty, `.` or `..` part, and no link leads out of the package.
- The contents of every entry that `read` returns match its SHA-256.
- The checksum does not depend on the manifest or the signature file.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A package is refused | It breaks a rule of the format | `Invalid` with the reason | Build the package again |
| A file does not match | The contents differ from the entry's SHA-256, or a zstd frame is wrong or of another size | `read` fails with `Invalid` | Fetch the package again |
| A read fails | The source cannot give the bytes | `Io` | Retry |
| A manifest is refused | A key has a wrong form, or `check` finds something missing | An error with the key and the reason | Correct the manifest |
| The checksum differs | The package was changed after its manifest was made | `check_package` fails on `checksum` | Pack it again |

## Security considerations

A package is untrusted bytes. The index is checked before any content is read: every offset lies in the file, no path is absolute or has an empty, `.` or `..` part, and a symbolic link cannot point out of the package. The SHA-256 of each entry is checked when its contents are read, and the package's checksum ties the manifest to every other entry. The library does not check a signature: the manifest names the signature file, and the checksum leaves it out so that it can sign the checksum. Deciding whether to trust a package is the install service's, with the permission broker.
