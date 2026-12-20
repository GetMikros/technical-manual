---
title: Tools that read, select and show text
description: The programs cat, head, tail, tee, cut, grep and less. This page gives the options of each, how it reads its input, the output it writes, its messages and its exit status.
---

## Overview

These programs read text from files or from standard input, and write all of it, a part of it, or the lines that match. The programs that sort, count, translate and make text are on [another page](transforming.md). `cat`, `head`, `tail`, `cut` and `grep` take `-` for standard input and use it when no file is named; `tee` always reads standard input and takes files to write; `less` uses it when no file is named and opens `-` as a file. Their options come from the [argument library](../../lib/commands/cli/index.md), and what all programs share is on the [programs page](../index.md).

## Model

### How input is read

A file is read as bytes, in lines ended by a line feed unless the program says otherwise; a last line with no line feed is written as it is, with no line feed added, by the programs that copy it (`cat`, `head`, `tail`), and with one added by `cut`. Input is not checked to be text: the programs that look at characters (`cut` with `-c`, `grep`, `less`) treat bytes that are not UTF-8 each in its own way, as the sections say. The programs that write many lines stop quietly when standard output is closed (`head`, `tail`, `cut`, `grep` and `sort`), and `cat` reports it.

## The tools

### cat

`cat` copies files, or standard input, to standard output.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `file` | `file` | all the rest | the files to copy, - for standard input |

| Option | Value | Meaning |
|---|---|---|
| `-n`, `--number` |  | number every line |
| `-b`, `--number-nonblank` |  | number the lines that are not empty, over -n |
| `-s`, `--squeeze-blank` |  | write one empty line for several |
| `-A`, `--show-all` |  | as -v, with $ at the end of each line and tabs as ^I |
| `-v`, `--show-nonprinting` |  | show control characters as ^ and bytes above 127 as M- |

**Behavior.** With no option the bytes are copied in chunks of 64 KiB, unchanged. Any option changes to line mode, which keeps the numbering and the squeezing across all the files. `-n` numbers every line, `-b` only the lines that are not empty and wins over `-n`; a number is written right-aligned in 6 columns and followed by a tab. `-s` writes at most one empty line in a row. `-v` writes control characters other than the tab as `^` and the character (the byte 0 as `^@`, 0x7f as `^?`), and bytes from 0x80 as `M-` and the form of the byte without its high bit; `-A` is `-v` and also writes `$` at the end of each line and the tab as `^I`. A last line without a line feed gets neither a line feed nor a `$`.

**Messages** (begin `cat: `): `cannot open PATH: ERROR`, `cannot read OPERAND: ERROR`, `cannot write: ERROR` (also for a closed pipe, which stops `cat` at once). **Exit status.** 0; 1 when a file could not be opened or read, the others still being copied, and when writing failed; 2 for a usage error.

### head

`head` writes the first lines or bytes of each file.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `file` | `file` | all the rest | the files to read, or - for standard input |

| Option | Value | Meaning |
|---|---|---|
| `-n`, `--lines` | `string` | write the first count lines, 10 when absent, or with -count all but the last |
| `-c`, `--bytes` | `string` | write the first size bytes, or with -size all but the last |
| `-q`, `--quiet` |  | write no names above the files |
| `-v`, `--verbose` |  | write the name above each file |

**Behavior.** The count is the last of `-n` and `-c` given, 10 lines by default; a count has the size suffixes (`K` is 1024, `KB` is 1000), so `-n 1K` is 1024 lines. A count that starts with `-` means all but the last that many; a leading `+` is ignored. All but the last lines are held in memory as that many lines, and all but the last bytes as that many bytes. With more than one operand each gets a title `==> NAME <==`, with a blank line before all but the first, and `standard input` as the name for `-`; `-v` always gives titles and wins over `-q`, which gives none.

**Messages** (begin `head: `): `invalid number of lines: X`, `invalid number of bytes: X` (status 2, nothing read), `NAME: ERROR` for a file that cannot be opened or read, and `standard output: ERROR` for a write that failed other than by a closed pipe. **Exit status.** 0; 1 after an error with the others still done, or a failed write; 2 for an invalid count.

### tail

`tail` writes the last lines or bytes of each file, and with `-f` or `-F` goes on writing what is added.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `file` | `file` | all the rest | the files to read, or - for standard input |

| Option | Value | Meaning |
|---|---|---|
| `-n`, `--lines` | `string` | write the last count lines, 10 when absent, or with +count all from that line on |
| `-c`, `--bytes` | `string` | write the last size bytes, or with +size all from that byte on |
| `-q`, `--quiet` |  | write no names above the files |
| `-v`, `--verbose` |  | write the name above each file |
| `-f`, `--follow` |  | keep writing what is added to the files |
| `-F` |  | follow the files by name, also when they are replaced or appear later |
| `--pid` | `int` | with -f or -F, stop after process pid has ended |

**Behavior.** The count is as for `head`: the last of `-n` and `-c`, 10 lines by default; `+N` means from line or byte N on (counting from 1), and `-N` or `N` the last N. A regular file is read from the end: the last bytes by their offset, the last lines by reading back in blocks of 64 KiB, the line feed that ends the file not counting. A pipe, standard input or any file that is not regular is read through, holding the last lines in memory, or the last bytes (compacted when more than twice the count or 64 KiB are held). Titles are as for `head`; with several files a title is written when the file written last is another one.

`-f` runs until it is interrupted, until every followed file has been lost to an error, or, with `--pid`, until that process has ended. Following is done for regular files only (standard input and other files are not followed: `-f` on standard input alone ends with status 0). Each file has a watch on its node for changes of its contents, its attributes and itself; when the process has no watch, or with `-F`, `--pid` or a file with no watch, the program looks again every second, and without any watch it sleeps for a second at a time. A file that becomes shorter writes `NAME: file truncated` and is read again from its start. With `-F` the name is followed: a file that disappears gives `NAME has become inaccessible: ERROR` once, and a file that appears under the name gives `NAME has appeared; following new file`, or `NAME has been replaced; following new file` when the name had a file before, which includes a file that was lost and comes back, and is read from its start. With `--pid` the program ends when that process has ended, as found once a second; without `-f` or `-F` the option is ignored.

**Messages** (begin `tail: `): `invalid number of lines: X`, `invalid number of bytes: X`, `invalid process ID: X` (status 2); `NAME: ERROR` for an open or read failure; `standard output: ERROR` for a failed write; and the messages of following above. **Exit status.** 0; 1 after any open, read or write error (a `-F` operand that did not open yet counts, even if it appears afterwards); 2 for a bad count or process ID.

### tee

`tee` copies standard input to standard output and to each file named.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `file` | `file` | all the rest | the files to write besides standard output |

| Option | Value | Meaning |
|---|---|---|
| `-a`, `--append` |  | add to the files rather than replace them |
| `-i`, `--ignore-interrupts` |  | ignore the interrupt signal |
| `-p` |  | go on when a pipe closes, and name only errors of other outputs |

**Behavior.** With `-i` the interrupt signal is ignored. Each file is created, and truncated unless `-a` was given; a file that cannot be opened is `NAME: ERROR` and is left out. A file called `-` is a file of that name. Standard input is read in chunks of 64 KiB and each chunk is written to every output that is left and flushed. An output that fails is dropped, and its error is written (with `standard output` as the name for standard output) as soon as no output is left, or when the input has ended. A closed pipe stops `tee` at once with status 1 and no message, unless `-p` was given: then that output is dropped quietly, and when none is left `tee` stops reading and exits with status 0.

**Messages** (begin `tee: `): `NAME: ERROR`, `standard input: ERROR`. **Exit status.** 0 when nothing failed; 1 for an open error, a failed output, a read error, or a closed pipe without `-p`.

### cut

`cut` writes the selected bytes, characters or fields of each line.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `file` | `file` | all the rest | the files to cut, or - for standard input |

| Option | Value | Meaning |
|---|---|---|
| `-b`, `--bytes` | `string` | select the bytes of the list |
| `-c`, `--characters` | `string` | select the characters of the list |
| `-f`, `--fields` | `string` | select the fields of the list |
| `-d`, `--delimiter` | `string` | the character between fields, a tab when absent |
| `-s`, `--only-delimited` |  | leave out lines without the delimiter |
| `--complement` |  | select what the list does not |
| `--output-delimiter` | `string` | write this between the fields or ranges written |

**Behavior.** Exactly one of `-b`, `-c` and `-f` is required (`give a list of bytes, characters or fields`, or `give only one list`); `-d` and `-s` go with fields only (`-d and -s apply only to fields`); the delimiter is one character, TAB by default (`the delimiter must be one character, not D`). All are status 2. A list is positions from 1 and ranges separated by commas: `N`, `N-M`, `-M` (from 1 to M), `N-` (to the end); position 0, a range that ends before it starts and an item that is empty are `invalid list L: ...` (`positions are numbers from 1`, `a range ends before it starts`). The positions are sorted and merged, so the output follows the order of the line. Lines are split at line feeds only; a carriage return stays; a last line without a line feed gets one; an empty line is kept. With `-b` each byte is one position, and with `-c` each UTF-8 character, and each byte that is not valid UTF-8 one on its own. With `-f` the line is split at each delimiter; a line that has none is written whole, or dropped with `-s`, an empty line too. `--output-delimiter` is written, with `-b` and `-c`, between selected runs that are not adjacent, and, with `-f`, replaces the delimiter between the fields written. `--complement` selects what the list does not.

**Messages** (begin `cut: `): the errors above, `OPERAND: ERROR` for a file that cannot be opened or read, and `standard output: ERROR`. **Exit status.** 0; 1 for an open, read or write error; 2 for invalid arguments.

### grep

`grep` writes the lines that match a pattern, or counts them, or names the files that have them.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `pattern` | `string` | optional | the pattern, unless -e or -f gives it |
| `file` | `path` | all the rest | the files to search, or - for standard input |

| Option | Value | Meaning |
|---|---|---|
| `-e`, `--regexp` | `string` | a pattern to match |
| `-f`, `--file` | `file` | read patterns from a file, one per line |
| `-E`, `--extended-regexp` |  | patterns are extended regular expressions |
| `-F`, `--fixed-strings` |  | patterns are fixed strings |
| `-i`, `--ignore-case` |  | ignore the case of letters |
| `-v`, `--invert-match` |  | select the lines that do not match |
| `-w`, `--word-regexp` |  | match whole words only |
| `-x`, `--line-regexp` |  | match whole lines only |
| `-c`, `--count` |  | write the number of selected lines of each file |
| `-l`, `--files-with-matches` |  | write the names of the files with selected lines |
| `-L`, `--files-without-match` |  | write the names of the files without selected lines |
| `-n`, `--line-number` |  | write the number of each line |
| `-h`, `--no-filename` |  | never write the names of files |
| `-H`, `--with-filename` |  | write the name of the file of each line |
| `-o`, `--only-matching` |  | write only the matching parts of lines |
| `-q`, `--quiet` |  | write nothing, and stop at the first match |
| `-s`, `--no-messages` |  | say nothing of files that are missing or unreadable |
| `-r`, `--recursive` |  | search folders, without following links in them |
| `-R`, `--dereference-recursive` |  | search folders, following links in them |
| `-A`, `--after-context` | `int` | write lines after each selected line |
| `-B`, `--before-context` | `int` | write lines before each selected line |
| `-C`, `--context` | `int` | write lines around each selected line |
| `--include` | `string` | search only files whose names match |
| `--exclude` | `string` | skip files whose names match |
| `-m`, `--max-count` | `int` | stop after this many selected lines |
| `-z`, `--null-data` |  | lines end with NUL, not line feed |
| `--json` |  | write the selected lines as a JSON array of objects |

**Patterns.** Patterns are the `-e` patterns, each split at line feeds, then those of `-f` files (read whole, one final line feed removed, split at line feeds; a file that cannot be read is `NAME: ERROR` with status 2 at once), and the first operand when neither was given (`missing operand <pattern>`, status 2). No pattern matches nothing, and an empty pattern matches every line. All patterns are alternatives. The syntax is the last of `-F` (fixed strings), `-E` (extended) and the default basic one, which `grep` translates into the syntax of the `regex` library and compiles; Unicode classes and, with `-i`, Unicode case folding are on, and input is matched as bytes, so it need not be UTF-8. A pattern that does not compile is `invalid pattern: WHY`, or the translation's own message, status 2; a count that is not a number is `invalid number for -A: X` (and `-B`, `-C`, `-m`), status 2. Patterns of `-f` are read as lossy UTF-8.

| Syntax | Basic | Extended |
|---|---|---|
| Groups and alternatives | `\(` `\)` and `\|`; a bare `( ) \|` is a literal | `( )` and `\|` |
| Repetition | `*` (literal at the start of a branch), `\+`, `\?`, `\{m,n\}`; a bare `+ ? { }` is a literal | `* + ? {m,n}`; a `{` that is not an interval is a literal |
| Anchors | `^` at the start of the pattern, a group or an alternative, `$` at the end or before `\)` or `\|` | `^` and `$` anywhere |
| Words | `\<`, `\>`, `\b`, `\B`, `\w`, `\W`, `\s`, `\S`, `` \` ``, `\'` | the same |
| Brackets | `[...]` with ranges, `[^...]`, a `]` first, `[:alpha:]` and the 12 classes, `[=c=]` and `[.c.]` of one character; a backslash is a literal inside | the same |
| Back-references `\1` to `\9` | refused: `back-references are not supported` | refused |
| Any other `\c` | the character `c` | the same |

A bracket error is `unmatched [`, `invalid range Z-A`, `invalid character class NAME` or `[.ab.] is not supported: only single characters are`; an interval error is `nothing to repeat before \{` or `invalid interval \{...\}`.

**Behavior.** Each line is matched, and `-v` selects the lines that do not match. `-w` matches whole words (the match is surrounded by non-word characters or the line's ends), `-x` whole lines, and `-x` wins over `-w`. With `-z` lines end with NUL and `.` matches a line feed. `-m N` stops after N selected lines, still writing the trailing context of `-A`; `-m 0` ends at once without reading. An explicit `-A` or `-B` wins over `-C` in any order. Context lines (`-A`, `-B`, `-C`) are written with `-` after the name and number where selected lines have `:`, and a group that is not adjacent to the one before is separated by a line `--` (written even with `-z`, and not between files). `-o` writes each non-empty match on a line of its own, with no context (with `-v` it writes nothing, though the lines still count as selected, so the status is 0); `-c` writes the count, `NAME:N` when a name is shown; `-l` and `-L` write only the names and win over `-c`; `-q` writes nothing and ends the process with status 0 at the first selected line. A name is shown when `-H` was given (which wins over `-h`), or when there are several operands or `-r` with a folder, unless `-h`; with `-n` the line number follows the name. With `--json` the output is one array `[{"path":…,"line":N,"text":…},…]` (one object per match with `-o`), the path as given and the text as lossy UTF-8; `--json` with `-c`, `-l`, `-L`, `-A`, `-B` or `-C` is `--json does not go with -c, -l, -L, -A, -B or -C`, status 2.

**Files.** With no operand `grep` reads standard input, or with `-r` the current folder, its names written without `./`. `-r` walks folders in the order of their names and skips links found inside; `-R` follows them, with no check for a loop. A folder named on the command line is walked only with `-r`, and without it is opened as a file, with whatever error the system gives. `--include` and `--exclude` take wildcards and are applied to the names, also of operands other than standard input. Binary files are not recognized: bytes are written as they are read. Colour is used only on a terminal and never with `--json`.

**Messages** (begin `grep: `): `NAME: ERROR` for a file that cannot be opened or read (`-s` leaves these out and the status stays 2), `standard output: ERROR` for a write error that is not a closed pipe, and the messages above. **Exit status.** 2 when any error occurred (this is checked first), else 0 when a line was selected and 1 when none was; `-q` gives 0 at the first selection even after an error; with `-L` the status follows the lines that were selected, not the names written.

### less

`less` shows a file, or standard input, one screen at a time, on the terminal.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `file` | `file` | optional | the file to show, standard input when none is named |

**Behavior.** The file is opened first (`cannot open PATH: ERROR`, status 1). When standard output is not a terminal (checked with `tcgetattr` on it) the input is copied to it (`cannot copy NAME: ERROR`, status 1; the name of standard input is `(standard input)`). Otherwise `less` switches to the alternate screen, turns off line editing and echo, and handles `SIGWINCH` (the size is read again), `SIGHUP`, `SIGINT` and `SIGTERM` (the program ends); it restores the terminal and the screen when it ends. The rows and columns are those of the window, 80 by 24 when they cannot be read, and the last row is the status row, which shows the name, `NAME (END)` when the input is finished and its end is on the screen, or the search prompt. A thread reads the input in blocks of 4096 bytes, splits it at line feeds, and turns bytes that are not UTF-8 into U+FFFD; it reads only what the screen needs, about two screens beyond the top line, or everything for `G` and for a search that has to look further. All the lines are kept in memory, twice. A line is cut into rows of the window's width, one character to a column (wide and combining characters are not measured), a tab goes to the next multiple of 8, the C0 control characters and DEL are shown as `^` and the character, and other control characters (those of 0x80 to 0x9f too) as U+FFFD.

| Key | Action |
|---|---|
| Space, `f`, Page Down | A page forward, which is the rows less one |
| `b`, Page Up | A page back |
| Enter, `j`, Down | One row forward |
| `k`, Up | One row back |
| `g`, Home | The top |
| `G`, End | The last screen, and then the end of the input as it grows |
| `/` | Starts a search typed on the status row: every key is text (`q` and `n` too), Backspace deletes a character and, on an empty text, cancels, Escape cancels, and Enter searches (with an empty text it repeats the last search) |
| `n`, `N` | The next match forward and back of the text of the last search, a plain substring that is case sensitive |
| `q` | Quits |

A search that finds nothing in finished input shows `Pattern not found`; in unfinished input it waits for more. Any other key clears the message and a pending search.

**Messages** (begin `less: `): `cannot open PATH: ERROR`, `cannot copy NAME: ERROR`, `cannot read NAME: ERROR` (after the screen is restored). **Exit status.** 0; 1 for any of these; 2 for a usage error.
