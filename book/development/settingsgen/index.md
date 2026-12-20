---
title: The settings generator settingsgen
description: What settingsgen does with the settings.yaml of an app. It checks the schema and its translations and writes typed accessors for Rust and C. Its commands, input forms, who runs it and its exit status.
---

## Overview

`settingsgen` is a command-line tool in `tools/settingsgen` that reads the settings schema of an app, the file `settings.yaml`, and does one of three things: it checks the schema with its translations, or it writes the typed accessors that the app's code uses for its settings, in Rust or in C. The accessors are written for the [client library](../../user/lib/config/settings/index.md), which they call, so that an app reads a setting by a type with a name and a default and not by a key in a string. The tool applies the rules of the [schema file](../../user/services/settingsvc/schemas.md), which the settings service also applies, and adds the rules that a name in generated code needs. [`cargo xtask check`](../xtask/checking.md) runs its `check` command on every system app and on the schemas of the image. What the generated code is made of is in the [reference](reference.md).

## Model

### The forms of the input

The tool takes one folder, in one of two forms:

| Form | The folder | Owner |
|---|---|---|
| A package | A package of an app: a `settings.yaml` and, beside it, a folder `l10n` with the translations `*.yaml` | Named with `--owner ID`, which has to be the `owner` of the file |
| The image | A folder laid out as `/system/share/settings`, selected with `--image`: one file `OWNER.yaml` for each owner, the file `pages.yaml` with the root pages, and a folder `l10n` | The file's name without `.yaml`, which has to be the `owner` of the file; the commands that write name the owner whose accessors they write with `--owner` |

In the package form a schema is read as a third-party schema; in the image form every schema is read as a first-party schema, and a setting's `place` is checked against `pages.yaml`. The image form needs `pages.yaml`: when it is missing, the one problem is `file_missing` for it, with the line 0, and when it is missing or has an error, no place is checked. A translation in the image form is checked for its form only.

### What is written

A command that writes makes one file in the folder that `--out` names, which it creates when it is missing: `settings_accessors.rs` for `rust`, `settings_accessors.h` for `c`. The names are fixed and do not hold the owner, so two owners that are written to the same folder overwrite each other. A file whose bytes are already what the tool would write is left alone, so its time does not change. The bytes depend only on the schema: the translations do not change them.

## Behavior

### The command line

`settingsgen COMMAND FOLDER [OPTIONS]`; the options may also come before the folder and in any order, and a repeated `--owner` or `--out` replaces the earlier one.

| Command | What it does |
|---|---|
| `check` | Reads the files and reports their problems; writes nothing, and takes no `--out` |
| `rust` | Does what `check` does and, when there is no error, writes `settings_accessors.rs`; needs `--out` |
| `c` | The same, writing `settings_accessors.h`; needs `--out` |

| Option | Meaning |
|---|---|
| `--owner ID` | The owner of the schema. Needed in the package form. In the image form it is only for `rust` and `c`, which write the accessors of that owner, and `check --image` takes none |
| `--image` | The folder is in the image form |
| `--out FOLDER` | The folder that the generated file goes to |

An option is written in full, with its value as the next argument; a folder is given once. The generated Rust needs `std` and the crate `mikros_settings`, and the C needs `mikros/settings_client.h` on its include path; the app includes the generated file itself.

### A run

1. The tool reads the folder. In the package form it reads `settings.yaml` and `l10n/*.yaml` (a file that ends in `.yml` is not read), and checks each translation against the schema when the schema has no error. In the image form the schemas are the `*.yaml` files directly in the folder except `pages.yaml`, in the order of their names, and `pages.yaml` is read before them, to find the pages.
2. It reports the problems, one line each, on standard error: those of each schema first, then of each translation in the order of their names, then of `pages.yaml`. When a schema has no error it also reports the problems of its names, which are the clashes of two settings on one name in the generated code.
3. When any file has an error, the command ends with status 1 and writes nothing, whatever the command was. A warning does not fail it. In the image form one broken schema of any owner fails the run, also when only the accessors of another owner are asked.
4. For `check` that is the end, with status 0. `rust` and `c` pick the schema of `--owner` and write the file.

A schema problem is printed as `FILE:LINE: error: CODE KEY` or `FILE:LINE: warning: CODE KEY`, with the key left out when the problem is not about one; the codes are the codes of the [schema file](../../user/services/settingsvc/schemas.md#what-is-checked). A problem of the names is printed without a line, as `FILE: error: CODE KEYS NAME`.

### The exit status

| Status | Meaning |
|---|---|
| 0 | The files hold no error, and the file was written when one was asked for |
| 1 | The files hold an error, or two names clash |
| 2 | The tool could not do what it was asked: a mistake in the command line, a file that cannot be read, a folder that cannot be written, or an owner whose schema is not in the folder; it prints `settingsgen: MESSAGE` |

### Who runs it

`cargo xtask check` runs `settingsgen check FOLDER --owner ID` for each system app that has a `settings.yaml`, and, when the folder `user/share/settings` exists, `settingsgen check user/share/settings --image` for the schemas of the image; a non-zero status makes the problem text of the check, which is what the tool wrote on standard error, and a warning is never reported, since a zero status gives no text. A package that has a `settings.yaml` and is not a system app is a problem of that check. xtask never runs `rust` or `c`. The generated Rust file of the tests of the client library is checked in, and a test of the tool compares what `rust --owner` writes with it byte by byte; making it again is a manual command. The tool's own tests also run the C header through the C compiler.

## Invariants

- A file is written only when no file of the folder has an error.
- The bytes of a generated file depend on the schema and the command alone.
- Two settings never share a name in the generated code: a clash is an error, and not a renaming.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| Exit status 1 with `FILE:LINE: error: CODE` lines | A schema, a translation or `pages.yaml` has an error | Nothing is written | Correct the file |
| `FILE: error: name_collision KEYS NAME` | Two keys, or two options of one setting, make the same name in the generated code | Nothing is written | Rename a key or an option |
| `FILE: error: empty_name KEY` | A key or an option has no letter or digit that a name could be made of | Nothing is written | Rename it |
| ``settingsgen: no schema of the owner `OWNER` `` | `--owner` names an owner with no file | Exit status 2 | Name an owner of the folder |
| `settingsgen: FILE: ERROR` | A file cannot be read, or `--out` cannot be written | Exit status 2 | Fix the path or the rights |

## Security considerations

The tool only reads the files it is given and writes the one file of `--out`. It runs no code of the schema. The text that it puts into the generated source, such as a default or an option value, is written as an escaped literal, so that a value in a schema cannot end the literal.
