---
title: Programs that set up, start the desktop and test the system
description: The programs setup, desktop and selftest. This page says when each is started, what it asks and does, its messages and its exit status.
---

## Overview

Three programs belong to the system's own life rather than to a user's work. `setup` is the first-boot program that names the computer and makes its first account. `desktop` asks the session manager to start the desktop from the text console. `selftest` runs the tests of a test image. None of them is a command in the usual sense: `setup` and `selftest` have their own argument handling and `desktop` takes no operands. The page depends on the [session manager](../../services/sessionmgr/index.md), which starts `setup` and runs the desktop, and the [account service](../../services/accountsvc/index.md), which makes the account.

## The programs

### setup

`setup` is the first-boot program: the computer's name, then the first administrator account.

**Start.** The session manager's text login starts it as the app `system.setup`, as user `u32::MAX`, with the terminal as its descriptors 0 to 2 and `PATH=/system/bin:/system/commands` and `TERM=xterm-256color`, while it marks the console as being in setup ([Text login](../../services/sessionmgr/text-login.md)). Its manifest names the session manager as the one that may start it and gives it the folder `/system/config` for reading and writing. It ignores its arguments, has no `--help`, and does not use the argument library.

**Behavior.**

1. It writes `Welcome to Mikros.` and a blank line.
2. It asks `Computer name [mikros]: `. An empty answer is `mikros`; a name is 1 to 63 ASCII letters, digits and hyphens that do not start or end with a hyphen, otherwise it writes `A computer name has 1 to 63 letters, digits and hyphens, and does not start or end with a hyphen.` and asks again.
3. It writes the name and a line feed to `/system/config/hostname`, replacing the file (`Writing the computer's name failed: TEXT.` with the system's text of the error, which ends it with status 1).
4. It writes a blank line, `Create the first account, which administers this computer.` and a blank line, and connects to `mikros.session.Accounts` (`The accounts service cannot be reached.`).
5. It asks `User name: ` (a lowercase letter and up to 31 of `a` to `z`, `0` to `9` and `-`), `Full name: ` (not blank, at most 128 bytes: `Enter a full name of at most 128 bytes.`), `Password: ` with echo off (1 to 1024 bytes: `Enter a password of 1 to 1024 bytes.`) and `Repeat the password: ` (`The passwords differ.`); a wrong answer is told and asked again. The names are not trimmed, the computer's name is.
6. It calls `CreateUser` with the name, the full name, the kind administrator and the password. On success it writes `Created the administrator NAME.` and exits with 0. `AlreadyExists` is `NAME exists already. Choose another name.`, and the three questions are asked again; `AccessDenied` is `An account exists already, so setup is not needed.` and status 1; any other status is `Creating NAME failed: STATUS.` and the questions are asked again, without limit; a failure of the call is `The accounts service stopped answering.` and status 1.

Everything, errors too, is written to standard output, and the answers are read from standard input. When echo cannot be turned off the password is shown, with no message. End of input at any question ends it with status 1. The computer's name is written before the account step, so that a run that ends with `AccessDenied` has already replaced it.

### desktop

`desktop` starts the desktop from the text console.



**Behavior.** It connects to `mikros.session.Desktop` and calls `StartDesktop` without a time limit. The session manager checks that the caller is the process that the launcher describes and that its login session is a text console's, ends the greeter's compositor first, and starts the user's compositor in a new login session linked to the caller's ([the desktop](../../services/sessionmgr/desktop.md)). Nothing is written on success. **Messages** (begin `desktop: `): `no desktop is installed` (not supported), `a desktop is already running` (already exists), `not on a text console` (refused, which is also what the service says when the caller is not the process that the launcher describes), `StartDesktop failed: STATUS`, `StartDesktop failed: ERROR`, `cannot reach the service directory`. **Exit status.** 0 when it was started; 1 for any of these.

### selftest

`selftest` runs the system tests of a test image once each and reports them, and with `--poweroff` then powers the machine off. It exists only in test images, is started by the service manager, and holds the permission `admin.power.control`.

**Arguments.** It has its own parser, not the argument library: `--poweroff`, `--factor N` (a positive finite number) and the names of tests; any other word that starts with `-` is `selftest: unknown option X`, and errors in the options are status 1, not 2. `--poweroff` anywhere in the arguments is found before they are parsed, so that the machine is powered off even when the options are wrong.

**Behavior.**

1. The speed factor is `--factor`, or is measured: five rounds of a workload of 20,000 event signals, 256 pages touched and 1,000 round trips between two threads, the fastest round compared with 60 ms, the ratio limited to 1 to 50 (a given factor is not limited). It always writes `selftest: factor N.N`, measured or given, before the folder of tests is read.
2. The time allowed for a test is 60 seconds times the factor.
3. The tests are the entries of `/system/bin/tests`, sorted (every entry, with no check of its kind; a folder that is not there is no tests). Named tests must exist (`selftest: there is no test X`, status 1) and are run in sorted order, once each; an unreadable folder is `selftest: reading /system/bin/tests: ERROR`.
4. Each test is started with its output as the program's own and polled every 50 milliseconds; at the time limit it is killed with `KILL` (the test's own process only) and waited for. A test that cannot be started is `selftest: starting PATH: ERROR` and counts as 127, and one that cannot be waited for `selftest: waiting for PATH: ERROR`, is killed and counts as 127, so that a `FAIL NAME 127` line follows.
5. Messages of errors go to standard error. After each test one line on standard output: `selftest: PASS NAME`, `selftest: FAIL NAME STATUS` for a status other than 0, `selftest: FAIL NAME signal N` or `selftest: FAIL NAME timeout`. At the end `selftest: N passed, M failed`.
6. With `--poweroff` it connects to `mikros.service.Control` and calls `Shutdown` with power off; a failure is `selftest: powering off: ERROR` (`the process has no directory`, or `connecting to mikros.service.Control: RESULT` or `Shutdown: RESULT` with the debugging form of the result of the call) and the status is 1.

**Exit status.** 0 when every test passed, which includes no tests at all; 1 otherwise, an error in the options or the folder included.
