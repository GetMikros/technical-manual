---
title: The test packages
description: The packages of user/tests by class. The infrastructure, the 23 system tests, the 17 probes, other Rust programs and C and C++ tests, with what each checks, what runs it and its chapter.
---

## Overview

`user/tests` holds 55 Rust packages and 21 folders of C and C++ code. This page lists them by class, with what each checks, what runs it (a pass of [`cargo xtask test`](../xtask/testing.md), another command, or a program that starts it), and the chapter whose subject it checks. How a test is written and reported is on [the page on testing](index.md). Where a row says that a test is run by the kernel integration pass, it is one of the tests that the test init runs when it gets no scenario.

## The infrastructure

| Package | What it is |
|---|---|
| `support` | The library `mikros-test` of the system tests: the harness, the exit port and the helpers for processes, memory, channels and time |
| `init` | The test init: the 79 tests of the kernel integration pass and the scenarios of the other passes |
| `port-tests` | The runner of the tests of the ported projects, which the [ports](../../user/ports/input.md#the-tests) describe for `xkbcommon` |
| `drivers/test-driver` | The driver that checks the driver framework on the test machine's devices and, as child and crash-host drivers, the device manager's restarts; 18 manifests |

## The system tests

All are in `user/tests/system`, run by `selftest` in the system test image. "Checks" is the number of checks that the program registers, or the number of steps of a program that runs one sequence.

| Test | Checks | What it checks | Chapter |
|---|---|---|---|
| `archives` | 13 | `tar` and `zip`/`unzip`: archives made, listed and extracted, errors, and entries that lead out of the folder | [Archives and sums](../../user/programs/archives/index.md) |
| `client-settings` | 16 steps | The settings client library: store, read, reset, watch, a second handle and transient values | [The settings client library](../../user/lib/config/settings/index.md) |
| `files-change` | 34 | `cat`, `cp`, `mv`, `rm`, `rmdir`, `mkdir`, `ln` and `touch`: exit status and the files that are left | [Copying and removing](../../user/programs/files/changing.md) |
| `files-info` | 18 | `stat`, `chmod`, `du`, `df`, `dd` and `sync` | [File listing](../../user/programs/files/index.md), [Copying and removing](../../user/programs/files/changing.md) |
| `files-paths` | 19 | `pwd`, `realpath`, `readlink`, `basename`, `dirname`, `mktemp` and `find` | [File listing](../../user/programs/files/index.md) |
| `runtime` | 4 | The heap of `mikros-rt`, MIDL bindings made for the test, and the executor | [Program start and the runtime](../../user/runtime/index.md) |
| `services-boot` | 1 | The boot attempts service from a program that has no permission | [The boot service](../../user/services/bootsvc/index.md) |
| `services-devices` | 3 | The device manager's names and listing from a program with no permission | [The device manager](../../user/services/devicemgr/index.md) |
| `services-list` | 3 | The service manager's list, from a program that may not start or stop services | [The service manager](../../user/servicemgr/index.md) |
| `services-settings` | 4 | The settings service: store, read, reset and watch, and the refusal of the registry and the administrator protocol | [The settings service](../../user/services/settingsvc/index.md) |
| `services-terminal` | 4 | The terminal service: the factory, read, write and echo, signals, job control and the closing of the master | [The terminal service](../../user/services/termsvc/index.md) |
| `services-time` | 1 | The time service from a program that may not set the time or the zone | [The time service](../../user/services/timesvc/index.md) |
| `services-tmpfs` | 7 | The temporary file system through `/tmp`: files, folders, links, names, memory objects, locks, watches and sockets | [The temporary file system](../../user/services/tmpfs/index.md) |
| `syscalls-channels` | 6 | Channels and calls: refusals, a full table, failed outputs and undefined options | [Channel](../../kernel/channel/index.md) |
| `syscalls-memory` | 10 | Memory objects: create, map, seal, clone, mappings that outlive handles, writing another process | [Memory objects](../../kernel/memory-objects/index.md) |
| `syscalls-objects` | 12 | Info records, events and waits, timers, ports, timelines, streams, random bytes and the clock | [Objects and handles](../../kernel/objects/index.md) |
| `syscalls-pagers` | 21 | Pagers: paged objects, lent frames, write-back, discards, large objects, the access flag and faults | [Memory objects](../../kernel/memory-objects/index.md) |
| `syscalls-signals` | 8 | Signal frames, alternate stacks, queued signals, and sleeps, calls and waits that a signal interrupts | [Signals and exceptions](../../kernel/processes/signals.md) |
| `syscalls-smp` | 9 | The processor count and affinity, cross-processor signals, futexes and threads on every processor | [Interrupts, time and processors](../../kernel/processors/index.md) |
| `syscalls-threads` | 12 | Thread start, the segment bases, registers across preemption, suspend and extended state, and the thread list | [Processes and threads](../../kernel/processes/index.md) |
| `system` | 21 | `date`, `env`, `sleep`, `true` and `false`, `timeout`, `uptime`, `hostname`, `uname` and `whoami` | [Reporting and running](../../user/programs/system/running.md) |
| `text` | 42 | The text commands: lines, matching, numbers and streams | [Reading and selecting text](../../user/programs/text/index.md) |
| `utilities` | 31 | `devices`, `clear`, `less`, `ps`, `power`, `logs`, `services`, `permissions`, `accounts` and `ls`: exit status, output, and the cases of no authority and bad arguments | [System administration](../../user/programs/system/index.md), [Reporting and running](../../user/programs/system/running.md), [File listing](../../user/programs/files/index.md) |

## The probes

A probe is a service or a program that stands in for part of the system in a test image. The pass that runs it is the one of the [list of passes](../xtask/testing.md#the-passes).

| Probe | What it checks | Run by | Chapter |
|---|---|---|---|
| `accounts-probe` | The accounts service: list, authenticate and change users; the guest client may only list | `accounts run passed` | [The account service](../../user/services/accountsvc/index.md) |
| `app-probe` | A portable app that the session shell packs and runs | Started by the session shell | [System apps](../../user/apps/index.md) |
| `broker-probe` | The permission broker's `Bind` requests, with the probe standing in for the service manager | Kernel integration | [The permission broker](../../user/services/permbroker/index.md) |
| `directory-probe` | The service directory, as a boot service | Kernel integration | [The service manager](../../user/servicemgr/index.md) |
| `forge-probe` | A forged client is not asked and no grant is recorded | `setup run passed`, started by `global-check` | [The permission broker](../../user/services/permbroker/index.md) |
| `input-probe` | Input readers, revocation, LEDs and key delivery, and the display's buffer, commit and memory import | `input run passed` | [Input drivers](../../user/drivers/input/index.md) |
| `launcher-probe` | The launcher: programs, memory objects, handles, raw system calls, manifests and elevations | Kernel integration | [The process manager](../../user/processmgr/index.md) |
| `live-probe` | The live system's `/system/config` and `/system` | `live run passed` | [The bootloader](../../boot/loader/index.md) |
| `log-probe` | Writing and reading the log service | Kernel integration | [The log service](../../user/services/logsvc/index.md) |
| `namespace-probe` | The namespaces that the process manager builds from the root | `namespaces run passed` | [The process manager](../../user/processmgr/index.md) |
| `power-probe` | The power button stops the services in order | `power-off run passed` | [The ACPI server](../../user/drivers/platform/acpi/index.md), [shutdown](../../user/services/devicemgr/shutdown.md) |
| `restart-probe` | A killed bus driver or ACPI server is restarted, the file on the root is readable, and dynamic programs start from the root | `bus restart runs passed` and `ACPI restart run passed` | [The PCI bus driver](../../user/drivers/platform/pcibus/index.md), [the ACPI server](../../user/drivers/platform/acpi/index.md) |
| `term-probe` | What the terminal shows, with the C program `term-c` as its client | Kernel integration | [The terminal service](../../user/services/termsvc/index.md) |
| `time-probe` | The time service after it starts | Kernel integration | [The time service](../../user/services/timesvc/index.md) |
| `tmpfs-probe` | The directory budget of the temporary file system and its access lists | Kernel integration | [The temporary file system](../../user/services/tmpfs/index.md) |
| `union-probe` | Two layers over the temporary file system: lookup, listing and refusals | Kernel integration | [The union service](../../user/services/union/index.md) |
| `volumes-probe` | Reading and writing a USB volume through `/volumes`, and its going when the stick is unplugged | `USB volumes run passed` | [The USB storage driver](../../user/drivers/storage/usbstorage/index.md) |

## The other Rust programs

| Program | What it checks | Run by | Chapter |
|---|---|---|---|
| `pie` | That the loader runs a position-independent program and refuses bad images | Kernel integration | [The process manager](../../user/processmgr/index.md) |
| `spawn-std` | Process creation from a program with the standard library; a job in the shell script | `setup run passed` | [The Rust standard library](../../user/runtime/std/index.md) |
| `hello-std` | A program with the standard library, placed in the launcher test image | Kernel integration (the launcher probe) | [The Rust standard library](../../user/runtime/std/index.md) |
| `global-check` | Installing packages for every user | `setup run passed` | [The package service](../../user/services/pkgsvc/index.md) |
| `channel-echo` | A server that answers one message with a memory object | Kernel integration | [Channel](../../kernel/channel/index.md) |
| `call-server` | A server of calls: a late reply after 50 ms, a reply larger than any buffer, and `quit` | Kernel integration | [Channel](../../kernel/channel/index.md) |
| `idle-service` | A boot service that the console script stops and starts | `setup run passed` | [Services](../../user/services/index.md) |
| `managed` | The managed start-up transfer, accepted and refused | Kernel integration | [Program start and the runtime](../../user/runtime/index.md) |
| `debuggee` | A program with modes for exceptions, thread events, memory exhaustion and I/O ports | Kernel integration | [Signals and exceptions](../../kernel/processes/signals.md) |
| `session-shell` | The shell that the test images install as `msh`, with its manifests | `console run passed`, `setup run passed` | [The shell msh](../../user/programs/msh/index.md) |
| `msh-check` | `msh` with an options file, placed in the launcher test image | Kernel integration (the launcher probe) | [The shell msh](../../user/programs/msh/index.md) |

## The C and C++ tests

These folders have no `Cargo.toml`; the build compiles them, as [the page on testing](index.md#how-a-test-is-added) says.

| Folder | What it checks | Run by | Chapter |
|---|---|---|---|
| `gate-c`, `hello-c`, `memfd-c`, `handles-c`, `spawn-c` | Raw system calls from C; a static and a dynamic program and the C library; memory descriptors; handles; creating processes and running scripts | The launcher probe, in the kernel integration pass | [The C library](../../user/runtime/libc/index.md) |
| `files-c` | Making, changing and removing files in the home folder | `setup run passed` | [The C library](../../user/runtime/libc/files.md) |
| `library-c` | A shared library, a decoy by run path, a library with no start files, and a user of them | `bus restart runs passed` | [The C library](../../user/runtime/libc/index.md#dynamic-libraries) |
| `package-c` | Libraries and a program of a package, by name and by run path | Started by the session shell and by `global-check` | [Packages](../../user/lib/packages/index.md) |
| `term-c` | A C client of the terminal service | The terminal probe | [The terminal service](../../user/services/termsvc/index.md) |
| `wayland-c` | A client of the Wayland port, placed in the launcher test image | Kernel integration (the launcher probe) | [The compositor](../../user/programs/compositor/index.md) |
| `cxx` | A C++ program, dynamic and static, placed in the launcher test image | Kernel integration (the launcher probe) | [Program start and the runtime](../../user/runtime/index.md) |
| `midl-c`, `settings-c`, `vulkan-c` | The C bindings of MIDL (`midl-c` and its C++ twin `midl-cxx`, built from the folder's `headers.cpp`), the C interface of the settings library and a Vulkan program with a compute shader | The system tests, run by `selftest` | [MIDL](../../user/midl/index.md), [the settings client library](../../user/lib/config/settings/reference.md), [Vulkan](../../user/ports/vulkan.md) |
| `build-systems` | A CMake and a Meson project: built when the system is built, whose installed files and sonames are checked | The build | [Ports](../../user/ports/index.md) |
| `volume-path` | `realpath` of a path under `/volumes` | The volumes probe | [The C library](../../user/runtime/libc/files.md) |
| `webgpu`, `dawn-shared` | A compute shader through Dawn's C API; an image shared between Vulkan and Dawn | `cargo xtask dawn --test` | [Dawn, SDL3 and Elegance](../../user/ports/toolkit.md) |
| `dawn-sdl` | A frame rendered with Dawn into an SDL3 Wayland window | The desktop run of `cargo xtask dawn` | [Dawn, SDL3 and Elegance](../../user/ports/toolkit.md) |
| `greeter-probe`, `sdl-probe` | The shell of the desktop run: wallpaper, panel, window and the protocols; and its switcher with SDL3 | The desktop run | [The compositor](../../user/programs/compositor/index.md) |

The last two are stand-ins: each has a `stand-in.toml`, and the desktop run builds them with the shell's role.
