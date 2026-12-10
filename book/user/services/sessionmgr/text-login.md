---
title: Session manager text login
description: How the session manager runs first-boot setup and logins for the six text consoles, ends a session when its shell exits, and hands a session that the greeter authenticated to a console.
---

## Overview

The text console calls `mikros.session.TextLogin`, which the session manager serves on the channel that it gave the console at start. The console numbers its virtual consoles 1 to 6. For each of them the session manager runs the first-boot setup program, checks a user's credentials with the accounts service, starts the user's shell in a login session on the console's terminal, and ends the session when the shell exits. It also starts a session on a console for a user whom the greeter already authenticated, which it calls a handover.

The channel is not in the manifest, so no other process can connect to it. The questions that the same channel carries are in [authorization and elevation](authorization.md). The accounts service is described in [the accounts service](../accountsvc/index.md), and the processes that the session manager starts in [Launching and ending processes](../../processmgr/launcher.md).

## Model

### Consoles and sessions

A session is the user's shell, started on a console, as the leader of a new login session whose ID is the shell's process ID. The session manager keeps, for each console, the leader's process ID in `sessions`, and the set `running` of the consoles that have a session. A console has at most one session, and sessions on different consoles run at the same time.

A handover is a session for a console that a user is entitled to but that has not started yet: the console number, a random 64-bit number, the user's ID and name, the time it became valid, and the `Slot` in which the console's start of the session is reported. A console has at most one handover.

The flag `in_setup` is true while the setup program runs.

## Operations

All the calls are on the `TextLogin` channel and have the policy `public`: the console is the only holder. The answers to questions are in [authorization and elevation](authorization.md#operations). `NeedsSetup`, `Login` and `LoginHandover` are answered in the loop of the channel, so a call waits for the one before it; `RunSetup` replies from a task of its own.

### `TextLogin.NeedsSetup`

```text
NeedsSetup() -> (needed: bool)
```

Ordinal 1. No error clause.

| Field | Value |
|---|---|
| Effects | Lists the users. `needed` is true when the list is empty. When the call to the accounts service fails, `needed` is false. |

### `TextLogin.RunSetup`

```text
RunSetup(console: u8, terminal: base.Token) -> () error Status
```

Ordinal 2.

| Field | Value |
|---|---|
| Parameters | `console` must be 1. `terminal` is the token of the terminal that setup uses as standard input, output and error. |
| Blocks | Until the setup program has exited. |
| Effects | Starts `/system/bin/setup` with the app ID `system.setup`, as the session manager's own user (`u32::MAX`), not as a session leader, with the terminal as descriptors 0, 1 and 2 and the setup environment of [the reference](reference.md#the-programs-that-it-starts). It replies when the program exited, whatever its exit code was, which is logged. |

| Error | Returned when | State after |
|---|---|---|
| `BAD_STATE` | `console` is not 1, or setup runs already. | Unchanged. |
| `BAD_STATE` | The accounts service lists at least one user. | The flag is clear. |
| `PEER_CLOSED` | The call to the accounts service fails, or the call to the launcher fails. | The flag is clear. |
| `NO_RESOURCES` | The argument block or the standard handles cannot be made. | The flag is clear. |
| The status of `Spawn` | The launcher does not start the program. | The flag is clear. |

### `TextLogin.Login`

```text
Login(console: u8, name: string<32>, password: string<1024>, terminal: base.Token) -> () error Status
```

Ordinal 3.

| Field | Value |
|---|---|
| Parameters | `console` from 1 to 6. `name` and `password` are the user's credentials. `terminal` is the terminal of the session. |
| Blocks | While the accounts service checks the credentials, which it may delay after failed attempts, and while the launcher starts the shell. No other call of the channel is read meanwhile. |
| Effects | Starts `/system/bin/msh` with the app ID `system.cli`, as the user, as the leader of a new login session and session, with `/users/<name>` as its working directory, and the terminal as its descriptors 0, 1 and 2. The reply follows the start. A task waits for the shell. When the user's login mode is `DESKTOP` and a desktop is installed, a second task starts the desktop ([Desktops](desktop.md#after-a-text-login)). |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `console` is not 1 to 6. | Unchanged. |
| `BAD_STATE` | The console has a session. | Unchanged. |
| `ACCESS_DENIED` | The accounts service answers with any error to `Authenticate`. | Unchanged. |
| `PEER_CLOSED` | The call to the accounts service or to the launcher fails. | Unchanged. |
| `NO_RESOURCES` | The argument block or the standard handles cannot be made. | Unchanged. |
| The status of `Spawn` | The launcher does not start the shell. | Unchanged. |

### `TextLogin.LoginHandover`

```text
LoginHandover(console: u8, handover: u64, terminal: base.Token) -> () error Status
```

Ordinal 12.

| Field | Value |
|---|---|
| Parameters | `console` and `handover` are those of `OnHandover`. `terminal` is the terminal of the session. |
| Effects | Starts the session of the handover as `Login` does, with no credentials. The handover is removed first, and the start's result is given to the greeter's `Login` that waits for it. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_FOUND` | The console has no handover with that number, or it became valid more than 30 seconds ago. | The handover is as it was when the number does not match, and removed when it is too old. |
| `BAD_STATE` | The console has a session. | The handover is removed. |
| The errors of the start | As `Login` after the credentials. | The handover is removed. |

### `TextLogin` events

| Event | Ordinal | Fields | Sent when |
|---|---|---|---|
| `OnSessionEnded` | 4 | `console: u8` | The session of the console has ended, after its login session was ended and removed from the tables. |
| `OnHandover` | 11 | `console: u8`, `handover: u64`, `name: string<32>` | The greeter authenticated a user with the login mode `CONSOLE`, and the console is reserved for it. The console is to call `LoginHandover` within 30 seconds. |

The questions of [authorization and elevation](authorization.md#textlogin-events) are sent on the same channel.

## Behavior

### A login

```mermaid
sequenceDiagram
    participant C as Text console
    participant S as Session manager
    participant A as Accounts service
    participant L as Launcher
    C->>S: Login(console, name, password, terminal)
    alt console not 1 to 6
        S-->>C: INVALID_ARGS
    else the console has a session
        S-->>C: BAD_STATE
    else
        S->>A: Authenticate(name, password)
        alt refused
            S-->>C: ACCESS_DENIED
        else
            S->>L: Spawn msh, login session, terminal as descriptors 0 to 2
            alt does not start
                S-->>C: the status
            else
                S-->>C: OK
                S->>S: record the session, spawn the task that waits for it
                S->>A: GetLoginMode(user), for the desktop
            end
        end
    end
```

The session's environment is `HOME=/users/<name>`, `USER`, `LOGNAME`, `SHELL=/system/bin/msh`, `PATH=/system/bin:/system/commands` and `TERM=xterm-256color`. The `/system/commands` of the path is where the commands of packages are.

### The end of a session

The task that waits for the session starts with the session's leader.

```mermaid
flowchart TD
    A["Wait for the leader to exit"] --> B["KillLoginSession TERM"]
    B --> C["wait 5 seconds"]
    C --> D{"List and GetInfo: a process of the login session runs?"}
    D -- "yes" --> E["KillLoginSession KILL"]
    D -- "no" --> F["end the desktop linked to this session"]
    E --> F
    F --> G["remove the console from sessions and running"]
    G --> H["OnSessionEnded(console)"]
    H --> I["show the login again: greeter returned"]
    A -- "Wait fails" --> B
```

The shell is a child of the session manager, so `Wait` reports its exit. When the call fails, the session is ended at once as if it had exited. The ending of the linked desktop sends it `TERM` and does not wait for it, as [Desktops](desktop.md#ending-a-desktop) says, and the last step waits until that desktop is gone before it shows the login again.

A console whose session ended can log in again as soon as `OnSessionEnded` is sent.

### The handover

A handover moves a login that the greeter checked to a text console.

```mermaid
sequenceDiagram
    participant G as Greeter login
    participant S as Session manager
    participant C as Text console
    G->>S: reserve_console: the lowest console with no session and no handover
    Note over S: none free: BAD_STATE, nothing changed
    G->>C: OnHandover(console, number, name), valid from now
    C->>S: LoginHandover(console, number, terminal)
    alt the number matches and is under 30 seconds old
        S->>S: start the shell as Login does
        S-->>C: OK
        S-->>G: the result of the start
    else 30 seconds pass without a matching call
        S->>S: remove the handover
        S-->>G: TIMED_OUT
    end
```

`reserve_console` takes the lowest console of 1 to 6 that is in neither `sessions` nor the handovers, makes a 64-bit random number from the kernel, and stores the handover before anything is sent. It fails with `BAD_STATE` when every console is taken, and with `INTERNAL` when the random number cannot be made. `hand_over` sends `OnHandover` and waits up to 30 seconds from then for the console's start. It fails with `BAD_STATE` when the `TextLogin` server does not exist, with `PEER_CLOSED` when the event cannot be sent, and with `TIMED_OUT` when the time ends. In each failure the handover is removed. [The greeter](greeter.md#a-login) shows where they are used.

## Implementation

`serve` runs the channel in `main`'s own task. It keeps the accounts connection of the console, the set `running`, the flag `in_setup`, and a `Sessions` value that has what a start needs: the accounts connection, the directory, the launcher, `Requests`, the server, the executor's reactor and spawner. A start builds a `SpawnRequest` with the app ID, the user, the working directory, the argument block and the three standard handles, which are duplicates of the terminal token with the same rights.

## Invariants

- A console has at most one session and at most one handover. `Login` and the handover check `running`, and the start inserts the console into `sessions` and `running`, and the end removes it from both before the event.
- A handover is used once: the first call with its console and number removes it.
- A user is started from credentials only through `Authenticate`, or through a handover that the greeter made after `Authenticate`.
- A session's login session is the process ID of its shell.

Deliberately absent: a call that ends a session from the console, a check that `Login` and `Handover` are for a console that the console has in use, a second setup after a user exists, and a limit on the number of sessions of one user.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The credentials are refused | A wrong password or name, or any error of `Authenticate` | `Login` replies `ACCESS_DENIED`, and nothing starts. | The user tries again. |
| The accounts service delays | It delays after repeated failures of one name | The loop of the channel is busy, so `Cancel`, `AnswerAsk`, `NeedsSetup` and the others of every console wait for the answer. | The delay ends. |
| The shell does not start | The launcher refuses or fails | The reply carries the status, and the console stays free. | The user tries again. |
| The shell exits | The user logs out, or the shell fails | The session's processes get `TERM`, and `KILL` after 5 seconds when any runs. `OnSessionEnded` follows. | The console shows its login. |
| A handover is not taken | The console does not call `LoginHandover` in 30 seconds, or the channel closed | The handover is removed and the greeter's login fails with `IO`. | The user logs in at the greeter again. |
| The console closes `TextLogin` | The console ended | `serve` returns, and so does `main`. | None. |
| Setup ends with an error | The program exits with another code | `RunSetup` replies `OK`. The exit code is logged only. | None needed: `NeedsSetup` reports whether a user exists. |

## Security considerations

- The channel has one holder, the console, which the session manager started with the handle. The session manager trusts the `console` number it sends.
- A shell is started for a user only after `Accounts.Authenticate` accepted the credentials, or after the greeter's `Authenticate` for a handover. The handover's number is random, valid for 30 seconds for one console, and removed by the first call that names it.
- The session manager starts the shell with the app ID `system.cli` and the user's ID, in a login session of its own. For this it holds `system.user_id.set` and `system.identity.set`.
- A session's processes are ended with the session: `TERM`, and `KILL` after 5 seconds. A `KILL` that is sent puts the login session in the process manager's killed set, so the processes of the session start no process afterwards.
- The credentials are not overwritten after use.
