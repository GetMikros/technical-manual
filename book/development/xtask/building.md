---
title: Building the system and its images
description: What cargo xtask build, sysroot, image, rust-package, casefold and cursors do. The build kinds and editions, the files they write under target, and the disk image with its partitions and flags.
---

## Overview

The system is built in three steps. `cargo xtask build` compiles the boot programs, the kernel and all of user space and packs them into archives. `cargo xtask sysroot` builds the headers and libraries that C and C++ programs are built against. `cargo xtask image` builds the system as `build` does and puts the archives on a bootable GPT disk image. Three smaller commands make files that the build needs: `rust-package` collects the files of the Rust archive of a release, `casefold` generates a Unicode table, and `cursors` builds a cursor theme. The commands that build one port are in the [ports chapter](../../user/ports/index.md). The page depends on [the build tool](index.md), on [the manifests](../../user/manifests/index.md) that decide what each package installs, and on [the boot chapter](../../boot/index.md) for what the image's partitions are for.

## Model

### Kinds

A build has a kind, chosen with `--kind`; `build`, `image`, `run`, `debug` and the tests take it, with the default `debug`.

| Kind | Build profile | What differs |
|---|---|---|
| `production` | `release` | No stand-in components |
| `debug` | `dev` | The kernel is checked to be built with its debug settings |
| `fuzz` | `fuzz` | User programs get the setting `mikros_fuzz`, the system-call descriptions for syzkaller are built into `target/syzkaller/mikros`, and the image's command line turns kernel address randomization off |
| `diag` | `diag` | User programs are built with frame pointers and the setting `mikros_diag`, and the kernel is checked as for `debug` |
| `staging` | `release` | Built as `production`, but with the stand-ins of its edition; its version reads `VERSION-production` |

`build` and `image` accept `staging`, and `debug`, `test` and `dawn` refuse it with the text `cargo xtask COMMAND does not take --kind staging`.

### Editions

A system has an edition, chosen with `--edition`, with the default `desktop`. The `server` edition has no desktop; the `desktop` edition adds the compositor, the shell and the other desktop parts, and the files that the manifests and the `[editions]` tables of the ports name for it. `build` makes a boot archive for both and one system archive for the edition: `system.img` for the server and `system-desktop.img` for the desktop.

### Stand-ins

In every kind but `production`, a desktop image also holds stand-ins: a development stand-in for the shell and a development account, so that a developer can log in. The account has a known password, which the image prints in a notice that also says that the image must not be published.

## Behavior

### build

`cargo xtask build [--kind K] [--edition E]` builds, in one run:

1. the boot menu and the bootloader, as UEFI programs, and the kernel; it checks the bootloader and the kernel;
2. the ports that the system installs (see [the ports](../../user/ports/index.md)), building LLVM and the sysroot first when they are not there;
3. the user-space programs, with the Rust standard library built from the patched source for Mikros, and the test-only C programs;
4. the archives that the images hold.

It writes:

| Path | Holds |
|---|---|
| `target/x86_64-unknown-uefi/PROFILE/` | `bootmenu.efi` and `mikrosboot.efi` |
| `target/x86_64-unknown-none/PROFILE/kernel` | The kernel, and the debug information split from it as `.build-id/XX/REST.debug` |
| `user/target/x86_64-unknown-mikros/PROFILE/` | The user-space programs |
| `target/ported/NAME/` | The build and install folders of the ports |
| `target/boot/KIND/` | `boot.img`, and `system.img` or `system-desktop.img`; for the tests, the archives of the test images, which `image --tests` puts on a disk and `test` boots |
| `target/c/NAME/` | The test-only C programs |

It prints a line for each result: `built PATH`; `checked PATH holds no MP services protocol GUID` for the bootloader, `checked PATH uses no x87 or vector state` for the kernel, and `checked PATH has the debug build's settings` for the kernel of the `debug` and `diag` kinds; and `ok PATH` for the fonts. It builds nothing that cargo can show unchanged, and a second run with nothing changed does little. The first run builds LLVM and every port, which takes a long time. It needs the Rust component `rust-src` for the standard library, and not the firmware.

### sysroot

`cargo xtask sysroot` has no flags. It builds LLVM from source into `target/llvm` when that is not there (needing `cmake`, `ninja`, `tar`, `patch` and `clang` on the host), checks that clang and lld are the pinned LLVM and that clang supports the target, and writes `target/sysroot`:

| Path | Holds |
|---|---|
| `include/` | The headers of the C library layer, the generated `mikros/syscalls.h`, and the bindings of the MIDL interfaces under `mikros/midl/` |
| `libraries/` | `libc.slib`, `libc.dlib` and its copy `ld-mikros.dlib`, `crt1.o`, `crti.o`, `crtn.o`, the C++ runtimes `libc++.dlib`, `libc++abi.dlib` and `libunwind.dlib`, and `pkgconfig/` |
| `x86_64-unknown-mikros.cfg` | The clang configuration for the target |
| `x86_64-unknown-mikros.meson`, `x86_64-unknown-mikros.cmake` | The Meson cross file and the CMake toolchain file that the ports are built with |

It prints `built PATH`, with the absolute path of `target/sysroot`, and installs the libraries of the system ports. When the soname of the C library changes, it deletes `user/target/std` so that every Rust program is built again; it also deletes an old `target/sysroot/lib` folder.

### Images

`cargo xtask image [FLAGS]` builds the system of its kind and edition as `build` does, and then writes one disk image to `target/image`.

| Flag | Values | Default | Meaning |
|---|---|---|---|
| `--kind K` | The kinds above | `debug` | The kind to put in the image |
| `--edition E` | `server`, `desktop` | `desktop` | The edition; conflicts with `--tests` |
| `--demos DIRECTORY` | A folder | none | Installs files laid out as `/system` into the image; conflicts with `--tests` |
| `--live` | none | off | The command line holds the word `live`: the root partition is read-only and no change is kept |
| `--signed` | none | off | Signs the EFI programs for Secure Boot and adds the enrollment files |
| `--key DIRECTORY` | A folder | `~/.local/share/mikros/secure-boot` | The folder of the signing key; needs `--signed` |
| `--tests` | none | off | Makes the test image, with the system tests and `selftest` |

The file is `target/image/mikros-KIND.img` for the server edition, `mikros-KIND-desktop.img` for the desktop, with `-live` and then `-tests` before `.img` when those flags are given. A test image has no edition. The command prints `created PATH`, a line `prebuilt NAME COMMIT` for each prebuilt library that the image holds, and the notice about the stand-ins and about the `staging` kind where they apply.

The image has a GPT with two partitions:

| Partition | Holds |
|---|---|
| `EFI system partition`, FAT32, label `EFI SYSTEM`; its size is the files and a quarter more and 16 MiB, rounded up to whole MiB and at least 64 MiB | `EFI/Mikros/bootmenu.efi`, a copy of it as `EFI/BOOT/BOOTX64.EFI`, `EFI/Mikros/mikrosboot.efi`, `EFI/Mikros/boot.conf` and, with `--signed`, the key files in `EFI/Mikros/keys`, as [the boot chapter](../../boot/index.md) lists them; `boot.conf`'s command line is `root=PARTUUID=GUID`, followed by `live` with `--live`, `renew_guids` except with `--tests`, and `kaslr=off` for the `fuzz` kind |
| `Mikros`, a btrfs file system made by the host's `mkfs.btrfs` | The directory `@system` with one subvolume for the system version, named `VERSION-KIND` (`VERSION-production` for `staging`), and the link `current` to the version that boots, and the subvolumes that are shared between versions (`config`, `state`, `logs`, `drivers`, `libraries`, `apps`, `public`, `users`) |

The partition GUIDs are random for each image, and the command line asks the system to make new ones at its first boot, except for a test image. Signing a key that does not exist yet creates `mikros.key` and `mikros.crt` in the key folder; a missing `HOME` is `HOME is not set`. How the partitions are used at boot is in [the boot chapter](../../boot/index.md).

A folder of `--demos` is checked before anything is built: it has to hold only the folders of `/system` that the demos may add, with names of letters, digits and `._+-` that do not start with a dot, no links, no names that differ only in case, and the files of `libraries` have to end in `.dlib` and carry their file name as their soname, and each program and library has to record its ABI levels. A demo file cannot replace a file of the system. The programs and libraries of the demos are stripped of their debug information. The image prints `demos N files, M MiB`.

### rust-package, casefold and cursors

`cargo xtask rust-package` has no flags. It collects what a program needs to build Rust for Mikros into `target/rust-package/rust`, which it removes first: the patched source of the standard library, the target file `x86_64-unknown-mikros.json`, the script `cargo-mikros`, a `rust-toolchain.toml` and a `rust-manifest.yaml` with the commit and the compiler's commit. It prints `packed PATH`.

`cargo xtask casefold` has no flags. It downloads the Unicode 16.0.0 `CaseFolding.txt` (checked against a pinned SHA-256) to `target/sources/unicode` and writes the table of `mikros-casefold` into the source tree, `user/lib/casefold/src/table.rs`, from the simple and common mappings. It prints `wrote PATH`.

`cargo xtask cursors SOURCE [--preview PNG]` builds the cursor theme in the folder `SOURCE` (drawings in SVG and a `cursors.toml`) into `target/cursors/NAME.curpack`, and prints `built PATH`. With `--preview` it also draws every cursor and frame at 24, 32 and 48 pixels into a PNG and prints `drew PATH`. SVG features that it cannot draw, such as a group with a mask, a filter, an image or text, a clip path, group opacity, a dashed stroke, a radial gradient with a focal radius or a pattern, are refused.

## Invariants

- A command writes under `target`, `user/target` or, for `casefold`, the one table file; no command changes any other file of the repository.
- A kind and an edition that name an image name the same files in `build`, `image` and `run`; `debug` writes the image of its kind and of the desktop edition anew, with kernel address randomization off.
- `staging` is built as `production`.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| `building PACKAGE failed` | A compile error in a boot program, the kernel or a user program | Exit status 1 after cargo's own output | Fix the code |
| `PATH is missing: install rust-src` | The Rust source component is not installed | The standard library cannot be built | Install `rust-src` |
| `TOOL is LLVM X, but Mikros pins LLVM Y` | The tool in `target/llvm` is not the pinned release | The sysroot is not built | Remove `target/llvm` and build again |
| `mkfs.btrfs failed with STATUS` or `failed to run mkfs.btrfs` | `mkfs.btrfs` is missing or fails | No image | Install btrfs-progs |
| `HOME is not set` | `--signed` with no `--key` and no `HOME` | No signed image | Pass `--key` |
| `creating the root file system needs a Linux host` | The host is not Linux | No image | Build the image on Linux |
| A `--demos` check fails | The folder breaks a rule above | The text names the entry | Correct the folder |
| `cargo xtask COMMAND does not take --kind staging` | `debug`, `test` or `dawn` with `--kind staging` | Exit status 1 | Use another kind |

## Security considerations

An image holds the stand-ins and a known password in every kind but `production`, and says so, so it is for development. A signing key is a file in the key folder, created with the first signed image: whoever has it can sign programs that the Secure Boot of the image accepts. The sysroot and the ports are built from sources that are checked against pinned SHA-256 sums.
