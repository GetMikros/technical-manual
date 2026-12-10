---
title: Session manager greeter
description: How the session manager runs the compositor in greeter mode, serves its Login channel, logs a user in on a console or in a desktop, and falls back to the text console after repeated failures.
---

## Overview

When a desktop is installed, the session manager starts the compositor in greeter mode as the greeter account and gives it the seat for screen 1, until a user's compositor runs. It gives the compositor a `Login` channel and serves it: the compositor lists the users, logs one in with the name and password, and tells that it showed the welcome screen. A user whose login mode is `CONSOLE` gets a text console, and any other user gets a desktop.

The session manager restarts the compositor in greeter mode whenever it ends and a user's compositor does not run. After three exits within 60 seconds the text console's login takes over. This page describes what the session manager does with the compositor: what it starts, which handles it gives, and what it answers. Starting a desktop is in [Desktops](desktop.md), the handover of a console in [text login](text-login.md), and the seat in [seats](seats.md).

## Model

### When a desktop is installed

A desktop counts as installed, and the console is started with the argument `--desktop`, when all of this holds. The session manager reads two files through the `/system` and `/system/config` entries of its namespace; a missing entry means no desktop.

| File | Result |
|---|---|
| `programs/system.compositor.yaml` under `/system`: the compositor's program manifest | Missing: no desktop. Unreadable or larger than 16 MiB: an error is logged and there is no desktop. Only its existence matters. |
| `session.yaml` under `/system/config` | Missing: the desktop counts. Unreadable or larger than 16 MiB: an error is logged and the desktop counts. Otherwise the plain value `false` of the key `desktop` turns the desktop off, and anything else keeps it. |

A `session.yaml` that does not parse, is not a map, or has a `desktop` that is not the plain value `true` or `false` is logged as invalid with its line and column, and sets nothing, so the desktop counts. A key other than `desktop` is logged and ignored.

The result is read once at start and does not change while the service runs.

### The state

`Desktops` holds the greeter's side.

| Field | Meaning |
|---|---|
| `greeter` | The process ID of the compositor in greeter mode while it runs. |
| `greeter_connections` | Its `Compositor` channel, while it runs. [Desktops](desktop.md#forwarding-connections) says what it is used for. |
| `wanted` | Whether the compositor in greeter mode is to run when no user's compositor does. It is set at start, after a session ended, when screen 1 is asked for, and when a desktop did not start. It is cleared when the session manager ends the compositor for a login. |
| `ended` | Whether the session manager is ending the compositor itself, which is no exit. |
| `fallback` | Whether the compositor failed so often that the text console's login took over. |
| `changed` | The tasks that wait for any of these to change. |

## Operations

The `Login` channel is served only to the compositor in greeter mode, which holds its client end as `USER` 3. The calls have the policy `public`. `Login` runs in a task of its own, so that `WelcomeShown` is read while a login waits for it. `ListUsers` and `WelcomeShown` are answered in the channel's loop.

### `Login.ListUsers`

```text
ListUsers(after: u32) -> (users: vector<LoginUser, 64>, last: u32)
```

Ordinal 1. No error clause.

| Field | Value |
|---|---|
| Parameters | `after` is the ID of the last user that the caller has, or 0. |
| Effects | Calls `Accounts.ListUsers(after)` and replies with the name and full name of each user of the page, and `last`, the ID of the page's last user, or 0 for an empty page. |

When the call to the accounts service fails, no reply is sent at that time. A task makes a new connection to the accounts service once a second and asks again, with no limit, and replies with the list when one comes. The reply is never an empty list for a failure.

### `Login.Login`

```text
Login(name: string<32>, password: string<1024>) -> () error Status
```

Ordinal 2.

| Field | Value |
|---|---|
| Parameters | `name` and `password` of the user. |
| Blocks | While the accounts service checks the credentials, and then until the user's session is placed, as the paths below say. |
| Effects | For a user of the login mode `CONSOLE`, the session starts on the lowest free text console and the greeter's compositor is ended. Otherwise the user's compositor starts and gets the seat, the reply follows, and then the greeter's compositor is ended. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | `Authenticate` answers with any error. | Nothing changed. |
| `PEER_CLOSED` | The call to `Authenticate` or `GetLoginMode` fails. | Nothing changed. |
| `ALREADY_EXISTS` | Another `Login` of the channel is being handled, after the credentials were checked, or a desktop runs or starts. | Nothing changed. |
| `NOT_FOUND` | `GetLoginMode` answers that no user has the ID. | Nothing changed. |
| `BAD_STATE` | The login mode is `CONSOLE` and every console has a session or a handover. | Nothing changed. |
| `INTERNAL` | The login mode is `CONSOLE` and the random number of the handover cannot be made. | Nothing changed. |
| `IO` | The login mode is `CONSOLE`, and the handover fails: the console does not take it in 30 seconds, `TextLogin` is not served, or its start fails. | The greeter is wanted again and screen 1 is switched to. |
| `IO` | The user's compositor does not start, or exits within 200 milliseconds of getting the seat. | The link is removed, for an exit once the compositor's login session has ended. The seat is with the greeter's compositor. |

### `Login.WelcomeShown`

```text
WelcomeShown() -> ()
```

Ordinal 5. No error clause. Records that the compositor shows the welcome screen, which ends the wait of a login that follows `OnAuthenticated`, and replies.

### `Login.OnAuthenticated`

```text
OnAuthenticated(name: string<32>, full_name: string<128>)
```

Ordinal 4. An event. It is sent when the credentials were accepted and the session is to be placed: for a console user once a console is reserved, and for a desktop user once the desktop is linked. It carries the account's name and full name. The full name is the name itself when the accounts service does not list the user.

## Behavior

### Running the compositor

```mermaid
flowchart TD
    A["wait until wanted and no desktop is linked"] --> B["make the Compositor, Login and Seat channels"]
    B -- "fails" --> X["return, no fallback flag"]
    B --> C["Spawn the compositor as user 1, with the channels as USER 1, 3 and 7"]
    C -- "fails" --> X
    C --> D["set greeter and its Compositor channel, spawn its seat task, give it the seat"]
    D --> E["serve Login in a task of its own"]
    E --> F["wait for the compositor to exit"]
    F --> G["clear greeter, release its seat"]
    G --> H{"ended set: the session manager ended it?"}
    H -- "yes" --> A
    H -- "no" --> I["note the exit, drop those older than 60 seconds"]
    I --> J{"three exits?"}
    J -- "no" --> A
    J -- "yes" --> K["fallback set, switch to console 1's screen, return"]
```

`run` returns when it cannot make the channels or start the compositor, and after three exits. In both cases `main` logs that the text console's login takes over. Only the three exits set `fallback` and switch the screen to the first console. A compositor that exits starts again at once: there is no pause between starts.

The compositor in greeter mode is a child of the session manager, which waits for it with the launcher's `Wait`. It runs as the user with ID 1, in no login session of its own, with no working directory and no environment.

### Ending the compositor in greeter mode

`end_greeter` returns at once when none runs. Otherwise it sets `ended` and clears `wanted`, sends `TERM` to the compositor, and waits up to 5 seconds for `greeter` to clear. After that it sends `KILL` and waits with no limit. It runs in three places: before the desktop of a text session starts, after the reply of a desktop login, and before the handover of a console login.

### A login

```mermaid
flowchart TD
    A["Login(name, password)"] --> B{"Authenticate"}
    B -- "refused" --> E1["ACCESS_DENIED"]
    B -- "the call fails" --> E2["PEER_CLOSED"]
    B --> C{"another login being handled?"}
    C -- "yes" --> E3["ALREADY_EXISTS"]
    C --> D{"GetLoginMode"}
    D -- "no such user" --> E4["NOT_FOUND"]
    D -- "the call fails" --> E2
    D -- "CONSOLE" --> K1["reserve the lowest free console"]
    K1 -- "none free, or no random number" --> E5["BAD_STATE or INTERNAL"]
    K1 --> K2["OnAuthenticated, wait for WelcomeShown up to 2 seconds"]
    K2 --> K3["switch to the console's screen, end the greeter's compositor"]
    K3 --> K4["OnHandover to the text console, wait up to 30 seconds"]
    K4 -- "fails" --> E6["IO: greeter wanted again, switch to screen 1"]
    K4 --> R1["reply OK, to a compositor that has gone"]
    D -- "DESKTOP" --> D1["link the desktop, OnAuthenticated"]
    D1 -- "a desktop runs or starts" --> E7["ALREADY_EXISTS"]
    D1 --> D2["start the user's compositor, wait for WelcomeShown up to 2 seconds, give it the seat"]
    D2 -- "does not start" --> E8["IO"]
    D2 --> D3{"exited within 200 ms?"}
    D3 -- "yes" --> E8
    D3 -- "no" --> R2["reply OK, then end the greeter's compositor"]
```

The console path ends the greeter's compositor before the console starts the session, so its reply goes to a channel that has closed. The desktop path replies first.

The welcome wait begins when `OnAuthenticated` is sent. It ends when `WelcomeShown` arrived since then, or 2 seconds after the event, and logs how long it waited and by what it ended. On the console path the switch to the console's screen follows the wait, and on the desktop path the compositor of the user's session gets the seat after it.

### Showing the login again

`returned` runs when a text session or a desktop has ended. It does nothing when no desktop is installed, when the text console's login has taken over, or when a desktop is linked. For the end of a text session it first waits until the desktop that was started from it has ended. It then sets `wanted`, which starts the compositor in greeter mode when none runs, and when the screen that is shown is the one of the session that ended, which is screen 1 for a desktop and the console's screen for a text session, it switches to screen 1.

## Implementation

`greeter::run` is a task that the session manager starts when a desktop is installed and a third connection to the accounts service could be made. Without that connection no compositor in greeter mode is started, and nothing is logged. `serve` is a task that runs for each start of the compositor and ends when the compositor closes the `Login` channel. The `handling` flag is a `Cell` shared by the logins of one channel, and `Welcome` holds the `Login` server, the time of the last `OnAuthenticated`, and whether `WelcomeShown` came since.

## Invariants

- At most one compositor in greeter mode runs, and it is started only while no desktop is linked.
- The session manager ends the compositor in greeter mode itself only after `wanted` was cleared, so that its end is no exit.
- Only one login is placed at a time on a channel: a second that passes `Authenticate` meanwhile fails with `ALREADY_EXISTS`.
- A user is placed only after `Authenticate` accepted the credentials.

Deliberately absent: a delay between the starts of the compositor, a retry after `run` returned for a failed start, a time limit on the compositor's wait for the accounts service, and a reply to a `Login` that went to a closed channel.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The compositor does not start | The channels or the argument block cannot be made, or `Spawn` fails | `run` returns. The text console owns the seat and its login serves. `fallback` is not set, so a request for screen 1 sets `wanted` and the switch sends the console `SetScreen` with 1. | None until the service starts again. |
| The compositor exits | It fails, or is killed | It starts again at once. After three exits within 60 seconds the console's login takes over and the seat goes to the first console. | None until the service starts again. |
| No accounts connection | The third connection cannot be made at start | No compositor in greeter mode runs, with no log line. | None. |
| The accounts service does not answer `ListUsers` | Its connection fails | The call is answered when a new connection answers, one try a second. | The accounts service returns. |
| A login is refused | A wrong password or name | `ACCESS_DENIED`. The credentials are checked before any other state is looked at. | The user tries again. |
| A handover fails | No console is free, the text console is gone or too slow | `BAD_STATE`, or `IO` and the greeter's login screen comes back. | The user tries again. |
| The desktop dies at once | The compositor exits within 200 milliseconds of getting the seat | `IO`, and the seat returns to the greeter's compositor, which still runs. | The user logs in again. |

## Security considerations

- The compositor in greeter mode runs as the greeter account with the user ID 1, in no login session, with no environment. The session manager gives it the `Login`, `Seat` and `Compositor` channels only. The `Login` calls are public because only it holds the channel.
- A user is started only after `Authenticate` accepted the credentials in the same call, and the name is the one that was checked.
- A `wayland` connection from the greeter account goes to this compositor, which takes no other protocol and no other user's connection, as [Desktops](desktop.md#forwarding-connections) describes.
- `ListUsers` shows the name and full name of every user to the compositor.

## Considerations

**A user list is not answered empty while the accounts service is silent.** The compositor takes an empty list for a first boot, so the call waits and is answered when the list comes.

**`Login` runs as a task of its own.** `WelcomeShown` is then read while the login waits for it.

**A compositor that exits as soon as it has the seat fails the login.** The login is answered with success only after the compositor has run for 200 milliseconds with the seat.
