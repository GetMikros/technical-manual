---
title: Package format reference
description: The byte layout of a .mika package, the keys of its manifest.yaml with their forms and defaults, the rules for IDs, versions and commands, and the reasons that the reader gives for a refusal.
---

## Overview

This page lists what the library `mikros-mika` reads and writes, as [the library page](index.md) explains it. All numbers in a package are little-endian. The page has the header and the entry, the keys of `manifest.yaml` that the library reads, the constants, and the reasons for a refusal. The effects of the keys on an install are in [Install service installing and updating](../../../services/pkgsvc/installing.md).

## Types

### Constants

| Name | Value | Meaning |
|---|---|---|
| `MAGIC` | `MIKAPKG1` | The first 8 bytes of a package |
| `VERSION` | 1 | The only version of the format |
| `HEADER` | 0x20 | The size of the header |
| `ENTRY` | 80 | The size of an index entry |
| `MANIFEST` | `manifest.yaml` | The manifest's path at the root |
| `ALIGN` | 4096 | The multiple that the data of an uncompressed file starts at |
| `EXECUTABLE` | 1 | The bit of an entry's `flags` that makes a file executable |
| `ID_MAX` | 128 | The longest package ID, in bytes |
| `SYSTEM_PREFIX` | `system.` | What the IDs of the system start with |
| `REASON_MAX` | 256 | The longest reason of an app, in bytes; private to the module that reads it |

### The header

| Offset | Size | Field |
|---|---|---|
| 0x00 | 8 | The magic |
| 0x08 | 4 | The version, 1 |
| 0x0C | 4 | The number of entries |
| 0x10 | 8 | The offset of the index |
| 0x18 | 8 | The offset of the string table |

The index is `count` entries of 80 bytes from its offset and must end inside the file. The string table must not start after the end of the file.

### An index entry

| Offset | Size | Field |
|---|---|---|
| 0x00 | 8 | The offset of the data; 0 for a folder |
| 0x08 | 8 | The size of the contents |
| 0x10 | 8 | The stored size: the bytes of the data in the file |
| 0x18 | 4 | The offset of the path, from the start of the string table |
| 0x1C | 4 | The length of the path in bytes |
| 0x20 | 1 | The kind: 1 file, 2 folder, 3 symbolic link |
| 0x21 | 1 | The compression: 0 none, 1 one zstd frame |
| 0x22 | 2 | The flags: bit 0 `executable` |
| 0x24 | 4 | Not read; the builder writes zeros |
| 0x28 | 32 | The SHA-256 of the contents; zeros for a folder |
| 0x48 | 8 | Not read; the builder writes zeros |

The index is in strictly increasing byte order of the paths. The data of a file or link lies from its offset for the stored size, inside the file. The builder lays the strings after the index and the data after the strings, a file's data at the next multiple of 4096 and a link's right after the data before it.

### Keys of manifest.yaml

The root of the file is a YAML map. The library reads these keys and no others; other readers read other keys. A path is relative to the package root with no empty, `.` or `..` part. `parse` needs `id` and the forms; `check` needs what its column says.

| Key | Form | When absent |
|---|---|---|
| `id` | A package ID | `parse` fails |
| `kind` | `app`, `library` or `driver` | `check` fails |
| `version` | A version | `check` fails |
| `name` | A string | `check` fails |
| `description` | A string | `check` fails |
| `icon` | A path | None |
| `screenshots` | A list of paths | Empty |
| `recordings` | A list of paths | Empty |
| `checksum` | `sha256:` and 64 lowercase hexadecimal digits | `check` fails |
| `signature` | A path | None; the file is left out of the checksum |
| `executable` | A path | `check` fails for an app |
| `portable` | A boolean | `true` |
| `installable` | A boolean | `true` |
| `install` | `global` or `local` | `global`; `local` for a driver is refused |
| `needs` | A map from a package ID to a range of versions | Empty |
| `components` | A list of paths, or of maps with `path` and an optional boolean `optional` (false when absent) | Empty |
| `bins` | A list of maps with `name` and `path` | Empty |
| `services` | A map from a key to a path | Empty |
| `driver` | A path | `check` fails for a driver |

A command name has lowercase ASCII letters, digits, `.`, `_`, `+` and `-`, and starts with a letter or digit.

### The content checksum

| Step | Bytes |
|---|---|
| For each entry in index order, except `manifest.yaml` and the file named by `signature` | The path, a byte 0, the kind byte (1, 2 or 3), the flags as 2 bytes, the entry's SHA-256 |
| Then | SHA-256 of all of these bytes |

## Errors

### Reasons for a refusal

`Package::open` and `read` fail with `Invalid` and one of these reasons, or with `Io` when the source cannot give the bytes.

| Reason | When |
|---|---|
| no .mika magic | The first 8 bytes are not the magic. A source of fewer than 32 bytes gives `Io`, as the whole header is read first. |
| an unknown version | The version is not 1 |
| an index outside the file | The index does not lie in the file, or its size overflows |
| paths outside the file | The string table starts after the end |
| a path outside the file | A path's bytes end after the end of the file |
| a path that is not UTF-8 | |
| a path that is absolute or has an empty, . or .. component | |
| paths out of order, or twice | A path is not greater than the one before it |
| an unknown entry type | The kind is not 1, 2 or 3 |
| an unknown compression | The compression is not 0 or 1 |
| data outside the file | The data of a file or link ends after the end of the file |
| a folder with a checksum | A folder's SHA-256 is not zeros |
| file data that is not page-aligned | An uncompressed file's offset is not a multiple of 4096 |
| a stored size that is not the size | An uncompressed file's stored size differs from its size |
| no manifest.yaml at the root | The entry is missing or is not a file |
| a link target that is not UTF-8 | |
| a link that is absolute or leads out of the package | The target is empty, starts with `/`, or a `..` takes its depth below the package's root: the depth starts at the link's own folder, each part of the target that is not `.` or `..` raises it, and each `..` lowers it |
| contents that do not match their checksum | The length or the SHA-256 of what was read differs |
| compressed data that is not a zstd frame, a zstd frame that cannot be decoded, compressed data that is not one zstd frame, a zstd frame of another size | The compressed data is not exactly one frame of the stated size |

### Errors of a manifest

A manifest error names a key and says why: the key is `manifest` for the file as a whole.

| Key | Why |
|---|---|
| `manifest` | "is not YAML with a map at its root"; "is not a map"; at `check_package`, "names a file that the package does not hold" |
| `id` | "is missing"; "is not a package ID"; "is one of the system's" |
| `kind` | "is not app, library or driver"; "is missing" |
| `version` | "is not a version"; "is missing" |
| `name`, `description` | "is missing" |
| any text key | "is not a string" |
| any path key | "is not a relative path in the package" |
| a list key | "is not a list" |
| `portable`, `installable` | "is not true or false" |
| `checksum` | "is not sha256: and 64 lowercase hexadecimal digits"; "is missing"; "does not match the package" |
| `install` | "is not global or local"; "is local for a driver" |
| `needs` | "is not a map"; "names something that is not a package ID"; "holds something that is not a version range" |
| `components` | "is not a list"; "holds a map without a path"; "has optional that is not true or false" |
| `bins` | "is not a list"; "holds something that is not a map"; "holds a command without name or path"; "names a command that is not a command's name" |
| `services` | "is not a map" |
| `executable` | "is missing", for an app |
| `driver` | "is missing", for a driver |
