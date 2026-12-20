---
title: Generated settings accessors
description: What the generated Rust and C files hold. How the key of a setting becomes a name, the accessor of each kind of setting, the literals of defaults, what is not written, and the command-line messages.
---

## Overview

This page lists the commands of `settingsgen` with their options, what `rust` and `c` write for a schema, and the messages of the command line. What the tool does is on [the page of the tool](index.md); the settings and their kinds are those of the [schema file](../../user/services/settingsvc/schemas.md#the-schema-file), and the client that the generated code calls is the [settings client library](../../user/lib/config/settings/index.md) with its [C interface](../../user/lib/config/settings/reference.md). Settings whose values the owner supplies (`owner_method`) get no accessor.

## Operations

The arguments are written in full, with the value as the next argument; a folder is given once; the options may come before or after the folder and in any order, and a repeated `--owner` or `--out` replaces the earlier one.

### `check`

```
settingsgen check FOLDER --owner ID
settingsgen check FOLDER --image
```

| | |
|---|---|
| Parameters | `FOLDER`, a package or, with `--image`, a folder laid out as `/system/share/settings`. `--owner ID`, the `owner` of the schema, needed in the package form and refused with `--image`. `--out` is refused |
| Effects | Reads the files and reports their problems and then the problems of their names, and writes nothing |

| Error | Returned when | State after |
|---|---|---|
| Exit 1 | A file has an error, or two names clash | Nothing written |
| Exit 2 | The command line is wrong, or a file cannot be read | Nothing written |

### `rust` and `c`

```
settingsgen rust FOLDER --owner ID --out OUT
settingsgen c FOLDER --image --owner ID --out OUT
```

| | |
|---|---|
| Parameters | `FOLDER` and `--owner ID` as for `check`; with `--image`, `--owner` names the owner whose accessors are written. `--out OUT`, the folder that the file goes to, needed |
| Effects | Does what `check` does, and when no file has an error writes `settings_accessors.rs` (`rust`) or `settings_accessors.h` (`c`) into the folder of `--out`, which it creates when it is missing; a file with the same bytes is left alone |

| Error | Returned when | State after |
|---|---|---|
| Exit 1 | A file has an error, in any owner's schema of an image folder, or two names clash | `--out` is not created |
| Exit 2 | The command line is wrong, the owner has no schema in the folder, or a file or the folder of `--out` cannot be read or written | No file written |

## Types

### Names

A key is a path of up to six segments of `a` to `z`, `0` to `9` and `_`, relative to the owner, within the limits of the [schema file](../../user/services/settingsvc/schemas.md#limits-of-a-file). The owner's ID is in no name. Accessors are made in the order of the key paths.

| Name | Rule | Example |
|---|---|---|
| Rust field of a key | The path with `/` made `_`, in lower case; `k_` before a leading digit; `_` after a Rust keyword | `view/layers` is `view_layers`, `type` is `type_` |
| Rust type of a key | The path's parts, with the first letter of each in capitals and the `_` taken out; `V` before a leading digit; `_` after a Rust keyword | `view/layers` is `ViewLayers`, `3d_mode` is `V3dMode` |
| Rust variant of an option | The option's value, with every byte that is not a letter, digit or `_` made `_`, in the form of a type name | `high_contrast` is `HighContrast` |
| C name of a key | The path with `/` made `_` | `view/layers` is `view_layers` |
| C function | `mikros_settings_NAME_` and the operation | `mikros_settings_size_get` |
| C constant of an option | `MIKROS_SETTINGS_NAME_OPTION`, where NAME is the key's name and OPTION the option's value, with every byte that is not a letter, digit or `_` made `_`, both in capitals | `MIKROS_SETTINGS_THEME_DARK`, and `MIKROS_SETTINGS_WALLPAPER_PLAIN_PNG` for the option `plain.png` of the key `wallpaper` |

Two keys that make the same Rust field, the same Rust type or the same C identifier are `name_collision`. The C identifiers of a key are its functions, `mikros_settings_NAME_get`, `_set`, `_reset`, `_watch_start`, `_watch_stop`, `_function` and `_trampoline`; for a key with listed options also the enum `mikros_settings_NAME` with `_text`, `_parse`, `_valid`, and `_default`, which is reserved for every setting with listed options although it is written only for a multi-enum; and the constant of each option, so that constants can also clash across keys (a key `a` with the option `b_c` and a key `a_b` with the option `c`). Two options of one setting that make the same Rust variant or the same C constant clash too. A C identifier that is a name of the C client header `mikros/settings_client.h` is a clash: the tool holds a list of those names, of its types, constants, limits and functions, and the header's include guard and the generated guard are not on it. A key, or an option whose value has no ASCII letter or digit once the other bytes are made `_`, is `empty_name`; an option `é` has no name.

### The kinds of accessor

| Setting | Rust value | C value |
|---|---|---|
| `bool` | `bool` | `bool` |
| `int` | `i64` | `int64_t` |
| `number` | `f64` | `double` |
| `string` | `String` | Text, copied into a buffer |
| `color` | `String` | Text |
| `enum` with listed options | An enum `values::NAME`, with the variants in the order of the options | An enum `mikros_settings_NAME`, with the constants numbered from 0 |
| `enum` with options from a folder or the owner | `String` | Text |
| `multi_enum` with listed options | `Vec<values::NAME>` | An array of the enum, with a count |
| `multi_enum` with options from a folder or the owner | `Vec<String>` | An array of texts, with a count |

The bounds `min`, `max`, `step`, `max_length`, `min_count` and `max_count` are not written in either language; the settings service and the client library enforce them. Only the default is written.

### The Rust file

The file begins with the line `// Generated by settingsgen from settings.yaml. Do not edit.`, the same for both forms of the input, and has three parts:

| Part | Holds |
|---|---|
| `pub mod values` | For each setting with listed options, an enum with the derives `Clone, Copy, Debug, PartialEq, Eq, Hash`, `as_str` giving the option's text and `parse` giving the variant or none. The module is there even when it is empty |
| `pub mod keys` | For each setting, a marker type that implements the client library's `Key`: the constant `KEY` (the path), the `Value` type, `default`, `to_value` and `from_value` (a value of another kind gives none) |
| `pub struct Accessors` | One typed `Setting` of the client library for each key, with `Accessors::new(&Settings)` |

A text default is written as `::std::string::String::from` of a string literal, a list default as `::std::vec!` of such texts or of variants, and a number with the formatting of Rust's `{:?}`. A color is a plain text: the rule that it is a listed name, or `#` and six hexadecimal digits when `custom` is true, is the schema's.

### The C file

The file is a header with the guard `MIKROS_SETTINGS_ACCESSORS_H` that includes `<mikros/settings_client.h>`, `<stdbool.h>`, `<stddef.h>`, `<stdint.h>` and `<string.h>`, and has a section for each key, with the path in a comment. It defines no name of the client header; it calls the client's generic functions to read, set, reset and watch a key. For a key it defines, by its kind:

| Kind | Functions |
|---|---|
| `bool` | `mikros_settings_NAME_get` and `_set`, with a `bool` |
| `int` | The same with `int64_t`; the default is written `INT64_C(N)` |
| `number` | The same with `double` |
| Text | `_get(buffer, size)` and `_set(const char *)` |
| Enum with listed options | The enum type, `_text`, `_parse` and `_valid`, and `_get` and `_set` |
| `multi_enum` with listed options | `_get(array, max)`, which writes at most `max` items and returns the number of items that the setting has, which may be more than `max`; `_set(array, count)` with a check of the count; and `_default` |
| `multi_enum` with options from a folder or the owner | `_get(buffer, size, count)` returning the bytes needed, and `_set(texts, count)` |

Every key also gets `_reset`, `_watch_start`, `_watch_stop`, a function type `_function` for the watcher and the trampoline that calls it. A C text literal escapes backslash, quote and `?` (so that no trigraph is made), writes the other printable ASCII as it is and the rest as three octal digits; a Rust text literal escapes quote and backslash, writes the other printable ASCII as it is, and writes every other character as `\u{HEX}`.

## Errors

The messages of exit status 2 are printed on standard error after `settingsgen: `, and the backticks are part of the text. The last two rows are lines of exit status 1.

| Text | Exit | When |
|---|---|---|
| `no command`, ``unknown command `X` `` | 2 | The first argument is not `check`, `rust` or `c` |
| `no folder`, ``more than one folder: `X` `` | 2 | The folder is missing, or given twice |
| ``unknown option `X` ``, ``` `--out` needs a folder ```, ``` `--owner` needs an ID ``` | 2 | A mistake in an option |
| ``` `check` writes nothing, so it takes no `--out` ```, ``a command that writes needs `--out` `` | 2 | `--out` with `check`, or `rust` and `c` without it |
| ``a package needs `--owner` ``, ``` `check --image` takes no `--owner` ```, ``an image form that writes needs `--owner` `` | 2 | A wrong use of `--owner` |
| ``no schema of the owner `X` `` | 2 | `rust` or `c` asked for an owner with no file in the folder |
| `FILE: ERROR` | 2 | A file or folder cannot be read or written |
| `FILE:LINE: error: CODE KEY`, `FILE:LINE: warning: CODE KEY` | 1 for an error | A problem of a schema, a translation or `pages.yaml`; the codes are those of the [schema file](../../user/services/settingsvc/schemas.md#what-is-checked), with `file_missing` for a missing `pages.yaml` |
| `FILE: error: name_collision KEYS NAME`, `FILE: error: empty_name KEY` | 1 | Two names clash, with the keys joined by `, `, or a name cannot be made, which prints one key and no name; the codes `name_collision` and `empty_name` are the tool's, and not in the schema file |
