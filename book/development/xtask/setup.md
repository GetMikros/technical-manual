---
title: Setting up the host
description: What cargo xtask setup checks and fetches. The host tools with their minimum versions, the install commands it offers for four Linux distributions, the pinned firmware, and the prebuilt libraries.
---

## Overview

`cargo xtask setup` prepares a host for the other commands. It checks that the tools that xtask calls are installed, fetches the pinned firmware that QEMU boots with, and downloads the prebuilt libraries that the repository pins. With `--install` it offers to install what is missing, asking before each command. The page depends on [the build tool](index.md), on [running the system](running.md), which needs the firmware, and on [the ports](../../user/ports/index.md#the-prebuilt-library), whose prebuilt library it fetches.

## Behavior

### Flags

| Flag | Values | Meaning |
|---|---|---|
| `--install` | none | Offers to install missing tools, asking before each command |
| `--gpu G` | `basic`, `virtio`, `venus` | Also checks that QEMU supports this graphics device; only `venus` is checked, by asking QEMU whether `virtio-gpu-gl-pci` has the property `venus` |

### The run

1. **The tools.** For each tool of the table below it prints `ok       NAME VERSION`, `too old  NAME VERSION, need MIN or newer`, or `missing  NAME (PROGRAM), need MIN or newer`; a tool with no minimum is `missing  NAME (PROGRAM)`. A version is the first `major.minor` or `major.minor.patch` in the first line of the program's `--version` output; a Python module is imported, and its `__version__` read; `expat` is asked of `pkg-config --modversion`.
2. **The firmware**, fetched into `target/firmware`: the OVMF of the release `edk2-stable202605-r1`, whose `code.fd` and `vars.fd` are what `run` and `test` use, and the Secure Boot OVMF, from the Debian package `ovmf` 2025.02-8+deb13u1, for the Secure Boot passes of `test`. Each is shown as `fetching WHAT` or `ok       WHAT`, is checked against its pinned SHA-256, and a file that was verified is not hashed again.
3. **The prebuilt libraries.** Each port with a `[prebuilt]` table (only `elegance` has one) has its archive downloaded to `target/sources/NAME` and its SHA-256 checked. The checks of its contents are made later, when the sysroot or the image is built.
4. **The Venus check**, with `--gpu venus`: `ok       QEMU supports Venus`, or an error that names the missing property.
5. **The result.** If no tool is missing, the command exits with status 0. Otherwise, without `--install`, it prints for each missing tool `To install NAME:` and one line for each of Arch Linux, Debian, Ubuntu and Fedora, and `Run cargo xtask setup --install to run these commands after confirming each.`, and then fails.

With `--install`, the distribution is read from `/etc/os-release` (the `ID`, and otherwise `ID_LIKE`); for another distribution the command prints the install commands and fails with `could not detect a supported Linux distribution for --install`. For each missing tool it asks `Run COMMAND? [y/N]`; only `y`, `Y` or `yes` runs the command, in the terminal, and any other answer skips the tool. A command that fails stops the run with ``COMMAND failed with STATUS``. When every command has run, the tools that were missing are checked again, and any still missing end the command with `missing host tools: NAMES`, which main prints as `error: missing host tools: ...`, exit status 1.

### The tools

| Tool | Program | Minimum | Install source |
|---|---|---|---|
| QEMU | `qemu-system-x86_64` | 8.2.0 | The package `qemu-system-x86` |
| GDB | `gdb`, or `gdb-multiarch` | 12.1.0 | `gdb`; on Debian and Ubuntu on a host that is not x86-64, `gdb-multiarch`; it must be able to set the architecture `i386:x86-64` |
| `mkfs.btrfs` | `mkfs.btrfs` | 6.12.0 | `btrfs-progs` |
| `mkfs.exfat` | `mkfs.exfat` | 1.2.0 | `exfatprogs` |
| `cargo-fuzz` | `cargo-fuzz` | 0.13.0 | `cargo install cargo-fuzz --locked`, on every distribution |
| Python `mako` | module `mako` | 0.8.0 | `python-mako`, `python3-mako` |
| Python `packaging`, `yaml` | modules | any | `python-packaging` and `python-yaml` (Arch); `python3-packaging` and `python3-yaml` (Debian, Ubuntu); `python3-packaging` and `python3-pyyaml` (Fedora) |
| `flex`, `bison` | the programs | any | The packages of the same names |
| `pkg-config` | `pkg-config` | any | `pkgconf` (Arch), `pkg-config` (Debian, Ubuntu), `pkgconf-pkg-config` (Fedora) |
| `expat` | `pkg-config --modversion expat` | any | `expat` (Arch), `libexpat1-dev` (Debian, Ubuntu), `expat-devel` (Fedora) |

The install commands are `sudo pacman -S --needed PACKAGE` for Arch Linux, `sudo apt-get install PACKAGE` for Debian and Ubuntu, and `sudo dnf install PACKAGE` for Fedora. The tools that the ports' builds need, such as `cmake`, `ninja`, `patch` and `zic`, are not checked here; the [ports chapter](../../user/ports/index.md#host-tools) lists them.

## Invariants

- `setup` changes nothing outside `target` unless `--install` is given and the developer answers `y`.
- A download is kept only when its SHA-256 is the pinned one.
- A second run with nothing missing and nothing changed prints only `ok` lines.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| `missing host tools: NAMES` | A tool is missing or too old | Exit status 1 | Install it, or run `setup --install` |
| `checksum mismatch for URL: expected PIN, got ACTUAL` | A download is not the pinned file | The partial file is deleted; exit status 1 | Correct the pin, or the network |
| `could not detect a supported Linux distribution for --install` | `/etc/os-release` names no distribution above | The commands are only printed | Install by hand |
| `COMMAND failed with STATUS` | An install command fails | The remaining tools are not installed | Run it by hand |
| The Venus error | QEMU has no property `venus` on `virtio-gpu-gl-pci` | Exit status 1, before the install commands are printed | Install a QEMU with Venus support |
| `ARCHIVE does not contain PATH` | The firmware archive has not the expected file | Exit status 1 | Delete the archive and fetch again |

## Security considerations

`setup` downloads firmware and a prebuilt library and runs them later with the developer's rights, so the SHA-256 pins are the only check of what they are. With `--install` it runs `sudo` commands, but only after each one is shown and confirmed.
