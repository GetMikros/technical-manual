---
title: The builtins and text commands of msh
description: The commands that msh runs itself, the aliases, the wildcard rules and the text commands that cut, search, sort and convert the text and lists of pipelines, with their arguments and messages.
---

## Overview

`msh` runs some commands itself: the builtins, which change the shell's state, control its jobs and show information, and the text commands, which take text or a list from a pipe, or from the arguments, and give a value. All of them take values as arguments and none takes a block, except the text commands that name one. A builtin that has more arguments than it takes is `` `NAME` takes at most N arguments ``; one that is given a block is `` `NAME` takes no blocks ``. The page depends on [how `msh` runs commands](evaluation.md) and on [the language](language.md).

## The builtins

| Builtin | Behavior |
|---|---|
| `cd [FOLDER]` | Changes the working folder. With no argument it is `$env.HOME` (``$env.HOME` is not set``), with `-` it is `$env.OLDPWD` (`there is no previous folder`). Then `$env.OLDPWD` and `$env.PWD` are set. A failure is `PATH: REASON`. |
| `pwd` | Writes the working folder. |
| `exit [STATUS]` | Ends the shell with the status, or `$status` when there is none. A status that is not an integer is `` `exit` takes a status, not `TEXT` ``. |
| `print [-n] VALUE...` | Writes the values, each as program text without its final line feed, joined by a space, and a line feed unless `-n`. A value from a pipe comes first. |
| `source PATH` | Runs a script in the current scope, with its functions defined first (`` `source` takes a script's path ``, `PATH: REASON`, `PATH: line N: MESSAGE` for a syntax error, as `use` also gives); the reports of a run are not made during it. |
| `env` | The environment as a list of records `{name, value}` in the order of the names, the values kept as they are. |
| `jobs` | Writes the line of each job and forgets those that are done. |
| `fg [JOB]` | Brings the job, the current one by default, to the foreground, continues it and waits; a job that ended with a failure is that failure with the job's id as typed as the command (`%1: exited with status 3` for `fg %1`); one that stops is status 0. It fails with `` `fg` needs the terminal `` only while a completion is running it. |
| `bg [JOB]` | Continues the job in the background with `SIGCONT`, without waiting (`ID: the job has ended` for a done job). |
| `kill [-s SIGNAL \| -SIGNAL] TARGET...` | Signals each target, a job (`%N`) or a process ID. The signals are `HUP` 1, `INT` 2, `QUIT` 3, `KILL` 9, `USR1` 10, `USR2` 12, `TERM` 15 (the default), `CONT` 18, `STOP` 19 and `TSTP` 20, by name with or without `SIG`, or by number (`` `kill` does not know that signal ``, `` `kill` takes a job or process ID ``, `TARGET: REASON`, and for a target that is neither a job nor a number `not a job or process ID`). |
| `exec PROGRAM ARGUMENT...` | Replaces the shell with the program, found as for any command (a program that is not found or not executable fails as in any command, with 127 or 126) and given the environment as it stands; only a failure of the system's exec returns, as `PATH: REASON` with status 1 (`` `exec` takes a command ``). It fails with `` `exec` needs the terminal `` only while a completion is running it. |
| `history [--folders]` | Writes all the entries: those of `~/.msh_history` read at the start and those of this session, each as its number in 5 columns and the line, and with `--folders` the folder or `-`. |
| `alias`, `alias NAME`, `alias NAME = WORD...` | Lists the aliases as `name = words`, writes one, or defines one: an alias stands for one word at least, and `sudo` cannot be one. At the prompt `ls` is `ls -lh` and `la` is `ls -lah` at the start. `` `NAME` is no alias `` for one that is not defined; any other shape is `` `alias` takes `name = words…`, a name, or nothing ``. |
| `unalias NAME` | Removes an alias (`` `unalias` takes the name of an alias ``). |

There is no `set`, `declare`, `echo` (the builtin is `print`), `type`, `wait`, `which`, `test`, `true` or `false`: `let`, `fn` and `param` are statements of the language, and the others are programs or are not there.

## Aliases

An alias is rewritten in the lines that are typed at the prompt, before they are run: the first word, when it is a bare word that names an alias, is replaced by the words of the alias, which are then taken as quoted and are not expanded again. The body of a function is not rewritten, so aliases do not apply in scripts.

## Wildcards

A bare part of a word is a pattern when it has `*`, `?`, or a `[` and a `]` both in its text:

| Pattern | Matches |
|---|---|
| `*` | Any run of characters except `/` |
| `?` | One character except `/` |
| `[abc]`, `[a-z]`, `[!abc]` | One character of the set, a range, or not of the set (the negation is `!` only); a `]` first in the set is itself, and so is a `-` before the `]` |
| `**` as a whole component | Any number of folders, not entering folders whose names start with a dot, and following links to folders without a check for loops |

A component that starts with a dot is matched only by a pattern whose own component starts with a literal dot. A component with no wildcard is not listed, it must exist. Results are sorted by their text as bytes and without duplicates, relative names staying relative as they were typed; names that are not UTF-8 are skipped. There is no escape for a wildcard in bare text: quoting is how a word is kept literal.

## Text commands

These work on a string or a list from the pipe and give a value. A command that has no input is `` `NAME` takes its text from a pipe `` (or its list, or its value), and one given a value of the wrong kind `` `NAME` takes text, not a KIND `` or `` `NAME` takes a list, not a KIND ``. In the blocks of `where`, `each`, `sort-by` and `group-by` the name `$it` is the current item. A list or a single record is the items.

| Command | Behavior |
|---|---|
| `lines` | The text as a list of lines |
| `words` | The text as a list of the words that white space separates |
| `split SEP` | The text split at the exact separator, with no trimming (`` `split` takes a separator ``) |
| `table` | Text with a header row as a list of records: a column starts where a word of the header starts and ends where the next starts, its text trimmed; blank lines are ignored (`` `table` takes text with a header row ``) |
| `parse PATTERN` | For each line that matches the whole of the pattern, a record of its groups. A pattern such as `"{a} {b}"`: `{name}` is a group that matches as little as it can, except the last, which matches the rest when the pattern ends with it; other text is literal; lines that do not match are dropped (`` `parse` takes a pattern such as "{a} {b}" ``, `` `parse`'s pattern has a `{` without `}` ``) |
| `match REGEX` | For each line that matches the regular expression, a record with the `line` and its groups, by name or by index, `null` for a group that did not take part (`` `match` takes a regular expression ``) |
| `replace REGEX WITH` | Each string with every match replaced (`` `replace` takes a regular expression and its replacement ``) |
| `trim`, `upper`, `lower` | The string, or each string of a list, trimmed, in upper case, in lower case (`` `NAME` takes strings, not a KIND ``) |
| `len` | The number of characters, items or fields |
| `contains X` | Whether a string has the substring, or a list the item |
| `where BLOCK` | The items for which the block is true (`` `where` takes a block ``) |
| `each BLOCK` | The list of the values of the block for the items |
| `sort-by [BLOCK \| FIELD]` | A stable sort by the value of the block or the field, or by the items; keys of kinds that do not compare are `` `sort-by` found keys of kinds that do not compare `` |
| `group-by BLOCK \| FIELD` | A record whose keys are the keys' texts and whose values are the lists of items, in order (`` `group-by` takes a field or a block ``) |
| `first [N]`, `skip [N]` | The first item, or the first N as a list; all but the first N items (1 by default) (`` `first` takes a count, not `N` ``) |
| `uniq` | The items without the repeats, the first of each kept |
| `get PATH` | The item or field named by a dotted path (a number is an item, other text a field); over a list of records it maps each record (`` `get` takes a field ``) |
| `from json`, `to json` | Reads and writes JSON; any other format is `` `NAME` knows only `json` `` |

## Invariants

- A builtin never runs a program with `NAME=value` words: the words are an error.
- `sudo` is never an alias, a function or a builtin.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A builtin is given wrong arguments | Too many, a wrong shape or kind | The message above, status 1 | Correct the line |
| A text command has no input | It is not on the right of a pipe | `takes its text from a pipe`, status 1 | Pipe a value into it |
| `fg` or `exec` while a completion runs | A completion runs a pipeline that has one of them | `` `NAME` needs the terminal `` | Do not complete it |
