---
title: Boot manager
description: The boot manager is a UEFI application that reads the boot entries, finds other systems and starts an EFI image. This page explains entries, the default and the timeout, and how an image is started.
---

## Overview

The boot manager is the UEFI application `bootmenu`, in the package `bootmenu`. The firmware starts it. The image build installs it at the removable-media fallback path `\EFI\BOOT\BOOTX64.EFI` and at `\EFI\Mikros\bootmenu.efi`. It reads the entries file `\EFI\Mikros\entries.yaml`, looks for other systems on the machine, and starts an EFI image: the [bootloader](../loader/index.md) of Mikros, or another system's loader. When the image exits, it shows its menu again.

It depends on the firmware's boot services, on the file system of its own volume, on the firmware's load options, and on the console input and the graphics output of the firmware for its menu. It has no state of its own on disk. The [reference](reference.md) lists the file format and the paths. The drawing of the menu is not described in the manual.

## Model

### Entries and the boot volume

An entry names an EFI image on the boot volume, which is the volume that the boot manager was loaded from, and the load options to start it with. The entries come from the entries file, in its order. When the file does not exist, three entries start the bootloader: Mikros, its previous version, and Mikros without the drivers that packages added. The `args` of an entry become the load options of the started image, and for the bootloader they become words of the kernel command line, as [Bootloader](../loader/index.md#the-command-line) describes.

### Detected systems

Detection adds the systems that the boot manager finds outside the entries file after the entries: the firmware's own load options, the known loaders of Windows, Linux and rEFInd on the boot volume, and the loaders of other folders of `\EFI\`. A detected system starts the image that was found, on the volume where it was found. A detected system is never the entry that the countdown starts. When the entries file gives no entry, the menu focuses the first detected system, and choosing it starts it.

### The default entry and the timeout

The default entry is the one that `default` names, or the first entry. It is the only entry that starts without a choice, and only when the entries file has at least one entry, with one exception: when no display mode is usable, the boot manager starts the default entry, or the bootloader when there is no entry, as [Without a usable display](#without-a-usable-display) says. The timeout says when the default entry starts while a menu shows: at once when it is 0, after a countdown of that many seconds when it is more, and never without a choice when the key is absent.

### The menu

The menu has one item for each entry and each detected system, and the actions Restart, Shut down and, when the firmware supports it, Firmware settings. Any input stops a countdown, and the default entry then starts only when it is chosen.

## Behavior

### The start

The boot manager reads the entries file from its own volume, then closes the volume and detects other systems, and then opens the volume again to read the icons that the entries name and builds the menu. The sequence after that depends on whether a key is held.

```mermaid
flowchart TD
    A["Start"] --> B["Read entries.yaml"]
    B --> C["Detect other systems"]
    C --> D["Build the menu"]
    D --> D2["Parse the fonts"]
    D2 -- "fails" --> X["Return LOAD_ERROR"]
    D2 --> E{"A default entry and no key held?"}
    E -- "timeout 0" --> F["Start the default entry at once"]
    E -- "timeout above 0" --> G["Show the menu with a countdown"]
    E -- "no timeout, or a key held" --> H["Show the menu"]
    F --> I{"A display mode is usable?"}
    G --> I
    H --> I
    I -- "no" --> J["Start the default entry, or the bootloader without an entry, and return SUCCESS or LOAD_ERROR"]
    I -- "yes" --> K["Show the menu until an item is chosen"]
    K -- "a power action" --> P["Reset the system"]
    K -- "an entry or detected system" --> L["Start its image"]
    L --> M["The image exited: open the screen again"]
    M --> I
```

A key is held when the console's extended text input has any key stroke pending once the menu is built. The boot manager asks the console to report keys such as Shift on their own, and reads and discards every pending key stroke. A firmware without the extended text input counts no key as held.

### Starting an image

The boot manager loads the image, sets its load options when the entry has `args`, and starts it. It returns to the menu when the image exits, with any status. Of the statuses that `StartImage` returns, only `EFI_SECURITY_VIOLATION` counts as a failure to start, because the firmware gives the same status for a refusal and for an image that ran and exited with it. A failure of `LoadImage`, of the encoding of the path or of `args`, or a missing boot volume is a failure to start as well. When an image cannot be loaded or started, the menu shows `Couldn't start NAME: ` and the reason, and the menu stays.

The boot manager turns the firmware's watchdog timer off only before it shows the menu, so an image that it starts at once, or without a menu, runs with the watchdog as the firmware left it. After an image returns, the boot manager opens the screen again and, when a mode is usable, shows the menu focused on that item and without a countdown. When no mode is usable then, it starts the default entry again, as [Without a usable display](#without-a-usable-display) says. A failure of the bootloader, which returns `LOAD_ERROR` after it reports the failure, is therefore an exit, and the menu shows again.

### Without a usable display

When no display mode is usable, there is no menu. The boot manager starts the default entry, or the bootloader at `\EFI\Mikros\mikrosboot.efi` when there is no entry, unless the default entry already started at once in the first pass, whether or not a key is held. An image that returned to a menu and finds no screen then is started again. It returns `SUCCESS` to the firmware when the image exited and `LOAD_ERROR` when it could not be started. A countdown does not run, because there is no menu to count down in.

### The entries file and its problems

A file that does not exist gives the three default entries and a timeout of 0, which becomes 5 seconds when detection found a system. A file that cannot be read, or that has a problem, gives no entries and no timeout, and the menu shows the reason as a notice. Detection still runs, so the detected systems can be started. No entry starts at once or by countdown then, because there is no default entry. A failure to start replaces the notice about the file, which comes back only after an image started successfully.

### The power actions

Restart resets the system with a cold reset, and Shut down with a shutdown reset. Firmware settings sets bit 0 of `OsIndications` and then resets with a cold reset, so that the firmware shows its setup on the next boot. A failed write of `OsIndications` is ignored and the reset goes on. None of the three returns.

## Implementation

The package has a library and a program. The library, `bootmenu`, has everything that does not need UEFI, with host tests: the entries file parser, loading the configuration and building the menu, the session logic, detection, the launch encodings, the power plans, and the drawing code. The program is built only for UEFI. Its module `efi` makes the firmware calls: it reads files, starts images, finds the screen, the pointers and the keyboard, and resets the system.

The firmware services that the session logic uses are behind a trait, `Firmware`, so that the logic that decides what starts at once, what the countdown starts and what happens after a return is tested on the host. Detection is behind the trait `Disks` for the same reason.

## Invariants

- The boot manager starts an image only through the firmware's `LoadImage` and `StartImage`, so the firmware's security policy applies to every image that it starts.
- An entry that started at once, with no usable screen, is not started a second time in the same pass. When an image returns to the menu loop and no screen is usable, the default entry starts again.
- No countdown runs while a key is held at the start, or after any input.
- Detected systems come after the entries and never start by countdown.
- The boot manager writes only one thing, the variable `OsIndications`, and only for Firmware settings.

Deliberately absent: authentication of the menu or of the entries file, any check of the started image beyond the firmware's own, and any state on disk.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The entries file does not exist | The file was never written | The three default entries show, with a timeout of 0, which is 5 seconds when detection finds another system. | Write an entries file when other entries are wanted. |
| The entries file cannot be used | The firmware cannot read it, or it has a problem | There are no entries and no timeout. The menu shows `Couldn't use \EFI\Mikros\entries.yaml: ` and the reason. Detected systems still show. | Correct the file. |
| An icon cannot be used | The file is missing or is not a supported BMP | The menu shows a notice, and the entry has no icon. | Correct the icon. |
| An image cannot be started | The file is not found, its load options or path are invalid, the firmware refuses it, or the boot volume is missing | The menu shows `Couldn't start NAME: ` and the reason, and stays. | Correct the entry. |
| The started image fails | It exits with any status, including an error | The menu shows again on that item. | Choose another item. |
| The fonts cannot be parsed | A font file of the boot manager is damaged | The boot manager returns `LOAD_ERROR` before it starts anything. | Install the boot manager again. |
| No usable display mode | The firmware has no graphics output in a usable mode | The default entry starts without a menu, and the result goes to the firmware. | None is needed. |

## Security considerations

- Whoever can write `\EFI\Mikros\entries.yaml` decides which images start and with which load options, and the load options of the bootloader are words of the kernel command line. The boot manager has no authentication.
- Holding a key at the start only stops the default entry from starting when a display mode is usable. It starts no other entry and unlocks nothing. Without a usable display the default entry starts whether or not a key is held.
- The boot manager does not verify the image that it starts. The firmware's security policy applies through `LoadImage`, and a refusal with `EFI_SECURITY_VIOLATION` shows as a failure to start. [Boot](../index.md#security-considerations) describes what the image build signs.
- Detected systems come from firmware variables and from names under `\EFI\` on the boot volume, and the boot manager starts them with no load options.

## Considerations

**The boot manager closes its volume while it detects other systems.** Detection opens and closes the file system of every volume. Closing a protocol drops every open of it by the same image, which would leave the open of the boot volume closed underneath. The boot manager therefore reads the entries file, closes the volume, detects, and opens the volume again.

**A started image's exit status is an exit, not a failure.** UEFI has no call that tells whether an image started. `StartImage` returns the status of a refusal and the exit status of an image that ran in the same way, and an image may exit with any status, including `EFI_SECURITY_VIOLATION`, `EFI_INVALID_PARAMETER` and `EFI_UNSUPPORTED`. Checking whether the handle of the image is still valid after it returned would rely on the firmware recognizing the handle of an unloaded image, whose value it may give to a new handle. So the boot manager takes only `EFI_SECURITY_VIOLATION` as a refusal.
