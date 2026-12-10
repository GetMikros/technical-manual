---
title: The root partition and storage profiles
description: The device manager finds the boot disk, the root partition and the EFI system partition from the command line, holds their drivers until it decides, and gives disks and partitions a cache property.
---

## Overview

The kernel command line names the root partition, the boot disk and the EFI system partition. The device manager is the one that matches those words to devices. It holds the drivers of the root partition's candidates until the boot disk's partition driver has added every partition, picks the root partition, and gives it the properties `system` and `live`. Its file system driver then publishes the instance `root`, and the device manager reads the storage profiles from that file system to choose the `cache` property of disks and partitions added later.

This page describes the words it reads, the rules for the boot disk and the partitions, the decision, and the profiles. [Published services and device names](publishing.md#aliases-of-a-file-system) says which instance names the choice gives, and [Volumes and removable disks](volumes.md) how the other partitions are mounted. The profiles file is described in the [manifests reference](../../manifests/reference.md#the-grant-list-and-the-storage-profiles).

## Model

### The command line words

The device manager reads the command line of the platform information, up to 4096 bytes, once at start. A command line that cannot be read or is not valid UTF-8 counts as empty. The last occurrence of a valued word counts.

| Word | Meaning |
|---|---|
| `root=PARTUUID=<guid>` | The root partition is the one whose property `partition_guid` equals the GUID, in either case. Without it, the root partition is the one with the hardware ID `gpt:fa730af6-8ba3-42d9-b155-466909d08135`, the Mikros root type. |
| `esp=PARTUUID=<guid>` | The boot's EFI system partition has that GUID. |
| `boot_disk=<location>` | The boot disk is the disk with that location. |
| `system=<version>` | The version that the root partition gets as its property `system`. |
| `live` | The root partition gets `live` set to `true`, and `false` without the word. |

### The boot disk and the partitions it has

A location is the name of the PCI function that a device is or is below, then the property `location` of each device on the way down to it, each after a `/`. A PCI function is a child of a host bridge's root device. A device that is below no PCI function has no location.

Which device is the boot disk depends on the words of the command line. A disk counts as removable unless its property `removable` is `false`.

| Command line has | The boot disk |
|---|---|
| `boot_disk=` | The disk whose location equals it. |
| `esp=` | The disk that has a child with that GUID, but not a removable disk while a fixed disk has one. |
| Neither | Any fixed disk. |

A root candidate is a device that matches the root words above, whatever its parent. The root partition is a candidate whose parent is the boot disk. With `esp=`, the boot's EFI system partition is the device with that GUID, and when `boot_disk=` is given it must be on the boot disk. Without `esp=`, it is the first child with the hardware ID `gpt:c12a7328-f81f-11d2-ba4b-00a0c93ec93b` of the disk that holds the root partition: the disk of the chosen partition once it is chosen, a disk that has a candidate on the boot disk while the decision is pending, and none when the decision stopped.

When `boot_disk=` is given, a root candidate or a partition with the `esp=` GUID that is not on the boot disk is ignored, and logged when it is added: "ignoring device {id}, {name}, which matches the root partition but is not on the boot disk", with "EFI system partition" for the other.

A partition that its disk's driver adds gets the property `boot_esp` with the value `true` when its GUID is the `esp=` one, on the boot disk when `boot_disk=` is given. No driver can give that property.

### The cache property

A disk or a partition, a device with the hardware ID `storage:disk` or `storage:partition`, gets the property `cache` when it is added, in place of one that its driver gave. The value is one of the two policies that the file systems follow.

| Order | Rule | Value |
|---|---|---|
| 1 | The first profile whose `serial` equals the device's property `serial`, or whose `partition_guid` equals its `partition_guid` in either case | The profile's `cache`. |
| 2 | The device has `boot_esp` | `quick-disconnect`. |
| 3 | A disk | `quick-disconnect` when its `removable` is `true`, otherwise `write-back`. |
| 4 | A partition | The `cache` of its parent, or `write-back` when the parent has none. |

The profiles are read from `config/storage/profiles.yaml` of the root file system, at most 64 KiB, each time a disk or a partition is added, once the root file system is connected. The device manager connects when the file system driver of the root partition publishes its `filesystem` service: it connects to that service's instance by its ID through its own directory, calls `GetRoot` with `READ`, and logs "reading storage profiles from the root file system {instance}". A failure is logged, and an earlier connection stays. Before the connection, and for a file that is missing, too large or unreadable, no profile applies. A file that does not parse logs "config/storage/profiles.yaml is invalid, so the defaults apply", and a key that profiles do not use is logged as a warning. The profiles therefore apply to the devices added after the root file system is connected, and never to the devices that the root file system itself needed.

## Behavior

### When the root partition is chosen

The decision has three states: pending, a root partition, and stopped. Drivers of root candidates wait while it is pending, so that no file system driver starts on a partition before the device manager knows which one is the root.

```mermaid
stateDiagram-v2
    [*] --> Pending
    Pending --> Root: one candidate on the boot disk when the decision runs
    Pending --> Stopped: none, more than one, or the boot disk did not appear in 30 s
    Root --> [*]
    Stopped --> [*]
```

A driver is held when it is bound to a device that is a root candidate, while the decision is pending, and, when `boot_disk=` is given, the device is on the boot disk. A candidate that is added after the decision starts at once.

The decision runs at one of these moments, while it is pending.

- A disk's driver replied to `Start`, with success, with an error, or by closing its channel. Only the devices with the hardware ID `storage:disk` count. When the command line has `boot_disk=` or `esp=`, the decision runs if that disk is the boot disk. Without both words, the reply counts toward the list that the deadline made, which does not exist before it.
- `BOOT_DISK_WAIT`, 30 s after the device manager started, has passed. With `boot_disk=` or `esp=`, the decision is stopped with the reason "the boot disk did not appear within 30 seconds" when no disk is the boot disk, and nothing happens when one is, because its driver's reply will decide. Without both words, the deadline lists the fixed disks, the disks whose property `removable` is `false`, whose driver has not replied, and the decision runs at once when the list is empty, or when the last disk of it replies.

Without `boot_disk=` and `esp=` the decision is therefore never made before the deadline.

The decision itself looks at the root candidates on the boot disk.

| Candidates on the boot disk | Result |
|---|---|
| One | It is the root partition. The line is "the root partition is {name} at {location}, {guid}, on {the disk rule}". It gets the properties `system`, when `system=` is given, and `live`. The held drivers start. |
| None | Stopped, "the boot disk has no root partition". |
| More than one | Stopped, "the boot disk has more than one root partition". |

A stopped decision logs one error, "stopping the boot without a root partition: {reason}; candidates: {list}", with the name, location and GUID of every candidate on any disk, or `none`, and starts the held drivers. No partition is the root partition after it, and the device manager does nothing else: no instance `root` is registered, which is what the rest of the system then waits for.

### Properties of the root partition

At the decision the root partition loses its properties `system` and `live`, if the driver of its disk gave them, and gets `system` with the version of `system=` when the word was given, and `live` with `true` or `false`. This is before its driver starts, because the driver waited, so its `Start` carries them.

## Implementation

`Profiles` holds the command line's words, the decision, the held and replied lists, the list of disks the decision waits for, and the root file system's root directory. The decision runs with the list of devices borrowed, and returns the held devices, whose supervisors the caller starts. `boot_disk_deadline` is a task that sleeps until the deadline.

## Invariants

- The decision is made once, and it never changes.
- A held driver starts exactly once, when the decision is made.
- At most one device is the root partition, and a device that is not on the boot disk never is.
- The profiles are read with the right `READ` only.

Deliberately absent: a second try of the decision, a choice among several root candidates, and a repeated search for the boot disk after the deadline.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| No root partition | No candidate, or two or more, on the boot disk | One error line with the candidates. The held drivers start, and no instance `root` appears. | Correct the command line or the disk, and boot again. |
| The boot disk does not appear | No disk is the boot disk at the deadline of 30 s | The same, with the reason "the boot disk did not appear within 30 seconds". | As above. |
| The decision stays pending | The partition driver of the boot disk, or of a fixed disk when no word names it, never replies to `Start`, or its driver does not start | The drivers of the candidates wait for ever. A disk whose driver fails before `Start`, at its preparation or its spawn, is not counted as having replied. | None until the next boot. |
| The profiles are not read | The root file system cannot be connected, or the file is missing, too large or invalid | The defaults apply to every device added. A line for a failed connection or an invalid file. | Correct the file, which is read at the next addition. |

## Security considerations

- Whoever sets the kernel command line chooses the root partition, the boot disk and the EFI system partition, and the property `live`. The device manager takes them as given.
- The partition that gets the name `root` is one that the boot disk holds. A partition of another disk with the same GUID or type is ignored and logged when `boot_disk=` is given. Without it, each fixed disk is a boot disk, and two candidates on two fixed disks stop the decision.
- A driver cannot give a device the property `boot_esp`, so the choice of the EFI system partition does not come from a driver. It can give `partition_guid` and the hardware IDs that the rules match, as any driver can give any property.
