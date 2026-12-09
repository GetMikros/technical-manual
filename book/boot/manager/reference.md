---
title: Boot manager reference
description: The entries file format, the default entries, the detection rules, the paths and the firmware variables of the boot manager.
---

## Overview

The formats, paths and limits of the boot manager `bootmenu`. It reads `\EFI\Mikros\entries.yaml` and the icons that the file names. To find other systems it reads the firmware's load options and looks at files and folders under `\EFI\` on its volume. How the boot manager uses them is in [Boot manager](index.md). This page does not describe how the menu is drawn.

## Types

### Paths

| Path | Holds |
|---|---|
| `\EFI\Mikros\entries.yaml` | The entries file, on the volume that the boot manager was loaded from. It is optional. |
| `\EFI\Mikros\bootmenu.efi` | The boot manager. |
| `\EFI\BOOT\BOOTX64.EFI` | The boot manager, at the removable-media fallback path of x86_64. |
| `\EFI\Mikros\mikrosboot.efi` | The bootloader, which the default entries start. The boot manager also starts it, without a menu, when no display mode is usable and there is no entry. |

The boot manager image has a PE section named `.mikros` that holds the text `mikros-bootmenu` and a null byte, 16 bytes in all. A file at the fallback path with a section of that name is the boot manager.

### The entries file

The entries file is UTF-8 text, with an optional byte order mark. It has lines of the form `key: value`, and a key `entries` that holds a block list of entries.

```yaml
default: mikros
timeout: 5
detect: true
entries:
  - id: mikros
    name: Mikros
    path: /EFI/Mikros/mikrosboot.efi
    args: nodrivers
```

The top-level keys:

| Key | Value | Meaning |
|---|---|---|
| `entries` | A block list of entries, with no value after the colon | The boot entries, in the order of the list. |
| `default` | The `id` of an entry | The entry that the timeout starts and that the menu focuses at first. A value that names no entry is an error. Without the key, the first entry is the default. |
| `timeout` | A whole number of seconds, digits only | 0 starts the default entry at once. A larger number shows a countdown of that many seconds, after which the default entry starts. Without the key, there is no countdown. A value that is not digits, or does not fit a 32-bit unsigned integer, is an error. |
| `detect` | `true` or `false` | Whether the boot manager looks for other systems. Without the key, it does. |

Every other top-level key is skipped, together with the lines nested under it. The keys of an entry:

| Key | Required | Value | Meaning |
|---|---|---|---|
| `id` | Yes | ASCII letters, digits, `-` and `_` | The identifier of the entry, unique in the file. |
| `name` | Yes | Text | The name of the entry. |
| `detail` | No | Text | A second line of text for the entry. |
| `color` | No | `#` and six hexadecimal digits | The color of the entry's tile. The default is `#4b5563`. |
| `icon` | No | A path | A BMP image on the boot volume for the entry's tile. |
| `path` | Yes | A path | The EFI image that the entry starts, on the boot volume. |
| `args` | No | Text | The load options of the started image. |

Every other key of an entry is skipped. A path is normalized: each `/` becomes `\`, and the path starts with exactly one `\`. A known key with no value is an error. Only `entries` takes no value.

The syntax:

- Indentation is spaces. A tab in the indentation of a line that has content is an error. A tab-only line is blank.
- A blank line and a line that starts with `#` after its indentation are skipped. A `#` after a space or a tab ends a value.
- A line ends with a line feed or a carriage return and a line feed.
- A key and its value are separated by a colon that is followed by a space or the end of the line. A key is not empty, has no space before the colon and does not start with one of `-?:,[]{}#&*!|>'"%@` and the backtick.
- A value is plain, in double quotes or in single quotes. A plain value does not start with one of `[]{},&*!|>%@` and the backtick, does not start with `-`, `?` or `:` followed by a space, and holds no `: ` and does not end in a colon. A double-quoted value has the escapes `\n`, `\t`, `\"`, `\\` and `\/`. A single-quoted value writes a single quote as two. Only a comment may follow a quoted value.
- A list item starts with `-` at the same column as the other items, and the keys of one item are at one column. A key in a list item that is not in the table above is skipped with the lines nested under it. A known key whose value is on the following lines is an error.

A problem makes the whole file unusable. The boot manager shows the text `Couldn't use \EFI\Mikros\entries.yaml: ` followed by the problem, and the problem has the line number as `line N: ` in front when it has a place in the file.

| Problem | Meaning |
|---|---|
| the file is not valid UTF-8 | The bytes are not UTF-8. |
| tab in indentation | A line with content has a tab in its indentation. |
| unexpected indentation | A line is indented differently from the lines at its level. |
| expected `key: value`, invalid key, invalid plain value, invalid double-quoted string, unterminated quoted string, unexpected text after quoted string, list item has no key | The syntax above is broken. |
| `KEY` appears twice | A key appears twice at one level or in one entry. |
| `KEY` is empty | A key that needs a value has none. |
| `entries` must hold a list | `entries` has a value after the colon. |
| `KEY` must hold a single value | A key of an entry has nested lines. |
| entry has no `KEY` | An entry has no `id`, no `name` or no `path`. |
| `id` may only hold ASCII letters, digits, `-` and `_` | An `id` has another character. |
| entry ID `ID` is used twice | Two entries have the same `id`. |
| `color` must have the form "#rrggbb" | A `color` is not a `#` and six hexadecimal digits. |
| `timeout` must be a whole number | A `timeout` is not digits, or is too large. |
| `detect` must be `true` or `false` | A `detect` has another value. |
| `default` names no entry `ID` | A `default` names an `id` that no entry has. |

### The entries without an entries file

When the file does not exist, the boot manager uses three entries, a timeout of 0 and `detect: true`.

| `id` | `name` | `detail` | `path` | `args` |
|---|---|---|---|---|
| `mikros` | `Mikros` | none | `\EFI\Mikros\mikrosboot.efi` | none |
| `mikros-previous` | `Mikros` | `Previous version` | `\EFI\Mikros\mikrosboot.efi` | `system=previous` |
| `mikros-nodrivers` | `Mikros` | `Without added drivers` | `\EFI\Mikros\mikrosboot.efi` | `nodrivers` |

When detection then finds at least one other system, the timeout is 5 seconds.

When the file exists but cannot be read, or has a problem, the boot manager has no entries, no timeout and `detect: true`.

### Starting an image

An entry starts the file at its `path` on the boot volume, the volume that the boot manager was loaded from. A detected system starts the full device path that detection found. The firmware loads the image with the device path as an exact match. The load options of the image are the `args` of the entry as a UCS-2 string with a terminating null character, and an image without `args` has no load options.

| Problem | Reason shown |
|---|---|
| The image is not found | `PATH not found` |
| `args` holds a null character or a character that UCS-2 cannot hold | `PATH: invalid args` |
| `path` is not valid UCS-2, or its device path is too long or malformed | `PATH: invalid path` or `PATH: invalid device path` |
| The boot volume was not found | `the boot volume was not found` |
| The firmware does not load the image, or refuses to start it | `PATH: ` and the name of the firmware's status |

The firmware returns the same status when it refuses to start an image and when the image exits, so the boot manager treats only `EFI_SECURITY_VIOLATION` as a refusal. Any other status, success included, is the exit status of an image that ran.

### Detection

Detection adds systems after the entries, in this order, and gives them the identifiers `detected-1`, `detected-2` and so on, skipping an identifier that an entry uses.

| Step | Source | Name of the system |
|---|---|---|
| 1 | The firmware's load options, in the order of the variable `BootOrder`, each from the variable `Boot` and four upper-case hexadecimal digits of its number. The first device path of an option counts, and it must end in a file path. | The description of the option. |
| 2 | The images `\EFI\Microsoft\Boot\bootmgfw.efi`, `\EFI\systemd\systemd-bootx64.efi` and `\EFI\refind\refind_x64.efi` on the boot volume, when they exist. | `Windows`, `Linux` and `rEFInd` |
| 3 | For each folder of `\EFI\` other than `boot`, `mikros`, `microsoft`, `systemd` and `refind` (compared without case), in order of the lowercase folder name: `shimx64.efi`, or else `grubx64.efi`, in the folder, when it exists. | The name of the folder. |

On an aarch64 build the names of steps 2 and 3 are `systemd-bootaa64.efi`, `refind_aa64.efi`, `shimaa64.efi` and `grubaa64.efi`.

Detection does not look at the attributes of a firmware load option, so it offers every option of `BootOrder` that it can read.

Detection skips a file in these cases:

- It is below `\EFI\Mikros\`, or it is at the fallback path and its image has the PE section `.mikros`.
- An earlier entry or detected system starts the same file on the same volume. Names are compared without regard to ASCII case. Options whose volume is not present are the same when their device paths are.

A device path of a load option that starts with a hard drive node is expanded with the device path of the partition that has that node, when one has it.

### Power actions

| Action | What the boot manager does |
|---|---|
| Restart | Resets the system with a cold reset. |
| Shut down | Resets the system with a shutdown reset. |
| Firmware settings | Sets bit 0 of the variable `OsIndications`, keeping the other bits, and resets the system with a cold reset. A missing or malformed `OsIndications` counts as 0. |

The action Firmware settings exists only when bit 0 of the variable `OsIndicationsSupported` is set. `OsIndications` and `OsIndicationsSupported` are variables of the global variable vendor. The boot manager writes `OsIndications` with the attributes 7: non-volatile, boot service access and runtime access.

### Limits

| Name | Value | Meaning |
|---|---|---|
| Countdown step | 1 second | The countdown of `timeout` runs down by one each second. |
| Watchdog | Disabled | Before it shows the menu, the boot manager sets the firmware's watchdog timer to 0, which turns it off. It does not do so before it starts an image at once or without a menu. |
