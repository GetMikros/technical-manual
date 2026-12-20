---
title: Running the tests
description: What cargo xtask test runs and in what order, its flags and defaults, the four lanes of QEMU passes with the test image each boots, how a pass is judged, the timeouts, and the files it writes.
---

## Overview

`cargo xtask test` runs every test of the repository. It first runs the unit tests on the build host and replays the stored corpora of the fuzz targets, then builds the test images and runs the passes of the table below in QEMU, each of which boots a test image and watches the guest. The passes are grouped into four lanes that run side by side. The command has no summary line: it exits with status 0 when every pass passed, and otherwise lists the lanes that failed. This page describes the command; [the chapter on testing](../testing/index.md) describes the tests and [their list](../testing/packages.md) says which pass runs which. The page depends on [running the system](running.md), whose machine flags it takes, on [the ports](../../user/ports/input.md#the-tests), whose `xkbcommon` tests it runs on the host, and on [`selftest`](../../user/programs/system/session.md#selftest), which runs the system tests inside the guest.

## Model

### The flags

| Flag | Values | Default | Meaning |
|---|---|---|---|
| `--kind K` | `production`, `debug`, `fuzz`, `diag` | `debug` | The build kind to test; `staging` is refused with `cargo xtask test does not take --kind staging` |
| `--timeout SECONDS` | A number | 240 | The base for every QEMU deadline, scaled for each pass as under [the timeouts](#the-timeouts) |
| `--no-host` | none | off | Skips the host unit tests and the replay of the fuzz corpora; conflicts with `--host` |
| `--host` | none | off | Runs only the host unit tests and the replay, without building the test images or starting QEMU; conflicts with `--no-host` and `--emulated-isolation` |
| `--emulated-isolation` | none | off | Runs the pass with kernel page-table isolation on QEMU's emulated Intel processor even when the host's could be used under KVM; the emulated processor is much slower, which shows races that KVM hides |
| `--jobs N` | A number | 4 | How many lanes run at once; 1 runs the lanes one after another, in order, and values above 4 have no effect |
| The machine flags | | | `--memory` (3G by default for `test`), `--cpus`, `--gpu`, `--disk` and `--no-iommu`, as on [the page on running](running.md#the-machine) |

### The lanes

The passes are in four lanes. A lane runs its passes one after another and stops at its first failure, and prints `the LANE lane failed: REASON` as it does. The lanes are independent. Most passes have a folder of their own under `target/test/KIND`; the boots of the kernel lane write their disks and logs directly in `target/test/KIND`, and no other lane uses those files.

## Behavior

### The order of a run

1. **The host part**, unless `--no-host`. xtask builds the btrfs shim for the host and stages the compositor's protocol files, then runs `cargo test --workspace` in the repository and `cargo test` in `user`, and then replays the stored corpus of every fuzz target of the kernel, the bootloader and `tools/fuzz` (`cargo fuzz run ... -runs=0` with the address sanitizer), printing `replaying CORPUS` for each. `--host` stops here.
2. **The build.** It builds the kernel, the boot programs and the test images into `target/boot/KIND`, printing `built` and `checked` lines as [`build`](building.md#build) does.
3. **The host tests of `xkbcommon`** that the port marks as passing on the host, printing `passed xkbcommon/NAME on the build host`.
4. **The test disk**, `target/test/KIND/disk.img`, with the kernel command line `uefi_selftest`; in the `fuzz` kind the command line also names the addresses of the kernel's interrupt and idle code and skips the test of ported software.
5. **The four lanes** with `--jobs` of them at a time.
6. **The end.** When every lane passed, the command exits with status 0. Otherwise it prints `N of the lanes failed:` and one line `the LANE lane: REASON` for each, and exits with status 1.

### The passes

Each pass boots a test image or a scenario of the test init; where the second column is a line in code font, the pass prints it when it passes.

| Lane | Pass | What it boots and checks |
|---|---|---|
| kernel | Kernel integration | The test disk with `uefi_selftest`; the [test init](../testing/index.md#the-test-init) runs its list of 79 tests of the kernel, the loader and the services; the log has to show `uefi: GetNextVariableName returned 0x0` |
| kernel | AMD-Vi integration, unless `--no-iommu` | The same kernel tests, without the suites of ported software, on the AMD IOMMU; the log has to show `AMD-Vi units` |
| kernel | Isolation integration, not in `fuzz` | The same without the suites of ported software, with kernel page-table isolation on; the log has to show `page-table isolation on` |
| kernel | `kernel debugger scripts passed` | GDB drives the kernel through the project's scripts, with address randomization off |
| kernel | `kernel entry state checked` | The processor's state at the kernel's entry |
| kernel | `machine state checked` | The interrupt controllers, the task state segment and the page tables, read through the QEMU monitor |
| kernel | `panic scenarios passed` | An init that exits, a non-maskable interrupt and a machine check each end in a kernel panic report; the screen is checked to show it only for the run of the init that exits |
| kernel | `boot menu runs passed` | The boot menu, including the runs with a previous version on the disk |
| kernel | `Secure Boot runs passed` | A signed image boots on the Secure Boot firmware with its key enrolled, and an unsigned one is refused |
| system | `power-off run passed` | The power button is pressed and the machine powers off |
| system | System tests | `selftest` runs every program of `/system/bin/tests`, in up to three boots: plain, on the AMD IOMMU unless `--no-iommu`, and with page-table isolation, not in `fuzz`; the runner reads the lines of `selftest` and prints `system tests passed: N`, and the same `on AMD-Vi` and `with kernel page-table isolation` |
| system | `desktop run passed` and `real shell run passed`, not in `production` | The desktop test system, and the system with the real shell |
| system | `USB volumes run passed` | Volumes on USB sticks |
| system | `namespaces run passed`, `accounts run passed`, `live run passed` | Process namespaces, accounts and a live image |
| system | `boot attempts run passed` | The machine restarts until the boot rolls back to the previous version |
| disks | `root disk runs passed`, `fresh GUIDs run passed`, `dirty ESP run passed`, `missing boot disk run passed` | The root on NVMe and AHCI disks, a clone of the root behind an AHCI disk, new partition GUIDs, a dirty EFI system partition, and a missing boot disk |
| disks | `bus restart runs passed`, `ACPI restart run passed` | A restart of the bus driver, on virtio, NVMe and AHCI, and of the ACPI server |
| disks | `input run passed`, `console run passed` | PS/2 and USB input devices, and a login on console 2, after which the session of the first user on console 1 runs `ls` |
| setup | `setup run passed` | The first-boot setup, answered through the console, and a script of commands that it types |
| setup | `takeover run passed`, `durability run passed` | A takeover of the seat, and writes to disks that are checked after a cut |

No pass needs KVM or an Intel processor: a pass falls back to QEMU's emulation. The passes of the machine, of the desktop and of the scenarios use the plain VGA device whatever `--gpu` says.

### How a pass is judged

- **Integration passes** end through QEMU's `isa-debug-exit` device: the test init writes a value that makes QEMU exit with status 33, which is a pass. A serial line with `KERNEL PANIC:` fails with `the kernel panicked`, any other status with `QEMU exited with N`, and the log has to show the line the pass expects. At its deadline QEMU is killed, and the `TEST` lines and the last 40 lines of the serial log are printed.
- **System tests** run through `selftest`, whose lines the runner reads from the serial log: a `FAIL` line, a non-zero failed count, no count, or a kernel panic fails the pass, and so does a boot that `sessionmgr` did not mark good. The run is stopped when `selftest` has written nothing for the base timeout plus 60 seconds times the speed factor that `selftest` reports; once the counts are written the machine has 20 seconds to power off, and one that does not only gives the warning `the machine did not power off after selftest`.
- **Session passes** (the console, setup, desktop and similar) end with the exit status that the test init gives and the line `SCENARIO NAME PASSED`; their screen dumps are written as images. Marker waits are limited to 60 seconds, four times that for the `fuzz` kind. The deadline is the base timeout, times 2 for the desktop passes and the accounts pass, times 4 for the setup pass and times 6 for the setup pass in `fuzz`; the other session passes have the base timeout. A pass that runs out says `timed out waiting for the run to end`.
- **Scenario passes** (the panics) wait for the end line of the panic report up to the base timeout; for the run of the init that exits, the screen must then show the report within 60 seconds.

### The timeouts

The base is `--timeout`, 240 seconds by default. The boot of the AMD-Vi passes, in the kernel lane and in the system tests, is given three times that when KVM is not used. The boot of an isolation pass is given five times that when `--emulated-isolation` runs it on KVM's host. The desktop passes and the accounts pass have twice the base, and the setup pass four times, six in `fuzz`. A system-test run is stopped when `selftest` has written nothing for the base plus 60 seconds times the factor that `selftest` reports, and for the base alone when it reports none.

### The machine

Every pass uses the machine of [`run`](running.md#the-machine) with these changes: no display, the `isa-debug-exit` device, a `edu` device, an NVMe disk, an AHCI disk, a USB stick on the xHCI controller, a hub with a USB keyboard, a watchdog, no display window (`-display none`), and no reboot (the passes that restart the machine allow it). The serial port goes to a file. The CPU is the host's under KVM and QEMU's `max` otherwise. The isolation pass uses the host's processor with the capability `RDCL_NO` hidden under KVM on an Intel host, and otherwise QEMU's `max` with the vendor `GenuineIntel`; `--emulated-isolation` forces the second. The memory is 3G.

### Files

| Path | Holds |
|---|---|
| `target/boot/KIND` | The boot archive `test-boot.img` and the test images |
| `target/test/KIND` | The disks and serial logs of the kernel lane, `disk.img` and `serial.log`, `amd-iommu-disk.img` and `amd-iommu-serial.log`, `isolation-disk.img` and so on, and the scratch disks of the kernel lane |
| `target/test/KIND/NAME` | The folder of each other pass, with its `disk.img`, `serial.log`, screen dumps and its own scratch disks `nvme.img`, `ahci.img`, `usb.img` and `virtio.img` with their `.writes` logs |

The monitor sockets are in the temporary folder, `TMPDIR` when it is set.

## Invariants

- `test` exits with status 0 only when every pass of every lane passed.
- A failing pass stops its lane and no other.
- A pass never reads a disk or a log of another pass.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| `the host unit tests failed` | A unit test fails | Exit status 1 before any QEMU pass | Run `cargo test` for the package |
| `fuzz target NAME failed` | `cargo-fuzz` is missing, or the replay of the corpus of NAME fails | The replay stops at that target; exit status 1 | Run `cargo xtask setup` (with `--install` to install it), then read the output |
| `the firmware is missing; fetch it with cargo xtask setup` | `setup` was not run | The integration pass stops | Run `cargo xtask setup` |
| `integration tests... failed: REASON; serial output in LOG` | A pass failed | The lane stops; `the LANE lane failed` | Read the serial log |
| `the integration tests timed out after N s; serial output in LOG` | The guest did not end | QEMU is killed | Raise `--timeout` or read the log |
| `selftest wrote nothing for N s` | A system test hangs | QEMU is killed | Read the serial log |
| `scenario NAME failed: REASON; serial output in LOG` | A scenario did not end as expected | The lane stops | Read the serial log |
| `cargo xtask test does not take --kind staging` | `--kind staging` | Exit status 1 | Use another kind |

## Security considerations

The test images hold test accounts and stand-ins for development, with known passwords, and are never made for release. The tests run QEMU and, for the debugger passes, GDB, with the developer's rights, and write under `target`.
