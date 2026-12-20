---
title: The terminal emulation of the console
description: What the terminal of the console accepts and answers. The control characters and escape sequences, the modes, the tab stops and regions, the replies it sends, and the bytes that each key produces.
---

## Overview

Each console has a terminal that a program, usually the shell, writes to and reads from through the [terminal service](../../services/termsvc/index.md): the console reads what the program writes on the master stream, interprets it, and writes the keys that are typed to the same stream. This page describes the interpretation: the control codes, the sequences, the modes, the replies and the key encoding. It does not describe how a cell is drawn. The page depends on [the console](index.md), which owns the terminals.

## Model

### The parser

The input is parsed by the state machine of a DEC VT500 terminal. A sequence has at most 32 parameters and 2 intermediate bytes (more are dropped), a number is clamped to 65535, and a string of OSC is kept to 512 bytes and then dropped. `CAN` (0x18) and `SUB` (0x1A) cancel any sequence; `ESC` begins a new one except inside an OSC or a string that is ignored. Text is UTF-8: an invalid byte, an overlong form, a surrogate and a value above U+10FFFF give U+FFFD. A control character in the middle of a sequence is executed. A private marker `<`, `=`, `>` or `?` is accepted only first. A parameter that is missing and a 0 both count as 1 for the counts of the sequences below.

### The screen

The screen is a grid of the display's size, a cursor, a scroll region (the whole screen at first), tab stops every 8 columns, a pen with its attributes and colours, and a second grid for the alternate screen. There is no scrollback: lines that scroll off are lost. A character after the last column sets a pending wrap; the next printable character wraps to the next line when autowrap is on, and overwrites the last column when it is off. A wide character takes two cells and wraps whole, or is not drawn when autowrap is off; a character of no width (a combining mark, a joiner) is dropped and not joined to the one before. Writing over half of a wide character blanks the other half. The width table treats some ranges, among them the emoji of `U+1F300` to `U+1F64F` and `U+1F900` to `U+1F9FF`, as wide, and any other character as one column. With the shifted set `ESC ( 0` the characters `0x5F` to `0x7E` are the line-drawing set; only G0 exists.

## Behavior

### Control characters

| Code | Effect |
|---|---|
| `BS` (0x08) | One column left, without wrapping; clears the pending wrap |
| `HT` (0x09) | To the next tab stop, or the last column |
| `LF`, `VT`, `FF` | Line feed; also a carriage return when newline mode is on |
| `CR` | Column 0 |
| `BEL`, `SO`, `SI`, `ENQ`, and the other C0 codes | Ignored; there is no bell and no answerback |

### Escape sequences

| Sequence | Effect |
|---|---|
| `ESC 7`, `ESC 8` | Save and restore the cursor (position, pen, pending wrap and the G0 set; the modes of origin and wrap are not saved), separately for each screen |
| `ESC D`, `ESC E`, `ESC M` | Index (line feed), next line, reverse index (scrolls down at the top of the region) |
| `ESC H` | Sets a tab stop at the cursor |
| `ESC c` | Full reset: a new screen of the same size, the alternate screen included |
| `ESC =`, `ESC >` | Application keypad on and off; the flag is kept and no key reads it |
| `ESC ( 0`, `ESC ( X` | G0 is the line-drawing set, or ASCII for any other `X` |
| `ESC # 8` | Fills the screen with `E` |

Any other ESC sequence is ignored. The DCS, SOS, PM and APC strings are read and ignored up to ST or BEL; an OSC is read and dropped (there is no title, palette, hyperlink or clipboard function).

### Control sequences

| Final | Name | Behavior (n is the first parameter, 1 when missing or 0) |
|---|---|---|
| `@` | ICH | Inserts n blank cells at the cursor |
| `A`, `B` and `e`, `C` and `a`, `D` | CUU, CUD, CUF, CUB | Moves the cursor n rows up, rows down, columns right and left; up and down stay in the region when the cursor is in it |
| `E`, `F` | CNL, CPL | n rows down and up, to column 0 |
| `G`, `` ` `` | CHA | To column n |
| `H`, `f` | CUP | To row and column (relative to the region with origin mode) |
| `I`, `Z` | CHT, CBT | n tab stops forward and back |
| `J` | ED | 0 cursor to end, 1 start to cursor, 2 and 3 the whole screen (3 does not clear a scrollback, there is none) |
| `K` | EL | 0 to the end of the line, 1 from its start, 2 the whole line |
| `L`, `M` | IL, DL | Inserts and deletes n lines in the region when the cursor is in it; column 0 |
| `P`, `X` | DCH, ECH | Deletes n cells, erases n cells without moving |
| `S`, `T` | SU, SD | Scrolls the region up and down n lines (`T` with at most one parameter) |
| `b` | REP | Repeats the last printed character n times, at most the cells of the screen |
| `c` | DA1 | Reply `ESC [ ? 6 2 ; 2 2 c`; `ESC [ > c` is DA2, reply `ESC [ > 0 ; 1 0 ; 0 c` |
| `d` | VPA | To row n, relative to the region with origin mode but limited to the screen's last row, so that it can leave the region |
| `g` | TBC | 0 clears the tab stop at the cursor, 3 all; others are ignored |
| `h`, `l` | SM, RM | Set and reset modes (below), each parameter |
| `m` | SGR | The attributes below |
| `n` | DSR | 5 replies `ESC [ 0 n`; 6 replies `ESC [ ROW ; COLUMN R` (1-based, relative to the region with origin mode) |
| `r` | DECSTBM | Top and bottom of the region (the bottom the last row when missing); set only when the top is above the bottom, and the cursor goes home; a bottom of 0 is row 0 and leaves the region as it was |
| `s`, `u` | | Save and restore the cursor, as `ESC 7` and `ESC 8` |
| `! p` | DECSTR | Soft reset: modes, pen, line drawing and region; not the tab stops, the saved cursors or the alternate screen |

Any other final is ignored without a reply. In particular there are no window operations (`CSI t`, so no reply to a size query), no cursor style (`CSI q`), and no private `CSI ? n`.

### Modes

| Mode | Meaning |
|---|---|
| Private `1` DECCKM | Cursor keys send `ESC O` and not `ESC [` |
| `5` DECSCNM | Reverse video of the screen |
| `6` DECOM | Positions are relative to the region; the cursor goes home when it is set or reset |
| `7` DECAWM | Autowrap, on by default |
| `25` DECTCEM | The cursor is visible, on by default |
| `47`, `1047` | The alternate screen (`1047` clears it on entry) |
| `1048` | Save the cursor when set, restore it when reset |
| `1049` | Save the cursor and switch to a cleared alternate screen; switch back and restore it when reset |
| `2004` | Bracketed paste: the flag is kept and nothing is ever pasted |
| ANSI `4` IRM | Printing inserts cells |
| ANSI `20` LNM | A line feed is also a carriage return, and Enter sends CR LF |

Other modes are ignored: there is no mouse reporting of any kind, no focus reporting, no column mode.

### Attributes

SGR sets the attributes bold (1), dim (2), italic (3), underline (4, with a sub-parameter 0 clearing it; 21 is a single underline), blink (5, 6), reverse (7), invisible (8) and strikethrough (9), and their resets (22 for bold and dim, 23, 24, 25, 27, 28, 29); the foreground 30 to 37 and 90 to 97, the background 40 to 47 and 100 to 107, and 39 and 49 for the defaults; and `38` and `48` with `5;n` (indexed) or `2;r;g;b` (direct colour), also with colons (`38:2:cs:r:g:b`), a missing value being 0, an index above 255 leaving the colour as it was, a component of a direct colour out of range being 0, and an unknown form taking all that is left. A reset with no parameter or `0` clears the pen. Other codes are ignored.

### Resizing

A resize copies both grids from the top left, keeping what fits, resets the region to the whole screen and the tab stops to their defaults, clamps the cursor, clears the pending wrap and marks every row to be drawn again. Text is not reflowed. The program learns the size from the terminal service, not from a reply of the emulator.

### Replies

The emulator writes four replies to the program, through the master stream: the attribute replies of DA1 and DA2, the status reply of DSR 5 and the cursor position of DSR 6. It does not answer DECXCPR, DECRQM, the window-size queries, the OSC colour queries, the version request or the answerback.

### Keys and their bytes

A key press is made into a keysym or text by the keymap (layout `us`), and the terminal's encoder turns it into bytes. The modifier parameter `m` is 1 plus 1 for Shift, 2 for Alt and 4 for Ctrl.

| Key | Bytes |
|---|---|
| Text | Its UTF-8 bytes; with Alt, `ESC` first |
| Ctrl and a letter | The letter's code and `0x1F` |
| Ctrl and `@` or space or `2` | NUL; `[` or `3` ESC; `\` or `4` 0x1C; `]` or `5` 0x1D; `^` or `6` 0x1E; `_` or `/` or `7` 0x1F; `?` or `8` 0x7F, for the printable character that the key gives. When the keymap gives a control character for a Ctrl key, the console makes it into the character with 0x60 added and encodes that: for the letters this is the control character again, and for the others (ESC, 0x1C to 0x1F, NUL) it is `{`, `\|`, `}`, `~`, DEL and a backquote |
| Enter | CR, or CR LF in newline mode |
| Tab, Shift-Tab | HT, `ESC [ Z` |
| Backspace | 0x7F, and 0x08 with Ctrl |
| Escape | ESC |
| Up, Down, Right, Left, Home, End | `ESC [ A` `B` `C` `D` `H` `F`, or `ESC O` and the letter in application cursor mode; with a modifier `ESC [ 1 ; m` and the letter |
| Insert, Delete, Page Up, Page Down | `ESC [ 2 ~`, `3 ~`, `5 ~`, `6 ~`; with a modifier `ESC [ n ; m ~` |
| F1 to F4 | `ESC O P` to `S`; with a modifier `ESC [ 1 ; m P` to `S` |
| F5 to F12 | `ESC [ n ~` with n 15, 17, 18, 19, 20, 21, 23, 24; with a modifier `ESC [ n ; m ~` |

There is no compose, no dead key and no input method, and no application keypad: the keys of the keypad give text only. `Ctrl-Alt-F1` to `F7` and `F12` switch screens or show the log and are not sent to the program; `Ctrl-Alt-F11` does the same in the diagnostic build, and otherwise is encoded as `ESC [ 2 3 ~`. Keys that are not text and have no encoding give nothing.

## Invariants

- The console never answers a query that it does not list above.
- The size of the grid is that of the display's mode, not smaller than 80 by 24 unless no font fits.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The master stream fails | A stream error on the master | The pump ends with no message; the terminal shows its last screen | The session ends |
| A sequence is too long | More than 32 parameters, or an OSC of more than 512 bytes | The excess is dropped | None |
| A query has no reply | A window-size or colour query | The program gets nothing | Do not send it |
