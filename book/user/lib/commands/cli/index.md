---
title: The command-line library
description: The mikros-cli library is the base of the command-line programs. It declares a command, parses its arguments, writes help, errors and completions, and gives colour, paging, sizes, tables and times.
---

## Overview

Every program of `user/bin` that takes arguments is built on `mikros-cli`. A program declares itself as a `Spec` (its name, a line about it, its operands, options and subcommands), calls `start`, and gets back a `Run` that holds what the user typed, or the process ends there with help, a completion list or an error about the arguments. The library also holds the exit codes, the form of an error line, the colours of paths and messages, the pager for long help, the escaping of JSON strings, and the helpers for sizes, tables and times that several programs share.

The library builds on the host, and only the pager's window size and the completion by services are for Mikros. It uses [`mikros-tz`](../../text/index.md#time-zones-tz) for the times and `mikros-rt` on Mikros for the pager. The [command library](../index.md) adds the reach to services; the checksum commands are described there. What a program does with its options is described with the program.

## Model

### Declaring a command

A `Spec` has a name, a line `about`, a list of operands, a list of options, a list of subcommands (each a `Spec`), and three switches: `stops` (the options end at the first operand), `pages_help` (long help goes to the pager, true unless a program sets it false) and `dash_operand` (a function that tells which arguments that start with `-` are operands, as the negative numbers of `seq`).

| Part | Fields and forms |
|---|---|
| An option `Opt` | A long name (empty when none), a short letter, and a value with its label and `Kind`. `Opt::short`, `Opt::long`, `Opt::both` make one that takes no value, and `takes(label, kind)` gives it a value. |
| An operand `Operand` | A label, a `Kind`, whether it is optional, whether it takes the rest, and a help text. `one` is required, `optional` may be left out, `some` takes all the rest and at least one, and `any` takes all the rest, none included. |
| A `Kind` | `Text`, `Int`, `Size`, `File`, `Folder`, `Path`, `Command`, `Choice` with its words, `Service`, `User`, `App`, `Permission`, `Volume` or `Device` |

Every command also has two options of its own, `--help` and `--color <when>` with the choices `auto`, `always` and `never`, appended after the command's own. They are appended without a check for a clash with the command's options.

### Exit codes

`SUCCESS` is 0, `FAILURE` is 1 and `INVALID` is 2. `start` ends the process with 0 after help and completion, and with `INVALID` after an error in the arguments. A program returns the other codes itself.

## Behavior

### Parsing

`parse` takes the arguments after the command's name and walks them in order. The options of a command level are those of the innermost subcommand first, then those of the outer commands (an outer option whose name or letter clashes with one already taken is skipped), then `--help` and `--color`: subcommands take the options of the command above.

1. An argument that is an operand is one that does not start with `-`, or is `-` alone, or comes after `--` or after a stopping operand, or that `dash_operand` accepts. It is a subcommand when it names one of the current command's subcommands and no operand has been seen and the options have not ended. Otherwise it is an operand, and with `stops` it ends the options.
2. `--` alone ends the options and is dropped.
3. `--name` and `--name=value` take the full long name; there are no abbreviations. An unknown name is `unknown option --name`; a value given to an option that takes none is `option --name takes no value`. An option that takes a value takes the text after `=` (it may be empty), or else the next argument, whatever it looks like, even one that starts with `-`; with none left the error is `option --name needs a value`.
4. A short cluster `-abc` is read letter by letter; an unknown letter is `unknown option -c`, and a letter that needs a value and has none is `option -c needs a value`. A letter that takes no value is recorded and the scan goes on. The first letter that takes a value takes the rest of the cluster as its value (`-n5` is 5 and `-n-5` is -5), or else the next argument, and ends the cluster.
5. A repeated option is recorded each time, in order. A `Run` can tell how many times an option was given, its last value, all its values, and which of several options came last.

After the arguments the parse checks, in this order: if `--help` was given the result is help for the command level that was reached, which wins over an operand error but not over an error that the scan found before; a value of a `Choice` option that is not one of its words is `invalid value X for --name`; the number of operands is checked, `missing operand <label>` (with `...` for one that takes the rest), and `unexpected argument X` for the first one too many. The values of `Int`, `Size`, `Text` and `File` are not checked: a program does that itself.

### What `start` does

```mermaid
flowchart TD
    A["start(spec, lister)"] --> B{"MSH_COMPLETE is 1?"}
    B -- "yes" --> C["write the candidates, one a line, and exit 0"]
    B -- "no" --> D["parse the arguments"]
    D -- "help" --> E["write the help, through the pager when it is long, and exit 0"]
    D -- "invalid" --> F["write NAME: reason on stderr and exit 2"]
    D --> G["return the Run"]
```

The error line is the name of the program, a colon, a space and the text, with the text in the error colour; its colour follows `NO_COLOR` and whether standard error is a terminal, and not `--color`, which no run has yet. `complain(spec, run, message)` writes the same line for an error that the program finds itself, and does follow `--color`; it writes to standard error and leaves the exit code to the program. The error line has no usage line and no hint.

### Help

`--help` writes this, with the parts that do not apply left out:

```text
Usage: NAME [SUBCOMMANDS] [options] <subcommand> OPERANDS

ABOUT

Subcommands:
  NAME  FIRST LINE OF ITS ABOUT

Options:
  -x, --long <label>  HELP
```

An operand is shown as `<x>` when it is required, `[x]` when optional, `<x>...` when it takes some and `[x...]` when it takes any. The columns are as wide as the widest entry. The options include `--help` and `--color <when>`. There is no version output.

### Completion

With `MSH_COMPLETE` set to 1, `start` writes the candidates for the last word of the arguments instead of running: one on each line, as `value` or `value<TAB>what`. The last word is a partial one. The library walks the words before it with the rules of `parse` and finds what is expected: the value of an option, an option name (the short and long names that start with the text, with their help; `--name=` completes values), a subcommand while no operand has been seen, or the next operand. Values are the words of a `Choice`, the entries of the folder for `File` and `Path` (folders end in `/`; dot entries only when the text starts with a dot) and the folders alone for `Folder`; `Text`, `Int` and `Size` give nothing, and any other kind goes to the program's lister, which the [command library](../index.md#names-of-system-things) provides for services, users, apps, permissions, volumes and devices.

`Spec::declaration` gives the text of the shell's description of the command, which `msh` reads: two comment lines naming the command, then for each level, top first and then each subcommand level, a block `extern NAME(` with one line for each operand (`label: kind "help"`, `label?:` when optional, `...label:` for the rest) and each option (`--long(-s): bool "help"` or `--long: kind "help"`) and `) complete`. A subcommand level has only its own operands and options. The test helper `declared(spec, path)` compares a file with the declaration, and writes it when `MIKROS_BLESS` is 1.

### Colour

A `Paint` decides whether to use colour: `--color always` yes, `never` no, and `auto` or none only when the stream is a terminal and the environment variable `NO_COLOR` is unset or empty. A role has an escape sequence: a folder `1;34`, an executable `1;32`, a link `36`, a dangling link `31`, a match `1;31`, an error `31`, a warning `33`, an ok `32` and a secondary text `90`; other paths, numbers and strings have none. Text of a role with a sequence is written between the sequence and `ESC[0m` when colour is on and the text is not empty. A path's type comes from its mode, a link whose target is missing being dangling. A program makes no colour for JSON.

### The pager

A long help goes to `/system/bin/less`, started with its input piped, only when standard output is a terminal, the terminal's size is known and the text has more lines than the screen's rows less one (a line counts as many rows as its width needs). Otherwise the text is written. On Mikros the size comes from the terminal service, asked with the token of standard output; on the host it is never known, so help is never paged there.

### Other helpers

| Helper | Behavior |
|---|---|
| `json_string(text)` | The text in quotes, with `"` and `\` escaped, line feed, carriage return and tab as `\n`, `\r` and `\t`, any other character below 0x20 as `\u00xx` in lowercase, and everything else as it is |
| `size::parse(text)` | Digits and one suffix: none or `B` is 1, `K`, `M`, `G` and `T` are powers of 1024, `KB`, `MB`, `GB` and `TB` powers of 1000; anything else, a sign or a decimal gives nothing, as does an overflow |
| `size::human(bytes)` | Below 1024 the number; above, a unit among `K`, `M`, `G`, `T`, `P` and `E`, with one decimal below 10 and whole units from 10, rounded up |
| `table::columns(header, rows, right, paint)` | A header line in the secondary colour, each column as wide as its widest cell, two spaces between columns, right-aligned columns padded on the left, no padding of a last left-aligned cell, each line ending in a line feed. A row with a different number of cells than the header is a fault. |
| `time::local(seconds)` | `YYYY-MM-DD HH:MM` in local time from the C library; when it cannot be made, the UTC text in the same form |
| `time::utc(seconds)` | `YYYY-MM-DDTHH:MM:SSZ` |
| `time::seconds(time)` | Seconds since 1970, saturating |

## Invariants

- A program that calls `start` never gets back a `Run` for help, completion or invalid arguments: the process ends first.
- The options of a command also apply to its subcommands.
- An option is matched by its full name; no name is abbreviated.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The arguments are invalid | An unknown option, a missing value, a missing or extra operand, or a choice that is not allowed | `NAME: reason` on standard error and exit 2 | Correct the command |
| A table row is the wrong length | A program builds a row with other cells than the header | A fault in the program | None |
| An argument is not UTF-8 | The program's arguments are read through the standard library | The program faults before it parses | Use names in UTF-8 |

## Security considerations

The library only reads arguments and environment variables and writes to the streams it is given. A value that a program takes from an argument is not checked here and has to be checked by the program.
