---
title: Programs
description: The programs of user/bin that the system ships. This page says what they share, how they take arguments and report errors, and lists each program with the page that describes it.
---

## Overview

A program is a package under `user/bin` with one binary. Most are small command-line tools in the manner of Unix, written on the [argument library](../lib/commands/cli/index.md); a few are large: the shell, the text console and the compositor. This chapter describes what each does, its options, its messages and its exit status. It does not describe how a program looks, as the manual covers technical behavior.

The page depends on the [argument library](../lib/commands/cli/index.md), which every tool uses for its options, help and errors, and on the [command library](../lib/commands/index.md), which gives the tools their access to services and file nodes. The programs reach files through the namespace of their [process](../processmgr/namespaces.md) and services through its directory.

## Model

### What the tools share

- **Arguments.** Options are short letters, which may be clustered (`-ab`, and `-n5` gives the option its value), or long names written in full (`--number`, `--number=5` or `--number 5`). A value is taken from the next argument whatever it looks like. `--` ends the options. No name is shortened. A tool that declares `stops` ends its options at the first operand, as `env`, `printf`, `sudo` and `timeout` do.
- **Help and colour.** Every tool has `--help`, which writes its usage, its options and a line about it (through the pager when it is long and the output is a terminal), and `--color auto|always|never`. Colour is on only for a terminal, or always when asked, and `NO_COLOR` set to anything but an empty text turns it off for `auto` only: `--color always` wins over it.
- **Errors.** A message is `NAME: REASON` on standard error, the reason in the error colour. An error in the arguments (an unknown option, a missing value, a missing or extra operand, a choice that is not allowed) ends the tool with status 2 before it does anything.
- **Exit status.** 0 for success, 1 for a failure, and 2 for invalid arguments. A tool that works on several operands goes on after an error and exits with 1 at the end.
- **Declarations.** Each tool has a file `NAME.msh` that declares its operands and options for the shell's completion; the tables on these pages are made from them. A tool also answers completion itself when the environment variable `MSH_COMPLETE` is 1.

### The tables

The tables of a tool list its operands (with their kind, and whether one is required, optional or takes all the rest) and its options (with the value they take). The options `--help` and `--color` are left out of them. Where a kind of operand is `file`, `folder` or `path`, completion offers names of the file system; the kinds `service`, `user`, `app`, `permission`, `volume` and `device` are completed from the services that know them.

## The programs

| Program | What it does | Page |
|---|---|---|
| `ls` | Lists folders and names files | [File listing](files/index.md#ls) |
| `stat` | Shows the facts about files | [File listing](files/index.md#stat) |
| `df` | Shows the volumes and their space | [File listing](files/index.md#df) |
| `du` | Shows the space that paths use | [File listing](files/index.md#du) |
| `find` | Walks folders and tests entries | [File listing](files/index.md#find) |
| `readlink` | Writes the targets of links or resolved paths | [File listing](files/index.md#readlink) |
| `realpath` | Writes absolute, resolved paths | [File listing](files/index.md#realpath) |
| `basename` | Writes the last component of names | [File listing](files/index.md#basename) |
| `dirname` | Writes the folder part of names | [File listing](files/index.md#dirname) |
| `pwd` | Writes the current folder | [File listing](files/index.md#pwd) |
| `cp` | Copies files and folders | [Copying and removing](files/changing.md#cp) |
| `mv` | Moves files and folders | [Copying and removing](files/changing.md#mv) |
| `rm` | Removes files and folders | [Copying and removing](files/changing.md#rm) |
| `rmdir` | Removes empty folders | [Copying and removing](files/changing.md#rmdir) |
| `mkdir` | Makes folders | [Copying and removing](files/changing.md#mkdir) |
| `ln` | Makes links | [Copying and removing](files/changing.md#ln) |
| `touch` | Creates files and sets their times | [Copying and removing](files/changing.md#touch) |
| `chmod` | Sets the stored mode | [Copying and removing](files/changing.md#chmod) |
| `mktemp` | Makes a file or folder with a new name | [Copying and removing](files/changing.md#mktemp) |
| `sync` | Writes files to storage | [Copying and removing](files/changing.md#sync) |
| `dd` | Copies blocks with conversions | [Copying and removing](files/changing.md#dd) |
| `cat` | Copies files to standard output | [Reading and selecting text](text/index.md#cat) |
| `head` | Writes the first lines or bytes | [Reading and selecting text](text/index.md#head) |
| `tail` | Writes the last lines or bytes, and follows | [Reading and selecting text](text/index.md#tail) |
| `tee` | Copies input to files and standard output | [Reading and selecting text](text/index.md#tee) |
| `cut` | Writes selected columns or fields | [Reading and selecting text](text/index.md#cut) |
| `grep` | Writes the lines that match a pattern | [Reading and selecting text](text/index.md#grep) |
| `less` | Shows text one screen at a time | [Reading and selecting text](text/index.md#less) |
| `sort` | Sorts lines | [Sorting, counting and making text](text/transforming.md#sort) |
| `uniq` | Writes runs of equal lines once | [Sorting, counting and making text](text/transforming.md#uniq) |
| `tr` | Translates, deletes and squeezes characters | [Sorting, counting and making text](text/transforming.md#tr) |
| `wc` | Counts lines, words and bytes | [Sorting, counting and making text](text/transforming.md#wc) |
| `seq` | Writes a sequence of numbers | [Sorting, counting and making text](text/transforming.md#seq) |
| `printf` | Writes a format with arguments | [Sorting, counting and making text](text/transforming.md#printf) |
| `echo` | Writes its arguments | [Sorting, counting and making text](text/transforming.md#echo) |
| `yes` | Writes a line again and again | [Sorting, counting and making text](text/transforming.md#yes) |
| `base64` | Encodes and decodes Base64 | [Sorting, counting and making text](text/transforming.md#base64) |
| `tar` | Makes, lists and unpacks tar archives | [Archives and sums](archives/index.md#tar) |
| `zip` | Makes and changes zip archives | [Archives and sums](archives/index.md#zip) |
| `unzip` | Unpacks, lists and checks zip archives | [Archives and sums](archives/index.md#unzip) |
| `md5sum` | Writes and checks MD5 sums | [Archives and sums](archives/index.md#md5sum-and-sha256sum) |
| `sha256sum` | Writes and checks SHA-256 sums | [Archives and sums](archives/index.md#md5sum-and-sha256sum) |
| `accounts` | Lists and changes users | [System administration](system/index.md#accounts) |
| `permissions` | Lists and sets permission decisions | [System administration](system/index.md#permissions) |
| `sudo` | Runs a command as an administrator | [System administration](system/index.md#sudo) |
| `pkg` | Installs, removes and makes packages | [System administration](system/index.md#pkg) |
| `power` | Powers off or restarts the machine | [System administration](system/index.md#power) |
| `services` | Lists and controls services | [System administration](system/index.md#services) |
| `volumes` | Lists, mounts and ejects volumes | [System administration](system/index.md#volumes) |
| `devices` | Lists devices | [System administration](system/index.md#devices) |
| `logs` | Writes and follows the system log | [Reporting and running](system/running.md#logs) |
| `ps` | Lists the processes | [Reporting and running](system/running.md#ps) |
| `uname` | Writes what system this is | [Reporting and running](system/running.md#uname) |
| `uptime` | Writes how long the system has run | [Reporting and running](system/running.md#uptime) |
| `hostname` | Writes the host name | [Reporting and running](system/running.md#hostname) |
| `whoami` | Writes the caller's user | [Reporting and running](system/running.md#whoami) |
| `date` | Writes and sets the time | [Reporting and running](system/running.md#date) |
| `env` | Runs a command with a changed environment | [Reporting and running](system/running.md#env) |
| `timeout` | Runs a command with a time limit | [Reporting and running](system/running.md#timeout) |
| `sleep` | Waits | [Reporting and running](system/running.md#sleep) |
| `true` | Succeeds | [Reporting and running](system/running.md#true-and-false) |
| `false` | Fails | [Reporting and running](system/running.md#true-and-false) |
| `clear` | Clears the screen | [Reporting and running](system/running.md#clear) |
| `setup` | Makes the computer's name and first account | [Setup and tests](system/session.md#setup) |
| `desktop` | Starts the desktop from the text console | [Setup and tests](system/session.md#desktop) |
| `selftest` | Runs the tests of a test image | [Setup and tests](system/session.md#selftest) |
| `msh` | The shell | [The shell msh](msh/index.md) |
| `console` | The text consoles | [The text console](console/index.md) |
| `compositor` | The display server of the desktop | [The compositor](compositor/index.md) |
