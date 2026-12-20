---
title: Tools that report on the system and run commands
description: The programs logs, ps, uname, uptime, hostname, whoami, date, env, timeout, sleep, true, false and clear. This page gives their options, what they read, their output, messages and exit status.
---

## Overview

These programs show the log, the processes, the user and host, the time and the system's version, change the environment or the duration that a command runs with, and do nothing in a small way. They call the services of the system by the name of a protocol, as the [administration tools](index.md) do, or the C library. Their options come from the [argument library](../../lib/commands/cli/index.md), and what all programs share is on the [programs page](../index.md). The programs that start the session and test the system are on [another page](session.md).

## The tools

### logs

`logs` writes the system log, from its first record or its last records, and can follow it. It needs the permission `admin.logs.read`.

| Option | Value | Meaning |
|---|---|---|
| `--app` | `app` | print only the records of app-id |
| `--pid` | `int` | print only the records of process pid |
| `--severity` | `[debug info warning error]` | print only the records of severity or higher |
| `-n` | `int` | print only the last count records that match |
| `-f` |  | print the new records as they come, until interrupted |
| `--json` |  | write the records as a JSON array of objects |

**Behavior.** `-f` with `--json` is refused (`-f and --json cannot go together`); `--pid` must be a number (`invalid process ID X`); `-n` a count (`invalid count X`); all status 2. `logs` connects to `mikros.log.Reader` with a connection that does not fail for a refusal (`not authorized`). With `-f` it first calls `Follow`. It then reads with `Read(after, 32)`, `after` starting at 0 and taking the highest sequence number seen, until a batch is empty, and keeps the records that match the severity and the process; with `-n N` it keeps the last N matching records (`-n 0` still reads everything and writes nothing). With `-f`, it then waits for the `OnRecords` events, skips the records at or below the last sequence number, writes the matching ones and flushes after each event; `-n` does not limit these.

A line is `TIME SEVERITY APP-ID[PID]: MESSAGE`. The time is `YYYY-MM-DDTHH:MM:SS.mmmZ` in UTC, or `-` for 0. The severity is `debug`, `info`, `warning` or `error`, or its number; debug lines are in the secondary colour, and warning and error in theirs. In the message `\` is written as `\\`, a line feed as `\n` and any other control character, a tab included, as `?`. With `--json` an array `[{"sequence":N,"time":S|null,"pid":N,"app_id":S,"severity":S,"message":S}]`, `[]` when none.

**Messages** (begin `logs: `): `cannot reach the service directory`, `not authorized`, `Read failed: ERROR`, `the log cannot be followed`, `the log service ended the connection`. **Exit status.** 0 without `-f`; 2 for invalid arguments; 1 for any failure, and with `-f` the end of the loop is always 1.

### ps

`ps` lists the processes, sorted by process ID, with their parent, user, app ID and executable.

| Option | Value | Meaning |
|---|---|---|
| `--json` |  | write the processes as a JSON array of objects |

**Behavior.** The process IDs are those that the process manager lists to the caller, and each is described; a process that has ended meanwhile (`ESRCH`) is skipped and any other error stops the listing, the processes being all collected before anything is written, so that nothing is written then. The caller needs the permission `system.processes.read`. The user is named by the C library, the number when it has no name, and `system` for 0, each looked up once. The table is `PID  PARENT  USER  APP ID  PATH`, the whole list of columns of the text form (the group, session and login session are in the JSON only), with the numbers right-aligned and the path in the colour of its type; with no process only the header. With `--json` `[{"pid":N,"parent":N,"process_group":N,"session":N,"login_session":N,"user":N,"user_name":S,"app_id":S,"path":S}]`. A closed pipe ends it quietly with status 0. **Messages** (begin `ps: `): `cannot list the processes: ERROR`, `cannot describe process PID: ERROR`, `cannot write the list: ERROR`. **Exit status.** 0; 1 for any failure.

### uname

`uname` writes what system this is: `Mikros` without options, and the fields that the options name.

| Option | Value | Meaning |
|---|---|---|
| `-a`, `--all` |  | every field, in the order of the options below |
| `-s`, `--kernel-name` |  | the system's name, Mikros |
| `-n`, `--nodename` |  | the host name |
| `-r`, `--kernel-release` |  | the booted system version |
| `-v`, `--kernel-version` |  | the booted system version |
| `-m`, `--machine` |  | the machine, x86_64 |
| `-p`, `--processor` |  | the processor, x86_64 |
| `-o`, `--operating-system` |  | the operating system, Mikros |
| `--json` |  | write an object with system, node, release, machine and os |

**Behavior.** `-a` selects the seven fields. Otherwise the fields chosen are written in a fixed order, system, node, release, version, machine, processor and operating system, and not in the order typed, joined by single spaces. The values are `Mikros` for the system and the operating system, the host name for the node, the booted version (from `mikros.boot.Version`, `Get`) for the release and version (`unknown` when it has none), and `x86_64` for the machine and the processor, which are fixed. The node is read only when it is asked for or with `--json`, the version only when it is asked for or with `--json`. With `--json` the field options are ignored and one object `{"system":"Mikros","node":S,"release":S|null,"machine":"x86_64","os":"Mikros"}` is written. **Messages** (begin `uname: `): `cannot read the host name: ERROR`, `cannot reach the service directory`, `Get of mikros.boot.Version failed: ERROR`. **Exit status.** 0; 1 for any of these (the failure of the version service fails the run whenever the release or the version is written, also in the plain form).

### uptime

`uptime` writes the time and how long the system has run, from the monotonic clock.

| Option | Value | Meaning |
|---|---|---|
| `-p`, `--pretty` |  | only how long the system has run, in words |
| `-s`, `--since` |  | only the time the system started |
| `--json` |  | write an object with the time, the seconds up and the start |

**Behavior.** At most one of `-p`, `-s` and `--json` (`-p, -s and --json cannot be used together`, status 2). The uptime is the monotonic clock in whole seconds, and the time is the wall clock in local time (the start is the wall clock now less the uptime, so that a change of the wall clock moves it) with the zone of the C library (UTC when it cannot be made). The plain form is `HH:MM:SS up X`, with `X` as `N min` below an hour (`0 min` below a minute), `H:MM` below a day and `D day(s), H:MM` from a day; `-p` writes `up 2 days, 1 hour, 3 minutes`, leaving out parts that are 0 and writing `up 0 minutes` below a minute; `-s` writes the start as `YYYY-MM-DD HH:MM:SS` in local time; `--json` writes `{"time":S,"up":N,"since":S}` with the times in UTC. **Messages** (begin `uptime: `): `cannot read the monotonic clock: ERROR`. **Exit status.** 0; 1 when the clock cannot be read; 2 for the combination above.

### hostname

`hostname` writes the host name, which `/system/config/hostname` sets.

| Option | Value | Meaning |
|---|---|---|
| `-s`, `--short` |  | only the part before the first dot |

**Behavior.** There is no operand (an operand is `unexpected argument X`, status 2). The name is read with the C library's `gethostname` into a buffer of 255 bytes; `-s` keeps what is before the first dot. **Messages** (begin `hostname: `): `cannot read the host name: ERROR`. **Exit status.** 0; 1 for a failed read or write.

### whoami

`whoami` writes the name of the caller's user: the user of the process, so under `sudo`, where the user is 0, `system`.

| Option | Value | Meaning |
|---|---|---|
| `--json` |  | write an object with the user's name and ID |

**Behavior.** The user ID comes from `getuid`. The ID 0 is `system`, with no lookup, as the account service does not list it. Otherwise `whoami` connects to `mikros.session.Accounts` and calls `ListUsers` with the ID less one, and takes the entry with that ID from the reply. The output is the name, or with `--json` `{"name":S,"id":N}`. **Messages** (begin `whoami: `): `cannot reach the service directory`, `ListUsers failed: ERROR`, `cannot find the name of user ID N`. **Exit status.** 0; 1 for any of these.

### date

`date` writes the time now, or the one given, in local time with the zone or in the format given, and with `-s` sets the system clock.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `format` | `string` | optional | + and the format to write the time in, with the conversions of strftime |

| Option | Value | Meaning |
|---|---|---|
| `-u`, `--utc` |  | write and read times in UTC |
| `-d`, `--date` | `string` | write this time instead of now |
| `-r`, `--reference` | `file` | write the modified time of this file |
| `-s`, `--set` | `string` | set the system time to this time |
| `-I`, `--iso-8601` | `[date seconds]` | write ISO 8601: the date, the default, or with seconds |
| `-R`, `--rfc-email` |  | write RFC 5322, as e-mail dates |
| `--rfc-3339` | `[date seconds]` | write RFC 3339: the date, or with seconds |
| `--json` |  | write an object with utc, local and zone |

**Behavior.** At most one of `-d`, `-r` and `-s` (`only one of -d, -r and -s may be given`) and one output format (`only one output format may be given`); the format operand starts with `+` (`the format must start with +: X`); all status 2. The time is the clock, or `-d`'s text, or the modified time of the file of `-r` (`FILE: ERROR`, status 1). A date text is `now`, `@SECONDS` with an optional fraction (negative allowed), `YYYY-MM-DD` (the day must exist), `HH:MM`, `HH:MM:SS` or `HH:MM:SS.FRACTION` (to 9 digits), or a date and a time joined by `T`, `t` or a space, with a zone after a date or a time (`Z` with or without a space): `Z`, `UTC` or `GMT`, or an offset `+HH`, `+HHMM` or `+HH:MM`, with `-` for west of UTC, hours to 23 and minutes to 59. A missing date is today's, a missing time 00:00:00 and a missing zone the local one (UTC with `-u`); a text that does not read, or that is out of range, is `invalid date "TEXT"` (the text in the language's debugging quotes), status 2. With `-s` the text is read first, and then the time, in nanoseconds since 1970, is sent to `mikros.time.Clock` with `SetUtc`, which asks an administrator through the permission broker for `admin.time.set`; the new time is written after it was set.

The default output is `%Y-%m-%d %H:%M:%S %Z` (as in `2026-11-15 10:08:07 CET`, in the secondary colour); `+FORMAT` is written by the conversions below with a line feed added; `-I` is `%Y-%m-%d`, and `-Iseconds` `%Y-%m-%dT%H:%M:%S%:z`; `--rfc-3339` is `%Y-%m-%d` and `--rfc-3339=seconds` `%Y-%m-%d %H:%M:%S%:z`; `-R` is `%a, %d %b %Y %H:%M:%S %z`; `--json` is `{"utc":S,"local":S,"zone":S}`. The offset and the abbreviation of the zone come from the C library; with `-u` they are 0 and `UTC`. The conversions are `%a %A %b %h %B %c %C %d %D %e %F %g %G %H %I %j %k %l %m %M %n %N %p %P %r %R %s %S %t %T %u %U %V %w %W %x %X %y %Y %z %Z %%`, with the flags `-` (no padding), `_` (spaces), `0` and `^` (upper case), a width, `%:z` and `%::z`, `E` and `O` accepted and ignored; `%N` is 1 to 9 digits of the fraction, 9 by default, and `%s` the seconds since 1970; an unknown conversion is written as it stands.

**Messages** (begin `date: `): the argument errors above, `FILE: ERROR`, `not authorized`, `SetUtc failed: STATUS`, `SetUtc failed: ERROR`, `the time is out of range`, `cannot reach the service directory`. **Exit status.** 0; 1 for an unreadable `-r` file and for any failure of `-s`; 2 for invalid arguments and dates (a bad date with `-s` sets nothing).

### env

`env` runs a command with the environment changed, or writes the changed environment when no command is given.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `command` | `command` | all the rest | name=value settings, then the command to run and its arguments |

| Option | Value | Meaning |
|---|---|---|
| `-i`, `--ignore-environment` |  | start with an empty environment |
| `-u`, `--unset` | `string` | remove the variable from the environment |
| `-C`, `--chdir` | `folder` | run the command in this folder |
| `-0`, `--null` |  | end each variable written with NUL, not a line feed |

**Behavior.** `-u NAME` removes a variable (`cannot unset "X": not a variable name` for an empty name or one with `=`). The operands are read from the first: each `NAME=VALUE` is a setting (`cannot set "X": no variable name` for an empty name), until the first operand with no `=`, which and everything after it is the command. `-0` with a command (`-0 cannot be used with a command`) and `-C` without one (`-C needs a command`) are refused with status 2. Without a command the environment of the process is changed, `-i` emptying it first, `-u` removing, and each setting replacing its variable in place or being added, and written as `NAME=VALUE` lines, or ending with NUL under `-0`, in the order of the environment. With a command it is started with the changes (`-i` clears the environment first, `-C` sets the folder) and waited for; its status is the command's code, `128` and the signal for a signal, or 1; a command that cannot be started is `PROGRAM: ERROR` (`PROGRAM in FOLDER: ERROR` with `-C`), with status 127 when it was not found and 126 otherwise. **Exit status.** As above; 2 for the refusals.

### timeout

`timeout` runs a command and sends it a signal when the duration is up.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `duration` | `string` | required | how long the command may run: a number with s, m, h or d, 0 for ever |
| `command` | `command` | all the rest | the command to run and its arguments |

| Option | Value | Meaning |
|---|---|---|
| `-s`, `--signal` | `string` | the signal to send when the time is up, TERM without |
| `-k`, `--kill-after` | `string` | send KILL this long after the signal, if it still runs |
| `--preserve-status` |  | exit with the command's status also when the time was up |
| `--foreground` |  | signal only the command, which may then read the terminal |

**Behavior.** The first operand is the duration and the rest the command; the options end at the first operand. A duration is as for `sleep`; 0 means no limit. `-s` names the signal, `TERM` by default, by name (`HUP` to `SYS`, with or without `SIG`, in either case) or by a number from 0 to 64; `-k` is a duration after which `KILL` is sent, 0 meaning never, and it has no effect when the duration is 0. Errors in these are `invalid duration X` and `invalid signal X`, status 2. Unless `--foreground` is given, `timeout` makes its own process group (`setpgid`, and goes on without it if that fails). A thread sleeps the limit, marks the time as up, and sends the signal to the command's process; when the group is in use and the signal is not `KILL` or `STOP`, `timeout` also ignores that signal itself and sends it to the group (and does the same for the `CONT` that follows); then it sends `CONT` unless the signal is `KILL`, `STOP` or `CONT`. With `-k` the thread then sleeps that long and sends `KILL` to the command's process only, not to its group. The main thread waits for the command.

**Messages** (begin `timeout: `): `PROGRAM: ERROR`, `waiting for PROGRAM: ERROR`, and the two above. **Exit status.** 124 when the time was up, unless `--preserve-status` was given, even when the command then exited with 0; otherwise the command's code, or `128` and the signal; 127 or 126 when the command could not be started; 2 for invalid arguments. With `-s STOP` and no `-k` the command stays stopped and `timeout` does not return.

### sleep

`sleep` waits for the sum of the durations.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `duration` | `string` | all the rest | how long to wait: a number with s, m, h or d, seconds without |

**Behavior.** Every operand is read first, and the first that does not read is `invalid duration X`, status 2, with no wait. A duration is digits, optionally a `.` and digits (`3.` and `.5` are fine, a bare `.` is not), and one lowercase suffix: `s` (the default), `m`, `h` or `d`; no sign, no exponent, no space and no capital. Digits of the fraction past the ninth are dropped. The sums saturate. Nothing is written. **Exit status.** 0; 2 for a bad or missing operand.

### true and false

`true` does nothing and succeeds, and `false` does nothing and fails, whatever their arguments.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `argument` | `string` | all the rest | ignored |

**Behavior.** Only an argument list that is exactly `--help`, or the environment variable `MSH_COMPLETE` set to 1, makes either read anything. `true --help` writes the help and exits 0; `false --help` writes the help and exits 1; with any other arguments `true` exits 0 and `false` exits 1.

### clear

`clear` clears the terminal's screen and its scrollback.

**Behavior.** It writes the bytes `ESC [ H`, `ESC [ 2 J` and `ESC [ 3 J` to standard output and flushes, with no check that standard output is a terminal. The option `--color` is accepted and has no effect. **Messages** (begin `clear: `): `cannot write: ERROR`. **Exit status.** 0; 1 for a failed write; 2 for an operand.
