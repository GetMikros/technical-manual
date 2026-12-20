---
title: Tools that sort, count, translate and make text
description: The programs sort, uniq, tr, wc, seq, printf, echo, yes and base64. This page gives the options of each, how it reads and writes text, its messages and its exit status.
---

## Overview

These programs order lines, count them, translate characters, make numbers and text, and encode bytes. The programs that read, select and show text are on [another page](index.md). `sort`, `uniq`, `wc` and `base64` read standard input when no file is named and take `-` for it; `tr` always reads standard input and takes only sets; `seq`, `printf`, `echo` and `yes` read none. Their options come from the [argument library](../../lib/commands/cli/index.md), `printf` and `seq` use the [number conversions](../../lib/text/index.md#number-conversions-printf), and what all programs share is on the [programs page](../index.md).

## The tools

### sort

`sort` sorts the lines of all its inputs together, or checks that they are sorted.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `file` | `file` | all the rest | the files to sort, or - for standard input |

| Option | Value | Meaning |
|---|---|---|
| `-n`, `--numeric-sort` |  | compare as decimal numbers |
| `-h`, `--human-numeric-sort` |  | compare as sizes, such as 2K and 1G |
| `-V`, `--version-sort` |  | compare as version numbers |
| `-r`, `--reverse` |  | reverse the order |
| `-u`, `--unique` |  | write only the first of equal lines |
| `-f`, `--ignore-case` |  | compare without regard to case |
| `-b`, `--ignore-leading-blanks` |  | ignore blanks at the start of keys |
| `-s`, `--stable` |  | keep equal lines in their order |
| `-m`, `--merge` |  | merge files that are already sorted |
| `-c`, `--check` |  | check that the input is sorted |
| `-k`, `--key` | `string` | compare by a key: field[.char][options][,field[.char][options]] |
| `-t`, `--field-separator` | `string` | the character between fields, blanks when absent |
| `-o`, `--output` | `file` | write to this file |
| `-z`, `--zero-terminated` |  | lines end with a NUL byte |

**Behavior.** All the files are read into memory first; one that cannot be opened or read is `NAME: ERROR`, makes the status 1, and the others are still read. Lines end at a line feed, or at a NUL with `-z`; a last line without its terminator is given one. The sort is stable (`sort_by`); `-m` does not merge, it sorts everything. A line is compared by its keys, then, unless `-s` or `-u` is given, by the whole line as bytes (reversed under `-r`). `-u` keeps the first line of each run of equal keys.

With `-n` a key that is not a number counts as 0 and two equal numbers (`2.5` and `2.50`) are equal, so that they fall back to the whole line. With `-V` names are compared as versions: digits as numbers, names that start with a dot first, suffixes such as `.tar.gz` ignored.

A key is `F[.C][OPTIONS][,F[.C][OPTIONS]]`: fields and characters count from 1 (the end character may be 0), the options are `b f h n r V`. Options of a key apply to it alone, and a key that has any ignores the global options; a key without options takes the global `-b -f -h -n -r -V`. A bad key is `invalid key KEY: WHY`, status 2, with the reasons `unknown option X`, `a field is a number`, `a character is a number`, `fields and characters count from 1`. Fields are split at the separator `-t`, one character (`the separator must be one character, not T`, status 2; `\0` is NUL), or by default where blanks start, the blanks belonging to the field that they lead (`-b` skips them).

The comparison is chosen in this order: `-n` (a number: a sign, whole digits and a fraction, no exponent or separators), then `-h` (a number with a sign and a power letter `K M G T P E Z Y`, the first letter only, `k` as `K`, no `B`), then `-V` (version order), then `-f` (letters taken as upper case), then the bytes of the text, which for UTF-8 is the order of code points. `-r` reverses the result.

With `-c` the input must be one file (`-c checks one file`, status 2): the first line out of order is written as `NAME:N: disorder: LINE` with status 1, and sorted input gives 0; with `-u` an equal key is out of order too; `-o` is ignored. `-o PATH` writes the result after all the input is read, truncating the file (`PATH: ERROR`, status 1). A closed pipe on standard output is silent and gives status 1.

**Exit status.** 0; 1 for an input or output error; 2 for invalid arguments or keys.

### uniq

`uniq` writes each run of equal adjacent lines once.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `input` | `file` | optional | the file to read, or - for standard input |
| `output` | `file` | optional | the file to write, standard output when absent |

| Option | Value | Meaning |
|---|---|---|
| `-c`, `--count` |  | put how often each line occurs before it |
| `-d`, `--repeated` |  | write only lines that occur more than once |
| `-u`, `--unique` |  | write only lines that occur once |
| `-i`, `--ignore-case` |  | compare without regard to case |
| `-f`, `--skip-fields` | `int` | do not compare the first fields |
| `-s`, `--skip-chars` | `int` | do not compare the first characters |
| `-w`, `--check-chars` | `int` | compare at most this many characters |
| `-z`, `--zero-terminated` |  | lines end with a NUL byte |

**Behavior.** Input is `-` or standard input, output `-` or standard output (the output is created after the input is opened, so naming the input as the output destroys it). Lines end at a line feed, or at NUL with `-z`, and the last may lack it; every line is written with a terminator. Two lines are equal when their keys are: the line with the first `-f` fields skipped (a field is blanks, space or tab, and then non-blanks), then `-s` characters skipped, then at most `-w` characters taken; with `-i` the key is read in lower case where the text is UTF-8. The line written is the first of the run, not the key. `-c` puts the count before it as `COUNT ` right-aligned in 7 columns; `-d` shows only the runs of more than one line, `-u` only the runs of one; both together show nothing; `-c` goes with either.

**Messages** (begin `uniq: `): `invalid number TEXT for -f` (or `-s`, `-w`), status 2; `PATH: ERROR` for a file that cannot be opened or created; `INPUT: ERROR` for a read error (the run pending is still written); `NAME: ERROR` for a write error, with `standard output` for standard output (a closed pipe is silent). **Exit status.** 0; 1 for any I/O error, which stops the program; 2 for invalid arguments.

### tr

`tr` copies standard input to standard output, translating, deleting or squeezing characters.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `set1` | `string` | required | the characters to find |
| `set2` | `string` | optional | the characters to put in their place |

| Option | Value | Meaning |
|---|---|---|
| `-c`, `--complement` |  | use the characters not in set1 |
| `-d`, `--delete` |  | delete the characters of set1 |
| `-s`, `--squeeze-repeats` |  | write a run of one character of the last set once |

**Behavior.** Input is read in blocks of 64 KiB as bytes and decoded as UTF-8 across the blocks; bytes that are not valid UTF-8 are copied unchanged and end a squeeze. A set is a list of characters, ranges `a-z` (not backwards), the escapes `\a \b \f \n \r \t \v`, `\\` and `\NNN` (one to three octal digits, up to `\377`), and, for any other `\c`, the character `c` (there is no `\x`); the classes `[:alpha:]`, `[:digit:]` and the other ASCII classes; the equivalence `[=c=]`; and, in the second set only, the repeat `[c*N]` (N decimal, or octal with a leading 0) and the fill `[c*]`, of which one is allowed. A `[` that starts none of these is itself. In a translation set1 keeps its written order, and a character that is in it twice takes the last mapping; the sets of `-d`, `-s` and the complement are sorted and have no duplicates.

| Mode | Behavior |
|---|---|
| Translate | The character at an index of set1 becomes the one at that index of set2; when set2 is shorter its last character repeats. A class in set2 other than `upper` and `lower` is refused. |
| `-c` | The complement of set1, mapped by the rank of the character among those not in set1, and a short set2 repeating its last character |
| `-d` | Deletes the characters of set1 (of its complement with `-c`); with a second set it is an error unless `-s` is also given |
| `-s` | Squeezes each run of a character of set2 to one; `-d -s` needs set2 (`missing set2, the characters to squeeze`) and squeezes it; `-s` alone with no set2 squeezes set1 |

**Messages** (begin `tr: `, status 2 for all that come from the sets and the options): `unexpected argument X: only one set is deleted`, `missing set2, the characters to squeeze`, `missing set2, the characters to put in place`, `set2 must not be empty`, `set1 takes no repeats [c*n]`, `set2 takes at most one [c*]`, `set2 of a translation takes only the classes upper and lower`, `invalid character class NAME`, `invalid repeat count DIGITS`, `the range A-B runs backwards`; `standard input: ERROR` and `standard output: ERROR` for I/O errors, status 1. A repeat `[c*0]` fills like `[c*]`.

### wc

`wc` counts the lines, words, characters, bytes and the longest line of each file.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `file` | `file` | all the rest | the files to count, or - for standard input |

| Option | Value | Meaning |
|---|---|---|
| `-l`, `--lines` |  | count lines |
| `-w`, `--words` |  | count words |
| `-m`, `--chars` |  | count characters |
| `-c`, `--bytes` |  | count bytes |
| `-L`, `--max-line-length` |  | show the width of the longest line |
| `--json` |  | write the counts as a JSON array of objects |

**Behavior.** Input is read in blocks of 64 KiB and decoded as UTF-8 across them. Lines are the line feeds, so an unterminated last line adds to the words and characters but not to the lines. A word is a run of characters that are not Unicode white space, except that U+00A0, U+2007 and U+202F are not separators; bytes that are not valid UTF-8 start or continue a word and are not characters. The width of the longest line counts a tab as going to the next multiple of 8, a carriage return or form feed as ending the line, other control characters as 0, and each byte that is not valid UTF-8 as 1. The counts are written in the order lines, words, characters, bytes, longest (by default lines, words and bytes), each right-aligned to the width of the largest number of all the rows, one space apart, then the name; standard input with no operand has no name. A row `total` follows when there are several operands, the sum of those that succeeded, with the maximum for the longest line; it is written even when only one operand succeeded. Nothing is written until all inputs are read. With `--json` one line `[{"path":…,"lines":N,"words":N,"bytes":N,"characters":N}]` is written, with no total and no longest line, and the count options are ignored; the path of standard input is `-`.

**Messages** (begin `wc: `): `OPERAND: ERROR`, `standard output: ERROR`. **Exit status.** 0; 1 when an operand failed or the output did, the others still being counted; 2 for invalid arguments.

### seq

`seq` writes the numbers from the first to the last, a step apart.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `first` | `string` | optional | the first number, 1 when absent |
| `step` | `string` | optional | the step, 1 when absent |
| `last` | `string` | required | the last number |

| Option | Value | Meaning |
|---|---|---|
| `-s`, `--separator` | `string` | write this between the numbers, not a line feed |
| `-w`, `--equal-width` |  | pad the numbers with zeros to one width |
| `-f`, `--format` | `string` | write each number by this printf format, such as %.2f |

**Behavior.** One operand is the last, two are the first and the last, three the first, the step and the last; the first and the step are 1 when left out. A number is read as a decimal with a sign, a fraction and an exponent, or `inf` and `infinity`; NaN is refused; an operand that starts with `-` and then has a digit, a dot and a digit, or `inf` is a negative number, not an option. When all operands are whole numbers and no `-f` was given the numbers are `i128` and the loop ends at the last or at an overflow; `-w` pads them with zeros to the length of the longer of the first and the last. Otherwise the values are floating point, each computed as the first plus the index times the step, and written with `-f`, or with as many decimals as the first and the step have, or, when an operand has an exponent, every value as `%g` (so `seq 1e6` writes `1e+06`); the last value written is one past the last only if its text equals it. `-f FORMAT` is text with exactly one conversion of `e E f F g G` with the flags `- + space # 0 '`, a width and a precision, `%%` being a percent sign; `-w` on the float path pads with zeros to the length of the longer of the formatted first and last, and does nothing on the exponent path. The numbers are separated by a line feed, or by `-s`'s text, and the last is followed by a line feed; an empty sequence (`seq 5 1`) writes nothing. A step of `inf` writes `nan` first.

**Messages** (begin `seq: `, status 2): `invalid floating point argument: 'X'`, `invalid Zero increment value: 'X'`, `-f and -w do not go together`, `format 'F' has too many % directives`, `format 'F' has unknown %C directive`, `format 'F' has no % directive`, `format 'F' ends in %: REST`, `format 'F': hexadecimal floating-point conversions are not supported`; `standard output: ERROR`, status 1. **Exit status.** 0; 1 for a write failure; 2 for invalid arguments.

### printf

`printf` writes its format with the conversions replaced by the next arguments, and again while arguments remain.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `format` | `string` | required | the text to write, with escapes and conversions |
| `argument` | `string` | all the rest | the values that the conversions take |

**Format.** The options end at the first operand. In the format `%%` is a percent sign, and a conversion is `%`, the flags `- + space # 0 '` (the quote is ignored), a width of digits or `*`, a precision of `.` and digits or `.*`, any of `h l L j z t` (ignored) and one of: `d i` (signed), `o u x X` (unsigned), `f F e E g G` (floating point, by the number conversions library), `c` (the first character of the argument), `s` (the argument; the precision cuts bytes), `b` (the argument with the escapes below) and `q` (the argument quoted for the shell). `a` and `A` and any other conversion are errors. A `*` takes the width or precision from an argument, a negative width meaning left alignment and a negative precision none. Padding is spaces only, and for `c`, `s`, `b` and `q` the flags `0` and `+` are ignored; widths and precisions of `s` and `c` count bytes.

The escapes of the format are `\\ \a \b \e \f \n \r \t \v \" \'`; `\c`, which ends all output, no newline following; `\NNN` (one to three octal digits, the leading `0` of `\0NNN` counting as one of them in the format and not in a `%b` argument); `\xHH` (one or two hex digits; none is an error); `\uHHHH` and `\UHHHHHHHH` (exactly 4 or 8 hex digits; a code point that is not valid is an error); an unknown `\z` is written as it is; a final `\` is written as `\`. In an argument of `%b` the escapes are the same, with `\0NNN` allowed, and `\c` ends the output after the padded text. `%q` writes the argument as it is when the shell reads it unquoted, else in single quotes, or double quotes when it holds `'` and none of `" $ ` \ !`, and writes control characters as `$'...'`.

**Arguments.** The format is used again while arguments remain, if a pass used any; a format with no conversion is used once. A missing argument is 0 or the empty text without an error, and extra ones are ignored. A number is read with `0x` as hex, a leading `0` as octal, `'C` or `"C` as the code of the character, an optional sign and leading blanks; a signed value is held in `i64`, an unsigned one in `u64` (a negative wraps). A floating-point value is read from the longest valid prefix, and `inf`, `infinity` and `nan` are accepted.

**Messages** (begin `printf: `): the output is written first, and then the messages: `'ARG': expected a numeric value` (value 0), `'ARG': value not completely converted` (the prefix), `'ARG': value out of range`, which go on; and the fatal `CONV: invalid conversion specification`, `CONV: hexadecimal floating-point conversions are not supported`, `missing hexadecimal number in escape` and `invalid universal character name \uXXXX`, which stop the rest of the format; and `standard output: ERROR` for a failed write. **Exit status.** 0; 1 for any error in an argument, a fatal error or a failed write; 2 for invalid options.

### echo

`echo` writes its operands separated by a space, and a line feed.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `text` | `string` | all the rest | the text to write |

| Option | Value | Meaning |
|---|---|---|
| `-n` |  | write no line feed at the end |
| `-e` |  | read the escapes of the text, such as \n and \t |
| `-E` |  | write backslashes as they are, the default |

**Behavior.** Only the leading arguments that are `-` and then letters of `n`, `e` and `E`, or `--color=auto`, `--color=always` or `--color=never`, are options; the first other argument starts the text, `-` and `--` among them, and a lone `--help` is help (status 0). `-n` leaves out the line feed. The last of `-e` and `-E` decides whether the escapes are read (`-eE` off, `-Ee` on). With `-e` the escapes are `\\ \a \b \e \f \n \r \t \v`, `\c` (ends all output, the line feed too), `\0NNN` (up to three octal digits, a NUL when none), `\xHH` (up to two hex digits, and `\x` alone as it is), any other `\z` as it is, and a final `\` as it is; without `-e` nothing is read. **Messages.** `echo: standard output: ERROR`. **Exit status.** 0; 1 for a write error (a closed pipe is silent).

### yes

`yes` writes its operands, joined by a space, or `y`, on a line, again and again.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `text` | `string` | all the rest | the text of each line, y when there is none |

**Behavior.** The line is made once, repeated to fill a block of at least 8192 bytes, and the block is written until the write fails. Options are read wherever they stand before `--`, so `yes a -n` is an error and `yes -- a -n` is not. A closed pipe ends it with status 0; any other write error is `yes: standard output: ERROR`, status 1.

### base64

`base64` encodes a file or standard input as Base64, or decodes it with `-d`.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `file` | `file` | optional | the file to encode or decode, or - for standard input |

| Option | Value | Meaning |
|---|---|---|
| `-d`, `--decode` |  | decode instead of encoding |
| `-i`, `--ignore-garbage` |  | when decoding, skip bytes that are not of the alphabet |
| `-w`, `--wrap` | `int` | break lines after this many columns, 0 for none |

**Behavior.** `-w` is checked first, also with `-d` where it is not used (`invalid number of columns: VALUE`, status 2). The input file is opened before anything is written. Encoding reads 48 KiB at a time, writes the alphabet `A-Z a-z 0-9 + /` with `=` to fill the last group, and a line feed after every `-w` characters (76 by default, and with 0 none, with no final line feed either); an empty input gives an empty output. Decoding reads 64 KiB at a time, skips line feeds always, and takes any other byte that is not in the alphabet as an error unless `-i` is given. A `=` is accepted only as padding at the end of a group of four, and the groups are decoded each by itself, so that `Zg==Zg==` gives two bytes; the bits that padding leaves are not checked. A group of one to three characters at the end is an error, and what was decoded before it has been written already.

**Messages** (begin `base64: `): `invalid number of columns: VALUE`, `OPERAND: ERROR`, `invalid input`, `standard output: ERROR`. **Exit status.** 0; 1 for an open, read, write or decoding failure; 2 for a bad `-w`.
