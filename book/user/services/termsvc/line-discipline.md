---
title: Terminal line discipline
description: The termios attributes of a terminal with their flags, control characters and defaults, and the line discipline that edits input, echoes, signals, queues lines and processes output.
---

## Overview

Each terminal has a set of attributes in the layout of the C library's `termios` and a line discipline that acts on them. The discipline takes the bytes typed on the master side one at a time and decides what they do: edit a line, echo, stop or start output, ask for a signal, or queue as input. It also changes the bytes that are written on the slave side on their way to the master. The code is the module `terminal` of the package and builds on the host. [Terminal service](index.md) describes the service that uses it, [Terminal job control](job-control.md) the signals, and the [reference](reference.md) `GetAttributes`, `SetAttributes` and the layout on the wire.

## Model

### The attributes

The attributes have seven fields, which `GetAttributes` and `SetAttributes` carry as they are: `input_flags`, `output_flags`, `control_flags` and `local_flags`, each a `u32`, `control_chars`, an array of 32 bytes, and `input_speed` and `output_speed`, each a `u32`. `SetAttributes` accepts any value of any field, and `GetAttributes` returns what was set.

The service defines these flags, with the values of the C library, in octal. A flag that the discipline does not act on is stored and returned only.

| Field | Flag | Value | What the discipline does |
|---|---|---|---|
| Input | `IGNBRK` | `0o1` | Nothing. |
| | `BRKINT` | `0o2` | Nothing. |
| | `ISTRIP` | `0o40` | Clears bit 7 of each input byte. |
| | `INLCR` | `0o100` | Maps a line feed to a carriage return. |
| | `IGNCR` | `0o200` | Drops a carriage return. |
| | `ICRNL` | `0o400` | Maps a carriage return to a line feed. |
| | `IXON` | `0o2000` | The stop and start characters stop and start output. |
| | `IXANY` | `0o4000` | Any byte starts stopped output again. |
| | `IXOFF` | `0o10000` | Nothing. |
| | `IUTF8` | `0o40000` | Erase takes a whole UTF-8 sequence. |
| Output | `OPOST` | `0o1` | Turns on the other output flags. |
| | `ONLCR` | `0o4` | Writes a line feed as a carriage return and a line feed. |
| | `OCRNL` | `0o10` | Writes a carriage return as a line feed. |
| | `ONOCR` | `0o20` | Drops a carriage return at column 0. |
| | `ONLRET` | `0o40` | A line feed, or with `OCRNL` a carriage return, sets the column to 0. |
| Control | `CS8` | `0o60` | Nothing. |
| | `CREAD` | `0o200` | Nothing. |
| | `HUPCL` | `0o2000` | Nothing. |
| Local | `ISIG` | `0o1` | The interrupt, quit and suspend characters ask for signals. |
| | `ICANON` | `0o2` | Canonical mode: input in lines, with editing. |
| | `ECHO` | `0o10` | Echoes input. |
| | `ECHOE` | `0o20` | Erases on the screen with backspace, space, backspace. |
| | `ECHOK` | `0o40` | A line feed after the kill character. |
| | `ECHONL` | `0o100` | Echoes a line feed even when `ECHO` is off. |
| | `NOFLSH` | `0o200` | A signal character does not flush the queues. |
| | `TOSTOP` | `0o400` | A background write is held back ([Terminal job control](job-control.md#checks-of-a-caller)). |
| | `ECHOCTL` | `0o1000` | Echoes control characters as `^` and a letter. |
| | `ECHOKE` | `0o4000` | The kill character erases the line on the screen. |
| | `IEXTEN` | `0o100000` | Turns on the characters `VLNEXT`, `VWERASE`, `VREPRINT` and `VEOL2`. |

The speeds are stored. `B38400`, the value of both speeds of a new terminal and a part of its `control_flags`, is `0o17`.

`control_chars` is indexed as follows. A character of 0 is disabled, and the discipline never matches it. The indexes not in the table, among them 7, hold no meaning and are stored.

| Index | Name | Default | Used for |
|---|---|---|---|
| 0 | `VINTR` | `0x03`, Ctrl-C | The interrupt signal. |
| 1 | `VQUIT` | `0x1C`, Ctrl-backslash | The quit signal. |
| 2 | `VERASE` | `0x7F` | Erases the last character. |
| 3 | `VKILL` | `0x15`, Ctrl-U | Erases the line. |
| 4 | `VEOF` | `0x04`, Ctrl-D | Ends a line, or the input. |
| 5 | `VTIME` | 0 | The time of a non-canonical read, in tenths of a second. |
| 6 | `VMIN` | 1 | The bytes that a non-canonical read waits for. |
| 8 | `VSTART` | `0x11`, Ctrl-Q | Starts output. |
| 9 | `VSTOP` | `0x13`, Ctrl-S | Stops output. |
| 10 | `VSUSP` | `0x1A`, Ctrl-Z | The suspend signal. |
| 11 | `VEOL` | 0 | An extra line delimiter. |
| 12 | `VREPRINT` | `0x12`, Ctrl-R | Prints the line again. |
| 13 | `VDISCARD` | `0x0F`, Ctrl-O | Nothing. |
| 14 | `VWERASE` | `0x17`, Ctrl-W | Erases the last word. |
| 15 | `VLNEXT` | `0x16`, Ctrl-V | Takes the next byte as it is. |
| 16 | `VEOL2` | 0 | A second extra line delimiter. |

### Defaults

A new terminal has these attributes: `input_flags` `0o2400` (`ICRNL`, `IXON`), `output_flags` `0o5` (`OPOST`, `ONLCR`), `control_flags` `0o2277` (`B38400`, `CS8`, `CREAD`, `HUPCL`), `local_flags` `0o105073` (`ISIG`, `ICANON`, `ECHO`, `ECHOE`, `ECHOK`, `ECHOCTL`, `ECHOKE`, `IEXTEN`), both speeds `B38400`, and the control characters of the table.

### The state

| State | Meaning |
|---|---|
| `line` | The bytes of the line being edited, in canonical mode. |
| `lines` | The completed lines, oldest first, each with a flag that tells whether it ended with the end-of-file character. |
| `raw` | The queued bytes, in non-canonical mode. |
| `literal` | Whether the next byte is taken as it is. |
| `stopped` | Whether output is stopped by the stop character. |
| `column` | The output column, for erasing tabs and for `ONOCR`. |

`INPUT_MAX`, 4096 bytes, limits a line and the raw queue. A byte that finds the line with 4095 bytes in canonical mode, or `raw` with 4096 in non-canonical mode, is dropped, with no echo and no signal. The delimiter of a line is not limited that way, so a line holds at most 4096 bytes. The number of completed lines is not limited.

## Behavior

### Input

Each typed byte goes through these steps in order, and the first that takes it ends its processing. The result is the bytes to echo, a signal to send if any, whether output was stopped or started, and whether the queues were flushed.

1. With `ISTRIP` the byte loses bit 7.
2. When the previous byte was `VLNEXT`, this byte is queued as it is, whatever it is.
3. With `IXON`: `VSTOP` stops output and is taken. `VSTART` starts it again and is taken. With `IXANY` and output stopped, any other byte starts it again and then goes on through the next steps.
4. With `ISIG`: `VINTR`, `VQUIT` and `VSUSP` ask for `Interrupt`, `Quit` and `Suspend`. Unless `NOFLSH` is set, the input queues and the output queue of the terminal are flushed. The character is echoed, and taken.
5. A carriage return is dropped with `IGNCR`, otherwise it becomes a line feed with `ICRNL`; a line feed becomes a carriage return with `INLCR`.
6. In canonical mode, in this order, and all taken: with `IEXTEN`, `VLNEXT` sets `literal` and echoes `^` and a backspace when `ECHO` and `ECHOCTL` are set; `VERASE` erases a character; with `IEXTEN`, `VWERASE` erases a word; `VKILL` erases the line; with `IEXTEN`, `VREPRINT` prints the line again; `VEOF` completes the line with the end-of-file flag; a line feed, `VEOL`, or with `IEXTEN` `VEOL2`, completes the line with the delimiter as its last byte.
7. The byte is queued: in canonical mode at the end of `line`, otherwise in `raw`, and echoed.

In non-canonical mode steps 1 to 5 apply, and the byte is queued at step 7, so the erase and kill characters are data.

### Echo and erase

Echo is produced only when `ECHO` is set, except for the line feed of the delimiter with `ECHONL`, and for the line feeds named below, which the discipline writes whether `ECHO` is set or not. Then the echo goes through output processing like any other output.

- A byte that is a control character (below `0x20` but not tab or line feed, or `0x7F`) is echoed as `^` and the byte XOR `0x40` with `ECHOCTL`, and as it is without. Every other byte is echoed as it is.
- Erase removes the last byte of `line`, or with `IUTF8` the last byte and the continuation bytes before it, and does nothing on an empty line. Without `ECHOE` it echoes the erase character itself. With `ECHOE` it echoes a backspace, a space and a backspace for each column that the erased character took: 1, 2 for a control character echoed as `^X`, and for a tab the columns to the previous tab stop. Typing `ab` and then `VERASE` echoes `ab` and then `BS SP BS`.
- `VWERASE` erases the white space at the end of the line and then the word before it, one erase for each byte.
- `VKILL` with `ECHO`, `ECHOKE` and `ECHOE` all set erases the line one byte at a time as above. Otherwise it clears the line, echoes the kill character and, with `ECHOK`, a line feed.
- `VREPRINT` echoes the character, a line feed and the whole line. The line feed after `VKILL` and `VREPRINT` is not looked at against `ECHO`.
- The `VEOF` character is never echoed.

### Reading

`read(count)` takes input for a `Read` of the service.

- In canonical mode, input is readable when a completed line exists. A read returns the bytes of the oldest line, at most `count`, and keeps what is left of the line for the next read. A read never returns more than one line. A line that ended with `VEOF` has no delimiter. When the character is the first of a line, the line is empty and the read returns an end of input: no bytes, once, and the line is removed.
- In non-canonical mode, input is readable when `raw` holds at least `VMIN` bytes, and at least one. A read returns up to `count` bytes of `raw`.

The `Read` of the service adds the rules of `VMIN` and `VTIME` in non-canonical mode, with a deadline that always applies. `min` is `VMIN` and `time` is `VTIME` in tenths of a second.

| `min` | `time` | The read returns |
|---|---|---|
| 0 | 0 | At once, with what is queued, which may be nothing. |
| 0 | above 0 | With what is queued as soon as a byte is there, or with nothing when `time` has passed since the call started. |
| above 0 | 0 | When at least `min` bytes (or `count`, when that is less) are queued. |
| above 0 | above 0 | When `min` bytes (or `count`) are queued, or when `time` has passed since the last byte arrived while at least one byte is queued. The first byte starts the time, and each new byte starts it again. |

An empty reply means the end of input, a hang-up, or an expired time, and does not say which. A non-canonical read that finds nothing when its time is up returns no bytes. The deadline of the call ends the wait first, with `SHOULD_WAIT` or `TIMED_OUT`, when it comes before.

### Output

`output(data)` turns bytes that are written on the slave side, and the echo, into the bytes for the master. Without `OPOST` they pass as they are. With it, for each byte:

| Byte | With | Result |
|---|---|---|
| Line feed | `ONLCR` | A carriage return and a line feed, and the column is 0. |
| Line feed | no `ONLCR` | A line feed, and with `ONLRET` the column is 0. |
| Carriage return | `ONOCR`, at column 0 | Dropped. |
| Carriage return | `OCRNL` | A line feed, and with `ONLRET` the column is 0. |
| Any other byte | | Passed. |

The column counts the bytes that are written: a tab goes to the next multiple of 8, a backspace goes back one, a carriage return and a line feed give 0, other control characters and the continuation bytes of UTF-8 count nothing, and every other byte counts 1. The column serves `ONOCR` and the erase of tabs.

### Changes of mode

`SetAttributes` can switch canonical mode while input is queued. From canonical to non-canonical, every completed line and then the line in progress move into `raw`, in order, and the end-of-file flags are lost: an empty line that only ended input vanishes. From non-canonical to canonical, what is in `raw` becomes one completed line with no delimiter, which is readable at once. A new attribute set without `IXON` clears the stop of output, but it does not wake a `Write` that waits on the stopped output: that write goes on at the next output that is queued, the next echo, or the next typed byte that ends the stop.

`flush_input` empties `line`, `lines` and `raw`.

## Invariants

- A byte is processed once, and each completed line keeps its bytes in the order typed.
- The line being edited and the raw queue never hold more than the limit.
- With `ICANON` a read never returns bytes of more than one line.

Deliberately absent: any action on `IGNBRK`, `BRKINT`, `IXOFF`, the control flags, the speeds and `VDISCARD`, the signal for a break, a bell when the input is full, and a limit on the number of completed lines.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| Input is dropped | A line has 4095 bytes, or `raw` has 4096 | The byte is lost, with no echo. | Read, or end the line. |
| Typed text is lost | A signal character flushes the queues | The queued input and the output queue are emptied. | Set `NOFLSH`. |
| Output waits for ever | The stop character was typed and no start character follows | The output queue is not written, and every `Write` waits. | Type the start character. Clearing `IXON` ends the stop, but a waiting `Write` goes on only at the next output, echo or typed byte. |
