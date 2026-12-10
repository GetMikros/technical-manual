---
title: Boot handoff reference
description: BootInfo is the structure that the bootloader passes to the kernel entry point. This page gives its layout, constants and limits, and those of the structures it points to.
---

## Overview

The layouts and constants of the boot handoff. The bootloader writes them and the kernel reads them. How the handoff works, and the state of the processor and of memory at the kernel entry point, is in [Boot handoff](index.md). The crate `boot_protocol` defines every structure on this page. Its tests check every field offset of `BootInfo` and some offsets of the other structures.

## Types

All structures are little-endian and laid out as `repr(C)`. Every address in a structure is physical unless its row says otherwise.

### Constants

| Name | Value | Meaning |
|---|---|---|
| `MAGIC` | the 8 bytes `MIKROSBI` | The value of `BootInfo.magic`. |
| `VERSION_MAJOR` | 1 | The major version of the protocol. The bootloader refuses a kernel built for another major version, and the kernel refuses a `BootInfo` of another major version. |
| `VERSION_MINOR` | 5 | The minor version of the protocol. The fields and values that each minor version adds are listed under Sizes by version and in the tables below. |
| `BOOT_INFO_SIZE` | `0x108` bytes | The value of `BootInfo.size` for version 1.5. |
| `CMDLINE_MAX` | 4096 bytes | The longest command line. |
| `PAGE_SIZE` | 4096 bytes | The size of a page, and the unit of `MemoryMapEntry.page_count`. |
| `NANOS_PER_SECOND` | 1,000,000,000 | The factor between `boot_time` and `boot_time_ns`. |
| `NOTE_NAME` | the bytes `Mikros` | The name of the ELF note that gives the protocol version a kernel is built for. |
| `NOTE_TYPE` | 1 | The type of that note. Its descriptor is the major version and the minor version, each a `u16`. |
| `arch::X86_64` | 1 | A value of `BootInfo.arch`. |
| `arch::AARCH64` | 2 | A value of `BootInfo.arch`. The bootloader never writes it. |

### Sizes by version

`BootInfo.size` says how many bytes the structure has. A version of the protocol appends fields, so each version has a size.

| Version | Size | What it adds |
|---|---|---|
| 1.0 | `0xE8` bytes (`BOOT_INFO_SIZE_1_0`) | The fields up to `arch_data1`. |
| 1.1 | `0xF0` bytes (`BOOT_INFO_SIZE_1_1`) | `boot_time_ns`. |
| 1.2 | `0xF0` bytes | The flag `RUNTIME_SERVICES_MAPPED` and the kinds `FirmwareRuntimeCode` and `FirmwareRuntimeMmio`. No field. |
| 1.3 | `0xF8` bytes (`BOOT_INFO_SIZE_1_3`) | The framebuffer's PCI function, in `framebuffer_pci_segment` to `reserved`. |
| 1.4 | `0x108` bytes (`BOOT_INFO_SIZE`) | `modules_phys` and `modules_count`. |
| 1.5 | `0x108` bytes | The kind `FirmwareRuntimeMixed`. No field. |

### `BootInfo`

| Offset | Size | Field | Meaning |
|---|---|---|---|
| `0x00` | 8 | `magic` | `MAGIC`. |
| `0x08` | 2 | `version_major` | The major version of the protocol. |
| `0x0A` | 2 | `version_minor` | The minor version of the protocol. |
| `0x0C` | 4 | `size` | The size of the structure in bytes. |
| `0x10` | 4 | `arch` | The architecture, an `arch` value. |
| `0x14` | 4 | `flags` | The `flags` bits that are set. |
| `0x18` | 8 | `memory_map_phys` | The address of the memory map, an array of `MemoryMapEntry`. |
| `0x20` | 8 | `memory_map_count` | The number of entries of the memory map. |
| `0x28` | 8 | `memory_map_entry_size` | The size of one entry in bytes. The bootloader writes 24. |
| `0x30` | 8 | `kernel_phys_base` | The physical address of the first page of the kernel image. |
| `0x38` | 8 | `kernel_virt_base` | The virtual address of the first page of the kernel image. |
| `0x40` | 8 | `kernel_size` | The size of the kernel image in bytes, a multiple of `PAGE_SIZE`. |
| `0x48` | 8 | `direct_map_base` | The virtual address at which the direct map of physical memory starts. |
| `0x50` | 8 | `boot_image_phys` | The bootloader writes 0. |
| `0x58` | 8 | `boot_image_size` | The bootloader writes 0. |
| `0x60` | 8 | `cmdline_phys` | The address of the command line, 0 when it is empty. |
| `0x68` | 8 | `cmdline_len` | The length of the command line in bytes. |
| `0x70` | 8 | `firmware_table_phys` | The address of the ACPI RSDP. |
| `0x78` | 8 | `uefi_system_table_phys` | The address of the UEFI system table, 0 when the bootloader has none. |
| `0x80` | 48 | `framebuffer` | A `Framebuffer`, all zero without the flag `FRAMEBUFFER_PRESENT`. |
| `0xB0` | 32 | `rng_seed` | The firmware's random bytes, all zero without the flag `RNG_SEED_VALID`. |
| `0xD0` | 8 | `boot_time` | The boot time in seconds since 1970-01-01T00:00:00 UTC, a signed integer, 0 without the flag `BOOT_TIME_VALID`. |
| `0xD8` | 8 | `arch_data0` | On x86_64, the address of the page for the application processor trampoline, 0 when the bootloader found none. |
| `0xE0` | 8 | `arch_data1` | On x86_64, 0. |
| `0xE8` | 8 | `boot_time_ns` | Version 1.1. `boot_time` in nanoseconds, a signed integer, 0 without the flag `BOOT_TIME_VALID`. |
| `0xF0` | 2 | `framebuffer_pci_segment` | Version 1.3. The PCI segment of the function that provides the framebuffer. |
| `0xF2` | 1 | `framebuffer_pci_bus` | Version 1.3. The PCI bus. |
| `0xF3` | 1 | `framebuffer_pci_devfn` | Version 1.3. The PCI device number times 8, plus the function number. |
| `0xF4` | 1 | `framebuffer_pci_valid` | Version 1.3. 1 when the three fields before it hold a function, otherwise 0. |
| `0xF5` | 3 | `reserved` | Zero. |
| `0xF8` | 8 | `modules_phys` | Version 1.4. The address of the boot module array. |
| `0x100` | 8 | `modules_count` | Version 1.4. The number of boot modules. |

### Flags

| Bit | Name | Set when |
|---|---|---|
| 0 | `FRAMEBUFFER_PRESENT` | The bootloader found a usable framebuffer, and `framebuffer` describes it. |
| 1 | `RNG_SEED_VALID` | `rng_seed` holds 32 bytes from the firmware's random number generator. |
| 2 | `BOOT_TIME_VALID` | `boot_time` and `boot_time_ns` hold the time, and its nanoseconds fit a signed 64-bit integer. |
| 3 | `RUNTIME_SERVICES_MAPPED` | Version 1.2. The firmware's runtime services were moved to the addresses of the runtime window. |

Bits 4 to 31 are zero.

### `Framebuffer`

| Offset | Size | Field | Meaning |
|---|---|---|---|
| `0x00` | 8 | `phys_base` | The address of the first pixel. |
| `0x08` | 8 | `size` | The size of the framebuffer in bytes. |
| `0x10` | 4 | `width` | The width in pixels. |
| `0x14` | 4 | `height` | The height in pixels. |
| `0x18` | 4 | `stride` | The pixels in one line in memory. |
| `0x1C` | 4 | `format` | A `format` value. |
| `0x20` | 4 | `red_mask` | The bits of a pixel that hold red. |
| `0x24` | 4 | `green_mask` | The bits of a pixel that hold green. |
| `0x28` | 4 | `blue_mask` | The bits of a pixel that hold blue. |
| `0x2C` | 4 | `reserved_mask` | The bits of a pixel that hold nothing. |

A pixel is 32 bits. The values of `format`:

| Value | Name | Pixel bytes, in memory order | Masks the bootloader writes |
|---|---|---|---|
| 1 | `RGB` | red, green, blue, reserved | red `0x000000FF`, green `0x0000FF00`, blue `0x00FF0000`, reserved `0xFF000000` |
| 2 | `BGR` | blue, green, red, reserved | red `0x00FF0000`, green `0x0000FF00`, blue `0x000000FF`, reserved `0xFF000000` |
| 3 | `BITMASK` | given by the masks | the masks of the firmware's mode |

### `BootModule`

| Offset | Size | Field | Meaning |
|---|---|---|---|
| `0x00` | 8 | `phys` | The page-aligned address of the contents, 0 when the module is empty. |
| `0x08` | 8 | `size` | The size of the contents in bytes. |
| `0x10` | 8 | `path_phys` | The address of the module's path, in UTF-8 and without a terminator. |
| `0x18` | 4 | `path_len` | The length of the path in bytes. |
| `0x1C` | 4 | `reserved` | Zero. |

The module array is `modules_count` entries of 32 bytes, directly followed by the paths. A path is relative to the root of the system version, or begins with `drivers/` for a driver module.

### `MemoryMapEntry`

| Offset | Size | Field | Meaning |
|---|---|---|---|
| `0x00` | 8 | `phys_start` | The address of the first page. |
| `0x08` | 8 | `page_count` | The number of pages of `PAGE_SIZE` bytes. |
| `0x10` | 4 | `kind` | A `Kind` value. |
| `0x14` | 4 | `reserved` | Zero. |

### Memory kinds

The direct map column says whether the page tables that the bootloader builds map ranges of the kind at `direct_map_base` plus the physical address.

| Value | Name | Holds | Direct map |
|---|---|---|---|
| 1 | `Usable` | Free memory, including the memory of firmware boot services. | Yes |
| 2 | `BootloaderReclaimable` | Memory of the bootloader's image and allocations, including `BootInfo`, the command line, the memory map, the boot module array and its paths. | Yes |
| 3 | `KernelImage` | The kernel image. | Yes |
| 4 | `KernelStack` | The boot stack. | Yes |
| 5 | `BootImage` | The contents of the boot modules. | Yes |
| 6 | `PageTables` | The page tables of the bootloader. | Yes |
| 7 | `AcpiReclaimable` | ACPI tables that the kernel can reclaim. | Yes |
| 8 | `AcpiNvs` | ACPI non-volatile storage. | Yes |
| 9 | `FirmwareRuntime` | Data of the firmware's runtime services, and any range with the attribute `EFI_MEMORY_RUNTIME` that no other firmware runtime kind covers. | Yes |
| 10 | `Mmio` | Memory-mapped I/O. | No |
| 11 | `Framebuffer` | The framebuffer. | No |
| 12 | `ApTrampoline` | The page for the application processor trampoline. | Yes |
| 13 | `Reserved` | Memory of any other UEFI type. | No |
| 14 | `Bad` | Memory that the firmware marks as unusable. | No |
| 15 | `FirmwareRuntimeCode` | Version 1.2, before which such code is kind 9. Code of the firmware's runtime services whose pages the Memory Attributes Table marks read only. | Yes |
| 16 | `FirmwareRuntimeMmio` | Version 1.2, before which such memory is kind 10. Memory-mapped I/O of the firmware's runtime services. | No |
| 17 | `FirmwareRuntimeMixed` | Version 1.5, which gives such code as kind 15 in version 1.4. Code of the firmware's runtime services whose pages may also hold data that the firmware writes. | Yes |

The kinds 9, 15, 16 and 17 are the firmware runtime kinds. The ranges that have the attribute `EFI_MEMORY_RUNTIME` are the ones that the bootloader moves into the runtime window, when it moves the runtime services.

The bootloader gives a range its kind from the UEFI memory type and attributes of the firmware's range:

| UEFI memory type | Kind |
|---|---|
| Conventional memory, boot services code, boot services data | `Usable` |
| Loader code, loader data | `BootloaderReclaimable` |
| Runtime services code | `FirmwareRuntimeMixed`, or the kind that the Memory Attributes Table gives to its pages |
| Runtime services data | `FirmwareRuntime` |
| ACPI reclaim memory | `AcpiReclaimable` |
| ACPI non-volatile storage | `AcpiNvs` |
| Memory-mapped I/O, memory-mapped I/O port space | `FirmwareRuntimeMmio` with the attribute `EFI_MEMORY_RUNTIME`, otherwise `Mmio` |
| Unusable memory | `Bad` |
| Any other type | `Reserved` |

A range with the attribute `EFI_MEMORY_RUNTIME` (bit 63) whose kind above is not a firmware runtime kind is `FirmwareRuntime`. The Memory Attributes Table gives the pages of runtime services code `FirmwareRuntime` when the entry has `EFI_MEMORY_XP` (`0x4000`), otherwise `FirmwareRuntimeCode` when it has `EFI_MEMORY_RO` (`0x20000`), otherwise `FirmwareRuntimeMixed`.

### Addresses on x86_64

| Name | Value | Meaning |
|---|---|---|
| `KERNEL_RANGE_START` | `0xFFFFFFFF80000000` | The lowest address of the kernel image range, which runs to the top of the address space (2 GiB). |
| `DIRECT_MAP_BASE` | `0xFFFF800000000000` | The lowest address at which the direct map starts. |
| `DIRECT_MAP_LIMIT` | `0x400000000000` (64 TiB) | A range of a kind that the direct map covers must end at or below this physical address. A range that ends above it stops the boot. |
| `RUNTIME_WINDOW_BASE` | `0xFFFFFE0000000000` | The firmware's runtime ranges are mapped at this address plus their physical address. |
| `RUNTIME_WINDOW_SIZE` | `0x8000000000` (512 GiB) | The runtime window covers physical addresses below this size. |
| `AP_TRAMPOLINE_MIN` | `0x1000` | The lowest address of the trampoline page. |
| `AP_TRAMPOLINE_END` | `0xA0000` | The trampoline page is page-aligned and ends at or below this address. |
