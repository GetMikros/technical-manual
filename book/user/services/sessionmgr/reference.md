---
title: Session manager reference
description: The cards of Authorization, Prompter, Elevation and Desktop, and the constants, startup handles, spawn requests and argument block of the session manager.
---

## Overview

This page has the cards of the protocols that the session manager serves to other services and commands: `mikros.session.Authorization`, the `Prompter` that it registers with the broker, `mikros.session.Elevation` and `mikros.session.Desktop`, each with one method. The other protocols that it serves have their cards beside their behavior: `TextLogin` in [text login](text-login.md) and [authorization and elevation](authorization.md), `Login` in [the greeter](greeter.md), and `Session` in [desktops](desktop.md) and [authorization and elevation](authorization.md). [The session manager](index.md) describes the whole service.

A method with an error clause returns a value of `mikros.base.Status`. The ordinal is the number after `@` in the MIDL file. The access of each method is the access policy file of its protocol, and sessionmgr decides it in code.

## Operations

### `Authorization.Authorize`

```text
Authorize(client: ClientIdentity, via: string<128>, action: string<64>, reason: string<256>) -> (allowed: bool, admin: u32) error Status
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `client` is the identity of the process that wants the permission: process ID, user, app ID, admin flag, kernel object ID and portable checksum. `via` is the app ID of the service that asks for its client, or empty. `action` is the permission that is asked for. `reason` is the text that the question shows. |
| Access | Data-dependent. The connection is served only when the `Provider.Connect` that the service manager sent carries the app ID `system.permbroker`; any other connection is dropped. Policy file: `data-dependent:sessionmgr::main`. |
| Blocks | Until the question ends, as [authorization and elevation](authorization.md#the-life-of-a-question) describes: the answer, a cancel, 60 seconds after the question was sent, or the end of the client. A question for a front end that has another open question waits for that one first. |
| Effects | A client that an administrator elevated, while that user is still an administrator, is allowed at once with that user as `admin`, and nothing is asked. Otherwise the front end of the client's login session is asked with `OnAuthorize`, and the call replies when it ends. |

The method returns no error status. The reply carries the outcome.

| Outcome | Reply | State after |
|---|---|---|
| The client is elevated by an administrator who still is one | `allowed` true, `admin` that user | Nothing opened. One log line. |
| An administrator answered with credentials of an administrator | `allowed` true, `admin` that user's ID | The question is closed. |
| Wrong credentials, or credentials of a user who is not an administrator | `allowed` false, `admin` 0 | The question is closed, and it cannot be answered again. |
| `Cancel` from the front end | `allowed` false, `admin` 0 | The question is closed. |
| No answer within 60 seconds | `allowed` false, `admin` 0 | The question is closed, and the front end gets `OnAuthorizeEnded`. |
| The `OnAuthorize` could not be sent | `allowed` false, `admin` 0 | The question is closed, and `OnAuthorizeEnded` is tried. |
| The client's process ID has no login session that has a front end, or the launcher does not describe the same process | `allowed` false, `admin` 0 | Nothing opened. |
| The client ended while the question was open | None | The question is closed and the front end gets `OnAuthorizeEnded`. |

### `Prompter.Ask`

```text
Ask(client: ClientIdentity, via: string<128>, permission: string<64>, reason: string<256>) -> (decision: Decision)
```

Ordinal 1. No error clause. `Prompter` is `mikros.permissions.Prompter`, whose client end the session manager gives to the broker with `RegisterPrompter`.

| Field | Value |
|---|---|
| Parameters | As `Authorize`, with `permission`, a `user` permission, in place of `action`. |
| Access | Public. Only the broker holds the channel. |
| Blocks | As `Authorize`. |
| Effects | The front end of the client's login session is asked with `OnAsk`, and the call replies when the question ends. |

| `decision` | When |
|---|---|
| `ALLOWED` | The front end answered `AnswerAsk` with `allowed` true. |
| `DENIED` | The front end answered `AnswerAsk` with `allowed` false. |
| `UNDETERMINED` | The client has no front end or is not the process the launcher describes, the `OnAsk` could not be sent, the question was cancelled, 60 seconds passed, or the client ended. |

The reply is always sent, also for a client that ended.

### `Elevation.Elevate`

```text
Elevate(reason: string<256>) -> (admin: u32) error Status
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `reason` is the text that the question shows. The caller is the client that the service manager named when it forwarded the connection. |
| Access | Data-dependent: the caller's login session must not be 0. Policy file: `data-dependent:sessionmgr::elevate::elevate`. |
| Blocks | As `Authorize`, for the action `admin.run`. |
| Effects | The caller is asked as `Authorize` asks, with an empty `via`. When an administrator allows it, the caller's process is marked as elevated by that administrator through `Elevations.SetAdmin`, and the reply is that administrator. A process that was elevated before keeps the administrator who elevated it, and that is the reply. Each call is logged with the process ID, the path, the reason and the outcome. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | `GetInfo` of the caller's process ID fails, or its login session is 0. | Nothing opened. |
| `ACCESS_DENIED` | The question was not allowed: wrong or non-administrator credentials, a cancel, no answer in 60 seconds, or no front end. | The question is closed. |
| `BAD_STATE` | The session manager has no `Elevations` channel, or `SetAdmin` answered `BAD_STATE` and `GetAdmin` then gives 0. | The question was answered, and nothing is marked. |
| `NOT_FOUND`, `NO_RESOURCES` | The status of `SetAdmin`: no running process has the caller's kernel object ID, or the process manager cannot make the endpoints. | As [Permissions in the process manager](../../processmgr/permissions.md) gives for it: after `NO_RESOURCES` the flag is written without a binding. |
| `PEER_CLOSED` | The call to the `Elevations` channel fails, or `SetAdmin` answers it. | As for `SetAdmin`. |

When `SetAdmin` answers `BAD_STATE`, which it does for a process that is elevated already, the session manager reads the flag with `GetAdmin` and replies with the administrator it finds, so a second `Elevate` of an elevated process succeeds with the first administrator. A caller that ended while the question was open gets no reply.

### `Desktop.StartDesktop`

```text
StartDesktop() -> () error Status
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | None. The user is the caller's user. |
| Access | Data-dependent: the caller must be the process that the launcher describes for its process ID, and run in the login session of a text console's session. Policy file: `data-dependent:sessionmgr::desktop::start`. |
| Blocks | While the greeter's compositor is ended, up to 5 seconds and then until it is gone; while the desktop's compositor starts and the seat is given to it. |
| Effects | The compositor of the user's session starts in a new login session that is linked to the caller's text session, and gets the seat. The compositor in greeter mode is ended first. [Desktops](desktop.md#starting-a-desktop-from-a-text-session) has the sequence. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The caller is not the process the launcher describes for its process ID, or its login session is not the session of a text console. | Nothing changed. |
| `NOT_SUPPORTED` | No desktop is installed. | Nothing changed. |
| `PEER_CLOSED` | The call to the accounts service for the name of the user fails. | Nothing changed. |
| `NOT_FOUND` | The accounts service does not list the caller's user. | Nothing changed. |
| `ALREADY_EXISTS` | A desktop runs or starts. | Nothing changed. |
| `NO_RESOURCES` | The channels or the argument block for the compositor cannot be made. | The greeter's compositor was ended if it ran, the link is removed and the greeter is wanted again. |
| The status of `Spawn`, or `PEER_CLOSED` | The launcher does not start the compositor, or the call fails. | As above. |

Success is reported once the compositor has the seat.

## Types

### Limits and times

| Name | Value | Meaning |
|---|---|---|
| Question wait | 60 s | How long a question waits for an answer, counted from when the question was sent. The question then ends. |
| Client look | 1 s | How often a waiting question looks whether its client still runs. |
| Grace | 5 s | The time between `TERM` and `KILL` for a text session, for the login session of a desktop and for the greeter's compositor. |
| Handover | 30 s | How long a handover's number is valid. Beyond it `LoginHandover` fails with `NOT_FOUND` and the greeter's `Login` with `IO`. |
| Welcome wait | 2 s | The longest wait for `WelcomeShown` after `OnAuthenticated`. |
| Settle | 200 ms | How long a desktop's compositor must run with the seat before the greeter's `Login` succeeds. |
| Greeter exits | 3 in 60 s | The exits of the compositor in greeter mode that make the text console's login take over. |
| Consoles | 1 to 6 | The numbers of the text consoles. A `TextLogin.Login` for another number fails with `INVALID_ARGS`. |
| Setup console | 1 | The one console where `RunSetup` works. |
| Greeter user | 1 | The user ID of the account of the compositor in greeter mode. |
| Seat poll | 1 s | How often the displays and input devices are looked for. |
| Reopen | 2 s, every 50 ms | How long and how often a device is opened again while its previous connection is still being closed. |
| User list retry | 1 s | How often a greeter's `ListUsers` is tried again while the accounts service gives no list. |
| Settings files | 16 MiB | The largest file that it reads, for the compositor's program manifest and `session.yaml`. A larger file fails the read, as [the greeter](greeter.md#when-a-desktop-is-installed) describes. |

### Startup handles

| Process | Role and ID | Handle |
|---|---|---|
| Console | `USER` 3 | The client end of `TextLogin`. |
| Console | `USER` 7 | The server end of `Seat`. |
| Compositor in greeter mode | `USER` 1 | The server end of `Compositor`. |
| Compositor in greeter mode | `USER` 3 | The client end of `Login`. |
| Compositor in greeter mode | `USER` 7 | The server end of `Seat`. |
| Compositor of a user's session | `USER` 1 | The server end of `Compositor`. |
| Compositor of a user's session | `USER` 2 | The client end of `Session`. |
| Compositor of a user's session | `USER` 7 | The server end of `Seat`. |
| Setup and a user's shell | `STDIN`, `STDOUT`, `STDERR` with the IDs `0x80000000`, `0x80000001`, `0x80000002` | A duplicate of the terminal token that the console gave, with the same rights. The ID holds the descriptor number in its low bits and the descriptor kind 8, a terminal, from bit 28. |

The session manager itself reads a kernel log handle with `USER` ID 2 from its own startup handles, when it is given one.

### The programs that it starts

Every request has `umask` `u32::MAX`, which the process manager reads as its default, and an argument block whose first argument is the path.

| Program | Path | App ID | User | `login_session`, `new_session` | Working directory | Environment |
|---|---|---|---|---|---|---|
| Console | `/system/bin/console` | `system.console` | The session manager's own, `u32::MAX` | false, false | None | None. With a desktop installed the second argument is `--desktop`. |
| Setup | `/system/bin/setup` | `system.setup` | The session manager's own, `u32::MAX` | false, false | None | `PATH=/system/bin:/system/commands`, `TERM=xterm-256color` |
| A user's shell | `/system/bin/msh` | `system.cli` | The user | true, true | `/users/<name>` | `HOME=/users/<name>`, `USER`, `LOGNAME`, `SHELL=/system/bin/msh`, the `PATH` and `TERM` of setup |
| Compositor in greeter mode | `/system/bin/compositor` | `system.compositor` | 1 | false, false | None | None |
| Compositor of a user's session | `/system/bin/compositor` | `system.compositor` | The user | true, false | `/users/<name>` | `HOME=/users/<name>`, `USER`, `LOGNAME`, `SHELL=/system/bin/msh`, `PATH=/system/bin` |

`<name>` is the user's account name. The compositors' environments have no `TERM`.

### The argument block

A memory object that the process manager reads as the arguments and the environment. Little-endian.

| Offset | Size | Field |
|---|---|---|
| 0 | 4 | The number of arguments. |
| 4 | 4 | The number of environment strings. |
| 8 | The rest | Each argument, then each environment string, each followed by one zero byte. |

The size of the memory object is the length of the bytes rounded up to a multiple of 4096.
