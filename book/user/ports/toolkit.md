---
title: Dawn, SDL3 and Elegance ports
description: The ports behind the graphical toolkits. Dawn, the WebGPU implementation, the four ports that only it builds, SDL3, and the prebuilt Elegance library with the checks that xtask makes of its package.
---

## Overview

Seven ports serve the graphical toolkits. `dawn` is Google's WebGPU implementation with its Tint shader compiler, in the Mikros fork. `abseil`, `spirv-headers`, `spirv-tools` and `vulkan-utility-libraries` are only unpacked: Dawn's build files build them with Dawn. `sdl3` is the Mikros fork of SDL3. `elegance` is the prebuilt Elegance C library. None of Dawn and SDL3 is in the system image; the Elegance library is in the desktop edition's. The page depends on [the ports chapter](index.md), on [Vulkan and Mesa](vulkan.md) for the headers and the loader that Dawn's Vulkan backend uses, and on [Wayland](wayland.md) and [input](input.md) for the libraries that SDL3 links.

## The libraries that Dawn builds

| Port | Pin | What it is for |
|---|---|---|
| `abseil` | A commit of the `mikros` branch of the Mikros fork `abseil-cpp`, on release 20260107.1 of upstream, the release that Elegance's build of Dawn uses | The C++ library that Dawn is written against. The branch makes Mikros a platform with `mmap`, which the library's low-level allocator, thread identities and per-thread semaphores, and so its mutexes, need, and makes its raw logging write with `write(2)` so that a fatal check says what failed. Apache-2.0, as the port says. |
| `spirv-headers` | A commit, the one that Elegance's Dawn build pins | The SPIR-V headers. MIT, as the port says. |
| `spirv-tools` | A commit, the one that Elegance's Dawn build pins | The library with which Tint, Dawn's shader compiler, reads and writes SPIR-V. Apache-2.0, as the port says. |
| `vulkan-utility-libraries` | The SDK release 1.4.363.0 | The Vulkan utility libraries that Dawn's Vulkan backend uses; they are generated for each header version, so this release has to be the one of the Vulkan headers. Apache-2.0, as the port says. |

These four ports have no `[build]` table. xtask unpacks them and gives Dawn their folders.

## dawn

The port is a commit of the `mikros` branch of the Mikros fork `dawn`, on the `v20260911.162847` tag of upstream and the alpha mode patch of Elegance. It is built as the static library `libwebgpu_dawn.slib` with Tint, for the Vulkan and Wayland platforms of Mikros, and is used by tests. It is not installed in an image, since Elegance builds its own copy of Dawn and links it into its library. xtask builds it only for `cargo xtask dawn`, not as part of the image, and installs `libwebgpu_dawn.slib`, `libabsl_base.slib` and the headers of `include/dawn`. The test programs `webgpu`, `dawn-shared` and `dawn-sdl` use it.

The changes of the fork are:

- Mikros is a platform of its own in Dawn, neither POSIX nor Linux, that uses its C library for loading libraries, descriptors, the environment and sleeping, and loads `libvulkan.dlib`.
- The CMake build selects the Vulkan, Wayland and Null backends, builds Tint as for an unknown system and leaves out the DRM, file descriptor memory and RenderDoc code.
- Shared texture memory and shared fences of the `OPAQUE_FD` type, whose semaphores are kernel timelines, since the driver shares no binary ones. A shared texture has one timeline that every submit signals to a higher value; the end of an access hands out a duplicate with the value to wait for, and the beginning of an access waits for the value that it is given.
- Shared texture memory and shared fences that are raw kernel handles of Mikros, imported through `VK_MIKROS_external_memory_handle` (memory objects, not tokens) and `VK_MIKROS_external_semaphore_handle` (timelines). Dawn duplicates them on import, and a texture of such memory fences in the same way.

The port's `[build]` options turn off Dawn's own fetching of dependencies, samples, tests, DXC, protobuf, Tint's tests and command-line tools and Tint's installation, and turn on the monolithic static library, position-independent code, the Null backend, the installation of Dawn and Abseil, and Tint's WGSL and SPIR-V readers and writers. Dawn's source generators need the host's Python packages `jinja2` and `markupsafe`; `cargo xtask dawn` checks for them.

## sdl3

The port is a commit of the `mikros` branch of the Mikros fork `SDL`, on the `release-3.4.20` tag of upstream. It is built as the position-independent static library `libSDL3.slib` for the tests and the components of Mikros that use it, and installed in its own CMake prefix, from which the tests and the Dawn window program link it; it is not copied into the sysroot or into an image. Only the Wayland video driver is built, with the dummy and offscreen ones, and no audio but the dummy and disk drivers; `libwayland` and `xkbcommon` are linked and not loaded when first used. xtask builds the `wayland` and `xkbcommon` ports before it. The changes of the fork are:

- The CMake build knows Mikros as a platform, whose C library has the pthread functions and no `libpthread`.
- The Wayland driver's check does not ask for EGL, which Mikros does not have, but still asks for the libraries of cursor themes and EGL windows, which Mikros's `libwayland` has.
- Vulkan is offered on Mikros, with the loader `libvulkan.dlib`.
- `SDL_CloseFileDialogs` closes the file dialogs that are still open.
- The Wayland driver does not dereference a missing data device when the keyboard leaves a window.
- The Wayland driver gives an app a click that focuses its window, unless the app sets `SDL_HINT_MOUSE_FOCUS_CLICKTHROUGH` to false.

## elegance

The port is a prebuilt library: the package that the continuous integration of the Elegance project builds for `x86_64-unknown-mikros`, laid out as `/system`, at commit `ef89e7ae64ac`. Its record names the repository, the run of the workflow that built it, the sysroot release and the toolchain archive; the pin is the archive's SHA-256. The library loads the Vulkan loader at run time, which the system holds. The package's library, its license and its build record are part of the desktop edition (`libraries/eleganceui.0.dlib`, `share/doc/elegance/LICENSE-elegance` and `share/doc/elegance/BUILDINFO`) and not of the server.

### The checks

xtask makes these checks before it uses the package, in this order of what it reads:

1. The archive's SHA-256 is the pin, checked when it is downloaded and again at each use.
2. The archive holds only folders and files under `include/`, `libraries/` and `share/`; no entry has an absolute name or `..`, none is a link or a device, and none is there twice.
3. No file would replace a file of the system or of another port.
4. Each `libraries/*.dlib` has the soname that is its file name, and its ABI note asks for a level that the C library of the sysroot gives.
5. Each library that it needs is in the archive or in the sysroot, and each undefined symbol that is not weak is defined by a library of its needed closure.

The package is unpacked into `target/prebuilt/elegance` and installed in the sysroot (`include`, `libraries` and `share/cmake`) with a record of its files, and in the image per its `[editions]` table. The record's repository, workflow, sysroot and toolchain fields are only checked to be present; the commit is checked to have the form of a commit.

## Invariants

- A prebuilt package that xtask uses has the pinned SHA-256 and passes the five checks.
- Dawn's dependencies are unpacked from the pinned sources only; xtask never fetches them at build time.
- Neither Dawn nor SDL3 is in a system image.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The Elegance package is refused | One of the checks fails | The build stops with the name of the library or file and the reason | Pin a package that passes |
| Dawn does not build | The host lacks `jinja2` or `markupsafe` | `cargo xtask dawn` stops | Install the Python packages |
| The Vulkan utility libraries do not match | They are of another SDK release than the headers | Dawn's build fails | Pin the same release |

## Security considerations

The Elegance library is binary code that the build does not make: its trust is the SHA-256 of the archive and the checks above, which look at its file names, its libraries' sonames, ABI notes and symbols, and not at what the code does. The record of where it came from is not verified beyond the commit's form.
