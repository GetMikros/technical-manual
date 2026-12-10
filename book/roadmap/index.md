---
title: Roadmap
description: The milestones of Mikros in order, what is done, what is planned, what has no number yet, and when a milestone counts as done.
---

## Overview

The roadmap orders the work on Mikros into milestones. Each milestone ends in something that can be shown running. A milestone is done when every one of its exit criteria has been shown in the reference environment, which is QEMU with OVMF as set up by the development environment, and on the reference machines when it names real hardware. The roadmap records what is built, and the pages record how each system is meant to work.

## Milestones

| No. | Milestone | Progress |
|---|---|---|
| 1 | Kernel boot | done |
| 2 | Core user space | done |
| 3 | Devices and storage | done |
| 4 | Text console and login | done |
| 4.5 | Core systems cleanup | done |
| 5 | First desktop | planned |
| 6 | libposix | planned |
| 7 | Desktop modularity and windowing | planned |
| not numbered | Driver API revision | planned |
| not numbered | Windows apps | planned |
| not numbered | Linux apps | planned |

- Milestone 6 is libposix. It replaces the native C library of the earlier plan: no libc and no musl in the native system, ISO C with Mikros's own headers and implementations, and first-class Rust support.
- The driver API revision was milestone 6 in the earlier plan. Its scope is power management, queues, surprise removal, protocol versions, the driver framework, and testing and diagnostics. It has no number until it is scheduled.
- All graphical work is held until the Rust rewrite of Elegance ships, so the desktop milestones, 5 and 7, wait for it.
- Windows apps come before Linux apps. A milestone gets the next free number when it is scheduled. Number 9 was given to Linux apps in the earlier plan and is not reused.

## Considerations

**Numbers are permanent once a milestone has started.** People refer to a milestone by its number, so a started milestone keeps its number and a number is never reused for other work. Milestone 6 had not started when libposix took its place.

**Work is shown in the reference environment first.** QEMU with OVMF is reproducible by every developer and every CI run.

## Not scheduled

These have no milestone number yet. A human schedules each by giving it one.

- Real GPU drivers and accelerated graphics.
- Audio.
- Networking.
- An installer.
- The App Store.
- A Secure Boot chain of trust, where the bootloader verifies the kernel and the boot image.
- The syzkaller port, delayed indefinitely.
