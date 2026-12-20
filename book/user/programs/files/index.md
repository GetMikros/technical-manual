---
title: Tools that list and inspect files
description: The programs ls, stat, df, du, find, readlink, realpath, basename, dirname and pwd. This page gives the options of each, how it reads files and names, the output it writes and its exit status.
---

## Overview

These programs show what is in the namespace of the process that runs them: the names in a folder, the facts about a file, the space of a volume, and the form of a path. They only read. Their options come from the [argument library](../../lib/commands/cli/index.md), they reach nodes and access lists through the [command library](../../lib/commands/index.md), and what all programs share is on the [programs page](../index.md). The programs that copy, move, remove and make files are on [their own page](changing.md).

## Model

### What is read

A program asks the standard library for the metadata of a path, and, for the programs that show access and lists, opens the node behind it with the file system protocol and asks for its rights and its access lists. Owner IDs are turned into names by the C library, which asks the account service: the user 0 is `system`. Times are written in local time as `YYYY-MM-DD HH:MM`, and in JSON in UTC as `YYYY-MM-DDTHH:MM:SSZ`.

## The tools

### ls

`ls` lists the folders named, or the current folder, and names the files named, in columns, one to a line, in a long form, or as JSON.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `path` | `path` | all the rest | the folders to list and files to name |

| Option | Value | Meaning |
|---|---|---|
| `-a`, `--all` |  | show entries whose names start with a dot, and . and .. |
| `-A`, `--almost-all` |  | show entries whose names start with a dot |
| `-d`, `--directory` |  | show folders themselves, not their entries |
| `-R`, `--recursive` |  | list the folders inside, too |
| `-1` |  | one entry per line |
| `-r`, `--reverse` |  | reverse the order |
| `-t` |  | order by modified time, newest first |
| `-S` |  | order by size, largest first |
| `-F`, `--classify` |  | mark folders with /, links with @ and sockets with = |
| `-i`, `--inode` |  | show inode numbers |
| `-h`, `--human-readable` |  | show sizes with K, M and G |
| `-l` |  | long lines: type, access, size, modified time and name |
| `--json` |  | write the entries as a JSON array of objects |

**Behavior.** With no operand `ls` lists `.`. Each operand is looked at through links, else as the link itself, and when both fail it is `cannot access OPERAND: ERROR`. The files are shown first, then the folders; the folders go on a stack that is ordered by path, so they are listed in the order of their paths and not in the order given. With `-R` the subfolders are listed after the folder, depth first, `.` and `..` left out. A heading `PATH:` is written when several operands were given or with `-R`, and a blank line separates the groups. With `-a` the names `.` and `..` are added to a folder's entries, and with `-A` the names that start with a dot are shown without them; `-a` wins over `-A`. The entries of a folder are in the order of their names, or with `-t` by modified time, newest first, or with `-S` by size, largest first; `-t` wins over `-S`, and `-r` reverses what is chosen. The files that are named as operands are shown in the order given. The output is built in memory and written once at the end.

In the long form (`-l`) a line has the type letter (`-` for a file, `d`, `l` for a link, `s`), the access as `rwx` or `???` when it cannot be read, a `+` after it when the node has an extended access list and a space otherwise, the size right-aligned (with `-h` in units of 1024 as `K`, `M` and `G`), the modified time, the name, and for a link ` -> TARGET`. `-i` puts the inode before the name, `-F` adds a mark (`/` for a folder, `@` for a link, `=` for a socket). The short form puts the names in columns that read down, two spaces apart, as wide as the terminal (80 when its size cannot be read); when the output is not a terminal, each name is on a line of its own. The JSON form is one flat array of objects, for every entry of every operand and folder, with `name`, `type`, `size`, `modified` (UTC), `access` (a string or `null`) and `acl` (a boolean); a name is only the entry's name, so that under `-R` or with several operands the folder of an entry is not in the array. The options `-l`, `-1`, `-i`, `-F` and `-h` have no effect with `--json`. A pipe, a character device and a block device show as files.

**Messages** (begin `ls: `): `cannot access OPERAND: ERROR`, `cannot access PATH: ERROR`, `cannot open folder PATH: ERROR`, `reading PATH: ERROR`. **Exit status.** 0; 1 when anything could not be read or written, the rest still being listed; 2 for a usage error.

### stat

`stat` shows the facts about each path: type, sizes, inode, links, access, owner, stored mode, times and access lists.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `path` | `path` | all the rest | the files and folders to show |

| Option | Value | Meaning |
|---|---|---|
| `-L`, `--dereference` |  | follow links |
| `-c`, `--format` | `string` | write only <format>, with %n, %s, %F, %i, %h, %U, %a, %y and %Y |
| `--json` |  | write the facts as a JSON array of objects |

**Behavior.** For each operand `stat` takes the metadata of the path itself, or of what a link points to with `-L`, and opens the node to read its access, its access list and, for a folder only, its default list. An operand that cannot be looked at is `cannot stat PATH: ERROR`, is skipped, and makes the status 1. The text form is a block of labelled lines, the labels right-aligned in a width of 8, operands separated by a blank line:

| Label | Value |
|---|---|
| Name | The path, with ` -> TARGET` for a link |
| Type | The kind; a pipe or a device shows as a file |
| Size | The size in bytes |
| Space | The blocks times 512 |
| Inode, Links | The numbers |
| Access | The rights as `rwx`, or `-` when unknown |
| Owner | The name; `system` for 0; the number when it has no name |
| Mode | `%04o (stored, for compatibility only)` |
| Created | The creation time, or `-` |
| Modified, Accessed, Changed | Local time |
| ACL | One entry on each line, `owner`, `user:NAME`, `app:ID`, `group`, `mask`, `other` or `unknown:N` and `:rwx`; the first line has the label and the others are indented; `-` when there is none |
| Default | The default list, for folders only |

With `-c FORMAT` each operand is one line of the format, in which `%n` is the name, `%s` the size, `%F` the type, `%i` the inode, `%h` the links, `%U` the owner, `%a` the access as `rwx` (`-` when it is unknown), `%y` the modified time in local time, `%Y` the modified time in seconds and `%%` a percent sign; an unknown directive and a final lone `%` stay as they are. With `--json` the output is an array of objects with `name`, `target`, `type`, `size`, `space`, `inode`, `links`, `access`, `owner`, `stored_mode` (a string of four octal digits), `created` (UTC, or `null` when the file system has none), `modified`, `accessed` and `changed` (UTC), `acl` and `default_acl` (arrays of strings or `null`). `--json` wins over `-c`, and `-c` over the text.

**Exit status.** 0 when every operand could be looked at; 1 when any could not, the others still being shown (a JSON array leaves out an operand that failed); 2 for a usage error.

### df

`df` lists volumes: with no operand each entry of the namespace, and with operands the volume that holds each path.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `path` | `path` | all the rest | show the volumes that hold these paths |

| Option | Value | Meaning |
|---|---|---|
| `-h`, `--human-readable` |  | show sizes with K, M and G |
| `-T`, `--print-type` |  | show the file system type, which is always shown |
| `--json` |  | write the volumes as a JSON array of objects |

**Behavior.** Without operands `df` asks each namespace entry for its file system with the file system protocol; an entry that cannot be asked is left out silently, a volume of size 0 is dropped, and a volume that is the same as one listed before (all its facts equal, the free space included) is listed once. With operands, each path is made absolute (links are not resolved), its device is read, and the path's node is asked; `df` then climbs to the parents as long as they are on the same device and describe the same volume (the kind, the identifier, the label, the size and the read-only flag, but not the free space), and reports the highest such folder as the volume's path. The text form is a header `PATH TYPE LABEL ID 1K-BLOCKS USED FREE READ-ONLY` (`SIZE` for `1K-BLOCKS` with `-h`), aligned in columns with the sizes on the right, `-` for an empty cell, the sizes in blocks of 1024 bytes rounded up, `USED` being the size less the free space, and `READ-ONLY` as `yes` or `no`. With `--json` one line `[{...}]` has `path`, `type`, `label`, `type`, `label` and `id` (`null` when empty), `size`, `used` and `free` in bytes and `read_only`; `-h` is ignored. `-T` is accepted and has no effect. The output is written even after an error.

**Messages** (begin `df: `): `cannot list the namespace: ERROR`, `PATH: REASON`. **Exit status.** 0; 1 after any error, the output still written; 2 for a usage error.

### du

`du` shows the space that each operand and the folders below it use, counting each file once.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `path` | `path` | all the rest | the files and folders to measure, or the current folder |

| Option | Value | Meaning |
|---|---|---|
| `-a`, `--all` |  | show files too, not only folders |
| `-s`, `--summarize` |  | show only a total for each path |
| `-c`, `--total` |  | show a grand total at the end |
| `-h`, `--human-readable` |  | show sizes with K, M and G |
| `-d`, `--max-depth` | `int` | show folders at most <depth> below each path |
| `--apparent-size` |  | count the sizes of the files, not the space they use |
| `-k` |  | show sizes in units of 1024 bytes, as without options |
| `-m` |  | show sizes in units of 1024 * 1024 bytes |
| `--json` |  | write the paths as a JSON array of objects |

**Behavior.** The options are checked first: `invalid depth D`, `-s and -a cannot be given together` and `-s and -d cannot be given together` (a `-d` other than 0) are errors with status 2. Operands default to `.`. Each operand is measured without following links: a path that was seen before (the same device and inode) adds nothing and shows nothing, which is how a hard link counts once. The size of a node is the space that it uses, its blocks times 512, or with `--apparent-size` its size in bytes; a folder counts its own space and that of its entries, which are read in the order of their names (an empty folder shows its own blocks), and a folder's line comes after those of its entries. A line is shown for a folder, for a file with `-a`, and for the operand itself, down to the depth `-d` allows (`-s` is depth 0). The line is `SIZE`, a tab, and the path; the size is in units of 1 KiB rounded up, of 1 MiB with `-m`, or human with `-h`; `-h` wins over `-m`, and `-k` has no effect. `-c` adds a line `total`. With `--json` the output is one array `[{"path":…,"size":N}]` in bytes, with `-c` a last object with the path `total`; `-h` and `-m` are ignored. A link is counted at its own size and not followed, and mount points are not specially treated.

**Messages** (begin `du: `): `cannot access PATH: ERROR`, `cannot read folder PATH: ERROR`, `reading PATH: ERROR`, and the option errors above. **Exit status.** 0; 1 after any error, the rest being still measured; 2 for the option errors.

### find

`find` walks the folders named, or `.`, and for each entry for which its expression is true writes the path, or does what the expression says.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `path` | `path` | all the rest | the folders to walk, or the current one |

| Option | Value | Meaning |
|---|---|---|
| `-L` |  | follow links, before the paths |
| `--json` |  | write the entries as a JSON array of objects |

**Command line.** The arguments are read in this order: the options `-L` (follow links) and `--`, then the paths, which are the words up to the first word that starts with `-` or is `!` or `(`, then the expression. `--json` and `--color VALUE` are taken anywhere that is not inside `-exec` or a value. An option `-L` after the first path is `unknown primary -L`, and a path that starts with `-` cannot be given, `--` or not.

**The expression.** An expression is made of tests and actions, which are joined by `-a` (and, also by writing them one after the other), `-o` (or) and `!` or `-not`, with `(` and `)` to group. `-o` binds loosest, then `and`, then `!`. A test that is false ends the evaluation of the `and` that holds it. When the expression has no action (`-print`, `-print0`, `-delete` or `-exec`), `-print` is added with `and`; an action anywhere in the expression, also under `!` or `-o`, suppresses that.

| Primary | Meaning |
|---|---|
| `-name PATTERN`, `-iname PATTERN` | The last component of the path matches the pattern (for a start path, the last component of the operand); `-iname` ignores case, folding each character itself and not through the case folding library |
| `-path PATTERN` | The path as it was written matches the pattern |
| `-type f`, `d`, `l`, `s` | A file, folder, link or socket; any other kind matches none; with `-L` a link to a folder is a folder |
| `-size [+\|-]N[UNIT]` | The size in bytes, rounded up to units (the units of `size::parse`; none means bytes): exactly N, with `+` more, with `-` less |
| `-mtime [+\|-]N`, `-mmin [+\|-]N` | The age of the modified time in whole days or minutes (floor division) |
| `-newer FILE` | The modified time, to the nanosecond, is later than that of FILE |
| `-empty` | A file of size 0, or a folder with no entry; other kinds are false |
| `-maxdepth N`, `-mindepth N` | Set the walk's limits; always true |
| `-print`, `-print0` | Write the path and a line feed, or a NUL |
| `-delete` | Remove a folder with `remove_dir` and anything else with `remove_file`; the path `.` is never removed; true when the removal worked |
| `-exec COMMAND ;` | Run the command, with `{}` in every word replaced by the path (the command's name included); true when the command exits with 0 |
| `-exec COMMAND {} +` | Collect the paths and run the command once for each batch, with the paths after it; a batch is run when it holds 64 KiB of path bytes and at the end; always true |

A pattern is a shell wildcard that `find` matches itself: `*` and `?` also match `/` and a leading dot, `\` makes the next character literal, and `[...]` takes ranges, `!` or `^` to negate, and the classes `[:alpha:]` and the like. A word after `-name`, `-path` and the other primaries that take a value is the value, even if it starts with `-`.

**The walk.** For each start path the entry is looked at (through a link only with `-L`; a dangling link with `-L` is then looked at itself). Tests and actions apply only at a depth of `-mindepth` or more, and a folder is entered only when its depth is below `-maxdepth`. A folder is visited before its entries, and with `-delete` after them, and its entries in the order of their names. With `-L` a folder whose device and inode is that of one of its ancestors is `PATH is inside itself through a link` and is not entered (the entry itself is still tested and written; the check is not made for an inode of 0).

**Output.** Each path is written with a line feed (`-print`) or a NUL (`-print0`), in colour on a terminal. With `--json` nothing is written during the walk, and at the end an array of objects `{"path":…,"type":"file|folder|link|socket|other","size":N,"modified":"UTC time"}`; `-print0` writes no NUL then, and the output of `-exec` comes before the array.

**Messages** (begin `find: `): of the walk, `cannot access PATH: ERROR`, `cannot read folder PATH: ERROR`, `reading PATH: ERROR`, `PATH is inside itself through a link`, `cannot delete PATH: ERROR`, `cannot run COMMAND: ERROR`; of the expression, `unknown primary WORD`, `paths must come before the expression: WORD`, `unexpected WORD`, `WORD needs a value`, `invalid value VALUE for WORD`, `invalid value VALUE for -type: f, d, l or s`, `invalid value VALUE for -size`, `-exec needs a ; or {} + at its end`, `-exec needs a command`, `( has no )`, `( ) holds no expression`, `unexpected )`, `WORD needs an expression before it`, `WORD needs an expression after it` and `an expression is missing`. A path given to `-newer` that cannot be read is `cannot access FILE: ERROR` and ends the run with status 1 before the walk.

**Exit status.** 0; 1 for a failure of the walk, of an action or of a write, for a batch that failed, and for a `-newer` file that cannot be read; 2 for an error in the arguments or the expression. A `-exec COMMAND ;` that exits with another status than 0 is false and does not change the exit status; a command that cannot be started does.

### readlink

`readlink` writes the target of each link; with `-f`, `-e` or `-m` it writes each path made absolute with its links resolved.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `path` | `path` | all the rest | the links to read |

| Option | Value | Meaning |
|---|---|---|
| `-f`, `--canonicalize` |  | write the path resolved; all but the last component must exist |
| `-e`, `--canonicalize-existing` |  | write the path resolved; every component must exist |
| `-m`, `--canonicalize-missing` |  | write the path resolved; any component may be missing |
| `-n`, `--no-newline` |  | write no newline after a single target |
| `-z`, `--zero` |  | end each target with NUL, not a newline |

**Behavior.** The last of `-f`, `-e` and `-m` decides the mode. The default reads the target of the link one level, and for a path that exists and is not a link the message is `OPERAND: not a link`. The other modes resolve from the current folder: the whole path is resolved if it exists, and with `-e` it must; otherwise the longest existing prefix is resolved and the rest is appended (a `.` dropped and a `..` taken by its names), in the mode `-m`, or when the rest is the one last component that is missing. A dangling link as the last component gives the path of the link itself. Names are written with a line feed, or with a NUL under `-z`; `-n` leaves out the line feed of a single path, and with several paths writes the warning `ignoring -n with several paths` before the output and keeps the line feeds; `-z` wins over `-n`.

**Messages** (begin `readlink: `): `OPERAND: not a link`, `OPERAND: ERROR`, `OPERAND: cannot read the current folder: ERROR`. **Exit status.** 0; 1 when an operand failed, the others still being written; 2 for a usage error.

### realpath

`realpath` writes each path made absolute, with its links, `.` and `..` resolved; with `-s` links are not resolved.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `path` | `path` | all the rest | the paths to resolve |

| Option | Value | Meaning |
|---|---|---|
| `-e`, `--canonicalize-existing` |  | fail unless every component exists |
| `-m`, `--canonicalize-missing` |  | let any component be missing |
| `-s`, `--strip` |  | do not resolve links, only . and .. |
| `-z`, `--zero` |  | end each path with NUL, not a newline |
| `--relative-to` | `folder` | write the paths relative to this folder |

**Behavior.** The current folder is read first (`cannot read the current folder: ERROR`, status 1, nothing written). The last of `-e` and `-m` decides the mode; the default needs the parent of the last component to exist, `-e` needs the whole path to exist and `-m` needs nothing. With `-s` links are not resolved: the path is worked out by its names alone, and then, as in the other modes, the parent is looked at (the path itself with `-e`): a regular file as a parent passes. `--relative-to FOLDER` is resolved first in the same way and each result is written relative to it, with `..` for each component of the folder that is left and `.` when the two are equal; a folder that cannot be resolved is `FOLDER: ERROR`, status 1, before any output. The ending is a line feed or, with `-z`, a NUL.

**Messages** (begin `realpath: `): `OPERAND: ERROR`, `FOLDER: ERROR`, `cannot read the current folder: ERROR`. **Exit status.** 0; 1 for any error or a failed write, the other operands being still done; 2 for a usage error.

### basename

`basename` writes the last component of each name, without a suffix if one is named.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `name` | `path` | required | the name to strip |
| `suffix` | `string` | all the rest | a suffix to remove, or with -a or -s more names |

| Option | Value | Meaning |
|---|---|---|
| `-a`, `--multiple` |  | take every operand as a name |
| `-s`, `--suffix` | `string` | remove this suffix from every name; implies -a |
| `-z`, `--zero` |  | end each name with NUL, not a newline |

**Behavior.** Without `-a` and `-s` there are one or two operands, the second being the suffix, and a third is `unexpected argument X`; with `-a` or `-s` every operand is a name, and the value of `-s` is the suffix of all. A name is cut by the rules of POSIX: an empty name gives an empty line, trailing slashes are dropped, a name of slashes only gives `/`. The suffix is removed only when it is not empty, is not the whole component and the component ends with it. All the text is made before anything is written. The ending is a line feed or, with `-z`, a NUL.

**Messages** (begin `basename: `): `unexpected argument X`, `writing the names: ERROR`. **Exit status.** 0; 1 for a failed write; 2 for a usage error.

### dirname

`dirname` writes each name without its last component, as POSIX defines.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `name` | `path` | all the rest | the names whose folders to write |

| Option | Value | Meaning |
|---|---|---|
| `-z`, `--zero` |  | end each folder with NUL, not a newline |

**Behavior.** For each name: trailing slashes are dropped; a name of slashes, or one level below `/`, gives `/`; a name with no slash, and an empty one, gives `.`. It looks at no file. The ending is a line feed or a NUL under `-z`.

**Messages** (begin `dirname: `): `writing the folders: ERROR`. **Exit status.** 0; 1 for a failed write; 2 for a usage error.

### pwd

`pwd` writes the path of the current folder.

| Option | Value | Meaning |
|---|---|---|
| `-L`, `--logical` |  | write $PWD when it names the current folder (the default) |
| `-P`, `--physical` |  | write the current folder with its links resolved |

**Behavior.** The last of `-L` and `-P` wins. With `-P`, or when `-L` finds nothing it can use, the path is the canonical one. With `-L`, the value of the environment variable `PWD` is used when it is absolute with no `.` or `..` component and either equals the current folder as the standard library gives it, or names a folder that has the same device and inode as the current folder. A `PWD` with a doubled or trailing slash passes and is written as it is. The path is written in the colour of a folder, with a line feed.

**Messages** (begin `pwd: `): `cannot resolve the current folder: ERROR`, `writing the folder: ERROR`. **Exit status.** 0; 1 for either error; 2 for a usage error.
