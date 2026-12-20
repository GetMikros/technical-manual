---
title: The build tool xtask
description: The commands of cargo xtask, the tool that sets up the host, builds the system, makes images, runs and tests them and checks changes. It lists the 16 commands, the exit status and the folders.
---

## Overview

`cargo xtask` is the development tool of the Mikros repository: a Rust program in the folder `xtask`, run with `cargo xtask COMMAND`. One tool does everything that a developer does with the repository besides editing it: it checks that the host has the tools, builds the toolchain, the sysroot, the ports and the system, writes bootable disk images, runs them in QEMU, runs the tests and checks that a change follows the rules of the repository. This chapter says what each command does, its flags and defaults, what it needs, what it prints and what it writes; it does not describe how xtask is built inside. The chapter depends on [the ports](../../user/ports/index.md), whose fetching and building xtask carries out, on [user space](../../user/index.md), whose packages it assembles into images, and on [the boot chapter](../../boot/index.md), for the images.

## Model

### The commands

There are 16 commands. The first column links to the page that describes a command that has one.

| Command | What it does |
|---|---|
| [`setup`](setup.md) | Checks the host's tools, fetches the pinned firmware and the prebuilt libraries |
| [`sysroot`](building.md#sysroot) | Builds the headers and libraries that C and C++ programs are built against |
| [`build`](building.md#build) | Builds the boot programs, the kernel and user space, and packs the archives of the images |
| [`image`](building.md#images) | Writes a bootable disk image |
| [`rust-package`](building.md#rust-package-casefold-and-cursors) | Collects the files of the Rust archive of a release |
| [`run`](running.md#run) | Boots an image in QEMU |
| [`debug`](running.md#debug) | Boots the kernel halted in QEMU and attaches GDB |
| [`symbolize`](running.md#symbolize) | Replaces the addresses in the panic reports of a serial log with names |
| [`test`](testing.md) | Runs the host unit tests, replays the fuzz corpora and runs the integration tests in QEMU |
| [`check`](checking.md#check) | Checks formatting, lints, the settings schemas and the commits since the base branch |
| [`fuzz`](checking.md#fuzz) | Runs one fuzz target on the host |
| [`casefold`](building.md#rust-package-casefold-and-cursors) | Generates the case folding table of `mikros-casefold` |
| [`cursors`](building.md#rust-package-casefold-and-cursors) | Builds a cursor theme and draws a preview |
| `acpica [--host]` | Builds ACPICA, which the ACPI server runs on, into a static library, for Mikros or for the build host |
| `btrfs [--host]` | Builds Linux's btrfs code on the btrfs shim into a static library, for Mikros or for the build host |
| `dawn [--test] [--kind K] [--timeout S]` | Builds Dawn, the WebGPU library, for Mikros; with `--test` it also builds the test program, boots a system whose only test it is and fails unless it passes; `--kind` and `--timeout` (default 240 seconds) need `--test`; it takes the machine flags |

The last three build one port each into a library; their flags are in the table, and what they build is described with [the ports](../../user/ports/index.md).

### A developer's order

```mermaid
flowchart LR
    A["setup"] --> B["sysroot"]
    B --> C["build"]
    C --> D["image"]
    D --> E["run or debug"]
    C --> F["test"]
    G["a change"] --> H["check"]
```

`setup` is run once on a host, and again when the pinned firmware or a tool changes. `build` runs the steps of `sysroot` itself when they are missing, so a first `build` takes a long time. `image` builds the system of the same kind and edition first, with the steps of `build`, and then writes the image; `run` needs the image that `image` wrote. `test` builds what it needs itself. `check` is run before a change is pushed.

### The folders

xtask writes under `target` in the repository, and the user-space programs under `user/target`. The main folders:

| Folder | Holds | Written by |
|---|---|---|
| `target/firmware/RELEASE` | The pinned firmware of a release, `code.fd` and `vars.fd`; the Secure Boot firmware is a release of its own | `setup` |
| `target/sources`, `target/ported`, `target/prebuilt` | Unpacked ports, their builds and prebuilt libraries, and the downloaded archives | `setup`, `build`, `sysroot`, `casefold` |
| `target/llvm`, `target/meson`, `target/cmake` | The pinned toolchain and build tools | `sysroot`, `build` |
| `target/sysroot` | The headers and libraries for C and C++ | `sysroot` |
| `target/x86_64-unknown-uefi`, `target/x86_64-unknown-none` | The boot programs, the kernel and its debug information | `build` |
| `target/boot/KIND` | The boot and system archives, and the archives of the test images | `build`, `test` |
| `target/image` | The disk images, their firmware variables and serial logs | `image`, `run`, `debug` |
| `target/test` | The runs of `test` | `test`, `dawn` |
| `target/c`, `target/syzkaller/mikros` | The test-only C programs; the system-call descriptions of the `fuzz` kind | `build` |
| `target/musl`, `target/rust-std`, `target/glslang`, `target/tzdata`, `target/wayland-protocols` | The C library, the Rust standard library, a host tool, the time zone files and the protocol files that the compositor serves | `sysroot`, `build`, `check`, `test` |
| `target/acpica`, `target/btrfs`, `target/sources/acpica`, `target/sources/linux` | The static libraries that two drivers link, and their sources | `acpica`, `btrfs`, `build` |
| `target/cursors`, `target/rust-package` | A cursor theme, the Rust archive | `cursors`, `rust-package` |

The build kinds and editions that many commands take are described on [the build page](building.md#model).

## Behavior

### Exit status and messages

A command that succeeds exits with status 0. A command that fails writes `error: ` and the chain of causes on one line, joined by `: `, from the outermost to the innermost, to standard error and exits with status 1; there are no other codes from xtask itself. A mistake in the flags is reported by the argument parser, which prints its usage and exits with status 2. Every command takes `--help`. A command prints a line for each file it makes, such as `built PATH`, `created PATH` or `wrote PATH`; the downloads of `setup` print `ok` for a file that is there already.

### The environment

xtask reads `CARGO`, the cargo to call, which cargo sets itself and which otherwise defaults to `cargo`, and `HOME`, for the default folder of the signing key of `image --signed`. It sets the variables that cargo needs to build the standard library for Mikros when it builds user space. It also reads `TMPDIR`, for the monitor sockets of `test`. It reads no other variables, and its flags are the only other settings. The machine flags of the commands that start QEMU are on [the page on running](running.md#the-machine).

## Invariants

- A command writes under `target` and `user/target`, and besides that only the key folder of `image --signed`, the one table file of `casefold` and the corpus folder of a fuzz target; `setup --install` runs the install commands of the distribution after each is confirmed.
- A failing command exits with status 1 and a message that starts with `error: `.
- Two commands that name the same kind and edition mean the same build.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| `error: ...` and status 1 | Any failing step of a command | The command stops at the first failure | Read the chain of causes and correct the step it names |
| A usage message and status 2 | A flag that does not exist, a missing argument or a conflict between flags | Nothing is done | Correct the command line |
| `missing host tools: ...` | The host lacks a tool that `setup` checks | `setup` fails; other commands fail later at the first use | Install the tools; `setup --install` offers to |

## Security considerations

xtask runs the host's tools with the developer's rights, downloads the sources and the firmware that its pins name and checks their SHA-256 sums before it uses them, and writes under the repository and, for a signing key, under the developer's home. It starts QEMU and GDB for the developer; their rights are the developer's. It makes no network connection except the downloads of the pins, and the installs that `setup --install` offers.
