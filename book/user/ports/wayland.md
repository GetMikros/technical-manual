---
title: Wayland ports
description: The ports wayland, wayland-protocols and wlr-protocols. The client library with its five patches that make a connection a kernel channel, and the protocol files that the compositor builds code from.
---

## Overview

Wayland is the protocol between the compositor and the programs that show windows. Three ports carry it. `wayland` is libwayland's client library, built as `libwayland.dlib` with five patches that replace sockets with kernel channels. `wayland-protocols` and `wlr-protocols` are protocol files, from which the compositor generates the code of the protocols that it serves. The page depends on [the ports chapter](index.md) and on [the compositor](../programs/compositor/index.md), whose [protocol page](../programs/compositor/protocols.md) says what it serves; the message format on the wire is also described with the [Wayland message library](../lib/wire/index.md).

## wayland

### The pin and the build

The port is Wayland 1.24.0. Only the client side is built, as `libwayland.dlib`, which needs neither sockets nor `libffi`: the client library and, by patch 0005, the cursor library and the library of the EGL window functions; there is no server. xtask configures the project with Meson as a static library with the options `libraries=true`, no scanner, no tests and no documentation, links the objects into a shared library with the soname `libwayland.dlib`, and writes the pkg-config files `wayland-client`, `wayland-cursor` and `wayland-egl`, each with `-lwayland`. The headers `wayland-*.h` are in the sysroot. The library is in the system image of the desktop edition alone.

`wayland-scanner`, the program that generates code from protocol files, runs on the build host. xtask builds it from the same source and patches with Meson into `target/ported/wayland-scanner`, with the options of the host's build, not of the one for Mikros. Mesa and SDL3 use it. The host scanner is configured only when `build.ninja` is missing from its build folder, so a change of its source or patches does not configure it again.

### The patches

**0001, the client library alone.** Only the client library is built, without the server, cursor and EGL libraries and their checks for `epoll`, `signalfd` and `timerfd`; `clock_gettime` is looked for with the project's arguments, as the C library has no `librt`.

**0002, the channel transport.** A connection is a kernel channel. A flush packs whole messages, each recorded with the number of its file descriptors, into channel messages of at most 65536 bytes and 64 handles, each with the handles of its descriptors. A read takes one channel message, keeps what does not fit for the next, and makes the received handles descriptors of the kind of their object type: a memory object becomes a memory descriptor, a stream a pipe and any other handle a handle descriptor, each with `FD_CLOEXEC`. A failed flush is `EAGAIN`, `EPIPE` or `EIO`, and a message that is too large `E2BIG`.

**0003, the connection.** `wl_display_connect` reaches the compositor through the `wayland` protocol of the service directory, and the socket functions are removed. The display name has to be `wayland-0`, or none with `WAYLAND_DISPLAY` unset or `wayland-0`; any other name fails with `ENOENT`. A failed channel is `ENOMEM` and a failed connection to the service `ECONNREFUSED`.

**0004, direct listener calls.** Listeners are called directly, on the x86-64 System V ABI, and not through `libffi`, by a cast to a function of 22 integer arguments. Any other target, and Windows, fails to compile.

**0005, the cursor and EGL libraries.** The cursor library and the library of the EGL window functions are built again, since the ported projects that load cursor themes or create EGL windows need them; neither needs EGL itself.

## wayland-protocols

The port is wayland-protocols 1.50: the protocol files beyond the core protocol, which are only unpacked. xtask installs every file of its four folders `stable`, `staging`, `unstable` and `experimental` that ends in `.xml` into the sysroot at `share/wayland-protocols`, laid out as in the source, with the pkg-config file `wayland-protocols.pc` whose version is the one in the pinned folder's name. The compositor's own protocol files, `mikros-*.xml`, are installed in the same way at `share/wayland-protocols/mikros`.

The compositor does not read the sysroot. Its build script reads the folder `target/wayland-protocols`, which xtask fills with the nine protocol files that the compositor serves and no others, and writes a file there only when its content changed:

| File | Port |
|---|---|
| `wayland.xml`, the core protocol | `wayland` |
| `xdg-shell.xml` | `wayland-protocols`, stable |
| `presentation-time.xml` | `wayland-protocols`, stable |
| `viewporter.xml` | `wayland-protocols`, stable |
| `keyboard-shortcuts-inhibit-unstable-v1.xml` | `wayland-protocols`, unstable |
| `fractional-scale-v1.xml` | `wayland-protocols`, staging |
| `xdg-activation-v1.xml` | `wayland-protocols`, staging |
| `cursor-shape-v1.xml` | `wayland-protocols`, staging |
| `wlr-layer-shell-unstable-v1.xml` | `wlr-protocols`, unstable |

## wlr-protocols

The port is the protocol files of the wlroots project, at a commit, from which the compositor generates the code of the layer shell protocol that it serves. It is only unpacked, and its one file that the compositor reads is staged as in the table above.

## Invariants

- A client library of Mikros speaks to the compositor over a channel, never a socket.
- The nine protocol files that the compositor takes from the Wayland ports come from the pinned ports, and the folder that its build reads holds those nine and no other; the compositor's own `protocols` folder holds its Mikros extensions.
- The host scanner and the library are built from the same source and the same patches.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The compositor's build fails | `target/wayland-protocols` is missing | The build script stops | Run xtask's build, which stages the files |
| The scanner is out of date | The patches or the source of `wayland` changed after the scanner was configured | The host scanner keeps its old build | Remove `target/ported/wayland-scanner` |

## Security considerations

A Wayland connection carries kernel handles as descriptors, so a client's access is the access that the channel's handles give; the client library keeps no files and no sockets. The protocol files only decide which code the compositor and the clients generate, and are never read at run time.
