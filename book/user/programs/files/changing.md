---
title: Tools that copy, move, remove and make files
description: The programs cp, mv, rm, rmdir, mkdir, ln, touch, chmod, mktemp, sync and dd. This page gives the options of each, what it does, its messages and its exit status.
---

## Overview

These programs create, copy, move, link, remove and change files and folders. They work through the standard library and the C library, and use the [command library](../../lib/commands/index.md) for the nodes behind files, for the sharing of file contents and for access lists. Their options come from the [argument library](../../lib/commands/cli/index.md), and what is common to all programs is on the [programs page](../index.md).

## Model

### Pairing sources and destinations

`cp`, `mv` and `ln` take sources and a destination. With `-t FOLDER` every operand is a source that goes into the folder. With `-T` there are exactly two operands and the second is the destination itself. Otherwise the last operand is the destination, and it is a folder into which the sources go when it names an existing folder or when there are several sources. A source goes to `DESTINATION/NAME` where `NAME` is its last component. `-t` and `-T` together are refused with exit status 2.

### Prompts

A question is written to standard error as `NAME: QUESTION? ` and answered on standard input; an answer that starts with `y` or `Y` is yes, and an empty or other answer is no.

## The tools

### cp

`cp` copies files, symbolic links and, with `-r`, folders, or makes links to them with `-l` (hard) or `-s` (symbolic).

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `path` | `path` | all the rest | the sources, then the target unless -t names it |

| Option | Value | Meaning |
|---|---|---|
| `-r`, `--recursive` |  | copy folders with what they hold |
| `-R` |  | copy folders with what they hold, as -r |
| `-f`, `--force` |  | remove a destination that cannot be opened, and try again |
| `-i`, `--interactive` |  | ask before replacing a destination |
| `-n`, `--no-clobber` |  | never replace a destination |
| `-u`, `--update` |  | copy only over destinations older than their source |
| `-v`, `--verbose` |  | name each file as it is copied |
| `-l`, `--link` |  | make hard links instead of copying |
| `-s`, `--symbolic-link` |  | make symbolic links instead of copying |
| `-t`, `--target-directory` | `folder` | copy every source into this folder |
| `-T`, `--no-target-directory` |  | take the target as the destination, even a folder |
| `-p` |  | keep the times, the mode and the access control lists |
| `-a`, `--archive` |  | as -r -p, copying links as links |
| `--reflink` | `[auto always never]` | share contents where the file system can: auto, always or never |

**Behavior.** The options and the pairing are checked before anything is copied: a conflict of options or a missing destination ends with status 2 and nothing is done, and a target that is not a folder ends with status 1. Then each source is handled in turn. A source is followed through a symbolic link only when the copy is not recursive. A folder that would go into itself is refused. A destination that is the same file as the source is refused. A file is not allowed to replace a folder. `-u` skips a source that is not newer than the destination, `-n` skips an existing destination silently, and `-i` asks first. Of `-n`, `-i` and `-f` the last one given decides.

A file is copied by opening the destination for writing, creating it and truncating it; a destination that is created has the mode of the source, and one that exists keeps its mode unless `-p` was given. Unless `--reflink=never` was given, and when the file is not empty (an empty file never tries), `cp` asks the file system to share the contents with `clone_range`. With `--reflink=auto`, the default, it copies the bytes when sharing does not work; with `--reflink=always` that is the error `cannot share the contents of SOURCE with DESTINATION: ERROR`, which leaves the destination created and truncated. A symbolic link is made again as a link with the same target. A folder is created when it is not there, and its entries are copied in the order of their names. With `-p`, and with `-a`, which is `-r` with `-p`, the copy keeps the mode (to `0o7777`), the access lists, the default list of a folder, and the times of the source.

A link inside a folder is copied as a link whenever the copy is recursive; a link named on the command line is followed unless the copy is recursive. With `-l` or `-s` a link is made instead of a copy; a symbolic link holds the absolute path of the source. An existing destination is removed only with `-f` or after a yes to `-i`: otherwise it is `cannot make the link DESTINATION: ERROR`. `-l` and `-s` together, and `-t` and `-T` together, are refused with status 2.

`-v` writes `SOURCE -> DESTINATION` on standard output for each copy.

**Messages** (all begin `cp: `). Of the plan: `missing destination after FIRST`, `extra operand LAST`, `target FOLDER is not a folder`, `cannot copy SOURCE: it has no name to copy under`. Of the copy: `cannot access PATH: ERROR`, `cannot copy the folder SOURCE into itself, DESTINATION`, `SOURCE and DESTINATION are the same file`, `cannot replace the folder DESTINATION with a file`, `cannot replace DESTINATION, not a folder, with a folder`, `cannot copy the folder SOURCE without -r`, `cannot open SOURCE: ERROR`, `cannot create DESTINATION: ERROR`, `cannot create the folder DESTINATION: ERROR`, `cannot open the folder SOURCE: ERROR`, `cannot read the folder SOURCE: ERROR`, `cannot read the link SOURCE: ERROR`, `cannot make the link DESTINATION: ERROR`, `cannot remove DESTINATION: ERROR`, `cannot share the contents of SOURCE with DESTINATION: ERROR`, `cannot copy SOURCE to DESTINATION: ERROR`, `cannot copy SOURCE: not a file, folder or link`, `cannot keep the mode of DESTINATION: ERROR`, `cannot keep the access control list of DESTINATION: ERROR`, `cannot keep the times of DESTINATION: ERROR` and `not authorized`; and the usage errors `-l and -s cannot be given together` and `-t and -T cannot be given together`; the question is `overwrite DESTINATION`.

**Exit status.** 0 when every source was copied or deliberately skipped (`-n`, `-u` and a declined `-i` skip silently); 1 when any failed, the others being still done; 2 for a conflict of options, a missing destination or an extra operand.

### mv

`mv` renames files and folders to the destination, or moves them into it, and copies and removes them when they lie on another file system.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `path` | `path` | all the rest | the sources, then the target unless -t names it |

| Option | Value | Meaning |
|---|---|---|
| `-f`, `--force` |  | replace destinations without asking |
| `-i`, `--interactive` |  | ask before replacing a destination |
| `-n`, `--no-clobber` |  | never replace a destination |
| `-u`, `--update` |  | move only over destinations older than their source |
| `-v`, `--verbose` |  | name each file as it is moved |
| `-t`, `--target-directory` | `folder` | move every source into this folder |
| `-T`, `--no-target-directory` |  | take the target as the destination, even a folder |

**Behavior.** The pairing and the options are the same as for `cp`. For each pair: a source that cannot be looked at is an error; a destination that is the same file is refused; with `-u` a source that is not newer is skipped unless the destination is a folder; `-n` and `-i` decide as for `cp` (the last of `-f`, `-i` and `-n` wins, and overwriting is the default); a folder into itself is refused. Then `mv` renames. Only when the rename fails because the destination is on another file system, does it go on: it removes what is at the destination (a folder with `remove_dir`, anything else with `remove_file`), copies the source there (links as links, folders by creating the folder and copying the entries in the order that the folder gives them, files by creating the destination new and copying the bytes), keeps the mode, the access lists and the times (a link keeps only its times), and removes the source (with everything below it for a folder).

`-v` writes `renamed SOURCE -> DESTINATION` on standard output after a move.

**Messages** (all begin `mv: `): `cannot access SOURCE: ERROR`, `SOURCE and DESTINATION are the same file`, `cannot move the folder SOURCE into itself, DESTINATION`, `cannot move SOURCE to DESTINATION: ERROR`, `cannot replace DESTINATION: ERROR`, `cannot make the link DESTINATION: ERROR`, `cannot read the link SOURCE: ERROR`, `cannot create the folder DESTINATION: ERROR`, `cannot open the folder SOURCE: ERROR`, `cannot read the folder SOURCE: ERROR`, `cannot open SOURCE: ERROR`, `cannot create DESTINATION: ERROR`, `cannot copy SOURCE to DESTINATION: ERROR`, `cannot copy SOURCE: not a file, folder or link`, `cannot keep the mode of DESTINATION: ERROR`, `cannot keep the access control list of DESTINATION: ERROR`, `cannot keep the times of DESTINATION: ERROR`, `cannot remove SOURCE after copying it: ERROR`, `not authorized`, the plan messages of `cp` (`missing destination after FIRST`, `extra operand LAST`, `target FOLDER is not a folder`, which is status 1) and `cannot move SOURCE: it has no name to move under`, and the question `overwrite DESTINATION`.

**Exit status.** 0; 1 when any pair failed, the others being still done, or when the target is not a folder; 2 for a conflict of options or a missing operand.

**Across file systems.** The destination is removed before the copy, so a failed copy leaves the old destination gone and the source in place. A copy of a folder stops at its first error and leaves what it made.

### rm

`rm` removes files and symbolic links, and folders with `-r` or `-R`, or empty folders with `-d`. It refuses to remove `/`, `/system` and every path under `/system`, except paths strictly below `config`, `state`, `logs`, `tmp` or `boot/efi` (those folders themselves are refused too).

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `path` | `path` | all the rest | the files and folders to remove |

| Option | Value | Meaning |
|---|---|---|
| `-f`, `--force` |  | ignore paths that do not exist and never ask |
| `-i` |  | ask before each removal |
| `-I` |  | ask once before removing more than three paths or recursively |
| `-r`, `--recursive` |  | remove folders and what they hold |
| `-R` |  | the same as -r |
| `-d`, `--dir` |  | remove empty folders |
| `-v`, `--verbose` |  | name each entry removed |

**Behavior.** With no operand, `-f` ends quietly with status 0 and otherwise the error `missing operand <path>...` ends with status 2. `-I` asks once, before anything, when there are more than three operands or the removal is recursive; a no stops everything. For each operand the refusal is checked first: the folders above the last name are resolved through links, and the last name is kept as it is, so that a symbolic link is judged as itself and a path through a link to `/system` is refused. The refusal applies to the operands only, and the entries found below a folder are not checked. A folder without `-r` is `cannot remove PATH: is a folder` unless `-d` was given. With `-r`, `rm` reads the folder, removes each entry without following links, and then removes the folder; `-i` asks `descend into folder` before it enters a folder, `remove folder`, and `remove file` or `remove link` for each. `-f` never asks and ignores an operand that is missing. The last of `-f`, `-i` and `-I` decides all three (`-fi` asks and does not force, `-if` forces and never asks), and an empty answer is no. A declined question is silent and the folder stays.

`-v` writes `removed PATH` and `removed folder PATH` on standard output.

**Messages** (begin `rm: `): `refusing to remove OPERAND: the folders . and .. are not removed`, `refusing to remove OPERAND: it is the root folder`, `refusing to remove OPERAND: it is part of the read-only system version`, `cannot remove OPERAND: ERROR`, `cannot remove PATH: is a folder`, `cannot remove PATH: ERROR` (also for a top folder that cannot be read), `cannot read PATH: ERROR` (a folder below it). The questions are `remove N paths` (with `recursively`), `descend into folder PATH`, `remove folder PATH`, and `remove file PATH` or `remove link PATH`.

**Exit status.** 0; 1 when any removal was refused or failed, the others being still done; 2 for a missing operand without `-f`.

### rmdir

`rmdir` removes empty folders, and with `-p` the folders above each one that the path names, one after the other, from the last to the first.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `folder` | `folder` | all the rest | the empty folders to remove |

| Option | Value | Meaning |
|---|---|---|
| `-p`, `--parents` |  | remove the folders above each one that its path names, too |
| `-v`, `--verbose` |  | name each folder removed |

**Behavior.** Trailing slashes are dropped, and `-p` stops at `/` and at an empty name. The first removal that fails ends that operand (a folder above that is not empty is `cannot remove A: ERROR`) and the next operand is still done. There is no refusal for `/` or `/system`: only a folder that is not empty or is not writable fails. `-v` writes `removed folder PATH` on standard output.

**Messages** (begin `rmdir: `): `cannot remove PATH: ERROR`. **Exit status.** 0; 1 if any removal failed; 2 for a missing operand.

### mkdir

`mkdir` creates folders; `-p` creates the folders above them as needed and does not fail for a folder that is there, and `-m` sets the mode of the last folder.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `folder` | `folder` | all the rest | the folders to create |

| Option | Value | Meaning |
|---|---|---|
| `-p`, `--parents` |  | create the folders above too, and accept folders that exist |
| `-v`, `--verbose` |  | name each folder created |
| `-m`, `--mode` | `string` | the mode, octal or symbolic as chmod takes it, such as 755 or u=rwx,go=rx |

**Behavior.** `-m` is read before anything is made, as an octal number of at most 7777 (any number of digits), or as a symbolic mode, which is applied to 0777 (a class of `u`, `g`, `o` and `a`, an action `+`, `-` or `=`, and `r`, `w`, `x`, `X`, `s` and `t`, or `u`, `g` or `o` to copy; a clause with no class uses the umask, and `X` applies to folders). An invalid mode is `invalid mode TEXT`, status 2, and nothing is made. Without `-p`, each folder is created in turn. With `-p`, the folders are taken from the outermost: one that exists is skipped, and a missing one is created, with the mode only for the last. With `-m`, the mode that was asked for is set after the creation with `set_permissions`, so that it is exact whatever the umask. If a folder cannot be created the chain of that operand stops, and the next operand is still done.

`-v` writes `created folder PATH` on standard output, before the mode is set.

**Messages** (begin `mkdir: `): `invalid mode TEXT`, `cannot create folder PATH: ERROR`, `cannot set the mode of PATH: ERROR`. **Exit status.** 0; 1 for a failure; 2 for an invalid mode or a missing operand. With `-p` and `-m`, a last folder that already exists keeps its mode.

### ln

`ln` makes hard links, or with `-s` symbolic links.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `target` | `path` | all the rest | what to link to, then the link's name or the folder for the links |

| Option | Value | Meaning |
|---|---|---|
| `-s`, `--symbolic` |  | create symbolic links, not hard links |
| `-f`, `--force` |  | remove names that exist |
| `-n`, `--no-dereference` |  | treat a name that is a link to a folder as a file |
| `-r`, `--relative` |  | with -s, make targets relative to the link's folder |
| `-t`, `--target-directory` | `folder` | create the links in this folder |
| `-T`, `--no-target-directory` |  | treat the last operand as the link's name, never as a folder |
| `-v`, `--verbose` |  | name each link created |

**Behavior.** `-r` without `-s` is `-r needs -s`, status 2. The plan: with `-t` every target goes into the folder under its own name (`ln` does not check that the folder is one); with `-T` there are exactly two operands; with one target the name is its last component; with two operands the second is the name unless it is a folder (looked at through a link unless `-n` was given); otherwise the last operand is the folder. For each link `-f` removes an existing name first, refusing a folder and refusing the same file as the target (except for a symbolic link); without `-f` an existing name is an error. A symbolic link holds the target as the operand was written, or with `-r` the path relative to the folder of the link.

`-v` writes `NAME -> TARGET` on standard output.

**Messages** (begin `ln: `): `-r needs -s`, `-t and -T cannot be combined`, `missing operand <target>...`, `missing operand <name>`, `unexpected argument X`, `FOLDER is not a folder`, `cannot overwrite folder NAME`, `TARGET and NAME are the same file`, `cannot remove NAME: ERROR`, `cannot create link NAME -> TARGET: ERROR`. **Exit status.** 0; 1 for a failure, the other links being still done, and a name that is not a folder, with nothing made; 2 for a usage error.

### touch

`touch` creates the files that do not exist and sets their access and modified times, to now or to the time given.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `file` | `file` | all the rest | the files to create or set the times of |

| Option | Value | Meaning |
|---|---|---|
| `-a` |  | set only the access time |
| `-m` |  | set only the modified time |
| `-c`, `--no-create` |  | create no file that does not exist |
| `-d`, `--date` | `string` | use this time: now, yesterday, @seconds or YYYY-MM-DD hh:mm[:ss] [zone] |
| `-t` | `string` | use this local time: [[CC]YY]MMDDhhmm[.ss] |
| `-r`, `--reference` | `file` | use the times of this file |

**Behavior.** At most one of `-d`, `-t` and `-r` may be given (`give only one of -d, -t and -r`, status 2). `-d` takes `now` or `today` (both now), `yesterday` and `tomorrow` (now less or plus 86400 seconds), `@SECONDS`, a date `YYYY-MM-DD` and/or a time `hh:mm[:ss[.fraction]]`, with an optional zone (`Z`, `UTC`, `GMT`, or an offset with `+` or `-` as `hh`, `hh:mm` or `hhmm`); `-t` takes `[[CC]YY]MMDDhhmm[.ss]`, years 69 to 99 being 19xx, in local time; `-r` takes the times of a file (an error, status 1, if it cannot be read, before any file is touched). For each file: when it does not exist and `-c` was given, nothing is done; when it does not exist it is created, through a dangling link as well; then the times are set with `utimensat`, following links. With `-a` the modified time is left alone and with `-m` the access time; the default for each is now.

**Messages** (begin `touch: `): `give only one of -d, -t and -r`, `invalid date TEXT`, `invalid stamp TEXT`, `cannot access FILE: ERROR` (for `-r`), `cannot touch PATH: ERROR`, `cannot touch PATH: the path holds a NUL`, `cannot set the times of PATH: ERROR`. **Exit status.** 0; 1 for any file error or an unreadable `-r` file; 2 for a usage error or a time that does not read.

### chmod

`chmod` sets the stored mode of files and folders. On Mikros only the execute bits of a mode have an effect: access lists decide who may read and write.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `mode` | `string` | required | the mode, octal or symbolic, such as 755, u+x or a-w |
| `path` | `path` | all the rest | the files and folders to change |

| Option | Value | Meaning |
|---|---|---|
| `-R`, `--recursive` |  | change the folders' entries too, leaving links alone |
| `-v`, `--verbose` |  | name each file and its old and new mode |
| `--reference` | `file` | use the mode of <file>, and take no mode |

**Behavior.** The first operand is the mode, an octal number of up to four digits or a symbolic mode as for `mkdir` (a leading `-` is allowed), unless `--reference FILE` is given: then the mode is that of the file, read before any change, every operand is a path, and at least one is still required (`missing operand <mode>` when there is none). Operands are followed through links. With `-R` a folder's mode is set and then its entries, in the order of their names, recursively; links found below are skipped without a word. The new mode is set with `set_permissions`, to `0o7777`. `-v` writes `mode of PATH changed from OLD to NEW` or `mode of PATH kept as MODE`, in four octal digits. At the end, once, when some change left every execute bit as it was, `chmod` writes `only the execute bits of a mode have an effect on Mikros; access control lists decide who may read and write`.

**Messages** (begin `chmod: `): `invalid mode TEXT`, `missing operand <path>...`, `cannot access PATH: ERROR`, `changing the mode of PATH: ERROR`, `cannot open folder PATH: ERROR`, `reading PATH: ERROR`. **Exit status.** 0; 1 for any failure, the others being still done; 2 for a usage error or an invalid mode.

### mktemp

`mktemp` makes an empty file, mode `0600`, or with `-d` a folder, mode `0700`, with a name that is not used, and writes its path.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `template` | `string` | optional | the name to make, ending in at least three X |

| Option | Value | Meaning |
|---|---|---|
| `-d`, `--directory` |  | make a folder, not a file |
| `-u`, `--dry-run` |  | make nothing, only write a name not taken |
| `-q`, `--quiet` |  | say nothing when the file or folder cannot be made |
| `-p`, `--tmpdir` | `folder` | make it in this folder |
| `-t` |  | take the template as a name without folders |
| `--suffix` | `string` | add this after the X of the template |

**Behavior.** The checks come first, in this order, and each failure is `mktemp: ` and the reason with status 2: the suffix has no `/` (`the suffix S has a /`), the template ends in at least three `X` (`the template T does not end in at least 3 X`), with `-t` the template has no `/` (`with -t, the template T must have no /`), and with `-p` it is not absolute (`with -p, the template T must not be absolute`). The default template is `tmp.XXXXXXXXXX`. The folder is the value of `-p` (when `-t` is given too, `-p` is the folder), else `$TMPDIR`, else `/tmp`, when `-t` or `-p` is given or the template has no `/`; a template with a `/` and no `-t` or `-p` is a path of its own. Each trailing `X` becomes a letter or digit of a set of 62 chosen from a hash of the time, the process, a counter and a random state, which is not cryptographic; the suffix follows the `X`s. The program tries at most 1000 names: it creates the file with `create_new` or the folder with a new directory, so that a name that is taken fails and the next is tried; any other error stops at once. With `-u` the program only looks that the name is free and creates nothing. `-q` leaves out the failure message.

**Messages** (begin `mktemp: `): the four above and `cannot make a file from TEMPLATE: ERROR` or `cannot make a folder from TEMPLATE: ERROR`, with the template as it was given, the folder and the suffix included. **Exit status.** 0; 1 when nothing could be made, or the path could not be written; 2 for a bad template or option.

### sync

`sync` asks the file systems to write files and folders to storage.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `path` | `path` | all the rest | the files and folders to sync, or every writable entry |

**Behavior.** With no operand `sync` takes each entry of the namespace for which the process has the right to write and asks its file system to sync it; an entry that cannot be asked for its rights counts as not writable. With operands it opens each (a folder too; `-` is a file name) and syncs it, and does not sync the namespace. **Messages** (begin `sync: `): `cannot list the namespace: ERROR`, `PATH: ERROR`, and for a namespace entry `ROOT: ERROR` with the error in the form of a debugging print. **Exit status.** 0; 1 when anything failed, the others being still done; 2 for a usage error.

### dd

`dd` copies blocks from a file or standard input to a file or standard output, with conversions, and reports the records and the rate on standard error.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `operand` | `string` | all the rest | if=, of=, bs=, ibs=, obs=, count=, skip=, seek=, conv= and status= |

**Operands.** The operands are `NAME=VALUE`: `if` and `of` (files), `ibs`, `obs` and `bs` (sizes; `bs` sets both and overrides them in whatever order), `count`, `skip` and `seek` (numbers of blocks, which take the size suffixes too), `conv` (a list of `noerror`, `sync`, `notrunc` and `fsync`, and no other) and `status` (`none`, `noxfer` or `progress`). A size has the suffixes `K`, `M`, `G` and `T` (powers of 1024) and `KB`, `MB`, `GB` and `TB` (powers of 1000); the defaults are 512 bytes for both blocks. When a key is given twice the last wins, and `conv` accumulates. Errors in the operands are status 2 and nothing is opened: `unknown operand X`, `invalid number in X`, `invalid size in X` (0, or too large), `unknown conversion C` and `invalid status V`.

**Behavior.** The input is opened, then the output, which is created and, unless `conv=notrunc`, cut to `seek` times the output block (and extended with zeros when it was shorter), before the input is skipped. The input skip is a seek for a file and a read and discard for standard input; the output seek is a seek for a file and zeros for standard output. The copy reads blocks of the input block size, retrying when interrupted, and stops at the end or when `count` blocks have been read. A short read counts as a partial record and with `conv=sync` is padded with zeros to a whole block. With `bs`, each block read is written as it is; otherwise the output is gathered into blocks of the output size. A read error with `conv=noerror` on a file that can be positioned writes `error reading INPUT: ERROR`, goes on and ends with status 1; a block that failed is dropped, or with `sync` written as zeros, and in both cases counts toward `count`. Without `noerror` the data that is pending is written and the copy stops with that message. `conv=fsync` syncs the output at the end. After the copy `dd` writes `F+P records in` and `F+P records out` (the whole and the partial records), and then, unless `status=noxfer`, `BYTES bytes[ (HUMAN)] copied, SECONDS s, RATE/s`, with the human size when the count is 1024 or more; `status=none` writes no summary (error messages are still written), and `status=progress` rewrites the last line with a carriage return, at most once a second. An error of opening, skipping or seeking ends without the summary.

**Messages** (begin `dd: `): `cannot open PATH: ERROR`, `cannot skip in INPUT: ERROR`, `cannot seek in OUTPUT: ERROR`, `error reading INPUT: ERROR`, `error writing OUTPUT: ERROR`, `cannot sync OUTPUT: ERROR`. **Exit status.** 0; 1 for any failure, also for a read error that `noerror` passed over; 2 for an error in the operands.
