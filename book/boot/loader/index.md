---
title: Bootloader
description: The bootloader is a UEFI application that loads the kernel and its boot modules from the system partition and enters the kernel. This page explains how it finds the system and checks the kernel.
---

## Overview

The bootloader is the UEFI application `mikrosboot`, in the package `mikrosboot`. The [boot manager](../manager/index.md) or the firmware starts it. It finds the system partition on its boot disk, reads the kernel and the boot modules of a system version, and checks the kernel image. It then builds the kernel's memory map and page tables, ends the firmware's boot services and jumps to the kernel, which it gives a `BootInfo` as described in [Boot handoff](../handoff/index.md).

The bootloader depends on the firmware's boot services: the file system of its own volume, block and disk I/O, the graphics output, the random number generator, the PCI I/O protocol and the device paths. It reads the system partition itself, with a read-only btrfs reader of its own. It starts no other processor, never enables interrupts and does not return to the firmware once boot services have ended. The [reference](reference.md) lists the files, formats and limits.

## Model

### Inputs

The bootloader reads:

- The firmware: the memory map, the ACPI 2.0 root table, the graphics output, a random number generator, the real-time clock, the Memory Attributes Table and the device paths of its own device and of the disks.
- The EFI system partition that it was loaded from: the file `\EFI\Mikros\boot.conf`, which is optional.
- The load options of its image, which the boot manager sets for the entry that it starts.
- The GUID partition table of its boot disk, and the system partition on that disk.
- The `MikrosBoot` firmware variable.

### The system partition and the system versions

The system partition is a btrfs file system on a partition of the boot disk. Its top-level subvolume holds `@system`, a directory with one subvolume for each installed system version and the symbolic links `current` and `previous`, which name two of the versions. The version to boot is one of them. The root directory of a version holds the kernel as `mikros` and its boot list as `boot/modules`.

Drivers that packages installed for boot are in the top-level subvolume `drivers`, with their own boot list `boot-modules`. They belong to no version.

### The command line

The command line is the text of `boot.conf` followed by the load options of the image. The bootloader adds words to it that name what it found: `root=PARTUUID=` for the system partition, `boot_disk=` for the location of the disk, `esp=PARTUUID=` for the partition it was loaded from, and `system=` for the version that it booted. The kernel receives the line in `BootInfo`. The [reference](reference.md#command-line) lists every word that the bootloader reads or adds.

### Boot attempts

The bootloader counts the boots of a new system version in the firmware variable `MikrosBoot`, so that a version that never starts successfully is replaced by the previous one. The variable names a version, says whether it is being tried or is good, and holds the boots that the version still gets. The first boot of a new version writes a record with `TRIES` boots left, and each later boot of it counts one down, so a version that is never marked good boots `TRIES` plus 1 times before the previous version boots. The user-space service `bootsvc` writes the state `good`, through its operation `MarkGood` of the protocol `mikros.boot.Attempts`.

This table says which version boots when the command line asks for the current version, which is the case when it has no `system=` option or `system=current`. A request for `previous` or for a named version never counts.

| The variable | The bootloader boots | And writes first |
|---|---|---|
| Does not exist, has other attributes or another size, has a version or state that is not 1 and 0 or 1, has a name length outside 1 to 64, or names another version than the current one | The current version | A new record: the current version, state trying, `TRIES` boots left |
| Names the current version, state good | The current version | Nothing |
| Names the current version, state trying, boots left | The current version | The record with one boot less |
| Names the current version, state trying, no boot left | The version that `previous` names, when it is a version of another name, otherwise the current version | Nothing |
| Cannot be read for another reason than that it does not exist | The current version | Nothing |
| The name of the current version is longer than 64 bytes | The current version | Nothing |

When the write fails, the version boots without being counted. When the previous version boots because the current one has no boot left, the bootloader leaves out the drivers of the subvolume `drivers`.

## Behavior

### The sequence

The bootloader works in two phases. In the first one, boot services run and a failure is reported. In the second one, boot services have ended and a failure stops the processor.

```mermaid
flowchart TD
    A["Start: open the boot volume"] --> B["Compose the command line"]
    B --> C["Find the boot disk and read its GUID partition table"]
    C --> D["Choose the system partition"]
    D --> E["Choose the system version"]
    E --> F["Read mikros, boot/modules and the drivers list"]
    F --> G["Check the kernel image"]
    G --> H["Choose the display mode"]
    H --> I["Collect random words, the RSDP, the seed and the time"]
    I --> J["Refuse 5-level paging"]
    J --> K["Load the modules, place the kernel, allocate the buffers"]
    K --> L["Exit boot services, up to 8 attempts"]
    L --> M["Build the memory map and move the runtime services"]
    M --> N["Build the page tables and BootInfo"]
    N --> O["Switch tables and jump to the kernel"]
    B -- "fails" --> X["Report the failure, wait, return LOAD_ERROR"]
    C -- "fails" --> X
    D -- "fails" --> X
    E -- "fails" --> X
    F -- "fails" --> X
    G -- "fails" --> X
    H -- "fails" --> X
    I -- "fails" --> X
    J -- "fails" --> X
    K -- "fails" --> X
    L -- "the first read of the map fails" --> X
    L -- "no attempt succeeds" --> Y["Stop the processor"]
    M -- "fails" --> Y
    N -- "fails" --> Y
```

The steps in the first phase are these.

1. The bootloader opens the file system of the volume that it was loaded from, reads `boot.conf` and builds the command line. When `boot.conf` asks for it, it renews the partition GUIDs first.
2. It finds its boot disk: the disk whose device path is that of the bootloader's device without its last node, which must be a hard drive node. It reads the GUID partition table, picks the system partition, and opens its btrfs file system.
3. It chooses the version, reads the kernel `mikros` and the file `boot/modules`, and follows the boot list. Unless the command line has `nodrivers`, or the previous version boots because the current one is exhausted, it adds the modules of the `drivers` boot list.
4. It checks the kernel image and computes the pages that the image occupies.
5. It chooses the display mode and describes the framebuffer.
6. It collects what is only available while boot services run: the random words for placement, the ACPI root table, 32 bytes of seed and the time. The bootloader refuses an ACPI root table that has no valid 2.0 form, and goes on without a seed or a time that the firmware does not give.
7. It reads the boot modules into memory and writes the module array. It then allocates the kernel image, the boot stack, the trampoline page, the pages for `BootInfo`, the page tables, the buffer for the firmware's memory map, the copy of the Memory Attributes Table, the buffer for the kernel's memory map and one page of its own for the page table that `SetVirtualAddressMap` runs on. A trampoline page that cannot be allocated below `0xA0000`, and a Memory Attributes Table that cannot be copied, are left out and the boot goes on. All of it is allocated from boot services as loader data and zeroed.

The second phase starts when the bootloader exits boot services. It reads the firmware's memory map and calls the exit with its key. When the key is stale, it reads the map again and retries, at most `EXIT_ATTEMPTS` times in all. Then it disables interrupts and takes these steps, in this order.

1. It builds the kernel's memory map from the firmware's final map, as [Boot handoff](../handoff/index.md#the-memory-map) describes.
2. It calls `SetVirtualAddressMap`, which moves the firmware's runtime services into the runtime window, and notes whether the call succeeded.
3. It places the direct map, builds the page tables, and writes `BootInfo` with the flag `RUNTIME_SERVICES_MAPPED` only when the call succeeded.
4. It sets `IA32_EFER.NXE` and `CR0.WP`, loads the new page tables, and jumps to the kernel entry point. [Boot handoff](../handoff/index.md#the-state-at-the-entry-point) lists the state of the processor.

### Choosing the system partition and the version

`root=PARTUUID=` and a valid GUID select the partition with that partition GUID. Without such a word, the bootloader takes the only partition that has the root partition type. When no partition matches, or more than one does, the boot stops, and the report lists the partition GUIDs of the root partitions. The version comes from `system=`: `current` and `previous` follow the symbolic link of that name in `@system`, and any other value names a subvolume of `@system`. A `current` link, or a `previous` link that the request names, that does not exist, is not a symbolic link, or leads to something that is not a version stops the boot. When the request is `current`, a `previous` link that is not valid is ignored, and the current version boots with the boots counted as the table above says, and it cannot fall back.

### The display mode

The bootloader looks for a graphics output on the handle of the console output, and otherwise on the first handle that has one. It takes the mode of the size that `video=` asks for when a usable mode of that size exists. Without one, it keeps the current mode when it is usable, and otherwise takes the usable mode with the most pixels, the first of equally large ones. A mode is usable when it has a linear framebuffer of 32-bit pixels, its width and height are not zero, its stride is at least its width, and its framebuffer holds all its lines. The firmware reports the size of a framebuffer only for the current mode, so the bootloader makes a mode current first, and a mode whose framebuffer turns out too small is left out and the choice is made again. A firmware without a graphics output, or without a usable mode, gives no framebuffer, and the boot goes on. Failing to switch the mode stops the boot.

### Placing the kernel and the direct map

The kernel image is placed in physical memory at an address aligned to `PHYS_ALIGN`. Its virtual address and the address of the direct map are random when the kernel image is of type `ET_DYN` and the command line has no `kaslr=off`. The bootloader takes `WORDS` random words, from the firmware's random number generator or else from the `RDRAND` instruction when the processor reports it, and keeps them until the boot ends, so that nothing allocates memory when the direct map is placed.

- The virtual base of the kernel is one of the `KERNEL_ALIGN`-aligned addresses at which the whole image lies between `KERNEL_RANGE_START` and the top of the address space. The bootloader applies the relocations of the image for it.
- The base of the direct map is one of the `DIRECT_MAP_ALIGN`-aligned addresses from `DIRECT_MAP_BASE` at which the direct map of the memory map, up to the end of its highest direct-mapped range, ends at or below `DIRECT_MAP_END`.
- The kernel's base takes its word first, and the direct map takes the words that are left. Each choice takes the first word that gives no index a higher probability, so that all choices are equally likely, and when no word qualifies the fixed base stays. Without random words, and for an image of type `ET_EXEC`, the kernel stays at its linked address and the direct map at `DIRECT_MAP_BASE`.

The boot stack is the 64 KiB below the image, so it moves with the image.

### The boot list

The bootloader reads `boot/modules` of the version, resolves each line to a file in the version, and loads every file as a boot module in the order of the lines. The format and its limits are in the [reference](reference.md#boot-list). The modules of the drivers follow. A boot module has its own pages, and an empty file is a module with no contents.

### Renewing the partition GUIDs

When a word of `boot.conf` is `renew_guids`, the bootloader gives the boot disk and every used partition new random GUIDs before it looks for the system partition. It needs the firmware's random number generator and two valid, matching partition tables. It writes the backup table's entries and header, then the primary table's, with new checksums. It then writes `boot.conf` again, without `renew_guids`, `root=PARTUUID=` and `esp=PARTUUID=`. The firmware's device path of the bootloader still holds the old GUID of its partition on that boot, so the bootloader appends `esp=PARTUUID=` with the new GUID that the old one maps to. When there is no random number generator, or the tables are not valid or do not match, it writes nothing. When a write fails, it writes the old tables back. In both cases it warns on the console and boots with the text of `boot.conf` without `renew_guids`.

## Implementation

The package has two layers. Its library has the modules that do not need UEFI, such as the btrfs reader, the GUID partition table reader, the ELF check, the memory map, the page tables and the command line, as plain code with host tests. The module `efi` of the program holds the UEFI calls, and nothing else uses them: `gather` takes what is collected before memory is allocated for the kernel, `partition` finds the system partition and the version, `enter` allocates the kernel's memory, exits boot services and enters the kernel, and `pci` finds the PCI function of the framebuffer and of the disk.

The page table builder takes frames from a pool that the bootloader sizes before it exits boot services, from an upper bound on the tables that it needs plus `TABLE_SLACK` pages. It maps each range with the largest page that fits. The code that switches tables, `mikros_enter`, is assembly, and the bootloader maps its pages at their physical address so that the switch continues to run. A test reads four of the UEFI source files, `main.rs`, `efi/mod.rs`, `efi/gather.rs` and `efi/enter.rs`, and asserts that they never use the firmware's multiprocessor services and never enable interrupts, and that `mikros_enter` starts with `cli` and `cld`.

## Invariants

- The bootloader never writes to the system partition. It writes to storage only for `renew_guids`, which writes the partition tables and `boot.conf`, and it writes only the variable `MikrosBoot` to the firmware's variable store.
- Interrupts are disabled once the exit of boot services has succeeded, and stay disabled until the kernel runs. The bootloader never enables them.
- The kernel image has no segment that is writable and executable, and no mapping that the bootloader builds is writable and executable.
- A write to the partition tables writes the backup table before the primary table, so that a valid table is left whenever a write fails.
- A failure while boot services run is reported and returns to the caller. A failure after they have ended stops the processor.
- Memory that the bootloader allocates is zeroed.

Deliberately absent: signature or hash verification of the kernel image and of the boot modules, a fallback for a kernel that fails the checks, writing to the system partition, and the start of any other processor.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A step fails while boot services run | Any step of the first phase, for example no boot disk, no system partition, a kernel image that fails its checks, an invalid ACPI root table, a boot list that cannot be followed, a display mode that cannot be set, 5-level paging, firmware memory ranges that overlap in the map read while memory is allocated, or a first read of the final memory map that fails | The bootloader prints `mikrosboot: ` and the step and the reason, then `Press a key to continue.`, waits for a key press or `FAILURE_WAIT`, and returns the status `LOAD_ERROR` to its caller. | Remove the cause that the report names. What follows the return is up to the caller. |
| No system partition | No partition, or more than one, matches `root=PARTUUID=` or the root partition type | The failure lists the partition GUIDs of the root partitions. | Name one of them with `root=PARTUUID=` in `boot.conf` or in the load options. |
| The command line is too long | It has more than `CMDLINE_MAX` bytes before or after the bootloader's words | The failure names the step `finding the command line`. | Shorten `boot.conf` or the load options. |
| The kernel image is refused | It fails a rule of the kernel image check | The failure names the rule. | Install a kernel image that meets the rules. |
| A boot list line fails | The file is missing, is no regular file, leads out of the version, through too many links, or the list names too many modules | The failure names the path, except for too many modules. | Correct the list or the files. |
| Current version without boot left | The version stayed in the state trying and its boots are counted down to none | The version that `previous` names boots without the drivers of `drivers`, when it has another name than the current one. Otherwise the current version boots again, with the drivers. | A version stops counting down when `bootsvc` marks it good. |
| `MikrosBoot` cannot be written | The firmware refuses the write | The version boots without being counted. | None is needed. |
| Partition GUIDs cannot be renewed | The firmware has no random number generator, a table is not valid, or a write fails | The disk is as it was, a warning shows on the console, and the boot goes on without `renew_guids`. | None is needed. |
| `SetVirtualAddressMap` cannot be called or fails | A firmware runtime range ends past the runtime window, or the call returns an error | The boot goes on, and `RUNTIME_SERVICES_MAPPED` is clear. | None is needed. |
| Exit of boot services fails | The firmware refuses every one of `EXIT_ATTEMPTS` map keys, or a read of the map fails after the first exit attempt | The processor stops with interrupts disabled. Nothing is shown. | Restart the machine. |
| The kernel's memory map or page tables cannot be built | A firmware range overlaps another in the final map, the map buffer is full, a direct-mapped range ends above `DIRECT_MAP_LIMIT` (defined in the [Boot handoff reference](../handoff/reference.md#addresses-on-x86_64)), or the pool has no frame left | The processor stops with interrupts disabled. Nothing is shown. | Restart the machine. |

## Security considerations

- The bootloader verifies no signature or hash of the kernel image or of the boot modules. It checks the structure of the kernel image and the checksums of the partition tables and of the file system, which detect damage and not tampering. The firmware's Secure Boot, when it is on, verifies the image of the bootloader only, as [Boot](../index.md#security-considerations) describes.
- Whoever can write `boot.conf` or set the load options of the image controls the command line, including `root=`, `system=`, `nodrivers` and `kaslr=off`.
- Only `renew_guids` in `boot.conf` makes the bootloader write to the disk, and it changes only the GUIDs and the checksums of the partition tables and then `boot.conf`.
- A relocation writes 8 bytes inside the image, because the bootloader refuses any other kind of relocation and any target outside a loaded segment.
- The kernel image's virtual base and the direct map's base are random when the image allows it, from the firmware's random number generator or from `RDRAND`. Without either source, they are fixed.

## Considerations

**`SetVirtualAddressMap` runs on a copy of the firmware's page tables that also maps the runtime window.** The bootloader first called it on the firmware's own tables, which map memory only at its physical addresses. Firmware that already uses the new window addresses during the call faulted with interrupts off and never returned: an MSI AM5 board with a Ryzen 9 7900X hung right after the exit of boot services. The bootloader now copies the firmware's top-level table into a page that it allocated before the exit, points the entry that covers the runtime window at the same lower table as entry 0, and loads the copy. The firmware's ranges below 512 GiB are then mapped at both addresses during the call, and the bootloader stays on the copy until it enters the kernel.
