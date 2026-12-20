---
title: Session manager desktop
description: How the session manager starts the compositor of a user's session, links it to a text session, serves its Session channel, ends it, and forwards app connections to it.
---

## Overview

A user's desktop is the compositor, started by the session manager as the leader of a login session of its own, with the user's identity. It starts in one of two ways: from a text session, through `Desktop.StartDesktop` or after a text login of a user whose login mode is `DESKTOP`, and from the greeter's `Login` for such a user. The session manager gives it a `Compositor` channel, a `Session` channel and the seat, serves the `Session` channel, forwards the Wayland, opener and file picker connections of the user's apps to it, and ends its login session when the compositor exits or the text session it came from ends.

At most one desktop runs or starts at a time. The `StartDesktop` card is in [the reference](reference.md#desktopstartdesktop), the greeter's side in [the greeter](greeter.md), the seat in [seats](seats.md) and the questions that the `Session` channel carries in [authorization and elevation](authorization.md). What the compositor does with its channels is described with [the compositor](../../programs/compositor/index.md#connections).

## Model

### The link

The state of the desktop is `Linked`, in `Desktops`.

| Field | Meaning |
|---|---|
| `leader` | The compositor's process ID, which is its login session's ID, once it runs. |
| `text_session` | The login session of the text session that the desktop was started from. None for a desktop that the greeter started. |
| `user` | The user of the desktop. |
| `exited` | The compositor has exited and its login session is being ended. |
| `text_ended` | The text session that it came from was sent `TERM`, which ends the desktop too. |

`Desktops` also holds the `Session` server of the compositor, which the questions of the desktop's login session are asked on, and its `Compositor` channel, on which connections are forwarded. Both are set when the compositor runs and cleared when it ends.

A link exists from the check in `StartDesktop` until the end of the desktop's login session, so a second `StartDesktop`, or a login at the greeter, fails with `ALREADY_EXISTS` until then.

## Operations

`StartDesktop` is in [the reference](reference.md#desktopstartdesktop). The `Session` channel is served to the compositor of the user's session, which holds its client end as `USER` 2, and its calls have the policy `public`. The calls that answer questions are in [authorization and elevation](authorization.md#operations).

### `Session.Logout`

```text
Logout() -> () error Status
```

Ordinal 1.

| Field | Value |
|---|---|
| Effects | Sends `TERM` to the desktop's login session, which the compositor leads. The reply follows the signal. The end of the desktop is as [Ending a desktop](#ending-a-desktop) describes. |

| Error | Returned when | State after |
|---|---|---|
| The status of `KillLoginSession` | The launcher refuses the signal, as [Launching and ending processes](../../processmgr/launcher.md) lists. | As that card says: some processes of the session may have the signal. |
| `PEER_CLOSED` | The call to the launcher fails. | Not known to the session manager. |

### `Session.Shutdown`

```text
Shutdown(kind: ShutdownKind) -> () error Status
```

Ordinal 2.

| Field | Value |
|---|---|
| Parameters | `kind` is `POWER_OFF` or `RESTART`. |
| Blocks | Until `Control.Shutdown` replies, which it does only after a failure. The channel reads no other request meanwhile. |
| Effects | Sends `TERM` to the desktop's login session, and ignores the answer. It then connects to `mikros.service.Control` through the directory and calls `Shutdown(kind)`, with the session manager's own permission `admin.power.control`. |

| Error | Returned when | State after |
|---|---|---|
| `NO_RESOURCES` | The channel for `Control` cannot be made. | The login session has `TERM`. |
| `ACCESS_DENIED` | The directory refuses or fails the connection to `Control`. | The login session has `TERM`. |
| `PEER_CLOSED` | The call to `Control` fails. | The login session has `TERM`. |
| The status of `Control.Shutdown` | As [the service manager's card](../../servicemgr/reference.md#controlshutdown) lists. | The login session has `TERM`. |

### Events

The `Session` events `OnAuthorize`, `OnAuthorizeEnded` and `OnAsk` are in [authorization and elevation](authorization.md#session-events).

## Behavior

### Starting a desktop from a text session

```mermaid
sequenceDiagram
    participant C as Caller in a text session
    participant S as Session manager
    participant G as Greeter's compositor
    participant L as Launcher
    participant K as User's compositor
    C->>S: StartDesktop
    alt the caller is not in a console's session
        S-->>C: ACCESS_DENIED
    else no desktop installed
        S-->>C: NOT_SUPPORTED
    else
        S->>S: name of the user, from the accounts service
        alt the call fails, or the user is not listed
            S-->>C: PEER_CLOSED or NOT_FOUND
        else a desktop is linked already
            S-->>C: ALREADY_EXISTS
        else
            S->>S: link the desktop to the console's login session
            opt the greeter's compositor runs
                S->>G: TERM, KILL after 5 seconds, wait until it is gone
            end
            S->>L: Spawn the compositor as the user, in a new login session
            alt it does not start
                S->>S: remove the link, want the greeter again
                S-->>C: the status
            else
                S->>S: serve its Session channel, take its Seat events
                S->>K: the seat, through AddDisplay and AddInput
                S-->>C: OK
            end
        end
    end
```

The compositor gets the channels `Compositor` as `USER` 1, `Session` as `USER` 2 and `Seat` as `USER` 7, the user's identity and app ID `system.compositor`, a login session of its own, and the user's folder as its working directory. [The reference](reference.md#the-programs-that-it-starts) has the request. The link is made before the greeter's compositor is ended.

When the compositor has started, the session manager sets its `Compositor` channel and `leader`, spawns a task that takes the events of its `Seat`, a task that serves its `Session`, and gives it the seat with `set_desktop`: the shown screen becomes 1, the compositor is the owner of screen 1, and the greeter's compositor loses its devices. A task then waits for the compositor to exit.

### After a text login

After a successful `TextLogin.Login`, a task reads the user's login mode. When a desktop is installed and the mode is `DESKTOP`, it starts the desktop as `StartDesktop` does, for the console that the user logged in on. A failure is logged with the console and the status and the text session stays. A mode of `CONSOLE`, or no desktop installed, does nothing.

### Starting a desktop from the greeter

For a user of the login mode `DESKTOP`, `Login` of the greeter links the desktop with no text session, sends `OnAuthenticated`, starts the compositor and waits for `WelcomeShown`, up to 2 seconds from the event, before the compositor gets the seat. The greeter's compositor keeps running until the reply of `Login`. [The greeter](greeter.md#a-login) shows the whole sequence. `Login` succeeds when the user's compositor has had the seat for 200 milliseconds without exiting.

### Ending a desktop

```mermaid
flowchart TD
    A["the compositor exits, for example after TERM to its login session from Logout or the end of the text session"] --> B["set exited, wake the waiting tasks"]
    B --> C{"started from a text session that was not ended?"}
    C -- "yes" --> D["release the seat, showing that console's screen"]
    C -- "no" --> E["release the seat; the owner of the shown screen takes it"]
    D --> F["clear the Compositor channel"]
    E --> F
    F --> G["TERM to the login session, wait 5 seconds, KILL"]
    G --> H["clear the link"]
    H --> I["show the login again: greeter returned"]
```

The task that waits for the compositor does these steps once `Wait` reports its exit. The seat goes back as soon as the compositor has exited, so a login at the greeter that waits for the compositor sees it. The session of the desktop is ended after that. The `KILL` is always sent, and it puts the login session in the process manager's killed set.

When the text session that a desktop came from ends, `end_linked` marks `text_ended` and sends `TERM` to the desktop's login session, and the steps above follow. It does nothing while the compositor has not started yet, and then the desktop keeps running. The end of the text session then waits for the link to clear before it shows the login again.

### Forwarding connections

The manifest provides `wayland`, `mikros.desktop.Opener` and `mikros.desktop.FilePicker`, and the session manager serves none of them. For each connection it runs `forward` in a task, which sends the server end on a `Compositor` channel with the client's identity.

| Client | Protocol | Where it goes |
|---|---|---|
| A process of the linked desktop's user, while the desktop's compositor runs | `wayland` | `Compositor.Connect(client, identity)` of the user's compositor. |
| The same | `mikros.desktop.Opener` | `Compositor.ConnectOpener(client, identity)`. |
| The same | `mikros.desktop.FilePicker` | `Compositor.ConnectFilePicker(client, identity)`. |
| A process of the greeter account, user 1, while the compositor in greeter mode runs | `wayland` | `Compositor.Connect` of the greeter's compositor. |
| Any other client, or when no compositor runs for it | Any | The server end is dropped, which closes the connection, and nothing is logged. |

The three messages are one-way. The identity is the `ClientIdentity` that the service manager forwarded. A failed send is logged as "forwarding a {protocol} connection failed". The client's user is compared with the desktop's user only: a process of that user in the text session is forwarded as well. The greeter's compositor takes `wayland` only, so an opener or file picker connection from the greeter account is dropped. The compositor of a user's session serves `Connect` only; it logs and drops `ConnectOpener` and `ConnectFilePicker` too (see [the compositor](../../programs/compositor/index.md#connections)).

### The Session channel

`serve_session` serves the channel until the compositor closes it. It sets the `Session` server in `Desktops` first, and clears it at the end. A request is answered before the next is read: `Logout` and `Shutdown` wait for the launcher and for the service manager, and `Answer` for the credentials.

## Implementation

`start` and `start_for` are the two entries of a text session, `start_from_greeter` the entry of the greeter, and they share `launch`, which spawns the compositor, sets the link's `leader`, the channels and the tasks, and gives the seat. The `Origin` of a launch, console or greeter, decides whether the console's screen is shown when the desktop ends. `spawn` makes the three channels, the argument block and the request. The exit task, the `Session` task and the task of the compositor's `Seat` events are spawned by `launch`.

## Invariants

- At most one desktop is linked, from the check in `start_for` and `start_from_greeter` until its login session has been ended.
- A desktop's compositor runs as the user whom the link names, in a new login session.
- The desktop's `Compositor` channel is used only for clients of the link's user.
- The seat returns from the desktop's compositor before its login session is ended.

Deliberately absent: a desktop for a second user at the same time, a time limit on the exit of the compositor, and a way for a text session to end its desktop before it ends itself.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The compositor does not start | The channels, the argument block or `Spawn` fail | The link is removed and the greeter is wanted again. `StartDesktop` or the greeter's `Login` fails. | Ask again. |
| A second desktop | A desktop runs, starts, or its login session is being ended | `ALREADY_EXISTS`. | After its end. |
| The compositor exits | It fails, or `Logout` or a shutdown ended it | The seat goes back, its login session gets `TERM` and `KILL` after 5 seconds, and the link is cleared. | The greeter shows again. |
| The text session ends | Its shell exits | The desktop's login session gets `TERM` at once, unless the compositor has not started. | None needed. |
| A forward fails | The compositor's `Compositor` channel is closed | The connection is lost and a line is logged. | None. |
| The accounts service does not list the user | The name for the environment is not found | `StartDesktop` fails with `NOT_FOUND`, or `PEER_CLOSED`. | None. |

## Security considerations

- A desktop starts from a text session only for a caller in the login session of a text console, as the caller's user. The greeter starts one only after `Authenticate` accepted the user.
- A connection is forwarded only to the compositor of its own user, so one user's apps cannot reach another user's desktop. The compositor in greeter mode takes only `wayland` of the greeter account.
- The session manager never serves `wayland`, the opener or the file picker itself. It adds the client's identity to the message and does not look at the connection's content.
- Any holder of the desktop's `Session` channel can end the desktop's login session and shut the machine down with the session manager's `admin.power.control`.
- The desktop's login session is ended with `KILL` after the grace period, whatever its processes do.

## Considerations

**The link is checked and made with no `await` between.** Two logins therefore cannot both start a desktop.

**The seat goes back as soon as the compositor has exited.** A login that waits for the compositor sees it, and the session is ended after that.
