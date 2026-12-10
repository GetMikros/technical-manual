---
title: Boot
description: Mikros boots on UEFI firmware in three stages, the boot manager, the bootloader and the kernel. This page follows what each stage reads, what it hands on and what is verified on the way.
---

## Overview

Mikros boots on UEFI firmware in three stages that run in order: the firmware starts the [boot manager](manager/index.md), the boot manager starts the [bootloader](loader/index.md), and the bootloader enters the kernel through the [boot handoff](handoff/index.md). Each stage is a separate program. The boot manager and the bootloader are UEFI applications, and the kernel is not.

This chapter covers everything from the firmware's hand-off to the kernel until the kernel has decoded `BootInfo`. What the kernel does from there is not part of this chapter. The bootloader exists for x86_64 only, and so does everything after it in this chapter.

## Model

### The stages

| Stage | Component | Starts from | Reads | Hands over |
|---|---|---|---|---|
| 1 | The firmware | Power on | Its own settings and the boot options | The boot manager, which the image build installs at the fallback path `\EFI\BOOT\BOOTX64.EFI` and at `\EFI\Mikros\bootmenu.efi` |
| 2 | The boot manager, `bootmenu` | The firmware | `\EFI\Mikros\entries.yaml` and the firmware's load options | An EFI image with load options: the bootloader, or another system |
| 3 | The bootloader, `mikrosboot` | The boot manager, or the firmware | `\EFI\Mikros\boot.conf`, its load options, the boot disk and the system partition | The kernel, with `BootInfo` |
| 4 | The kernel | The bootloader | `BootInfo` | |

### The storage

The boot disk has a GUID partition table. The image build creates an EFI system partition, a FAT32 file system, and a system partition, a btrfs file system whose partition type the bootloader looks for, as the [bootloader reference](loader/reference.md#guid-partition-table) says.

| Where | Path | Holds |
|---|---|---|
| EFI system partition | `\EFI\Mikros\bootmenu.efi` and `\EFI\BOOT\BOOTX64.EFI` | The boot manager, the same image at both paths. |
| EFI system partition | `\EFI\Mikros\mikrosboot.efi` | The bootloader. |
| EFI system partition | `\EFI\Mikros\boot.conf` | The command line of the system. |
| EFI system partition | `\EFI\Mikros\entries.yaml` | The boot entries. It is optional. |
| EFI system partition | `\EFI\Mikros\keys\` | The files for enrolling the signing key in the firmware, on a signed image. |
| System partition | `@system` | One subvolume for each system version, the symbolic link `current`, and the symbolic link `previous` when a previous version is installed. |
| System partition | `drivers` | The subvolume of installed drivers, with the boot list `boot-modules` that names the ones to load at boot. |

The files that the formats and the paths of each stage define are in the [boot manager reference](manager/reference.md) and the [bootloader reference](loader/reference.md).

### The command line

The command line begins in the boot entry that the boot manager starts, as the `args` of the entry that becomes the load options of the bootloader, and in `boot.conf`. The bootloader joins them, adds the words that name what it found, and passes the result in `BootInfo` to the kernel. [Bootloader](loader/index.md#the-command-line) lists the words.

## Behavior

The sequence from the firmware to the kernel, with the branches that fail:

```mermaid
sequenceDiagram
    participant FW as Firmware
    participant BM as Boot manager
    participant BL as Bootloader
    participant K as Kernel
    FW->>BM: start bootmenu.efi
    BM->>BM: read entries.yaml, detect other systems
    alt no usable screen, or a default entry with timeout 0 and no key held
        BM->>BL: start the default entry at once
    else a screen
        BM->>BM: show the menu, the user chooses or the countdown ends
        BM->>BL: start the chosen entry with its args
    end
    BL->>BL: read boot.conf, find the system partition and version
    BL->>BL: read the kernel and the boot modules, check the kernel
    alt a step fails before boot services end
        BL-->>BM: report the failure, return LOAD_ERROR
        BM->>BM: show the menu again
    else all steps succeed
        BL->>FW: exit boot services
        alt the exit or the memory map fails
            BL->>BL: stop the processor
        else
            BL->>K: jump to the entry point with BootInfo
        end
    end
```

The bootloader does not depend on the boot manager. When a program starts it with no load options, its command line is the text of `boot.conf`.

## Invariants

- The stages run in one order, and no stage returns to an earlier one except by returning its status: the bootloader returns to the boot manager only while boot services run.
- The kernel is entered once, with interrupts disabled and with boot services ended.
- The boot manager never writes to the disk, and the bootloader never writes to the system partition.

## Security considerations

| What | Verified by | How |
|---|---|---|
| The boot manager image | The firmware | The image build can sign every `.efi` file of the EFI system partition with an Authenticode signature, with a key that is kept outside the repository. The image carries the files for enrolling the key in the firmware in `\EFI\Mikros\keys\`. Firmware with Secure Boot and the key enrolled starts the signed images and refuses the same images unsigned. |
| The bootloader image | The firmware, when the boot manager loads it | The same signature. The boot manager starts it through the firmware's `LoadImage`, which applies the firmware's security policy. |
| The kernel image | Nothing | The bootloader checks the structure of the file and the checksums of the file system, which detect damage and do not detect tampering. |
| The boot modules | Nothing | The same checks. |
| `boot.conf` and `entries.yaml` | Nothing | Whoever can write the EFI system partition controls the command line and the entries. |

The boot code has no measured boot: it records no measurement of any stage or file, and it has no code for a trusted platform module.

The kernel image is not an EFI image, so the firmware's Secure Boot does not verify it, and nothing in the boot code does.
