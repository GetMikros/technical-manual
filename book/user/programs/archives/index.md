---
title: Tools that pack, unpack and sum files
description: The programs tar, zip, unzip, md5sum and sha256sum. This page gives the options of each, the formats they read and write, what they refuse, their messages and their exit status.
---

## Overview

`tar` makes, lists and unpacks tar archives, and `zip` and `unzip` do the same for zip archives. `md5sum` and `sha256sum` write and check sums of files. The programs that unpack, `tar` and `unzip`, put entries into a folder through the [safe extraction library](../../lib/packages/index.md#extracting-safely-extract), so that no name or link of an archive can write outside it, and `unzip` and `zip` read the [central directory](../../lib/packages/index.md#the-zip-reader-zipfile) with the zip reader. The checksum programs share the [checksum core](../../lib/commands/index.md#the-checksum-core-sums), which describes their lines, their check mode and their exit status. Their options come from the [argument library](../../lib/commands/cli/index.md), and what all programs share is on the [programs page](../index.md).

## The tools

### tar

`tar` creates, extracts or lists tar archives. It writes pax archives, reads ustar, pax and GNU archives, and finds gzip by itself when it reads.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `path` | `path` | all the rest | with -c, the files and folders to store; with -x and -t, the entries to take |

| Option | Value | Meaning |
|---|---|---|
| `-c`, `--create` |  | create an archive of the paths |
| `-x`, `--extract` |  | extract every entry, or those named |
| `-t`, `--list` |  | list every entry, or those named |
| `-f`, `--file` | `file` | the archive, - or none for standard input or output |
| `-v`, `--verbose` |  | print each name; with -t, each entry's type, size, modified time and name |
| `-C`, `--directory` | `folder` | create from or extract into this folder |
| `-z`, `--gzip` |  | compress the archive with gzip |
| `-k`, `--keep-old-files` |  | keep existing files, failing the entries that would replace them |
| `--exclude` | `string` | leave out the entries that match the pattern |
| `--json` |  | with -t, write the entries as a JSON array of objects |

**Modes and the archive.** Exactly one of `-c`, `-x` and `-t` is required (`give one of -c, -x and -t`, status 2), and `--json` goes with `-t` only (`--json goes with -t only`); `-c` needs the paths to store (`-c needs the paths to store`). The archive is `-f FILE`, and `-` or no `-f` means standard input or output. A file that is read is unzipped when it starts with the bytes `1f 8b` (several gzip members are read); `-z` compresses what `-c` writes. `-C`, `-k`, `-z` and `--exclude` are accepted in every mode and ignored where they do not apply, with no message. Verbose names are written to standard output, or to standard error when the archive is standard output.

**Creating.** The archive file is created and truncated, and its device and inode are remembered so that it is not stored in itself (`NAME: is the archive, not stored`). Operands are walked in the order given; with `-C DIR` a file is read from `DIR/OPERAND` (an absolute operand is read from its own path) and stored under the operand's name. Of a stored name the leading `/` is removed (with the note `removing the leading / from names`) and everything up to and including the last `..` part (`removing what comes before .. from names`); `.` parts stay. A folder is stored with a trailing `/` and then its entries in the order of their names, a link with its target, a regular file with more than one link as a hard link to the first name stored (that name is noted before the file is opened, so if the open fails later links point to a name that is not in the archive); anything else is `NAME: is not a file, folder or link, not stored`. An entry has the mode (to `0o7777`), the modified time in whole seconds, and the owner and group 0 without names. A file that became shorter while it was read is padded with zeros (`NAME: it became shorter while it was read; N bytes are stored as zeros`) and one that grew is cut at the size seen first. An entry is a ustar header, with a pax extended header `PaxHeaders/NAME`, with the last part of the path as its name cut to 100 bytes, before it when a ustar header cannot hold it: a path of more than 100 bytes that cannot be split at a `/` into a prefix of at most 155 and a name of at most 100, a path that is not ASCII (`path`), a link target of over 100 bytes or not ASCII (`linkpath`), a size of more than 8 GiB less one (`size`), or a time that is negative or too large (`mtime`). Each entry is padded to 512 bytes, and the archive ends with two zero blocks and fills a record of 10240 bytes.

**Reading.** A pax `path`, `linkpath`, `size` (for regular files only) and `mtime` apply to the next entry, and a pax global header's `mtime` to the later entries that have none; GNU long names and long links (`L`, `K`) apply to the next entry. The checksum of a header may be the unsigned or the signed sum, numbers may be in base 256, and a header with no magic is accepted; the ustar prefix is used only with the magic. When extracting, a pax or GNU header of more than 1 MiB (`LONGEST`) is refused: for an extended header, a long name or a long link the entry it comes before is named and skipped; for a pax global header the message is `pax global header: refused: ...` (status 1 when no name was given) and the next entry is extracted normally. A regular-file header whose name ends in `/` is read as a folder.

**Extracting.** The archive is opened first, then the folder of `-C` (`.` by default, which must exist: `cannot extract into ROOT: ERROR`). Each entry is handled in turn: devices, FIFOs and other special entries are skipped with `NAME: skipped, a device entry`, `a FIFO entry` or `a special entry`; the name is checked (`NAME: refused: WHY`, the reasons being those of the extraction library: an absolute name, a `..` part, a path through a link that leads out of the folder, too many links at a part, a name that is the folder itself, for a file entry; a folder entry with no parts is skipped silently); the volume is asked for free space, and an entry that would leave less than 5% free stops the run (`NAME: its N bytes would leave less than 5% of volume V free, which has F of T bytes free`); a folder is created, with any missing parents made with the default mode and time; a hard link must lead to a file inside the folder (`NAME: TARGET is not a file in the folder`, `NAME: refused: the target of the hard link: WHY`, `the hard link leads to itself`); an existing entry is removed first, or with `-k` kept (`it is there already, and kept`); a link is made and never followed; a file is created new, never through a link, and its mode is set after the data, its modified time with the link's own time for a link; a hard link has no mode and time of its own. A failing file is removed. The mode and time of the folders are set at the end, in reverse order. Owners are not restored. An entry that failed does not stop the others; a volume refusal or a broken archive does, the folders' modes still being set.

**Selecting and listing.** A name operand selects an entry that equals it or lies below it (leading `./` and trailing `/` ignored). `--exclude PATTERN` skips an entry whose whole path, or any run of consecutive parts of it, matches the pattern. The name `.` selects nothing, since only a leading `./` is removed from a name. A name that selected nothing is `NAME: not found in the archive`, also for names not reached after a stop. With `-t` the archive is read whole first, then the selected entries are written: with `-v` a line `LETTER SIZE YYYY-MM-DD HH:MM NAME`, with ` -> TARGET` for links and hard links, the letter being `-` for a file, `d`, `l`, `h` for a hard link, `c` for a device, `p` for a FIFO and `?`; with `--json` an array `[{"path","type","size","modified","target"}]` with `type` one of `file`, `folder`, `link`, `hardlink`, `device`, `fifo` and `other`, `modified` in UTC and `target` null except for links.

**Messages** (begin `tar: `): `cannot create PATH: ERROR`, `cannot open PATH: ERROR`, `cannot read the archive: ERROR`, `cannot write the archive: ERROR`, `cannot write the list: ERROR`, `cannot access PATH: ERROR`, `cannot open folder PATH: ERROR`, `reading PATH: ERROR`, `cannot read PATH: ERROR`, `cannot ask the volume of PATH for its space: ERROR`; and of the archive `the archive ends inside a header`, `the archive ends inside an entry's data`, `a header has an invalid checksum field`, `a header's checksum does not match: this is not a tar archive or it is damaged`, `a header has an invalid size`, `a header has a negative size`, `a header has an invalid mode`, `a header has an invalid modified time`, `a pax extended header is malformed`. Entry failures name the entry first: `cannot replace what is in its place: ERROR`, `a folder is in its place`, `cannot create its folder: ERROR`, `cannot create it: ERROR`, `cannot create the link: ERROR`, `cannot create the hard link: ERROR`, `cannot set its mode: ERROR`, `cannot set its modified time: ERROR`, `its data is shorter than the N bytes that the archive gives`, `cannot read its data: ERROR`, `cannot write it: ERROR`, `something that is not a folder is in its place`, `NAME: cannot set its mode and time: ERROR` (folders), `the archive ends inside a KIND` and the message of an oversized header (`its KIND of N bytes is longer than 1 MiB`).

**Exit status.** 0; 1 for any error, also of a single entry (the others are still handled, and with `-c` the archive is still written); 2 for the mode errors above. With `-t` a broken archive stops the reading, the entries read so far are written, and the status is 1. An operand ending in `..` makes an empty name, which stores a folder as `/` and its entries as `/NAME`, names that extraction refuses; with `-z` an error in writing the end of the gzip stream is lost.

### zip

`zip` creates a zip archive of the paths, or adds them to one, replacing entries of the same name; `-d` removes entries.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `archive` | `file` | required | the zip archive to create or change |
| `path` | `path` | all the rest | the files and folders to add, or with -d the entries to remove |

| Option | Value | Meaning |
|---|---|---|
| `-r` |  | add folders with what they hold |
| `-q` |  | print nothing but errors |
| `-0` |  | store without compressing |
| `-1` |  | deflate, fastest |
| `-2` |  | deflate at level 2 |
| `-3` |  | deflate at level 3 |
| `-4` |  | deflate at level 4 |
| `-5` |  | deflate at level 5 |
| `-6` |  | deflate at level 6, as without a level |
| `-7` |  | deflate at level 7 |
| `-8` |  | deflate at level 8 |
| `-9` |  | deflate, smallest |
| `-d` |  | remove the entries that the names match, as wildcard patterns |
| `-j` |  | store the names without their folders |
| `-y` |  | store links as links instead of what they lead to |
| `-x` | `string` | leave out the paths that this pattern matches |

**Behavior.** The archive is the first operand. When it exists its central directory is read (`ARCHIVE: it is not a zip archive, or it is damaged`, `ARCHIVE: cannot read the archive: ERROR`, `the archive is cut short`, `it spans several disks, which unzip does not take`, status 1); when it does not exist and `-d` is given the status is 1 (`cannot open ARCHIVE: there is no such archive`). A stored name has its empty and `.` parts and a leading `/` dropped, and everything up to the last `..` part dropped without a note; with `-j` only the last part is kept. Paths are looked at through links, or with `-y` as links. The archive itself is skipped silently. `-x` excludes a path whose whole stored name matches the pattern. A folder is stored as `NAME/` and its entries only with `-r`, in the order of their names; a link to a folder that is on the walk's stack is a note (`PATH: a link leads back to a folder it is in, not followed`). With `-j` folders are not stored, but `-r` still walks them. With no members and no old archive the result is `nothing to store`, status 1, and no archive is created.

The new archive is written beside the old one as `ARCHIVE.zip-PID`, created new; the old entries are copied in order (a member of the same name replaces its old entry in place) and then the new ones follow; with `-d` all entries are copied except those that a pattern matches in whole (`NAME: no entry matches it` for a pattern that matched nothing; a pattern `d/` removes the folder entry and not what is in it, and a `-d` that matches nothing still rewrites the archive and exits 1). When it is done the temporary file is cut to its length, synced, given the permissions of the old file, and renamed over the archive; on failure it is removed (`cannot write ARCHIVE: ERROR`). A name that is given twice is `NAME: the name is given twice, the second time by PATH`; the test is on the stored name, so `-j a/x b/x` refuses the second. If copying an old entry fails (its header is not where the directory says, or it is cut short), the entry is dropped and the error reported, and the new archive is still committed with status 1; the partial header and data stay in the file, unlisted, and the offsets recorded for the later entries are then behind the bytes written, so that the archive can be broken.

An entry is written with a local header, the UTF-8 flag always set, the needed version 10 for stored, 20 for deflated and folders and 45 for ZIP64, the method stored for level 0 and for folders and links, otherwise deflated at the level (`-0` to `-9`, the last one wins, 6 by default), the CRC and sizes patched into the local header after the data (no data descriptor is written for a new entry), the DOS time and date in local time (before 1980 it is 1980-01-01 00:00, after 2107 the last that fits), the extended timestamp when the time fits in 32 bits (to 2038), and the mode in the upper half of the external attributes (the folder bit `0x10` for a folder), made by Unix. A size of `0xF0000000` or more writes a ZIP64 extra field, and the central directory has the ZIP64 fields for any value that reaches `0xFFFFFFFF`, and a ZIP64 end record for `0xFFFF` entries or more or a directory at 4 GiB or beyond. An old entry that is kept is copied with its compressed bytes and a new local header, its data descriptor flag cleared unless it is encrypted; its name is decoded with replacement and flagged as UTF-8.

**Output.** For each entry a line `  adding: NAME (deflated N%)`, `updating:` or `deleting:`, the word right-aligned to 8 columns and the saving as 100 less the compressed size in percent of the size, between 0 and 100; folders and links show `(stored 0%)`. `-q` leaves out these lines only; the notes are written regardless. **Messages** (begin `zip: `): the archive errors above, `cannot open ARCHIVE: ERROR`, `cannot create ARCHIVE.zip-PID: ERROR`, `cannot write the archive: ERROR`, `cannot access PATH: ERROR`, `cannot read PATH: ERROR`, `cannot open folder PATH: ERROR`, `reading PATH: ERROR`, `cannot open PATH: ERROR; the entry is kept as it was`, `PATH: not a file, folder or link, not stored`. **Exit status.** 0; 1 for any error, an entry error included (the archive is still written); 2 for invalid arguments.

### unzip

`unzip` extracts the entries of a zip archive, or those named, or lists, checks or writes them.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `archive` | `file` | required | the zip archive |
| `name` | `string` | all the rest | the entries to take, as wildcard patterns; every one when none is named |

| Option | Value | Meaning |
|---|---|---|
| `-d` | `folder` | extract into this folder instead of the current one |
| `-l` |  | list each entry's size, modified time and name |
| `-t` |  | check every entry's CRC-32 without writing anything |
| `-p` |  | write the contents to standard output |
| `-q` |  | print nothing but errors |
| `-j` |  | extract without the entries' folders |
| `-o` |  | overwrite existing files without asking |
| `-n` |  | never overwrite existing files |
| `-x` | `string` | leave out the entries that this pattern matches |
| `--json` |  | with -l, write the entries as a JSON array of objects |

**Modes.** At most one of `-l`, `-t` and `-p` (`give at most one of -l, -t and -p`), `--json` with `-l` only, and at most one of `-o` and `-n` (all status 2). The central directory is read, and the entries are selected by name: an operand is a wildcard pattern that must match a whole entry name, with `*` and `?` also matching `/` (so a name `d` does not take `d/` or what is in it, and is reported as `NAME: not found in the archive`, while `d*` takes `d/f`), with no operand all are taken, and `-x` removes those whose whole name matches. The methods read are stored (0) and deflated (8) only (`NAME: it is compressed with method N, which unzip does not take`) and an entry with the encryption flag is refused (`NAME: it is encrypted, which unzip does not take`); ZIP64 archives are read; the local header is used only for the lengths of its name and extra field.

| Mode | Behavior |
|---|---|
| `-l` | A table with the size, the modified time in local time and the name, or with `--json` an array of `{"path","size","compressed","modified"}` with the time in UTC; no totals |
| `-t` | Reads each entry that is not a folder and checks its CRC-32 and size; writes `testing: NAME  OK`, and `no errors in ARCHIVE` when nothing failed, unless `-q` (before the names that matched nothing are reported, so that it can be followed by `NAME: not found in the archive` and status 1) |
| `-p` | Writes the contents of each entry to standard output as they are read, and checks the CRC after; a link entry is written as its target text |
| none | Extracts |

**Extracting.** Before anything is written the data ranges of all entries of the archive, selected or not, are checked: two that overlap, one that overlaps the central directory, a local header that is not where the directory says and a compressed size that is too large refuse the whole extraction (`refused: the data of A and B overlap, as in an archive made to expand beyond its size`, `refused: the data of NAME overlaps the central directory`, `refused: NAME: its local header is not where the central directory says`, `refused: NAME: its compressed size is too large`). The declared sizes of all the selected entries that are not folders (links and entries that `-n` or the prompt will skip included) are added and checked against the volume's free space before anything is created (`the entries: its N bytes would leave less than 5% of volume V free, ...`), and each entry is checked again as it is written; an entry that leaves less than 5% free stops the run. The folder of `-d` is created. For each entry the name is checked as `tar` does (`NAME: refused: WHY`); an entry whose Unix mode is neither a file, a folder nor a link is `NAME: skipped, a special entry` (one with no Unix mode, or a mode of 0, is extracted as a file); `-j` keeps only the last part and skips folders. A folder is created and its mode and time set at the end. A file that exists is treated as the mode says: `-o` replaces it, `-n` keeps it, and by default `unzip: replace PATH? [y/n] ` (the path as it is made, the last part only with `-j`) is asked on standard error when standard input is a terminal and otherwise the entry is skipped with a note and the status stays 0. The old file is removed before the entry's own checks and before its data is read, so that a refusal for encryption, a method or a link target also deletes it; the data is copied for its declared size and its CRC is checked; a file that fails is removed; the mode (its permission bits) and the modified time are set. A link target of more than 4096 bytes is refused, must be UTF-8, and is made as a link. Progress lines are `creating:`, `extracting:`, `inflating:` and `linking: NAME -> TARGET`, the word right-aligned to 10 columns.

**Messages** (begin `unzip: `): `cannot open NAME: ERROR`, `NAME: WHY` for an archive that cannot be read, `cannot write the list: ERROR`, `cannot create ROOT: ERROR`, `cannot extract into ROOT: ERROR`, `NAME: a folder is in its place`, `NAME: cannot look at it: ERROR`, `NAME: cannot create its folder: ERROR`, `NAME: cannot create it: ERROR`, `NAME: cannot create the link: ERROR`, `NAME: cannot set its mode: ERROR`, `NAME: cannot set its modified time: ERROR`, `NAME: cannot set its mode and time: ERROR`, `NAME: its link target is not UTF-8`, `NAME: refused: its link target of N bytes is longer than 4096`, `NAME: its CRC-32 is XXXXXXXX, not the YYYYYYYY that the archive gives`, `NAME: its data is N bytes, not the M that the archive gives` (with `-t` only; extraction says `its data is shorter than the N bytes that the archive gives` or `longer than`), `cannot replace what is in its place`, `something that is not a folder is in its place`, `cannot write its data` (with `-p`), `NAME: skipped, a file is there already`. **Exit status.** 0; 1 for an archive or entry error, a name that matched nothing, a failed test or an overlap refusal, the other entries being still done, except that a volume refusal stops at that entry and an overlap refusal stops before any write; 2 for invalid options.

### md5sum and sha256sum

`md5sum` and `sha256sum` write the sum of each file, or of standard input, as a line, or with `-c` check the sums that lists of them give. The two programs differ only in the algorithm (MD5, which is broken and which the help text of `md5sum` says anyone can forge a different file for, and SHA-256); the lines, the check mode, the combinations that are refused and the exit status are those of the [checksum core](../../lib/commands/index.md#the-checksum-core-sums).

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `file` | `file` | all the rest | the files to hash, or the lists to check, or - for standard input |

| Option | Value | Meaning |
|---|---|---|
| `-b`, `--binary` |  | mark the files as read in binary mode, with * |
| `-t`, `--text` |  | mark the files as read in text mode, the default |
| `-z`, `--zero` |  | end each line with NUL, not line feed, and do not escape names |
| `--tag` |  | write lines in the BSD form: SHA256 (name) = sum |
| `-c`, `--check` |  | read sums from the files and check them |
| `--quiet` |  | with -c, do not print OK for each file that matches |
| `--status` |  | with -c, print nothing: the exit status tells |
| `--strict` |  | with -c, fail on lines that are not lines of sums |
| `-w`, `--warn` |  | with -c, warn about lines that are not lines of sums |
| `--json` |  | write the sums as a JSON array of objects |

`md5sum` has the same operands and options. With `--json` the output is `[{"path":…,"hash":…}]`; an operand that failed is left out of the array and the status is 1.
