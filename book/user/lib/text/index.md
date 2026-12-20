---
title: Text and data libraries
description: The small libraries for text and data. This page covers wildcard patterns, printf number conversions, case folding, time zones and log lines, and points to the YAML reader.
---

## Overview

Six libraries handle text and time. `mikros-yaml` reads the YAML that manifests and schemas use, and is described with them. `mikros-glob` matches shell wildcard patterns. `mikros-printf` writes numbers as C's `printf` does. `mikros-casefold` folds the case of Unicode text so that file servers can look names up without regard to case. `mikros-tz` turns UTC times into local times from compiled time zone files. `mikros-logview` makes screen lines from log records. All are plain code with no calls to the system: they build and run on the host and on Mikros, and all but `glob` and `printf` are `no_std`.

The page depends on nothing else in the manual. The libraries are used by the programs and services that the sections name.

## The YAML reader: yaml

`mikros-yaml` reads one YAML document whose root is a map and returns a tree of nodes with the line and column of each node and key. Its dialect, its limits (`SIZE_MAX` of 16 MiB, `DEPTH_MAX` of 32), the refusals and the position of every error are in [The YAML dialect](../../manifests/index.md#the-yaml-dialect) and [`mikros_yaml::parse`](../../manifests/reference.md#mikros_yamlparse). The service manager, the device manager, the permission broker, the session manager, the time service, the splash program, the compositor, the settings app and the libraries `mikros-manifest`, `mikros-mika` and `mikros-schema` use it, and so does the build tool that makes the settings catalog.

## Wildcard patterns: glob

`Pattern::new(text)` compiles a pattern and cannot fail; `matches(text)` is true when the pattern matches all of the text.

| Element | Meaning |
|---|---|
| `*` | Any number of characters, none included, and `/` too |
| `?` | One character, `/` included |
| `[abc]`, `[a-z]` | One character of the set, with ranges. A range whose first character is after its last matches nothing. |
| `[!abc]`, `[^abc]` | One character that is not in the set |
| `\x` | The character `x` itself, also inside a set. A `\` at the end of the pattern stands for itself. |
| Any other character | Itself |

A `]` right after the opening `[`, or after its `!` or `^`, is part of the set. A `[` with no closing `]` is an ordinary character. Matching works on characters, not bytes. The programs `tar`, `unzip` and `zip` use it to choose the members of an archive.

## Number conversions: printf

`mikros-printf` writes the conversions of `printf` for integers and floating-point numbers; the programs that parse a format (`printf`, `seq`) do the rest. A `Directive` holds the flags `-` (`minus`), `+` (`plus`), space, `#` (`alt`) and `0` (`zero`), the width and the precision as optional numbers, and the conversion letter.

| Function | Behavior |
|---|---|
| `integer(d, value)` | A number as `d` or `i` (signed), `o`, `u`, `x` or `X`, with `value` an `i128` that the caller made unsigned for the unsigned conversions. The precision is the least number of digits, padded with zeros; a precision of 0 and a value of 0 write no digits. `d` and `i` have a `-` for a negative number, and else `+` with the flag `plus` or a space with `space`. `#` puts a `0` at the front of an octal number that has none, and `0x` or `0X` before a hexadecimal number that is not zero. |
| `float(d, value)` | A number as `f`, `e` or `g`, or the capital form of `e` and `g`; any other letter is written as `f`. The precision is 6 when not given. `inf` and `nan` are written in lowercase, or in capitals for a capital letter, and are padded with spaces, never zeros. The sign is that of the number, except for `nan`. |
| `pad(d, prefix, body, zeros)` | The body after the prefix (a sign or a base) in the width: to the left with `-`, with zeros between the prefix and the body when `0` is given and `zeros` allows it, and otherwise with spaces before |

Integers pad with zeros only when no precision is given. An `e` number has at least two exponent digits, as `1.5e+05`. A `g` number uses the precision as the number of significant digits, at least 1; it is written as `f` when its exponent is at least -4 and under the precision, and as `e` otherwise, and without `#` loses the trailing zeros and a bare point. `#` keeps the point when the precision is 0.

## Case folding: casefold

`mikros-casefold` holds the simple case folding of Unicode 16.0.0, the mappings of the status `C` and `S` of `CaseFolding.txt`, as a sorted table of 1484 pairs that `cargo xtask casefold` generates. `fold(c)` is the folding of a character, or the character itself when it has none; characters that have only a full folding (the German `ß`) or a Turkic one (`İ`) are unchanged. `equal(a, b)` is true when the two strings have the same number of characters and each pair folds to the same character; so `straße` equals `STRAẞE` and does not equal `strasse`. `UNICODE_VERSION` is `16.0.0`. tmpfs and the btrfs driver use it to look up names without regard to case.

## Time zones: tz

`mikros-tz` knows a time zone as the transitions of a compiled TZif file with the offset after each, the offset before the first, and the rule of the file's footer for the time after the last.

| Function | Behavior |
|---|---|
| `Zone::parse(bytes)` | Reads a TZif file of version 2 or later, its 64-bit data and its footer, and gives `Invalid` for any other file. A type index out of range is invalid. The footer is the POSIX rule between two line feeds, and may be empty. |
| `offset_at(utc)` | The offset from UTC in seconds at a UTC time given in seconds since 1970: that of type 0 before the first transition, that of the last transition at or before the time, and after the last the offset that the footer's rule gives, or the last transition's when there is no rule |
| `utc_of_local(local)` | The UTC time of a local time. It tries the offsets that apply a day before, at, and a day after the local time, keeps those that agree with themselves, and takes the earlier UTC time when two do, so that a time that occurs twice is read as the first time. A time in the gap of a change to daylight time uses the offset from before the gap. |
| `is_leap(year)`, `days(year, month, day)`, `civil(days)` | The calendar of the proleptic Gregorian calendar: leap years, days since 1970-01-01, and the date of a number of days |

The rule is a POSIX TZ string, such as `CET-1CEST,M3.5.0,M10.5.0/3`: a standard name of three or more letters, or any text between `<` and `>`, and an offset; then optionally a daylight name, its offset (the standard offset plus one hour when it is left out) and the rule for its start and end. The offsets are written west of UTC and read as east, the usual sign. A date is `Jn` (day `n` of 1 to 365, never February 29), `n` (day `n` from 0, February 29 counted) or `Mm.w.d` (day `d` of week `w` of month `m`, the week 5 being the last), each with a time `/hh[:mm[:ss]]`, 02:00 when left out. A rule that starts after it ends, as in the southern hemisphere, holds daylight time over the new year. A footer that starts with a line feed and whose rule does not read, or that has text after the rule, makes the file invalid; a footer that does not start with a line feed is taken as no rule. The programs `date` and `logs`, the real-time clock driver, the time service, the command-line library and the FAT file system libraries use it.

## Log lines: logview

`mikros-logview` makes the lines of the console's log view. `line(timestamp, app_id, message)` writes `[<seconds>.<microseconds>] <app_id>: <message>`, the time as the monotonic nanoseconds divided out to seconds and a six-digit fraction (a negative time is 0), and each control character of the app ID and the message as `?`, so that a line stays one line and holds no escape sequence. `fit(line, cols, columns)` is the longest start of a line that takes at most `cols` columns, where the function `columns` gives the width of each character. `Tail` keeps the most recent lines, at most a maximum, with the sequence number of their records: `push(sequence, line)` takes a line and drops the oldest over the maximum, and leaves out a record that is not newer than the latest taken, so that records read twice show once, and returns whether it took it; `latest()` is the latest sequence number, and `last(n)` the most recent `n` lines, oldest first. The console and the GPU device library use it.

## Invariants

- `glob`, `printf`, `casefold`, `tz` and `logview` make no system calls and keep no state between calls, except the lines of a `Tail`.
- `fold` of a character that has no simple folding is the character.
- `offset_at` is defined for every `i64`: a zone has an offset at any time.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A zone file is refused | It is not TZif version 2 or later, is cut short, has a type index out of range, or its footer rule does not read | `Invalid` | Use a compiled zone file |
| A pattern has an unclosed set | `[` with no `]` | The `[` matches itself | None |
