---
title: The line editor of msh
description: How the line editor of msh turns bytes into keys, edits a line, browses and searches the history, completes words and judges commands, with its key bindings and limits.
---

## Overview

At the prompt `msh` reads a line with its own editor. The editor sets the terminal to raw mode, decodes the keys that arrive, changes a line, shows suggestions and a menu of completions, and hands a finished entry to the shell. It describes what is typed and offered and not how it is drawn. The page depends on [the msh page](index.md) for the history and the prompt and on [how msh runs commands](evaluation.md) for the names that are known.

## Model

### Keys

The terminal is in raw mode: no line editing or echo, no `ISIG` or `IEXTEN`, no `ICRNL` or `IXON`, reading one byte at a time. So `Ctrl-C` and `Ctrl-Z` arrive as keys and not as signals, until the line is accepted and the terminal is restored. Bytes are decoded as for `xterm-256color`:

| Bytes | Key |
|---|---|
| CR, LF | Enter |
| TAB | Tab; `ESC [ Z` is BackTab |
| 0x7F, 0x08 | Backspace; after `ESC` it is Alt-Backspace |
| 0x01 to 0x1A, NUL | `Ctrl` and the letter (`Ctrl-@` for NUL); 0x1C to 0x1F are unknown |
| 0x20 to 0x7E | The character; a UTF-8 sequence that is complete is one character, and a stray byte one unknown key |
| `ESC [ A B C D` and `ESC O A B C D` | Up, Down, Right, Left; with the modifier Alt or Ctrl (a parameter above 1 whose value less 1 has bit 2 or 4 set) Right and Left are word moves; the modifier is ignored on Up and Down |
| `ESC [ 1 ~`, `7 ~`, `H`; `4 ~`, `8 ~`, `F`; `3 ~` | Home, End, Delete |
| `ESC` and a character 0x20 to 0x7E | Alt and the character |
| `ESC` alone | Escape |
| Any other CSI sequence | An unknown key, which is ignored |

An `ESC` waits `ESCAPE_WAIT` = 50 ms for more bytes. When none come, a lone `ESC` is Escape, and an incomplete sequence is Escape followed by its characters as typed (`ESC [ 1 ; 5` is Escape and the characters `[1;5`). There is no bracketed paste: pasted bytes are keys, a pasted line feed is Enter and accepts the line, and a Tab asks for completion.

### The line

The text is a string with a cursor at a character. It can hold line feeds (a recalled entry of several lines); `Home` and `End` go to the start and end of the line the cursor is on, and `Up` and `Down` move between its lines before they leave it. A word for the word moves is letters, digits and `_`. There is no undo, no mark and no selection, and a width of one column for each character, so that wide and combining characters misplace the cursor.

## Behavior

### Bindings

| Keys | Action |
|---|---|
| A character | Inserts it at the cursor |
| Enter | Accepts the entry |
| `Ctrl-C` | Cancels the entry |
| `Ctrl-D` | At the end of an empty line, end of input; otherwise deletes the character at the cursor (as Delete does) |
| `Ctrl-L` | Clears the screen and writes the line again |
| Backspace | Deletes the character before the cursor |
| Left, `Ctrl-B`; Right, `Ctrl-F` | Move by a character; Right and `Ctrl-F` take the suggestion when the cursor is at the end |
| Home, `Ctrl-A`; End, `Ctrl-E` | Start and end of the line; End and `Ctrl-E` take the suggestion |
| Word Left, `Alt-B`; Word Right, `Alt-F` | Move by a word |
| `Ctrl-T` | Swaps the characters around the cursor (the last two at the end) |
| `Ctrl-K` | Kills to the end of the line, and at the end the line feed |
| `Ctrl-U` | Kills from the start of the line to the cursor |
| `Ctrl-W` | Kills back to the blank before the word |
| Alt-Backspace, `Alt-D` | Kill the word before and after the cursor |
| `Ctrl-Y` | Inserts the last kill |
| Up, `Ctrl-P`; Down, `Ctrl-N` | Move between the lines of the text, and at its first or last line browse the history |
| `Ctrl-R` | Starts a search of the history |
| Tab, BackTab | Complete (below) |

There is one kill buffer: kills that follow each other add to it, forward kills at its end and backward kills at its start, and any other key starts it again. No key inserts a line feed, and the other keys, Escape and `Ctrl-G` among them, do nothing.

### Entering a line

An accepted line is added with a line feed to the entry, and the whole entry is parsed. A syntax error that is incomplete (the text ends inside something) makes the prompt `> ` and the editor reads more; any other result is returned. `Ctrl-C` in a continuation drops the entry; `Ctrl-D` in one runs the partial entry, which is saved and then fails to parse.

### The history

Up and Down browse the entries that start with what was typed, newest first, skipping an entry equal to the current text, and keep the typed prefix while browsing. `Ctrl-R` searches backward for the newest entry that contains the typed query: each character narrows the search, Backspace widens it, `Ctrl-R` goes to the next older match, Escape or `Ctrl-G` restores the line from before and ends the search, `Ctrl-C` ends it and cancels, and any other key ends it with the entry shown and is then handled as usual (so Enter accepts it). The prompt of the search reads `bck-i-search:`, with `failing ` when nothing matches.

### The suggestion

With the cursor at the end of a non-empty line, no menu and no search, the editor offers the rest of an earlier entry: first the newest entry that is longer than the text, starts with it and was entered in this folder; then the newest such entry of another folder whose recorded paths exist here; then the one completion that starts with the word, when there is exactly one. It is taken by Right, End, `Ctrl-F` and `Ctrl-E`.

### Completion

The word to complete is the text back from the cursor to the last unquoted blank; a `|`, `;`, `&`, `(`, `)`, `{`, `}` or a line feed starts a new command, and `<` and `>` do not. After the words `if`, `while`, `not`, `run`, `exec` and `else` a command goes. What is offered at a position:

| Position | Candidates |
|---|---|
| The command (index 0) | Aliases (not after `run` or `exec`), functions, builtins and the programs of `$env.PATH`, each described as `alias`, `function`, `built-in` or `program`; a word with a `/` is a file |
| `$NAME` | The variables of the scopes, described by the first line of the value cut at 30 characters; `$env.` and `$env.NAME` for the environment; a variable that names a folder gets a `/` |
| An option (`-` first) | The options that the command's declaration gives, long and short; the flags of a function (`--flag`); the `--name` of the `param` declarations of a script, described with their type and default; for the builtins their own options (`cd -`, `kill -HUP`...) |
| An argument | The subcommands that the declaration has, before any positional argument; then the value by the declared type: `folder` only folders; `file`, `path` and `bool` files and folders; `command` the command names; a choice its words; the system things (`service`, `user`, `app`, `permission`, `volume`, `device`) their names; `from` types only on Tab; with no declared type, files |

Files are the entries of the folder named by the word up to its last `/`, whose names start with the prefix (hidden names only when the prefix starts with a dot), folders getting a `/`; `~` and variables are expanded, and a variable that is not set gives nothing. A name with a blank or one of `| ; & > < ( ) { } [ ] ' " $ #` is quoted, in single quotes unless it holds one, which gives double quotes with `$`, `{`, `\` and `"` escaped. Candidates are sorted by text and the first of equal texts is kept; there is no limit to their number.

Tab asks for the candidates, including the two kinds that run something and only on Tab: the lines of a declared `from` pipeline (or `from cached`, kept for the line) and the output of a program declared `complete`, run with `MSH_COMPLETE=1`, each for at most one second with the output captured and no input; a run over the time gives none. With one candidate the word is replaced, and a space is added when the candidate is complete and no space follows. With several, the longest common prefix is inserted when it is longer than the word, and a menu opens. In the menu, Tab and Right select the next candidate and BackTab and Left the previous (both wrap); Down and Up move by a row of the grid (Down selects the first when none is selected); Enter with a selection puts the candidate in the line (with a space when it is complete) and closes the menu; Escape and `Ctrl-G` close it keeping what is on the line, which is the candidate that was selected, since moving the selection writes it; any other key closes it and is then handled. The menu shows at most half of the screen's rows (at least one), with `…and N more rows` for the rest.

### Judging a command

The editor tells a command that exists from one that does not, as information for colouring: a keyword (`let if else for in while match fn param try catch use return delete not and or extern`) is a command; an assignment is a variable; a word that is a program of `$env.PATH`, a function, a builtin, or a path to an existing file is a command and any other word in command position is an error; an argument that names an existing file or folder is a path; a word written as a path (`/`, `~/`, `./`, `../`) that nothing completes is an error; a closing bracket that closes nothing is an error. It distinguishes the classes plain, command, error, argument, path, string, variable, operator, separator and comment. To judge a command it loads the completion declarations of its name, which runs the first declaration file that exists.

## Invariants

- A key that has no binding changes nothing.
- The terminal is restored to its saved settings after each line, so that jobs get their signals from it.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A pasted block runs | There is no bracketed paste | Each pasted line is accepted at its line feed | Paste into a text editor first |
| A completion times out | A `from` pipeline or a `complete` program takes over a second | No candidates | Make the source faster |
| An incomplete escape sequence | Its bytes arrive more than 50 ms apart | Escape and the characters | None |
