---
title: Introduction
description: How each system of Mikros is built, how it behaves and how it fails, in detail. This page shows how the book is organized and where to start.
---

## Overview

This is the technical and implementation manual of Mikros: how each system is built, what its interface does, how it behaves and how it fails, in detail. What is on `main` is in force, and the code follows it. It does not describe user interface or user experience.

Each system has a concept page that explains how it works and how it fails, and a reference page that lists every operation as a fixed card. [Manuals](manuals.md) has the rules for writing and changing pages. The [Roadmap](roadmap/index.md) says what is built and what is planned.

## Parts

A part is a folder of `book/` named in lowercase, and it appears in the sidebar once it has a chapter. A subject belongs to the one part that owns its contract, and other parts link to it.

| Part | Holds |
|---|---|
| Concepts | The model every chapter assumes: layers, objects and handles, how state and failures are handled, and the API conventions: naming, errors and versioning. |
| Boot | Firmware handoff, boot manager, bootloader, boot information, and selection and rollback of system versions. |
| Kernel | The kernel: its objects, system calls, IPC, memory, scheduling, interrupts, DMA isolation, debugging, and each CPU architecture. |
| Services | User-space system services: processes and loading, service management, sessions, permissions, packages and updates, settings, logging, time, network, audio. |
| Storage | Block devices, partitions, the file system protocol, namespaces, folder views, file systems. |
| Devices | The driver model, buses, and device classes: input, USB, GPU, clock, audio, network. |
| Graphics | The GPU protocol, the graphics stack, Vulkan and Mesa, and display mechanisms: buffers, presentation timing, input routing, Wayland and its extensions. |
| SDK | What programs build against: the native API for C and Rust, the POSIX layer, the standard libraries, library naming and versioning, the toolchain and the target. |
| Compatibility | Linux programs in a micro VM, and Windows programs. |
| Development | The tools of the repository: the build tool xtask, which sets up the host, builds and images the system, runs, debugs and tests it and checks changes. |
