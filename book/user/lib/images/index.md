---
title: Boot image and file server libraries
description: The libraries that read the boot image, load programs from it, track the files that run, and decide access lists. This page covers bootimage, loader, runtrack and acl, and points to bootfs.
---

## Overview

Five libraries serve the first programs and the file servers. `mikros-bootimage` reads the boot image that the bootloader hands over. [`mikros-bootfs`](bootfs/index.md) turns it into a read-only tree of nodes and serves it as a file system. `mikros-loader` maps a program's ELF image into a new process. `mikros-runtrack` keeps what a file server must know about the files that are run from and written to. `mikros-acl` holds the access lists that file servers check. The readers and the tree build on the host; the loader, the server of `bootfs` and the `midl` feature of `mikros-acl` use `mikros-rt` and are for Mikros.

The page depends on [Boot handoff](../../../boot/handoff/index.md), which makes the image, on [Init](../../init/index.md), which loads the first programs, and on the [process manager](../../processmgr/index.md), which loads every other program and serves the boot file system. The layouts and the cards are on this page, as the libraries are small.

## The boot image: bootimage

### Layout

The boot image is a memory object that holds an index and then the contents of the boot modules. All numbers are little-endian.

| Offset | Size | Field |
|---|---|---|
| 0 | 8 | The magic `MIKROSBM` |
| 8 | 4 | The version, 1 |
| 12 | 4 | The number of modules |

The 16-byte header is followed by one entry of 24 bytes for each module, from offset 16:

| Offset | Size | Field |
|---|---|---|
| 0 | 8 | The offset of the module's contents in the image |
| 8 | 8 | The size of the contents |
| 16 | 4 | The offset of the path in the image |
| 20 | 4 | The length of the path |

### Behavior

`modules` checks the magic and the version (the error `Header` otherwise), reads the count, and builds a module for each entry in order: its path and its data are the byte ranges that the entry names. A field, a path or a data range that lies outside the image, or whose arithmetic overflows, gives `Entry(i)` for the first such entry. `find` returns the data of the first module whose path equals the given one, and nothing when the index has an error. The reader does not check the alignment of the contents, overlaps, whether a path is UTF-8, or duplicate paths.

The library is used by [init](../../init/index.md), which finds the first programs by path, and by `bootfs`.

## Loading a program: loader

`mikros-loader` maps a native executable into a process and reserves the main thread's stack. It does not build the arguments or the startup transfer: its caller does. The checks that it makes are listed in [What the loader checks](../../init/index.md#what-the-loader-checks); this section adds what the library gives.

| Item | Behavior |
|---|---|
| `load(process, image)` | Checks the file, maps its `PT_LOAD` segments into the process at an address that the kernel chooses, and returns the base, the entry, the program headers' address and count, whether the image names an interpreter, and the first executable range. |
| `is_dynamic(file)` | Makes the same checks and tells whether the image has `PT_INTERP`. |
| `stack(process)` | Reserves 8 MiB and one page, maps the 8 MiB read-write above the first page, which stays unmapped as a guard, and returns the top. |
| `Image` | The file's bytes; a memory object that holds the file from offset 0, which the non-writable segments map; and a function that makes a private memory object of the file's bytes from a page-aligned offset, for a writable segment. |
| `INTERPRETER` | `/system/libraries/ld-mikros.dlib`, the only dynamic linker that an image may name |

The segments are mapped as follows. The loader reserves one anonymous range for all of them, from the lowest page to the highest, which sets the base. A segment without write is mapped from the shared object, read, and execute when `PF_X` is set, over the reservation. A writable segment is mapped from a private copy made by the caller's function, with the bytes after the file's part of the last page zeroed, as read and write only; the rest up to the page-aligned size in memory is an anonymous zero object. A writable segment never executes.

An image may have at most 16 loadable segments (`Unmappable` beyond). A writable segment that has no bytes in the file is only anonymous memory. The errors are `NotElf`, `NotPositionIndependent`, `OutsideFile`, `WriteExecute`, `Overlap`, `Interpreter`, `NoAbiNote`, `AbiLevel`, `Unmappable` and the status of a failing system call. The page below the stack's first page is reserved with no access.

The ABI note of the image is looked for in the `PT_NOTE` segments: a note of type 1 with the name `Mikros` whose descriptor is two 32-bit numbers, the lowest level the image needs and the level it was built for. The loader refuses an image with no note, and one whose lowest level is above `ABI_LEVEL`, which is 0; the second number is read and not used.

The users are init, for the first programs, and the process manager, which also asks `is_dynamic` to require that an application names the linker.

## Files that run: runtrack

A file server that hands out memory objects for a file must refuse a change to a file that is being run from, and refuse to hand out an object to run from while a handle to write exists. `mikros-runtrack` is the state for one file, with no dependencies. It tells the server, with the kernel's `UNREFERENCED` signal, when no handle is left.

| Operation | Behavior |
|---|---|
| `gave(execute, write)` | A handle was given: counts it, clears `unreferenced`, and sets `executing` or `writable`. Returns true when no wait is registered, so that the server must register one. |
| `register(key)` | Records the key of the wait that the server registered and the number of handles given so far. |
| `packet(key, next_key)` | A packet arrived. For the registered key, with no handle given since the registration, the file is `unreferenced` and not `executing`: returns `Unreferenced`. With handles given since, returns `Again(next_key)`, and the server registers a new wait. Any other key gives `Unknown`. |
| `busy_for_change()` | True while the file is `executing`: a change to the file gives `BUSY`. |
| `busy_for_execute(clean)` | True while the file is `writable`, unless it is `unreferenced` and `clean`: an object to run from gives `BUSY`. |
| `settle(clean)` | When `unreferenced` and `clean`, clears `writable`. |
| `waiting()` | True when a wait is registered. |
| `idle()` | True when the file is neither `executing` nor `writable` and no wait is registered. |

The users are [tmpfs](../../services/tmpfs/index.md), the [btrfs driver](../../drivers/filesystems/btrfs/index.md) and the FAT server.

## Access lists: acl

`mikros-acl` holds the access list of a node as entries of a tag, an id and rights. The tags are `Owner`, `User` (id is a user), `Group`, `App` (id is an app number), `Mask` and `Other`; the rights are `READ` 1, `WRITE` 2 and `EXECUTE` 4. How a file server uses a list is on the [tmpfs access page](../../services/tmpfs/access.md#the-access-list-check); the library gives:

| Item | Behavior |
|---|---|
| `from_mode(mode)` | The three entries `Owner`, `Group` and `Other` from the bits of the mode |
| `is_extended(list)` | True when the list has an entry other than those three |
| `checked(list)` | The list sorted by tag and id when it is valid: exactly one `Owner`, `Group` and `Other`; a `Mask` exactly when there is a `User` or `App` entry; rights of the three bits only; ids other than 0 only for `User` and `App`; each tag and id once |
| `mode_of(list, mode)` | The mode with the owner bits from `Owner`, the group bits from `Mask` when there is one and otherwise from `Group`, the other bits from `Other`, and the bits above `0o777` kept |
| `allows(list, owner, user, app, wanted)` | The `Other` rights, with those of `Owner` for the owner and of a matching `User` or `App` entry cut by `Mask`; true when all wanted bits are there. `Group` entries grant nothing. |
| `permits(subject, list, owner, wanted)` | True with no subject, no list, a user 0, or a list that is not extended; otherwise `allows` |
| `access(subject, list, owner, rights)` | The subset of `READ`, `WRITE` and `EXECUTE` that `permits` allows, each on its own |
| `needs_manage(subject, owner)` | True when there is a subject whose user is neither 0 nor the owner |
| `new_owner(subject)` | The subject's user, or 0 when there is no subject |
| `inherit(default, mode, directory)` | With no default list the mode as it is; with one, the mode from `mode_of`, the list as the new node's access list when it is extended, and, for a directory, the default list again |
| `encode`, `decode` | The extended attribute, below |

A subject has a user, an app number, a process ID, a kernel object ID of the process, an `admin` number and a portable checksum of at most 71 bytes, `CHECKSUM_MAX`. With the feature `midl` the library also has `of_mode`, which gives the entries of `mikros.fs` for a mode (an empty default list for a directory, `NotDirectory` for a file), conversions between its entries and the library's (an unknown tag is `Invalid`, and a list that fails `checked` is `Invalid`), and `may_manage`, which finds the subject's app ID from its number and asks the permission broker for `admin.acls.manage`, true only when it is allowed.

### The extended attribute

`encode` writes the list, little-endian, as the version, the number 2 as 4 bytes, and then 8 bytes for each entry: the tag as 2 bytes, the rights as 2 bytes with `READ` 4, `WRITE` 2 and `EXECUTE` 1, and the id as 4 bytes.

| Tag | Value | Id written |
|---|---|---|
| `Owner` | 0x01 | 0xffffffff |
| `User` | 0x02 | the user |
| `Group` | 0x04 | 0xffffffff |
| `App` | 0x08 | the app number |
| `Mask` | 0x10 | 0xffffffff |
| `Other` | 0x20 | 0xffffffff |

`decode` takes bytes of at least 4, with version 2 and a body of whole entries, an unknown tag gives nothing, `Owner`, `Group`, `Mask` and `Other` get id 0, rights bits above the three are dropped, and the result must pass `checked`. An empty list gives nothing.

The users are the process manager (for the device and volume folders), the boot file system, tmpfs, the btrfs driver and the FAT server.

## Invariants

- The boot image reader never reads outside the image.
- A loader never maps a segment that is both writable and executable.
- A list that `checked` returns has exactly one entry for each of `Owner`, `Group` and `Other`.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The image is refused | Wrong magic or version | `Header` | Rebuild the image |
| A module is out of range | An entry's range or path lies outside the image | `Entry(i)` for the first such entry | Rebuild the image |
| A program is refused | The checks of the loader fail | The error of the loader, which the caller maps | Use a valid image |
| A list is refused | It fails `checked`, or a stored attribute fails `decode` | The list is not set, or read as none | Set a valid list |
