---
title: Hardware and file system source ports
description: The ports acpica and linux. ACPICA, which the ACPI server runs, and the pinned Linux tree whose btrfs code the btrfs driver runs, with how xtask builds each into a static library.
---

## Overview

Two ports are code that a driver links. `acpica` is the ACPI Component Architecture library, which the ACPI server runs to read the firmware's tables and run its control methods. `linux` is a pinned release of the Linux sources, of which the btrfs driver runs the btrfs code on a shim. Both are built by modules of xtask of their own into a static library that the driver's build links, and neither is installed by itself. The page depends on [the ports chapter](index.md), on [the ACPI server](../drivers/platform/acpi/index.md) and on [the btrfs driver](../drivers/filesystems/btrfs/index.md), which describe what the drivers do with the libraries.

## acpica

The port is ACPICA release 20260930. xtask compiles it with its LLVM into the static library `target/acpica/mikros/libacpica.a`, and for the build host's tests into `target/acpica/host/libacpica.a`. It applies no patches: the port has no `patches` folder, and the module reads the archive directly. All components of the release are compiled except the debugger and the disassembler, and the file `rsdump.c` of the resources component, freestanding and with ACPICA's own C library routines. The release's headers are copied and given a platform header of Mikros, `user/drivers/acpi/platform/acmikros.h`, and the ACPI server's glue, `user/drivers/acpi/glue`, is compiled with it; the glue gives what the server asks of ACPICA simple types. A change to the platform header or the glue builds the library again. The operating system layer, the `AcpiOs` functions, is not in the library: the program that links it provides them.

The objects are linked into one, so that the only global symbols of the library are ACPICA's `Acpi` functions and the glue's `mikros_acpi` ones, and ACPICA's own `memcpy` and similar routines stay its own. The build script of the ACPI server links the library into the server. The port directory holds the license file `LICENSE.BSD-3-Clause`.

## linux

The port is Linux 6.18.62, pinned for the btrfs driver. The driver's shim runs Linux's btrfs code, and this page describes what is pinned and built and says nothing of that code. xtask unpacks only some parts of the tree, selected by their paths: `COPYING`, `LICENSES/`, `include/`, `init/`, `kernel/`, `mm/`, `block/`, `fs/`, `lib/`, `crypto/`, `security/` and the one file `drivers/base/map.c`. Of these, xtask compiles btrfs's own files and a fixed list of other files of the tree, which are library code, locking, the VFS, the page cache and its reclaim, the generic block code, credentials, and the crypto interface with the hashes that btrfs checksums with.

The result is the static library `libbtrfs.a`, built twice with xtask's own flags: for Mikros, and for the host, for the driver's tests. The build script of the btrfs driver links the library. The port has no patches and no editions; the port directory has only `port.toml`. The driver's license is described with the driver.

## Invariants

- The libraries are made from the pinned releases, and a change of the glue, the platform header or the file list builds them again.
- Neither port is installed in an image by itself; what the image has is the driver that links the library.
- No file of the Linux tree outside the listed paths is unpacked.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The archive does not match its pin | The archive at the URL is not the pinned one | The download is deleted and the build stops with a checksum mismatch | Correct the pin |

## Security considerations

Both libraries run inside a driver, with the driver's rights: the ACPI server runs the firmware's control methods, which are code that the machine's maker wrote, and the btrfs driver runs Linux's file system code on data that comes from a disk. The pins give the code; the driver's namespace and rights limit what it can reach.
