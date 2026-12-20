---
title: Ports
description: The third-party projects that Mikros user space builds from source. What a port is, how xtask fetches, checks, patches and builds one, which editions install it, and the 22 ports with their pages.
---

## Overview

A port is a third-party project that Mikros builds and ships, pinned in `user/ports/NAME/port.toml` with its Mikros changes beside it as patch files. There are 22 ports: the C library musl, LLVM and its C++ runtimes, the graphics stack (Vulkan, Mesa, Dawn, SDL3), libwayland and its protocol files, the keyboard and font libraries, the time zone database, the ACPI library, the Linux sources of the btrfs driver, and one prebuilt library, Elegance. The ports are built by `xtask`, the build tool of the repository. This chapter says what xtask does with a port and describes each port: its pin, its patches, what it builds and where the result goes.

The chapter depends on [the C library](../runtime/libc/index.md), which is the Mikros layer under musl, on the [drivers](../drivers/index.md) that link the ports `acpica` and `linux`, and on [the compositor](../programs/compositor/index.md), which generates the code of its protocols from the protocol files of three ports and of its own `protocols` folder. The keys of `port.toml` and the errors of xtask are in the [reference](reference.md). The source URLs and checksums of the pins are not in the manual; they are in the `port.toml` files.

## Model

### What a port is

A port is a directory `user/ports/NAME` with a file `port.toml`, an optional folder `patches` of files that end in `.patch`, and sometimes the license files of the project. The file pins the source: the URL of an archive, its SHA-256, and the folder that the archive unpacks to. The Mikros changes are the patches, applied in the order of their names. The ports do not change the project's own files in any other way: xtask has no rewrite rules for ports, only patches. Four ports are pinned to a commit of a Mikros fork on top of an upstream release (`abseil`, `dawn`, `sdl3`) or are a prebuilt library (`elegance`); the others are releases or commits of the upstream projects.

### The ports

| Port | Pin | How it is built | What it gives | Page |
|---|---|---|---|---|
| `musl` | 1.2.5, 16 patches | Own build with `configure` and `make` | The C library that the Mikros layer is linked with | [C runtime and toolchain](runtime.md) |
| `llvm` | 23.1.4, 3 patches | CMake | `libc++`, `libc++abi`, `libunwind`, and `libLLVM` for the desktop | [C runtime and toolchain](runtime.md) |
| `vulkan-headers` | SDK 1.4.363.0, 1 patch | CMake | The Vulkan headers with the Mikros extensions | [Vulkan and Mesa](vulkan.md) |
| `vulkan-loader` | SDK 1.4.363.0, 1 patch | CMake | `libvulkan.dlib` | [Vulkan and Mesa](vulkan.md) |
| `mesa` | 26.3.1, 12 patches | Meson | The Vulkan driver `lavapipe`, `libvulkan_lvp.dlib` | [Vulkan and Mesa](vulkan.md) |
| `abseil` | Mikros fork, on 20260107.1 | Unpacked; built by Dawn | The C++ library that Dawn is written against | [Dawn, SDL3 and Elegance](toolkit.md) |
| `spirv-headers` | A commit | Unpacked; built by Dawn | SPIR-V headers for Dawn | [Dawn, SDL3 and Elegance](toolkit.md) |
| `spirv-tools` | A commit | Unpacked; built by Dawn | SPIR-V tools for Dawn's shader compiler | [Dawn, SDL3 and Elegance](toolkit.md) |
| `vulkan-utility-libraries` | SDK 1.4.363.0 | Unpacked; built by Dawn | Vulkan utility libraries for Dawn | [Dawn, SDL3 and Elegance](toolkit.md) |
| `dawn` | Mikros fork, on v20260911.162847 | CMake, by its own command `cargo xtask dawn` | `libwebgpu_dawn.slib`, for tests | [Dawn, SDL3 and Elegance](toolkit.md) |
| `sdl3` | Mikros fork, on 3.4.20 | CMake | `libSDL3.slib`, for tests | [Dawn, SDL3 and Elegance](toolkit.md) |
| `elegance` | Prebuilt, commit `ef89e7ae64ac` | Not built; checked and unpacked | The Elegance C library, `eleganceui.0.dlib` | [Dawn, SDL3 and Elegance](toolkit.md) |
| `wayland` | 1.24.0, 5 patches | Meson, then linked as a shared library | `libwayland.dlib`, the client library | [Wayland](wayland.md) |
| `wayland-protocols` | 1.50 | Unpacked | Protocol files | [Wayland](wayland.md) |
| `wlr-protocols` | A commit | Unpacked | The layer shell protocol file | [Wayland](wayland.md) |
| `xkbcommon` | 1.13.2, 2 patches | Meson | `libxkbcommon.dlib` | [Input, fonts and time zones](input.md) |
| `xkeyboard-config` | 2.48 | Meson | The keyboard map data | [Input, fonts and time zones](input.md) |
| `freetype` | 2.15.0 | Meson | `libfreetype.dlib` | [Input, fonts and time zones](input.md) |
| `dejavu` | 2.37 | Unpacked and copied | The system fonts | [Input, fonts and time zones](input.md) |
| `tzdata` | 2026f | Compiled with the host's `zic` | The zone files of `/system/share/zoneinfo` | [Input, fonts and time zones](input.md) |
| `acpica` | 20260930 | Own build, with clang | `libacpica.a`, linked into the ACPI driver | [Hardware and file system sources](hardware.md) |
| `linux` | 6.18.62 | Own build, for the btrfs shim | `libbtrfs.a`, linked into the btrfs driver | [Hardware and file system sources](hardware.md) |

## Behavior

### From pin to files

For each port that has a source, xtask goes through these steps, each only when its result is not already there:

1. **The archive.** It is downloaded to `target/sources/NAME/DIR.tar.gz` for most ports; `musl`, `tzdata`, `llvm` and `elegance` keep their archives in the folders that the [reference](reference.md#folders-and-stamps) names, a few ports use `.tar.xz`, and only `dejavu` uses `.tar.bz2`. An archive that is there is used without the network when it is the one that was verified before, or when its SHA-256 equals the pin; a wrong file is downloaded again. The download goes to a `.part` file, its SHA-256 is compared with the pin, and a mismatch deletes the file and fails.
2. **The source.** The archive is unpacked to `target/sources/NAME/DIR`, and the patches are applied in the order of their names with the host's `patch -p1`. A stamp file, `.mikros-patches`, in the unpacked folder holds a hash of the names and contents of the patches; when they change, the folder is removed and unpacked again. The first patch that fails stops the build with its name. The stamp does not cover the pin: an archive replaced under the same folder name, with the same patches, keeps the unpacked source.
3. **The build.** A Meson or CMake port is configured with the options of its `[build]` table, built and installed under `target/ported/NAME`. The other ports have a module of xtask of their own. Six ports are only unpacked: `abseil`, `spirv-headers`, `spirv-tools` and `vulkan-utility-libraries`, which Dawn's build files build, and `wayland-protocols` and `wlr-protocols`, whose files xtask installs and stages.
4. **The sysroot.** What programs are built against, the headers and libraries, is installed in `target/sysroot`. The ports that other programs link are put there, among them the musl layer, libc++, the Vulkan ports, Wayland and xkbcommon; the protocol files that the compositor serves are staged for its build in `target/wayland-protocols`.
5. **The image.** The files that the system installs are copied into the system image, in the editions that the `[editions]` table of the port names, and in every edition for a file that it does not name.

A port is configured again when its stamp changes (the host `wayland-scanner` is the exception, as the [Wayland page](wayland.md#wayland) says): for a Meson or CMake build the stamp holds the command, the cross or toolchain file, the patch stamp and the soname of the C library.

### Build systems

| Kind | Tool | Ports |
|---|---|---|
| Meson | Meson 1.12.1, pinned in xtask, with one patch of its own | `freetype`, `xkbcommon`, `xkeyboard-config`, `wayland`, `mesa` |
| CMake | CMake 4.4.5 with Ninja, pinned in xtask, with one patch of its own | `vulkan-headers`, `vulkan-loader`, `dawn`, `sdl3`, and `llvm` for `libLLVM.dlib` and the C++ runtimes; the LLVM toolchain itself, clang and lld, is built by xtask with the host's `cmake` |
| Own module | The module of the port | `musl`, `acpica`, `linux`, `tzdata`, `dejavu`, and the prebuilt `elegance` |
| Unpacked only | None | `abseil`, `spirv-headers`, `spirv-tools`, `vulkan-utility-libraries` (built by Dawn), `wayland-protocols`, `wlr-protocols` (protocol files) |

A Meson port is configured with the cross file of the sysroot (host system `mikros`, `x86_64`, little endian, compiled by clang with the configuration of the sysroot), with the build type `release`, the prefix `/system`, the library folder `libraries`, the settings folder `config` and the state folder `state`, and with downloads by Meson refused. A CMake port is configured with the toolchain file of the sysroot, the build type `Release` and the same folders. Both install into `target/ported/NAME/install` and what they installed under `/system` is what is collected.

xtask checks what a port installs: files that must exist, and for a shared library its soname, which is its file name.

### Editions

The system is built in two editions, `server` and `desktop`. A port's `[editions]` table lists files of `/system` that only some editions install; a file that it does not list is in every edition. Only the ports `wayland`, `vulkan-loader`, `mesa` and `llvm` may have the table, besides a prebuilt port. The desktop alone installs `libwayland.dlib`, `libvulkan.dlib`, `libvulkan_lvp.dlib` with its driver manifest, `libLLVM.dlib` and the Elegance library; the C++ runtimes of `llvm` are in every edition. Which files of the other ports go into the image is written in xtask itself, as the list of the files of the image.

### The prebuilt library

`elegance` has no source. Its `[prebuilt]` table pins a package that the continuous integration of the Elegance project built for `x86_64-unknown-mikros`, laid out as `/system`, with the record of where it came from. `cargo xtask setup` downloads the archive and checks its SHA-256, so that a build after it needs no network. xtask checks the package before it uses it: the SHA-256 of the archive, that the commit is 40 lowercase hexadecimal digits, the names and kinds of the entries, the sonames, the ABI levels against the sysroot's C library, and that every library and symbol that the package needs is there, as the [toolkit page](toolkit.md#elegance) says. The other fields of the record are required and not otherwise checked.

### Host tools

The build needs tools on the build host. `cargo xtask setup` checks QEMU, GDB, `mkfs.btrfs`, `mkfs.exfat`, `cargo-fuzz`, the Python modules `mako`, `packaging` and `yaml`, `flex`, `bison`, `pkg-config` and expat; for `packaging`, `yaml`, `flex`, `bison`, `pkg-config` and expat it checks only that they exist. xtask builds and pins four tools itself: LLVM 23.1.4, Meson 1.12.1, CMake 4.4.5 and glslang 16.6.0. The tools that the ports' builds use and that `setup` does not check are the host's `cmake` (for the LLVM toolchain, the bootstrap of CMake and glslang), `clang` and `clang++` (which bootstrap LLVM), `cc` (for the CRC table of the Linux port), `ninja`, `patch`, `tar`, `make`, `touch`, `zic`, `python3` and, for Dawn, the Python modules `jinja2` and `markupsafe`.

## Invariants

- An archive that xtask downloads is the one whose SHA-256 is the pin; a download that differs is deleted.
- The patches of a port are applied in the order of their names, to a fresh unpacking, or not at all.
- xtask refuses the pin of the `llvm` port when it names another release than the toolchain's.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The checksum does not match | The archive at the URL is not the pinned one | The download is deleted and the build stops with `checksum mismatch for URL` | Correct the pin, or the archive |
| A patch does not apply | The source differs from what the patch expects | The build stops with `applying PATH` and the status of `patch` | Update the patch |
| A port.toml is invalid | An unknown key or table, a missing or empty value | The build stops with the text of the [reference](reference.md#errors) | Correct the file |
| The pins disagree | `llvm` pins another release than the toolchain of xtask | The build stops with the name of the file | Make the two pins equal |
| A host tool is missing | `zic`, `patch`, `ninja` or another tool of the table above is not installed | The step that needs it fails with the error of the tool | Install the tool |

## Security considerations

A port is code that the system runs, so the pin is the check: the SHA-256 of the archive and, for the prebuilt library, the checks of its contents. The checks do not look at licenses, do not look at what a patch changes and do not check that two pins that belong together do (the three Vulkan ports are kept at one SDK release by hand). Licenses are not stated in the `port.toml` files, except in the comments of a few. The license files that some ports keep in their directory are not copied to the image by xtask; the image has a license file only for DejaVu and Elegance, which come from their own archives.
