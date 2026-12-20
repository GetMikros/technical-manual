---
title: Testing
description: How Mikros is tested. The kinds of test, the test init and its scenarios, how a test program is written and registered, how it reports its result, the support library, and the port tests.
---

## Overview

Mikros is tested by programs that run inside the system, in QEMU, and by unit tests and fuzz corpora that run on the build host. The programs live in `user/tests`: system tests that the program `selftest` runs, probes that stand in for a service or a manager, a test init that runs the tests of the kernel and many scenarios, test programs in Rust, C and C++, and the runner of the tests of the ported projects. A test says that it passed by a line on the serial port, by an exit status, or by the value that makes QEMU exit. This page describes how a test is written, registered and judged; [`cargo xtask test`](../xtask/testing.md) is the command that builds the test images and runs the passes, and [the packages](packages.md) lists every test package and the chapter that it tests. The page depends on [the build tool](../xtask/index.md), on [`selftest`](../../user/programs/system/session.md#selftest), and on [the manifests](../../user/manifests/index.md) that name the packages.

## Model

### The kinds of test

| Kind | Where it runs | What it is |
|---|---|---|
| Unit tests | The build host | The `#[test]` functions of the packages; `cargo xtask check` refuses a package of the user workspace that has tests and is not a default member |
| Fuzz corpora | The build host | The stored inputs of the fuzz targets, replayed without fuzzing |
| Kernel and integration tests | A test image, started by the test init | 79 tests of the kernel, the loader and the services, each printing `TEST NAME PASSED`, run when the test init gets no scenario |
| System tests | The system test image | The 23 Rust packages of `user/tests/system`, and C programs that the build puts in the same folder, which `selftest` runs one after another |
| Scenarios | A test image of its own | A run that the test init starts by the word `test=NAME` of the kernel command line, usually with a probe, and that `xtask` drives and watches |
| Port tests | The ports test image | The test suites of the ported projects, run by the port test runner |

### The test init

The test boot image has a test init in place of the system's init. It reads the kernel command line. Without the word `test=NAME` it runs its list of 79 tests in order (a `fuzz` build adds its hook tests, and the kernel passes skip the test of ported software in the `fuzz` kind and in the AMD-Vi and isolation passes); with it, it runs the scenario `NAME`, and a name that it does not know is logged as `SCENARIO NAME unknown` and ends the init with status 1.

| Scenario | What it does |
|---|---|
| `init-exit` | Paints the framebuffer, logs `SCENARIO framebuffer painted` and ends, so that the kernel panics |
| `wait` | Logs `SCENARIO waiting` and waits, for the runner to raise a non-maskable interrupt or a machine check |
| `power-off` | Waits for the power button |
| `usb-volumes`, `root-disk`, `root-clone`, `bus-restart`, `acpi-restart` | The USB volumes, the root on NVMe and AHCI disks, a clone of the root behind an AHCI disk, and restarts of the bus driver and of the ACPI server |
| `input`, `console`, `setup` | The input devices, a login on console 2, and the first-boot setup through the console |
| `namespaces`, `accounts`, `live` | The process namespaces, the accounts and a live image |
| `takeover`, `durability`, `boot-attempts` | A takeover of the seat, writes checked after a cut, and the rollback after failed boots |

The list of 79 tests may be shortened by the word `skip=A,B` of the command line; a name that is not a test is `TEST setup FAILED: there is no test X to skip`, and the run stops.

### The support library

A test program written for `mikros-rt` uses the package `mikros-test` of `user/tests/support`:

| Item | What it is |
|---|---|
| `mikros_test::run(managed, checks)` | Runs the checks, in order, and stops at the first that fails; the result is the 1-based number of the failed check, or 0 |
| A check | A function that returns a failure, a text and a status, or success; `check(what, status)` turns a status into one, and `ensure(what, condition)` a condition |
| `PASSED`, `FAILED` | The values 0x10 and 0x11 that the test init writes to the `isa-debug-exit` port, 0xF4; QEMU then exits with status 33 or 35 |
| Time helpers | `in_time` (1 second), `within`, `soon` (5 milliseconds), `sleep_ms` and `wait_for_state`; `in_time` and `within` are multiplied by 10 in a `fuzz` build, and `soon` and `sleep_ms` are not |
| Process helpers | `spawn`, `call`, `info`, `map`, the memory helpers and the right constants |

A failing check is written to the standard error of the test program as `NAME FAILED: WHAT (STATUS)`, and the exit status of the program is the number of the check. The tests of the programs that have the standard library, the text, files, system and utilities tests, define their own list of checks and write the same line; `client-settings` runs one sequence and exits with the number of the step that failed, plus 100 when the settings service answered with an error, and writes `client-settings: step N failed`.

## Behavior

### How a result is reported

- **The test init.** Each of the 79 tests prints `TEST NAME PASSED`, `TEST NAME SKIPPED` or `TEST NAME FAILED: WHAT (STATUS)`, and the run ends with `TESTS DONE: P passed, F failed` (and `, K skipped`). It then writes `PASSED` to the exit port when none failed and `FAILED` otherwise. A scenario that ends by the exit port does the same, after `SCENARIO NAME PASSED` or `SCENARIO NAME FAILED: WHAT failed (STATUS)`; `init-exit` ends in a kernel panic and `wait` waits for the runner.
- **System tests.** `selftest` runs every program of `/system/bin/tests`, in the order of their names, and prints a line for each; the exit status of a program is the result.
- **Port tests.** The runner writes `port test NAME: passed`, or the reason of a failure, with `, as expected` for a test that the plan expects to fail; a test that passes although it is expected to fail is reported as `passed, but is expected to fail` and counts as unexpected. It ends with `port tests: E of T as expected`, and its exit status is the number of tests whose result was not the expected one.
- **The runner.** [`cargo xtask test`](../xtask/testing.md#how-a-pass-is-judged) reads these lines and the QEMU exit status, and says how a pass is judged and when it times out.

### How a test is added

A **system test** is a package under `user/tests/system/NAME` whose `[package.metadata.mikros]` has `kind = "test"` and `image = "tests"`. It is built with the system, and installed as `system/bin/tests/NAME` in the system test image only; a build puts nothing of `system/bin/tests` into another image. `selftest` finds it by listing that folder, so no list has to be edited. The keys that a package may have in that table are `kind`, `image`, `manifest`, `runtime`, `kinds`, `editions`, `stand_in`, `path`, `completions`, `config`, `share`, `cursors` and `sdk`, and any other key is an error; `kinds` limits the build kinds in which the package is built.

A **probe**, the test init, the port tests and the test driver have no `kind`. xtask does not find them by their manifest: lists in its build place them in the test images that need them (the `launcher`, `broker`, `services`, `tmpfs`, `log`, `time`, `term`, `input`, `power`, `accounts`, `volumes`, `bus`, `restart`, `live`, `first-boot` and other images), and a pass of [`test`](../xtask/testing.md#the-passes) boots the image and watches for the line that says the probe passed. A new probe needs a place in those lists and, when it has a scenario, an entry in the test init and a pass in xtask.

A **C or C++ test** is a folder with its sources. The build compiles it with clang, or clang++ when a source ends in `.cpp`, with the configuration of the sysroot and `-O2`: a static program with `-static-pie`, a dynamic one as a plain executable, a shared library with `-shared -fPIC` and its soname. The output goes to `target/c/NAME`, and a list of the build puts it in a test image under `system/bin`, `system/libraries` or `system/share`. A folder with a `stand-in.toml` is built by the stand-in code: the file names the app, the sources, the options, the protocols and the ports that are linked, the account that the desktop run logs in, and the files to install.

### The port tests

`user/tests/port-tests` runs the test suites of the ports from the plan that `xtask` writes at `system/share/port-tests/plan`. A test of the plan is a block of the lines `test NAME`, `path`, `arg` (repeatable), `env K=V`, `timeout S` and `expect fail`, closed by `end`; the runner gives it one stream for standard output and error, passes it when it exits with 0, and kills it with signal 9 at its timeout, which `xtask` sets to ten times the timeout of Meson. A failing test is reported with the last 4096 bytes of its output, one line at a time, each started by `port test NAME| `.

### The test driver

`user/tests/drivers/test-driver` is one program that checks the driver framework on the devices of the test machine: the host bridge and the PCI function 00:00.0, the `edu` device, the watchdog, the test disks, the FAT volume, the ACPI and real-time clock devices, the btrfs driver and a durable disk. The app ID that the driver manager starts it for picks the check; the 18 manifests in `user/tests/drivers` give the apps, among them the child, kept-child and crash-host drivers of the device manager's restart tests and the takeover, close, reset and decline apps. A failing check is logged and makes `Start` fail with `INVALID_ARGS`, except in the app `decline`, which answers `NOT_SUPPORTED`; an app ID that has no check also gets `INVALID_ARGS`.

## Invariants

- A system test passes when its exit status is 0, and a test of the test init passes when it returns without a failure.
- `system/bin/tests` is in the system test image alone.
- A pass of `cargo xtask test` ends in a result that the runner reads from the serial log or from the QEMU exit status.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| `NAME FAILED: WHAT (STATUS)` | A check of a system test fails | The test exits with the number of the check; `selftest` prints `FAIL` for it | Read the check named by `WHAT` |
| `TEST NAME FAILED: WHAT (STATUS)` | A test of the test init fails | `TESTS DONE: ... F failed`, and QEMU exits with 35 | Read the serial log |
| `TEST setup FAILED: there is no test X to skip` | `skip=` names something that is not a test | The run stops with status 1 | Name a test |
| `SCENARIO NAME unknown` | `test=NAME` names no scenario | The init ends with status 1 | Name a scenario |
| `port test NAME: WHY` | A port test fails or times out | The runner's exit status counts it | Read the tail of the output |

## Security considerations

The tests run with more rights than a program of the system has: the test init is the init, a probe stands in for a manager, and a test image holds known accounts and stand-ins. The images are made for tests and are never released. The system tests that check refusals run as programs with no permission, so that what they are refused is what a program of the system is refused.
