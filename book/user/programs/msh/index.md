---
title: The shell msh
description: msh is the shell of Mikros. This page says how it starts, what an interactive session does, its prompt, history, reports and completion declarations, and links to the rest of the chapter.
---

## Overview

`msh` is the shell of Mikros: a language of commands, values and pipelines, and a line editor for the prompt. It is a package of the kind `program` in the system image, and it is built on the standard library and on the C library; the programs that it starts are started with the standard library's `Command`. It reads commands from the prompt, from a script file, from `-c`, or from standard input. This chapter describes its start and session here, [the language](language.md), [how it runs commands](evaluation.md), [its builtins and text commands](builtins.md) and [the line editor](editor.md).

The page depends on the [process manager](../../processmgr/index.md), which starts every program msh runs, and on the [console](../console/index.md) and the [terminal service](../../services/termsvc/index.md), which give the shell its terminal.

## Model

### Modes

`msh` takes no options of its own: its arguments are a script and its arguments.

| Arguments | Mode |
|---|---|
| None, standard input a terminal | An interactive session |
| None, standard input not a terminal | The whole of standard input is read and run as a script named `stdin` |
| `-c TEXT [ARGUMENT...]` | The text is run as a script named `-c`; the arguments are the script's |
| `-c` alone | `msh: -c takes the commands to run`, status 1 |
| `PATH [ARGUMENT...]` | The file is run as a script (any first argument but `-c` is a path, `--x` included); a failure to read it is `msh: PATH: REASON`, status 1 |

A script is parsed whole first. A syntax error is `msh: NAME:LINE: MESSAGE` and status 1, and nothing is run. Then the script's `param` options are set from the arguments (the rest of them being `args`) and the statements are run. The status of the shell is the status of the last pipeline, or the status given to `exit`, or that of the failure that ended the script; an error is written as `msh: NAME:LINE: COMMAND: MESSAGE`, the line left out for an error with no line (a failure in the options) and the name and line left out at the prompt.

## Behavior

### An interactive session

1. The shell takes the terminal: it shields itself from `SIGINT`, `SIGQUIT`, `SIGTSTP`, `SIGTTIN` and `SIGTTOU`, makes a process group of its own and, when the terminal has a foreground group, takes it. Without that there is no job control.
2. It makes the global scope, the aliases `ls` (`ls -lh`) and `la` (`ls -lah`) and, when it has a terminal, the thread that reads folders for suggestions.
3. It runs `~/.mshrc` when there is one; its status is kept, and an `exit` or `return` in it does not end the shell.
4. It reads `~/.msh_history`.
5. Then it loops: it writes the lines of the jobs that are done to standard error; it reads an entry, a line, or several while the text is incomplete (the prompt is then `> `); it skips a blank entry and notes the line in the history; it parses it (a syntax error is `msh: MESSAGE` with no line number and status 1), rewrites the aliases, runs it, and, when the value of a statement is not `null`, writes the value: a record or a list of records as a table, anything else as text. It ends when the input ends (with the status of the shell) or at `exit`.

### The prompt

The prompt is the text of `$env.PROMPT`, or `%n@%m %~ %# ` when that is not set. The prompt is read again before each entry; the continuation prompt `> ` is not expanded.

| Escape | Meaning |
|---|---|
| `%n` | `$env.USER`, empty when not set |
| `%m` | The host name up to the first dot |
| `%~` | The working folder, with the home folder as `~` when the folder is it or lies below it |
| `%d` | The working folder |
| `%#` | `#` for an elevated process and `%` otherwise; the shell never says elevated, so it is always `%` |
| `%?` | The status of the last pipeline |
| `%T`, `%D` | The local time `HH:MM` and the date `YY-MM-DD` |
| `%F{COLOUR}`, `%f` | Sets the foreground to `black`, `red`, `green`, `yellow`, `blue`, `magenta`, `cyan` or `white`, or to a number of 0 to 255, and resets it; an unknown name gives nothing |
| `%B`, `%b` | Bold on and off |
| `%%` | A percent sign |

An escape that is not known is written as it stands, and a final `%` is a `%`.

### The history

Each entry that is accepted is added to the history of the session and appended to `~/.msh_history`, a syntax error included; a write error is ignored. The file has no size limit, no entry is removed from it, and it is read only at the start, so that another session's entries appear after a restart; a file that is not UTF-8 is not loaded. An entry is a line of the file, the line feeds inside it written as `\` before the line feed; it may be preceded by the line `#folder DIRECTORY`, the working folder at the time, and by lines `#path WORD`, at most 16, for the words of the line that name a file or folder that exists relative to that folder (after the quotes around a word are removed; not those that start with `/`, `~`, `-` or `$`); an entry that starts with `#` or `\` has a `\` put before it. The suggestions of the editor use the folder and the paths. The builtin `history` writes all the entries, those read at the start and those of the session.

### Declarations for completion

A command's options for completion are given by `extern` statements. For a name without a `/`, the shell looks for `~/.msh/completions/NAME.msh` and then `/system/share/msh/completions/NAME.msh`, runs the first that it finds once, and keeps the declarations it makes; the last declaration of a command and subcommand path wins, and the options of a command apply to its subcommands unless they declare their own. A command declared with `complete` answers completion itself: it is run with `MSH_COMPLETE=1` and the words so far, and each line it writes is a candidate (`VALUE` or `VALUE` and a tab and a description). Both are run for at most one second, with no input and with the output captured.

### Reports

When `MSH_REPORT` is set in the shell's environment, in the interactive session with a terminal only and not while a script is being sourced, the shell writes records to the log: `msh: ready N` before each line is read, `msh: line N BYTES` for each accepted line that has a byte other than a space or a tab, and `msh: foreground N` when a job comes to the foreground, `N` counting the lines reported so far and the records holding no typed text.

## Invariants

- The shell takes no option of its own, so every argument after `-c`'s text belongs to the script.
- A script that does not parse runs none of its statements.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A script is not read | The path cannot be opened | `msh: PATH: REASON`, status 1 | Give a path that exists |
| A syntax error | The text does not parse | `msh: NAME:LINE: MESSAGE` (no line at the prompt), status 1 | Correct the text |
| No job control | Standard input has no foreground group | Jobs cannot be stopped or brought back | Run it on a terminal |
| The history cannot be written | The file cannot be opened | The error is ignored | None |
