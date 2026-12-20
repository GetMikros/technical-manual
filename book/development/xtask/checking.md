---
title: Checking changes and fuzzing
description: What cargo xtask check verifies before a change is pushed, in order, with its limits and messages, and how cargo xtask fuzz runs one fuzz target on the host.
---

## Overview

`cargo xtask check` is the check that a change has to pass before it is pushed: formatting, lints, the rules on settings schemas, git dependencies, access policies and code blocks, and the rules on the commits since the base branch. It builds what the lints need, so it is not instant. `cargo xtask fuzz` runs one fuzz target of the kernel, the bootloader or `tools/fuzz` on the host for a number of seconds. The page depends on [the build tool](index.md), on [running the tests](testing.md), which replays the stored corpora of the fuzz targets, and on [setup](setup.md), which checks that `cargo-fuzz` is there.

## check

### Flags

| Flag | Values | Default | Meaning |
|---|---|---|---|
| `--base BRANCH` | A branch | `origin/main` | The branch that the commits to check are based on; the commits are those of `BRANCH..HEAD`, merges left out |
| `--ci` | none | off | Also checks that the last commit has the trailer `Tested: cargo xtask test`, as continuous integration does, when some commit of the range changes a file that is not Markdown |
| `--agent` | none | off | Also checks the size of each commit; the limit is for AI agents, people do not need to follow it, and continuous integration does not check it |

### What it checks, in order

1. **Apps.** No system app has the ID of a stand-in: `the app PACKAGE and a stand-in have the same ID, ID`.
2. **Git dependencies.** In `user/Cargo.toml`, in every member's manifest and in `user/Cargo.lock`, a dependency from git must have a `rev` of 40 lowercase hexadecimal digits and no `branch` or `tag`, and a lock entry must be `git+ADDRESS?rev=REV#COMMIT` with the same commit in both places.
3. **Settings schemas.** A package that holds a `settings.yaml` has to be a system app, and the schema is checked with the tool `settingsgen check`; the schemas of the image's settings folder are checked with `settingsgen check --image`. The problem text is what `settingsgen` wrote on standard error.
4. **Formatting** of the root workspace and of the user workspace, with `cargo fmt --all --check`: `the code is not formatted with rustfmt`, and `the user workspace is not formatted with rustfmt`.
5. **Lints**, with `cargo clippy ... -- -D warnings` and `-D clippy::self_named_module_files`: the root workspace and its targets, the boot programs for UEFI, the kernel for its target, the user workspace on the host, the user workspace for the Mikros target (with each program that has the standard library left out of it, and the test init with the feature `fuzz`), and the programs that have the standard library. A package with tests that is not a default member of the user workspace is a problem: `NAME has tests but is not a default member of the user workspace`. A lint failure reads `cargo ARGS reported warnings`, with `in the user workspace` after the command for the user workspace, and `cargo clippy of the programs with std reported warnings` for the programs that have the standard library.
6. **Access policies** (below).
7. **Code blocks** (below).
8. **Commits** (below).

Problems are collected and printed together; a failure of the tool itself, such as an error while checking the policies, the blocks or the commits, or a missing base branch (the commits are checked last), ends the command at once with only `error: MESSAGE`. The command also builds: the lints compile the code, `settingsgen` is built to run it, the protocol files of the ports are staged in `target/wayland-protocols`, and the patched Rust standard library source is fetched. When all is well it prints `ok       all checks passed` and exits with status 0, with any warnings before it. Otherwise it prints `failed   TEXT` for each problem and exits with status 1 and `error: N check(s) failed`. Warnings, printed as `warning  TEXT`, do not fail it.

### Access policies

Each MIDL file that defines a protocol, directly in a folder of `midl/`, needs a policy file of the same name with the extension `.policy` beside it. A line is `PROTOCOL.METHOD: ACCESS` or a comment that starts with `#`; events are not listed, and each method needs exactly one line. `ACCESS` is `public`, `permission:A.B.C` (three parts of lowercase letters, digits and `_`, each starting with a letter) or `data-dependent:FUNCTION`. The problems are `NAME has no access policy FILE`, `FILE:LINE: not PROTOCOL.METHOD: ACCESS`, `FILE:LINE: NAME defines no method METHOD`, `FILE:LINE: METHOD: ACCESS is not permission:..., data-dependent:... or public`, `FILE:LINE: METHOD has a second entry`, and `FILE: no entry for METHOD`.

### Code blocks

Every `.rs`, `.c`, `.h` and `.midl` file that is in the git index (so a new file counts after `git add`), except those under `user/ports/` and `user/drivers/btrfs/linux/`, is cut into blocks, which are runs of non-blank lines. Comment lines do not count toward a block's length and do not end it. A block of more than 12 counted lines is a warning, `PATH:FIRST-LAST: N lines of code in one block, more than 12`, and one of more than 24 is a problem, `PATH:FIRST-LAST: N lines of code in one block, more than 24`.

### Commits

The commits of `BASE..HEAD` are checked for these rules, each reported as `HASH SUBJECT: PROBLEM`:

- A commit that changes only files under `reviews/` has exactly one trailer `Reviewed-on:` with a date written `YYYY-MM-DD`.
- With `--ci`, the last commit has the trailer `Tested: cargo xtask test`; one such trailer is enough. The rule applies only when some commit of the range changes a file that is not Markdown.
- With `--agent`, a commit that changes more than 1000 lines is a warning, `changes N lines, more than 1000`, and one that changes more than 1400 is a problem, `changes N lines, more than 1400`. Lines are those added and deleted; files that end in `.lock` and files that the repository marks as generated are left out.

xtask has no rule about the subject line of a commit and no list of forbidden trailers.

## fuzz

`cargo xtask fuzz TARGET [--time SECONDS]` runs the fuzz target `TARGET` on the host with `cargo fuzz run`, in an optimized build with debug assertions and the address sanitizer, for `--time` seconds (default 60). It needs `cargo-fuzz`, which [`setup`](setup.md) checks. The output of libFuzzer goes to the terminal, and new inputs are kept in the folder `corpus/TARGET` of the fuzz project, which is in the source tree. A name that is not a target is `no fuzz target NAME; the targets are LIST`, and a failing run is `fuzz target NAME failed`. The targets are those of the folders `kernel/fuzz`, `boot/mikrosboot/fuzz` and `tools/fuzz`. The six targets of `tools/fuzz` are:

| Target | What it fuzzes |
|---|---|
| `messages` | The decoding of a request of one MIDL protocol: the first input byte picks the protocol and the second the number of handles, up to 3 |
| `grants` | The store of the permission broker, driven by operations (set a grant, check, request, record, hold, system grants) and compared with a model |
| `usb_descriptors` | The parsers of USB device, configuration, string and hub descriptors of the xHCI driver |
| `hid_report` | The parser of HID report descriptors of the USB HID driver |
| `partition_tables` | The GPT header and entries, the MBR and the probes of file systems |
| `fat_volume` | FAT and exFAT volumes mounted read-only from hostile bytes, listing every directory and reading every file |

`cargo xtask test` replays the stored corpus of every target of the kernel, the bootloader and `tools/fuzz` with the address sanitizer and `-runs=0`, as [the page on testing](testing.md#the-order-of-a-run) says.

## Invariants

- `check` changes no source file; it writes under `target` and `user/target`, and `fuzz` adds inputs to the corpus of its target.
- A problem that `check` collects and the first tool failure are never both reported: a tool failure ends the command at once.
- A fuzz target that fails exits with status 1.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| `failed TEXT` lines and `error: N check(s) failed` | One or more checks fail | Exit status 1 | Correct each problem |
| `error: git rev-list --no-merges --reverse BASE..HEAD failed: ...` | The base branch does not exist | The other checks have run; only the error is printed | Name a branch with `--base` |
| `the settings schema of PACKAGE: REASON` | `settingsgen check` rejects the schema | A problem | Correct `settings.yaml` |
| `failed to run cargo fuzz; install it with cargo xtask setup` | `cargo` itself cannot start | Exit status 1 | Install cargo |
| `fuzz target NAME failed` | `cargo fuzz` ends with an error, also when `cargo-fuzz` is missing | Exit status 1 | Run `cargo xtask setup`, then read the output |

## Security considerations

`check` runs the repository's own build scripts and tools, with the developer's rights, and the lints compile all code of the workspaces. The rule on git dependencies keeps every external source pinned to one commit. A fuzz target runs inputs that are made to break the code, with the sanitizer, in a process of the developer.
