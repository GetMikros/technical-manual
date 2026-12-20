---
title: Package and archive libraries
description: The libraries that read and write packages and archives. This page covers the zip archive reader and the safe extraction of entries, and points to the .mika package library.
---

## Overview

Three libraries handle files that hold other files. [`mikros-mika`](mika/index.md) reads and writes the `.mika` package format, which the install service and the process manager use. `mikros-zip` (the directory `zipfile`) reads the central directory of a zip archive, as `zip` and `unzip` do. `mikros-extract` puts the entries of an archive into a target folder and does not let a name or a link reach outside it, as `tar` and `unzip` do. The last two use the standard library and run on the host and on Mikros.

The page depends on the C library for `mktime`, `localtime_r` and `utimensat`, and on the file system through the standard library. The [package format](mika/index.md) has a page of its own.

## The zip reader: zipfile

### What it reads

`read(file)` takes a file that can be read and sought and returns the central directory: the records of the entries, where the directory starts, and where it ends. It does not read the data of the entries. The signatures are the constants `LOCAL` (`0x04034b50`), `CENTRAL` (`0x02014b50`), `END` (`0x06054b50`), `END64` (`0x06064b50`), `LOCATOR64` (`0x07064b50`) and `DESCRIPTOR` (`0x08074b50`).

### Steps

1. The end record is looked for in the last `22 + 0xffff` bytes of the file, from the end backwards: the last position that holds the signature `END` and whose comment fits. None gives the error "it is not a zip archive, or it is damaged".
2. The disk numbers, the counts, the size and the offset of the directory come from the end record. When 20 bytes before it hold the signature `LOCATOR64`, the library reads the ZIP64 end record that the locator names (56 bytes), checks its signature and that the locator's disk count is at most 1, and takes the values from it.
3. An archive that has a disk number other than 0, or counts that differ, is refused with "it spans several disks, which unzip does not take".
4. The directory must lie before the end records, and the number of entries must be at most its size divided by 46, plus 1.
5. Each record is parsed: the signature `CENTRAL`, a header of 46 bytes, then the name, the extra field and the comment. The name is read as UTF-8 with replacement. In the extra field the ZIP64 field (`0x0001`) supplies a size, a compressed size or an offset that the record holds as `0xffffffff`, in that order; the other fields are kept. A disk number other than 0 or `0xffff` refuses the archive.

### The record

A record has the name, `made_by`, `needed`, `flags`, `method` (`STORED` 0, `DEFLATED` 8), the time and date of MS-DOS, the CRC, the compressed size and size, the offset of the local header, the internal and external attributes, the extra fields without the ZIP64 one, and the comment. `mode` is the Unix mode in the high half of the external attributes, when `made_by` says `UNIX` (3) and the mode is not 0. An entry is a folder when its name ends in `/` or its mode is a directory, and a link when it is not a folder and its mode is a symbolic link. `modified` is the 32-bit time of the extended timestamp field (`0x5455`) when its flag bit 0 is set and it holds 5 or more bytes, and otherwise the time of MS-DOS.

The times of MS-DOS are local time. `from_dos` turns a time and a date into seconds since 1970 with `mktime`, and the C library's time zone. `to_dos` gives the time and date of a number of seconds with `localtime_r`, to two seconds: a time before 1980 is 0 and the date `0x21` (1980-01-01), and one after 2107 is `0xbf7d` and `0xff9f`.

### Errors

Errors are text. A failure to read is "cannot read the archive" with the reason, a file that ends before the bytes it should have is "the archive is cut short", and a damaged archive is the text above. `read_at(file, offset, count)` reads exactly `count` bytes at an offset, and fails if there are fewer.

## Extracting safely: extract

`mikros-extract` is for programs that unpack archives into a folder, the target. It makes sure that what an archive says cannot make a program write outside the target, and that the volume keeps free space.

### Names

`parts(name)` splits an entry's name at `/` and drops empty and `.` parts. A name that is absolute (starts with `/`) or has a `..` part is refused, with the reason "its name is absolute" or "its name has a .. part". `shown(parts)` gives the parts as a name for a message, `.` when there are none.

### The target

`Target::new(folder)` needs a folder that exists (`NotFound` when it does not, `NotADirectory` when it is something else) and keeps its real path, with every link resolved, to check absolute link targets against; without it every absolute target is refused.

`resolve(parts, follow)` finds where an entry goes, one part at a time from the target:

- A part that is a link on disk (one that was there before, or that an earlier entry made) is read and followed, at most 40 times (`LINKS_MAX`), and its target parts are put in front of the rest. A target that starts with `/` must start with the target's real path, which is cut off; any other absolute target leads out. A `..` part, which only link targets have, goes up; going above the target leads out.
- A path that leads out is refused with "its path passes through `<link>`, a link that leads out of the folder"; more than 40 links with "its path passes through too many links at `<part>`".
- The last part is followed only when `follow` is true, which a folder entry and the target of a hard link need.
- When a part does not exist, nothing after it is looked up.

The other calls work on the result of `resolve`:

| Call | Behavior |
|---|---|
| `parents(parts)` | Creates the folders that lead to the entry |
| `clear(parts)` | Removes a file or link that is in the entry's place, so that a file replaces a link and never opens it; a folder in its place is an error |
| `create(parts)` | A new file, which must not exist, opened with `O_NOFOLLOW` |
| `folder(parts)` | A folder, unless one is there; something else in its place is an error |
| `link(parts, target)` | A symbolic link to any target, which is never followed by this call |
| `hard_link(parts, to)` | A hard link to a file |
| `mode(parts, mode)` | The permission bits of the mode (`& 0o7777`), unless the entry is a link |
| `modified(parts, seconds)` | The modified time of the entry, a link itself, with `utimensat`, leaving the access time alone |
| `remove(parts)` | Removes the file of an entry that failed |
| `what(parts)` | The type of what is there, a link itself, or none |

### Copying and space

`copy(data, out, size)` copies exactly `size` bytes in pieces of 64 KiB, and fails with "its data is shorter than the N bytes that the archive gives" or "is longer", the second after it tries to read one more byte, or with a read or write error.

`room(space, parts, entry, size)` asks a `Space`, which the program provides, for the size and free bytes of the volume that holds the innermost existing folder of the entry's path. `fits` then refuses an entry when writing `size` bytes would leave less than 5% of the volume's size free, with the message "ENTRY: its N bytes would leave less than 5% of volume V free, which has F of T bytes free". A volume that reports a size of 0 has no part to keep.

The feature `testing` adds scratch folders and fixed-size volumes for the tests of the commands.

## Invariants

- A name is never absolute and has no `..` part when it reaches the target.
- A path that passes through a link that leads out of the target is refused before anything is written.
- A file is created only where nothing is, and never through a link.
- An entry is not written when it would leave less than 5% of its volume free.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A zip archive is refused | No end record, a damaged directory, or a spanning archive | An error text | Use a whole archive |
| An entry is refused | An absolute name, a `..` part, or a link that leads out | The entry is not written; the program says why | Extract a safe archive |
| A volume is nearly full | The entry would leave under 5% free | The entry is not written | Free space |
| An entry's data is the wrong length | The archive's size differs from the data | The copy fails; `remove` removes the file | None |

## Security considerations

An archive is untrusted. Names that name `..` or an absolute path, links that point out of the folder or that an earlier entry made, and entries that replace a link that points elsewhere cannot write outside the target. A link is created with any target but is never followed unless its target leads back into the folder.
