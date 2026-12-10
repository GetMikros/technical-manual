---
title: Bootloader reference
description: The bootloader reads files from two partitions and passes a command line to the kernel. This page lists its files, formats, command-line words, kernel image checks, variable layout and limits.
---

## Overview

The formats and limits of the bootloader. It reads `boot.conf` and the load options of its image, the GUID partition table of its boot disk, the btrfs file system of the system partition, the kernel image and the boot lists. It writes the `MikrosBoot` firmware variable and, when `boot.conf` asks, the partition tables. How these steps fit together is in [Bootloader](index.md), and what the bootloader gives the kernel is in the [Boot handoff reference](../handoff/reference.md).

## Types

### Files

| Path | Where | Holds |
|---|---|---|
| `\EFI\Mikros\boot.conf` | The volume that the bootloader was loaded from, the EFI system partition | A command line. The file is optional. |
| `mikros` | The root directory of the system version | The kernel image, an ELF file. |
| `boot/modules` | The root directory of the system version | The boot list of the version. |
| `drivers/boot-modules` | The subvolume `drivers` at the top level of the system partition | The boot list of the drivers that packages installed for boot. The file and the subvolume are optional. |

### Command line

The bootloader builds one command line, a string of words separated by ASCII white space, and gives it to the kernel. It takes the text of `boot.conf` first, without its trailing carriage returns and line feeds, and then the load options of its image. The load options count only when they hold a non-empty UCS-2 string that ends in a null character, and the bytes after that character are ignored. When both exist, the line is the text of `boot.conf`, a space and the load options, and an empty `boot.conf` leaves the load options alone. `boot.conf` must be valid UTF-8.

The line is at most `CMDLINE_MAX` (4096) bytes, checked once after `boot.conf` and the load options are joined and once more when the bootloader has added its words. A longer line stops the boot at the step `finding the command line`.

| Word | Meaning |
|---|---|
| `root=PARTUUID=` and a GUID | The partition GUID of the system partition. The last `root=` option counts. When no word starts with `root=`, the bootloader appends `root=PARTUUID=` and the GUID of the partition that it found. |
| `system=` and a name | The system version to boot: `current` or no option for the current version, `previous` for the previous one, and any other value for the version of that name. The last `system=` option counts. The bootloader removes every `system=` option and appends `system=` and the name of the version that it booted. |
| `esp=PARTUUID=` and a GUID | The bootloader appends it with the partition GUID of the partition that it was loaded from, unless a word starts with `esp=` or the device path of its device does not end in a GPT partition. |
| `boot_disk=` and a location | The bootloader appends the location of the boot disk, unless a word starts with `boot_disk=` or the disk has no location. |
| `video=` and the size `WIDTHxHEIGHT` in decimal digits | The display mode to choose. The last `video=` option counts, and a value that is not two non-empty digit strings joined by `x` is ignored. |
| `kaslr=off` | Places the kernel and the direct map where the image is linked, without random addresses. Only the whole word counts, and the bootloader separates the words of this one check at spaces only, so the word does not count next to a tab or a line feed. |
| `nodrivers` | Leaves out the drivers that packages installed for boot. |
| `renew_guids` | Asks for new partition GUIDs. It counts in `boot.conf` only, as described in [Renewing the partition GUIDs](index.md#renewing-the-partition-guids). |

A GUID is written as 36 characters in the form `8-4-4-4-12` hexadecimal digits. The bootloader writes digits in lower case and reads them in either case.

### Boot disk location

`boot_disk=` names the disk by its PCI function and the nodes of its device path after the last PCI node.

```text
pci-SSSS:BB:DD.F[/nvme-N | /sata-N | /usb-N]...
```

`SSSS` is the PCI segment in four hexadecimal digits, `BB` the bus and `DD` the device in two, and `F` the function in one. Each node after the last PCI node adds one part: `nvme-` and the namespace for an NVMe namespace node, `sata-` and the port for a SATA node, and `usb-` and the port plus one for a USB node, all in decimal. A node of any other kind, or a node with too little data, leaves the location out, and the bootloader warns on the console. A disk whose device path leads to no PCI function has no location either.

### GUID partition table

| Name | Value | Meaning |
|---|---|---|
| Root partition type | `fa730af6-8ba3-42d9-b155-466909d08135` | The type GUID of a partition that can be the system partition. |
| Table location | LBA 1, and the last LBA of the disk | The primary table, which counts first, and the backup table, which counts when the primary table is not valid. |
| Smallest block size | 512 bytes | A disk with smaller blocks, or with fewer than 3 blocks, has no table. |
| Smallest header | 92 bytes | The header size field must be at least this and at most the block size. |
| Smallest entry | 128 bytes | The entry size must be at least this and a multiple of 8. |
| Largest entry array | 1 MiB (1,048,576 bytes) | A table with a larger array is not valid. |

A table is valid when its signature is `EFI PART`, its header checksum and its entry array checksum (CRC-32) are right, its own LBA field names the block it was read from, its entry array does not start at that block and lies within the disk, and its sizes are within the limits above. A partition entry is used when its type GUID is not zero.

The system partition is the partition whose partition GUID is the one that `root=PARTUUID=` names, or, without that word, the only partition with the root partition type. No partition, or more than one, stops the boot, and the failure lists the partition GUIDs of the partitions that have the root partition type.

### System partition

The system partition is a btrfs file system on one device. The bootloader reads it and never writes it.

| Item | Rule |
|---|---|
| Superblock | At byte offset `0x10000`, 4096 bytes, with the magic `_BHRfS_M` and a CRC-32C checksum. |
| Devices | One. |
| Checksum type | CRC-32C only. |
| Checksums | The superblock and every tree block that the bootloader reads are checked. A data sector is checked when the checksum tree holds a checksum for it, and the data of a file with the no-checksum flag is not checked. |
| Incompatible features | Only mixed backrefs, default subvolume, zstd compression, big metadata, extended inode refs, skinny metadata and no holes. Another feature stops the boot. |
| Block group profiles | Single and DUP. Another profile stops the boot. |
| Compression | None and zstd. Another algorithm stops the boot. A compressed extent is at most 128 KiB on disk and when decompressed. |
| Block sizes | The sector size and the node size are each a power of two from 4096 to 65536 bytes, and the node size is at least the sector size. |
| Tree depth | At most 8 levels, with the leaves as level 0. A tree whose root is at level 8 or above is refused. |
| Tree block cache | 64 tree blocks, which is a cache and not a limit. |

The top-level subvolume holds the directory `@system`, which holds a subvolume for each system version, and two symbolic links, `current` and `previous`, whose targets name versions. A version name is not empty, is neither `current` nor `previous`, and has only ASCII letters, digits, `.`, `-` and `_`. The top-level subvolume also holds the subvolume `drivers`.

### Boot list

A boot list is UTF-8 text with one path on each line.

- A line is trimmed of spaces and tabs. A carriage return is not trimmed. An empty line, and a line that starts with `#`, are skipped.
- A path is relative to the root of the system version, or, in `drivers/boot-modules`, to the subvolume `drivers`. Its components are not empty and are neither `.` nor `..`.
- A path that ends in `/` names a directory, and the bootloader loads every file below it, with the files that links below it lead to, sorted by path as bytes. Any other path names a file.
- A symbolic link on the way is followed, relative to its directory. A link with an absolute target, or a path that leads out of the system version, stops the boot.
- A path that two lines give is loaded once, at the first place. The same file under two different paths is loaded twice.

| Name | Value | Meaning |
|---|---|---|
| `MODULES_MAX` | 4096 modules | The most modules of one boot list. More stop the boot. The limit applies to each boot list on its own, so the system version and `drivers` can give 8192 modules together. |
| `PATH_MAX` | 1024 bytes | The longest path of a line or of a module. A longer path stops the boot. |
| `LINKS_MAX` | 40 | The most symbolic links through which one path may lead. More stop the boot. |

The paths of the modules from `drivers/boot-modules` start with `drivers/`. The boot modules from `drivers` follow those of the system version in the order of the module array.

### `MikrosBoot` variable

The bootloader counts the boots of a new system version in the firmware variable `MikrosBoot`.

| Item | Value |
|---|---|
| Vendor GUID | `0663e1bd-86ce-4e8b-a025-500d76c60a1a` |
| Attributes | 7: non-volatile, boot service access and runtime access. A variable with other attributes counts as missing. |
| Size | 80 bytes. A variable of another size counts as missing. |
| Boots left in a new record | `TRIES`, 2. A version that is never marked good boots `TRIES` plus 1 times, because the first boot writes the record and does not count down. |
| Longest version name | 64 bytes. |

The contents are little-endian.

| Offset | Size | Field | Meaning |
|---|---|---|---|
| 0 | 4 | version | 1. Another value makes the variable count as missing. |
| 4 | 4 | state | 0 while the version is being tried, 1 when it is good. Another value makes the variable count as missing. |
| 8 | 4 | tries left | The boots that the version still gets. |
| 12 | 4 | name length | The length of the version name, 1 to 64. Another value makes the variable count as missing. |
| 16 | 64 | name | The version name, followed by zero bytes. |

### Kernel image

The bootloader accepts an ELF file that meets all of these rules.

| Rule | Value |
|---|---|
| Format | ELF64, little-endian, version 1, machine x86_64, type `ET_EXEC` or `ET_DYN`. The program header entries are at least 56 bytes. |
| Program headers | Types `PT_INTERP` and `PT_TLS` are refused. A `PT_DYNAMIC` is refused in an `ET_EXEC` image. An `ET_DYN` image has exactly one. |
| Loadable segments | At least one. The file size is at most the memory size and lies within the file. The virtual address and the file offset have the same offset in a page. The segment lies at or above `KERNEL_RANGE_START` and ends at or below the top of the address space. |
| Permissions | No segment is writable and executable. |
| Overlap | The page ranges of two segments do not overlap. |
| Entry point | Lies in an executable segment. |
| Version note | Exactly one note named `Mikros` of type 1 in the note segments, with a descriptor of at least 4 bytes whose first `u16` is the major version of the protocol. The major version equals `VERSION_MAJOR`. The minor version is not compared. |
| Relocations of an `ET_DYN` image | One table of 24-byte `Elf64_Rela` entries in a loaded segment, each `R_X86_64_RELATIVE` and each inside a loaded segment. `DT_REL`, `DT_JMPREL`, `DT_RELR` and non-zero `DT_RELSZ`, `DT_PLTRELSZ` and `DT_RELRSZ` are refused. |

The image range is the pages from the lowest segment address, rounded down, to the end of the highest segment, rounded up. The bootloader copies the file contents of each segment there and fills the rest with zeros.

### Placement

| Name | Value | Meaning |
|---|---|---|
| `PHYS_ALIGN` | 2 MiB | The kernel image is placed at a physical address aligned to this. |
| `KERNEL_ALIGN` | 2 MiB | The alignment of a randomized `kernel_virt_base`. |
| `DIRECT_MAP_ALIGN` | 1 GiB | The alignment of a randomized `direct_map_base`. |
| `DIRECT_MAP_END` | `0xFFFFC00000000000` | A randomized direct map ends at or below this address. |
| `WORDS` | 8 | The random words that placement takes at most. |
| `BOOT_STACK_SIZE` | 64 KiB | The size of the boot stack. |
| `INFO_PAGES` | 2 pages | The pages for `BootInfo` and the command line. |
| `CMDLINE_OFFSET` | `0x200` | Where the command line starts in those pages. |

### Limits

| Name | Value | Meaning |
|---|---|---|
| `EXIT_ATTEMPTS` | 8 | The most times that the bootloader reads the memory map and tries to exit boot services. Without a success, it stops the processor. |
| `FAILURE_WAIT` | 30 seconds | How long a reported failure stays on the console without a key press. |
| `POLL` | 100 milliseconds | How often the console is checked for a key press meanwhile. |
| `RSDP_MAX` | 4096 bytes | The most bytes of the ACPI root table that the bootloader reads. A table whose length field is above it, or below 36, fails the check and stops the boot. |
| `RDRAND` attempts | 10 | The attempts for one word from `RDRAND`. |
| `DESCRIPTOR_SLACK` | 64 descriptors | Room for firmware descriptors beyond those of the map when the buffers are allocated. |
| `ENTRY_SLACK` | 32 entries | Room for kernel map entries beyond the firmware's, and two more for each entry of the Memory Attributes Table. |
| `TABLE_SLACK` | 16 pages | Room for page tables beyond the bound that the bootloader computes. |

### Memory Attributes Table

The table is in the configuration table under the GUID `dcfa911d-26eb-469f-a220-38b7dc461220`. The bootloader copies it when its header has version 1 or 2 and a descriptor size of at least 40 bytes, and uses it only when every entry is page-aligned and lies within one range of runtime services code or data of the final firmware map. The header is 16 bytes. The mapping from its entries to memory kinds is in the [Boot handoff reference](../handoff/reference.md#memory-kinds).
