---
title: How msh runs commands
description: How msh expands words, finds commands, passes values and bytes between the stages of a pipeline, applies redirections, computes exit statuses and controls jobs, with the messages of each.
---

## Overview

`msh` runs a block of statements one after another in the global scope or the scope of a function. A command line is evaluated in two steps: all the commands of a pipeline are found, with their words, assignments and redirections expanded, and then they run from left to right. A command is a function of the shell, a builtin or a program; programs are started with the standard library's `Command`, so that `msh` makes its pipes, its process groups and its terminal control with the C library. The syntax is on [the language page](language.md), the builtins and text commands on [their own page](builtins.md), and the session on the [msh page](index.md).

## Model

### Scopes and variables

The global scope is frame 0. A function call makes a new frame; a name is looked up from the innermost frame out to the innermost function frame and then in the global frame, so that a function sees its own locals and the globals and not the locals of its caller. `let` defines a name in the innermost frame; `=`, `+=` and `-=` change a name that is visible, and for a plain variable that is not set the error is `` `$name` is not set; `let` creates it``; `$env.NAME` is created by `=`. `+=` appends to a list or a string (`` `+=` appends to a list or a string, not a KIND ``, `` `+=` cannot add a KIND to a string ``) and `-=` removes from a list (`` `-=` removes from a list, not a KIND ``). `delete` unsets a variable, a path of one or an environment name. A variable that is not set is `` `$name` is not set `` or `` `$env.NAME` is not set ``.

There are no numbered or special variables of the kind `$1` or `$?`. These names have a meaning: `status` (the status of the last pipeline, an int, 0 at the start), `args` (the arguments of the script that are not options, a list), `it` (the item in the blocks of the text commands), `msh_colors` (set by the interactive session), and the environment `$env`.

The environment is a map of values, not texts. At the start every variable of the process is in it, and `PATH` is split at `:` into a list, dropping empty entries. A program gets all of it, a list written with `:` between its items; setting a name to `null` removes it. `cd` sets `$env.PWD` and `$env.OLDPWD`.

### Expanding a word

The parts of a word are expanded in this order, from left to right, and there is no splitting of the values of variables:

1. A word that is exactly `$name...` gives one argument for each item of the list (`...` takes a list, not a KIND, and `$list...` must be a word of its own).
2. A word that is exactly `$name` or `(expression)` gives the value itself, with no text and no globbing.
3. Otherwise each part gives a piece of text: bare text keeps its wildcards, quoted text and the text of variables and of expressions are literal, and `~` and `~name` give the home folder (`$env.HOME`, or the account's, else the text stays; `` `$env.HOME` is not set ``).
4. When no bare part has `*`, `?` or a `[` with a `]`, the word is one string. Otherwise it is matched against the file names, and a word that matches nothing is `` no file matches `PATTERN` ``.

The value of a command substitution `(pipeline)` is the output of the pipeline as a string, with its final line feed. A redirection target, the folder of `use` and the value of `NAME=value` must expand to one argument (`the word expands to N arguments, not one`).

### Finding a command

The first word, if it is `run` and another word follows, is dropped (a lone `run` is `` `run` takes a command's name ``). The name is then looked up in this order:

1. `sudo` is never a function, an alias or a builtin, and cannot be defined or aliased (`sudo cannot be redefined`, `sudo cannot be an alias`); it is always `/system/bin/sudo`.
2. A function of the shell.
3. A builtin or text command.
4. A program. A name with a `/` is that path; otherwise each folder of `$env.PATH` in order, the first executable file winning. A file that is found and is not executable gives `permission denied` and the status 126, and nothing found `command not found` and 127. A `PATH` that is a string is one folder.

Aliases are not part of the lookup: they are rewritten in the lines typed at the prompt before they are run, only in the first word when it is a bare word, and function bodies are not rewritten. `msh` has no handling of `#!` lines: the system decides for a script. Words of the form `NAME=value` before a command are an error for a function and a builtin (`only programs take NAME=value words`), and set the environment of a program. A function takes no blocks (`a function takes no blocks`) and nor does a program (`a program takes no blocks`); a pipe into an expression is `an expression takes no input from a pipe`.

### Functions and options

A function declares its arguments and flags with types. A value of the declared type passes; any other is read from its text: `string`, `path`, `folder`, `file`, `command`, the system things (`service`, `user`, `app`, `permission`, `volume`, `device`) and `from` accept any text, a choice must equal one of its words, a bool is `true` or `false`, an int, float, size, duration or date is read as a literal (an int may be given for a float), a list is split at commas, and `any` is read as a literal or taken as a string. The messages are `` `F` has no flag `--NAME` ``, `` `F` takes N arguments, not M ``, and `` `F` takes a KIND for `KEY`, not `TEXT` ``. A flag that is last, or has no value, is `true`, which a flag of the type `string` takes as the text `true`. A script's options, declared with `param`, are set as globals: ``the script has no option `--NAME` ``, ``the option `--NAME` needs a value``, ``the option `--NAME` takes a KIND, not `TEXT` `` and ``the option `--NAME` is missing``.

A condition (`if`, `while`) is true or false by its value, which must be a bool, and a command used as a condition is true when it succeeds and false when it fails. `match` takes the first arm whose pattern matches (a literal by equality, a range for numbers, sizes, durations and dates, a list with `...rest`, a record with its keys, alternatives, `_`, a name that binds) and whose guard is true, and no arm is `` no arm of `match` matches VALUE ``; `for` needs a list (`` `for` takes a list, not a KIND ``).

## Behavior

### Pipelines

The commands of a pipeline are all found before any runs. Programs of neighbouring stages are started together, with a pipe between each two, in a process group of their own; a builtin or function stage first starts the programs before it, with their output captured, and runs on what they wrote. What passes between stages is a value or bytes:

- Between builtins and functions a value passes as it is.
- Into a program a value is written as text: a list of scalars one to a line, a record or a list of records one JSON object to a line, a scalar followed by a line feed (the value `null` is the text `null`).
- Out of a program into a builtin or function the bytes are a string, read as UTF-8 with replacement; the text commands cut it into lines and words.
- The last stage writes to standard output, or its output is the value of the pipeline when it is captured, as a string.

A value that is piped into a function does not reach its body. After a builtin or function stage fails, the stages that follow still run, with `null` as their input.

A pipeline followed by `&` runs in the background and must be of programs only (`only programs run in the background`); it prints nothing, its value is `null` and its status is 0. In a script, with no terminal, a foreground pipeline waits for all its programs.

### Redirections

| Redirection | A program | A builtin or function |
|---|---|---|
| `< FILE` | The file is its standard input | The file's text is its input |
| `> FILE`, `>> FILE` | The standard output is the file, created or appended | The output is captured and written to the file at the end, also when the command failed |
| `2> FILE` | The standard error is the file | The file is emptied first and the errors of the programs that it starts are appended |
| `2>&1` | The standard error is a copy of the standard output | Passed on to the programs that it starts |
| `>&2` | The standard output is a copy of the standard error | The captured output goes to the shell's standard error |

The redirections of a program are applied in the order written to the descriptors 0, 1 and 2, before the program is started with a cleared environment that is then filled with `$env`. A file that cannot be opened is `FILE: REASON`.

### Exit status

A program that ended by a code has that status, one that ended by a signal 128 and the signal number; `command not found` is 127 and `permission denied` 126; an error of a builtin, a function or an expression is 1. The status of a pipeline is that of the last stage that failed, and the messages are `exited with status N` and `ended by signal N`; there is no option to make an earlier stage count. The status is set after each top-level pipeline; `exit` and `return` do not change it, a foreground pipeline that stops leaves it 0, and a statement that is an expression leaves it as it was, except a parenthesised pipeline, which sets it as a pipeline does. At the prompt a value that is not `null` is written as a table or as text.

### Job control

Every pipeline that is started in the background is entered in the job table, in a script too, so that `jobs`, `kill %N` and `&` work there; but job control (process groups, the terminal's foreground group, stopping and bringing back) and the reports before each prompt exist only in an interactive session that owns a terminal. Each pipeline started has a process group of its own, made of its first process, and the foreground group is set with `tcsetpgrp`, while the shell shields itself from `SIGINT`, `SIGQUIT`, `SIGTSTP`, `SIGTTIN` and `SIGTTOU` with handlers that are reset when a program is started. A foreground pipeline ends or stops: when it stops the job stays, is made current and the line `[N]+  Stopped` followed by the command, with a blank line before and after it, is written on standard error; the shell then takes the terminal back. A job has a number (one more than the highest in use, so that numbers are reused), its process group, a state (`Running`, `Stopped` or `Done`) and a text (the words of its programs, the command names included, joined by spaces as they were expanded, and the stages with ` | `). A job is named by:

| Name | Job |
|---|---|
| `%`, `%%`, `%+` | The current job, the most recent |
| `%-` | The previous one |
| `%N` | The job number N |
| `%STRING` | The one job whose text starts with STRING |
| `%?STRING` | The one job whose text contains STRING |

The errors are `ID: not a job ID`, `ID: no such job` and `ID: more than one job matches`. Before each prompt the shell polls its children without waiting and writes the line of each job that is done, then forgets it; a line is `[N]MARK  STATE  COMMAND` with the mark `+`, `-` or a space and the state `Running`, `Stopped`, `Done`, `Done(CODE)` or `Killed(SIGNAL)`, padded to 24 columns. A stop is learned only when the shell waits or polls. Without job control (in a script) a background job is signalled process by process and nothing reports it.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A program is not found | No `PATH` folder has it | `command not found`, status 127 | Give the path |
| A program is not executable | The file exists without the execute right | `permission denied`, status 126 | Make it executable |
| A pattern matches nothing | No file matches | `no file matches `PATTERN``, status 1 | Quote the text, or fix the pattern |
| A stage fails | A builtin or function error | The pipeline goes on with `null` as input, and its status is the last failure | Check the status |
| A redirected command fails | The target file was already written | The file holds what was captured | Remove it |

## Security considerations

A program gets the whole environment of the shell and the descriptors 0, 1 and 2 as redirected. `sudo` cannot be shadowed by a function, an alias or a builtin, so that the elevation always runs the program of the system.
