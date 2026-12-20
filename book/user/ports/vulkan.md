---
title: Vulkan and Mesa ports
description: The ports vulkan-headers, vulkan-loader and mesa. The Mikros extensions of the Vulkan headers, the loader, and Mesa's lavapipe driver with its twelve patches for memory objects, timelines and Wayland.
---

## Overview

Programs reach Vulkan through the loader, `libvulkan.dlib`, and the Vulkan driver that the ports provide is `lavapipe`, Mesa's driver that runs on the processor. Three ports make this: `vulkan-headers`, `vulkan-loader` and `mesa`. They add two Mikros extensions to Vulkan, `VK_MIKROS_external_memory_handle` and `VK_MIKROS_external_semaphore_handle`, with which memory and semaphores are shared with the compositor as kernel objects. The page depends on [the ports chapter](index.md), on [the LLVM port](runtime.md#llvm), whose `libLLVM.dlib` Mesa links, and on [the compositor](../programs/compositor/index.md), which serves `mikros_buffer_v1` and receives what Mesa presents. Dawn uses the same headers, as the [toolkit page](toolkit.md) says.

## vulkan-headers

The port is the Khronos Vulkan headers of the SDK release 1.4.363.0, which the loader and the programs that use Vulkan are built against. Its patch adds the Mikros platform and extensions to the headers and to `vk.xml`: the platform `mikros`, whose macro is `VK_USE_PLATFORM_MIKROS`, and a header `vulkan_mikros.h`. Mesa's copy of the Vulkan headers gets the same text from its own patch.

| Extension | Adds |
|---|---|
| `VK_MIKROS_external_memory_handle` (version 1) | The structures `VkImportMemoryHandleInfoMIKROS`, `VkMemoryHandlePropertiesMIKROS` and `VkMemoryGetHandleInfoMIKROS`; the handle types `TOKEN` (0x10000000) and `MEMORY_OBJECT` (0x20000000) of external memory; the functions `vkGetMemoryHandleMIKROS` and `vkGetMemoryHandlePropertiesMIKROS` |
| `VK_MIKROS_external_semaphore_handle` (version 1) | The structures `VkImportSemaphoreHandleInfoMIKROS` and `VkSemaphoreGetHandleInfoMIKROS`; the handle type `TIMELINE` (0x10000000) of external semaphores; the functions `vkImportSemaphoreHandleMIKROS` and `vkGetSemaphoreHandleMIKROS` |

A handle of either extension has the type `mikros_handle_t`. A program that uses the platform needs `<mikros/syscalls.h>` of the sysroot, which the Mikros branch of `vulkan.h` includes before `vulkan_mikros.h`. The structure types have the values from 1009000000 (memory) and 1009001000 (semaphores) upward. xtask builds the headers with CMake and installs them in the sysroot only, with the CMake package; they are not in the system image. Mesa's build compares its own `vulkan_mikros.h` with the port's and fails when they differ.

## vulkan-loader

The port is the Khronos Vulkan loader of the same SDK release, built as `libvulkan.dlib`. It finds the manifests of drivers and layers in `/system/share/vulkan/` and its settings in `/system/config/vulkan/`, and it has the Wayland surface functions and none of X11's. Its patch makes Mikros one of the Unix systems that the loader's build and platform code know, links no `libm` since the C library has its functions, and gives no path of the running program, which Mikros cannot answer. The loader is in the sysroot (with `vulkan.pc` and a CMake package) and in the system image of the desktop edition alone.

## mesa

The port is Mesa 26.3.1, built for `lavapipe` only: `libvulkan_lvp.dlib` and its driver manifest `share/vulkan/icd.d/lvp_icd.x86_64.json`, with Wayland surfaces. There is no OpenGL, EGL or GBM, no shader cache and none of the optional libraries; the platform is `wayland`, the Vulkan driver `swrast` and the Gallium driver `llvmpipe`. Mesa is built with Meson against the `libLLVM.dlib` of the `llvm` port, which Meson finds through LLVM's CMake package, without run-time type information as LLVM is, and glslang compiles its shaders on the build host. The option `mikros-buffer-xml` gives the path of the compositor's `mikros-buffer-v1.xml`, which the Wayland code is generated from. The driver and its manifest are in the system image of the desktop edition alone.

### The patches

**0001, the build.** The build names Mikros's libraries `lib<name>.dlib`, defines `_GNU_SOURCE` there, which the C library's functions that Mesa uses need, and finds LLVM through its CMake package, since Mikros has no `llvm-config` for it.

**0002, the operating system.** Mikros counts as a POSIX system in Mesa's checks of the operating system, takes its memory size from `sysconf`, and the DRM header takes its `ioctl` numbers from `<sys/ioctl.h>`.

**0003, generated code.** The code that llvmpipe generates goes into memory objects, each mapped writable for LLVM to write it and then executable and read-only to run it, never both at once. The executable addresses are given to MCJIT when an object is loaded, and the delegating memory manager passes the notification on. Data sections are plain aligned memory, the registration of exception-handling frames does nothing, and an alignment above the page size is refused.

**0004, memory.** llvmpipe's memory is buffers of the render instance of the basic graphics adapter, the GPU device that has `RENDER` and the vendor and device IDs 0, which the screen opens through the directory. Each allocation is a buffer whose memory object it maps, and freeing it destroys the buffer. When no render instance is found, the screen of lavapipe cannot be created.

**0005, the extensions.** The extensions `VK_MIKROS_external_memory_handle` and `VK_MIKROS_external_semaphore_handle` are added to `vk.xml` and to Mesa's Vulkan headers, the same as the headers port's, and `VK_USE_PLATFORM_MIKROS` is defined for Mesa's Vulkan code on Mikros.

**0006, memory handles.** llvmpipe exports an allocation as an export token or as its memory object, which it duplicates with the rights of an exported memory object, and imports either through the render instance. It keeps the token of an imported one so that it can be exported again, and it can try an import without keeping it.

**0007, the memory extension.** lavapipe offers `VK_MIKROS_external_memory_handle` and `VK_KHR_external_memory_fd`, whose descriptors are the C library's. A successful import through a descriptor closes it, and the query of a handle's properties tries the import.

**0008, timelines.** lavapipe's timeline semaphores are kernel timelines, offered through `VK_MIKROS_external_semaphore_handle` and `VK_KHR_external_semaphore_fd`. An export has the rights of a timeline that is shared, an import needs all of them, and the import flags are 0.

**0009, Wayland.** The Wayland platform does without `wayland-server` on Mikros, which has the client library alone.

**0010, swapchain images.** Images of the swapchain are linear, with their memory exported as an export token, and their acquire and release points are kernel timelines exported from timeline semaphores, whose release points the processor waits for.

**0011, presenting to Wayland.** A Wayland surface presents through `mikros_buffer_v1` alone: images become buffers with `create_from_token`, timelines are imported with `import_timeline`, each present sets the acquire and release points of the surface's sync object, and the formats are those that the compositor sends. How the compositor takes them is on [the compositor's page](../programs/compositor/index.md#buffers).

**0012, the memory size.** lavapipe checks the result of `os_get_total_physical_memory`, and reports its default heap size when the size is not known, not whatever the variable held.

## Invariants

- The three Vulkan ports are kept at one SDK release by hand; nothing in xtask compares them.
- The headers that Mesa carries have the same Mikros extensions as the headers port.
- The loader and the driver are in the desktop edition and in no other.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| Mesa's build fails on the headers | Its `vulkan_mikros.h` differs from the headers port's | The build stops with the difference | Make the two patches say the same |
| No Vulkan driver is found | The driver manifest is not in `/system/share/vulkan/icd.d` | The loader finds no device | Install the desktop edition |
| An import is refused | The handle is not a token, memory object or timeline of the right rights | The Vulkan call fails | Pass a handle with the rights that the export gave |

## Security considerations

The extensions carry kernel handles between processes, and the rights of a handle decide what the receiver may do: an exported memory object and an exported timeline have the rights of a shared one, and an import needs all of them. The loader reads manifests only from `/system/share/vulkan/`, so a driver is a file that the system installs.
