---
title: Running and debugging the system
description: How cargo xtask run boots an image in QEMU, how debug starts the kernel halted with GDB attached, how symbolize turns panic addresses into names, and the machine flags that the commands share.
---

## Overview

Three commands start or inspect a running system. `cargo xtask run` boots a disk image in QEMU, `cargo xtask debug` boots the kernel halted in QEMU and attaches GDB to it, and `cargo xtask symbolize` replaces the addresses in the panic reports of a serial log with function names and source lines. `run` builds nothing: the image has to exist, made by [`cargo xtask image`](building.md#images), and the firmware has to have been fetched by [`cargo xtask setup`](setup.md). The page depends on [the build tool](index.md), which says what the commands share, and on [the diagnostics of the kernel](../../kernel/diagnostics/index.md), whose panic report `symbolize` reads.

## Model

### The machine

`run` and `debug` start the same virtual machine, and so do [`test`](testing.md) and `dawn` for their passes. The machine flags are the same for all of them:

| Flag | Values | Default | Meaning |
|---|---|---|---|
| `--memory SIZE` | QEMU's notation, such as `2G` | 2G; 3G for `test`, `debug`, `dawn` and the desktop edition of `run` | The guest's memory |
| `--cpus N` | A number | 2 | The number of processors |
| `--gpu G` | `basic`, `virtio`, `venus` | `virtio` | The graphics device: `basic` is a plain VGA device, `virtio` is `virtio-gpu-pci`, and `venus` is `virtio-gpu-gl-pci` with Venus and blob resources, host memory as large as the guest's, and a GL display |
| `--disk D` | `virtio`, `nvme`, `ahci` | `virtio` | The disk controller: a `virtio-blk-pci` device, an NVMe device, or an `ide-hd` disk on the AHCI controller of the q35 machine |
| `--no-iommu` | none | off | Leaves out the IOMMU |

The machine is a `q35` machine. With KVM, which xtask uses when `/dev/kvm` can be opened for reading and writing, it uses the host's processor (`-cpu host,migratable=no,+invtsc`); without it, xtask prints `KVM is not available; using QEMU's emulation` and uses QEMU's emulation with `-cpu max`. Unless `--no-iommu` is given, the machine has an Intel IOMMU with interrupt remapping and the interrupt controller `kernel-irqchip=split`; the AMD IOMMU is used only by passes of `test` that ask for it, and no flag selects it. The firmware is the pinned OVMF: its code file is read-only, and a copy of its variables file is next to the image. The virtio and NVMe disks have the serial `mikros` (the `ide-hd` disk of `--disk ahci`, on the AHCI controller of the q35 machine, has none), the graphics adapter is the only display device (`-vga none`), the serial port is on the terminal, and xtask passes no network device.

## Behavior

### run

`cargo xtask run [FLAGS]` boots the image that matches its flags:

| Flag | Values | Default | Meaning |
|---|---|---|---|
| `--kind K` | `production`, `debug`, `fuzz`, `diag`, `staging` | `debug` | The build kind whose image to boot |
| `--edition E` | `server`, `desktop` | `desktop` | The edition whose image to boot; the desktop gets 3G of memory unless `--memory` says otherwise |
| `--live` | none | off | Boots the live image instead |
| `--vnc ADDRESS:DISPLAY` | For example `0.0.0.0:0` (port 5900) | none | Exposes the display over VNC and opens no window; the value is given to QEMU as it is, and it is refused with `--gpu venus` |
| `--ps2` | none | off | Leaves out the USB tablet, so that the guest has only QEMU's PS/2 mouse, whose positions follow where the host's pointer entered the window |
| `-n`, `--dry-run` | none | off | Prints the QEMU command line and exits |
| The machine flags | | | As above |

The image is `target/image/mikros-KIND.img` for the server edition, `mikros-KIND-desktop.img` for the desktop edition, with `-live` before `.img` for a live image. A first run copies the firmware variables to `IMAGE.vars.fd`, where the guest's firmware settings are kept between runs. Without `--vnc`, and when the installed QEMU offers the GTK display, the guest is shown in a GTK window with the host's cursor, and the guest has a USB tablet (an xHCI controller with a `usb-tablet`) as its pointer. The guest's serial port is the terminal that `run` was started in. `run` waits for QEMU; the run ends when QEMU does, as when the guest powers off, and Ctrl-C goes to QEMU.

With `-n` the command prints a line that begins with `qemu-system-x86_64` and the quoted arguments, and does not check the image, the firmware or QEMU. The message about KVM is printed first when KVM is missing.

### debug

`cargo xtask debug [--kind K] [--ps2] [MACHINE FLAGS]` builds the system of the kind (all of it, the kernel included, in the desktop edition), writes the image `target/image/mikros-KIND-desktop.img` anew with kernel address randomization off, and starts QEMU halted with a GDB stub on a free port of `127.0.0.1`. The kind `staging` is refused. The guest's serial output goes to the file `IMAGE.serial.log` next to the image, and `debug` prints its name. The memory is 3G unless `--memory` says otherwise. The firmware variables of the image are copied afresh at every start.

xtask then starts GDB (`gdb-multiarch` when it is installed, and `gdb` otherwise) with the kernel's file of the build, the folder of its debug information, the script `kernel/gdb/mikros.py` and a `target remote` to the stub, and gives it the terminal. GDB starts halted: it has to continue the guest. Only the kernel's symbols are loaded. Ctrl-C goes to GDB. When GDB ends, xtask stops QEMU; QEMU is also stopped if xtask itself dies. xtask waits up to 10 seconds for the stub to answer.

### symbolize

`cargo xtask symbolize LOG` reads the serial log `LOG` and writes it to standard output with the frames of each kernel panic report translated. A report starts at a line that holds `KERNEL PANIC: ` and ends at `END KERNEL PANIC`; its `build` line names the build ID of the kernel. In a frame line `#N 0xADDRESS` the address is looked up one byte before the return address, and the line becomes `#N FUNCTION at FILE:LINE`, with one more line `    inlined into FUNCTION at FILE:LINE` for each outer function in which the code was inlined. A frame with no place stays as it was. Files inside the repository are shown relative to it. The debug information is the file `.build-id/XX/REST.debug` of any build under `target/x86_64-unknown-none`, which `cargo xtask build` writes. A report whose build ID has no file is left as it is, and the command writes `no debug information for build ID` once and still ends with status 0. The input file is not changed.

## Invariants

- `run` never builds or changes an image; it changes only the copy of the firmware variables, and only once.
- `debug` always boots an image that it has just written, with address randomization off.
- A GDB that `debug` started has its QEMU stopped when it ends.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| `IMAGE does not exist; create it with cargo xtask image...` | `run` finds no image | Exit status 1 | Run `cargo xtask image` with the same kind and edition |
| `the firmware is missing; fetch it with cargo xtask setup` | `setup` did not fetch the firmware | Exit status 1 | Run `cargo xtask setup` |
| `failed to start qemu-system-x86_64` | QEMU is not installed | Exit status 1 | Install QEMU |
| `QEMU exited with STATUS` | QEMU ended with an error | Exit status 1 | Read QEMU's message |
| `VNC is not supported with --gpu venus; use --gpu virtio or --gpu basic` | `--vnc` with `--gpu venus` | Exit status 1 | Choose another GPU |
| `QEMU's GDB stub did not start`, or `QEMU exited with STATUS before its GDB stub started` | `debug` waited 10 seconds, or QEMU ended | QEMU is stopped; exit status 1 | Read the serial log |
| `GDB exited with STATUS` | GDB ended with an error | Exit status 1 | None |
| `reading LOG` | `symbolize` cannot read its file | Exit status 1 | Name a file that exists |
| `no debug information for build ID` | No build under `target` has that build ID | A warning, and the report stays unsymbolized; exit status 0 | Build the same commit with `cargo xtask build` |

## Security considerations

`run` and `debug` start QEMU with the user's own rights and give the guest the terminal as its serial port. The GDB stub listens on the loopback address only, on a port that is chosen when `debug` starts. A VNC display listens on the address that `--vnc` gives, with no password, so an address other than `127.0.0.1` shows the guest's screen to the network.
