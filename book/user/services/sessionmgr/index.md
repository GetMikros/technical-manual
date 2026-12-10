---
title: Session manager
description: The session manager starts the text console and the greeter, runs logins and desktops, answers the broker's questions, elevates processes and gives the displays and inputs to their owner.
---

## Overview

The session manager, `sessionmgr`, turns the accounts of the system into running login sessions. It starts the text console, and when a desktop is installed the compositor in greeter mode, and gives them the displays and input devices, which this chapter calls the seat. It logs users in on the text consoles 1 to 6 and starts their shell in a login session of its own, starts a desktop for a user, asks users and administrators the questions of the permission broker, elevates processes, and forwards the connections of apps to the compositor of the user's session.

It depends on the accounts service for credentials, on the process manager for every process that it starts, describes or ends, on the permission broker for its permissions and as the broker's prompter, on the device manager's `device.gpu` and `device.input` instances for the seat, and on the boot attempts service to mark the boot good. It serves three protocols itself, serves four more on channels that it makes, and forwards three.

The pages: [authorization and elevation](authorization.md), [text login](text-login.md), [the greeter](greeter.md), [seats](seats.md), [desktops](desktop.md), and the [reference](reference.md) with the cards, the constants and the spawn requests.

## Model

### What it serves, forwards and calls

The manifest provides six protocols. The service manager forwards a connection to any of them from any process, because the manifest gives none a permission, and sessionmgr decides each connection itself in its provider loop. A connection with an instance name, or to another protocol, is dropped, which closes it.

| Protocol | What sessionmgr does | Connections |
|---|---|---|
| `mikros.session.Authorization` | Serves it, to the app ID `system.permbroker` only. A connection from another app ID is dropped. | One for each question of the broker. |
| `mikros.session.Elevation` | Serves it, with the identity of the connecting client kept for the connection. | One for each client, for example the `sudo` command. |
| `mikros.session.Desktop` | Serves it, with the identity of the client. | One for each client, for example the `desktop` command. |
| `wayland`, `mikros.desktop.Opener`, `mikros.desktop.FilePicker` | Serves none of them. It forwards the server end to the `Compositor` channel of the compositor that runs for the client's user, as [Desktops](desktop.md#forwarding-connections) describes. | One for each client connection. |

It serves four more protocols on channels that it makes and hands to the processes it starts.

| Protocol | Served to | Handle |
|---|---|---|
| `mikros.session.TextLogin` | The text console | `USER` 3 of the console, the client end |
| `mikros.session.Login` | The compositor in greeter mode | `USER` 3 of the compositor, the client end |
| `mikros.session.Session` | The compositor of a user's session | `USER` 2 of the compositor, the client end |
| `mikros.permissions.Prompter` | The permission broker | Registered with `Broker.RegisterPrompter` |

`mikros.session.Seat` and `mikros.desktop.Compositor` are the other way round: sessionmgr holds the client end of each, and the console and the compositors serve them. The `Seat` end is `USER` 7 of the console and of each compositor, the `Compositor` end is `USER` 1 of each compositor.

| It calls | For |
|---|---|
| `Accounts.ListUsers`, `Authenticate`, `GetLoginMode` | The user list, credentials, and the login mode of a user ([the accounts service](../accountsvc/reference.md)). |
| `Launcher.Spawn`, `Wait`, `Kill`, `KillLoginSession`, `GetInfo`, `List`, `OpenElevations` | Every process it starts, ends, waits for or describes ([the launcher](../../processmgr/launcher.md)). |
| `Elevations.SetAdmin`, `GetAdmin` | The elevation of a process ([permissions in the process manager](../../processmgr/permissions.md)). |
| `Broker.RegisterPrompter` | Once, at start ([the broker reference](../permbroker/reference.md)). |
| `Attempts.MarkGood` | Once, after the console started ([the boot attempts service](../bootsvc/index.md)). |
| `Control.Shutdown` | A shutdown that the desktop's `Session` asks for. |
| `Directory.Connect` of the accounts service, the broker, the boot attempts service and `Control` | The calls above. |
| `Directory.List` and `Connect` of `device.gpu` and `device.input`, `Device.GetInfo`, `OpenDisplay`, `Input.Open` | The seat. |
| `Seat.AddDisplay`, `AddInput`, `SetScreen`, `Compositor.Connect`, `ConnectOpener`, `ConnectFilePicker` | The console and the compositors. |

The callers in the tree are the permission broker, the `sudo` command for `Elevation`, the `desktop` command for `Desktop`, the text console for `TextLogin`, and the Wayland client library of the ports for `wayland`. Nothing in the tree connects to the opener or the file picker.

### The state

All state is in memory, in one executor with one thread, and nothing survives the service.

| State | Holds | Page |
|---|---|---|
| `Requests` | The accounts and launcher connections, the `TextLogin` server, the `Elevations` channel, the login session of each console, the handovers, the seat, the desktops and the open questions. | [Authorization and elevation](authorization.md) |
| Sessions of the text console | For each console 1 to 6 whether a session runs, and its leader's process ID, which is its login session. | [Text login](text-login.md) |
| `Seats` | Who owns the seat, the screen that is shown, the revocation events of the connections given out, and the instances given. | [Seats](seats.md) |
| `Desktops` | The desktop that runs, the compositor in greeter mode, their channels, and the flags that decide whether the greeter runs. | [The greeter](greeter.md) and [Desktops](desktop.md) |

A login session is named by the process ID of its leader. A user's text session is the shell that sessionmgr started; a desktop's is its compositor.

### The manifest

| Key | Value |
|---|---|
| `name`, app ID | `sessionmgr`, `system.sessionmgr`. |
| `binary`, image | `/system/services/system.sessionmgr/sessionmgr`, in the system image, so the service manager starts it once the root file system is available. The package uses `mikros-rt` without `std`. |
| `start`, `after` | `boot`, and `devicemgr` and `accountsvc`. |
| `restart`, `stop_timeout`, `priority` | Not given, so `never`, 10 seconds and 16, the defaults of [the manifest reference](../../manifests/reference.md). |
| `namespace` | `/system` with `rx`, for the programs it starts, and `/system/config` with `r`, for the session settings. |
| `provides` | The six protocols above, with no permission and no `admits` list. |
| Boot handles | None. |

The permissions of the manifest are used for these calls.

| Permission | Used for |
|---|---|
| `system.identity.set` | A `Spawn` that names an app ID: `system.console`, `system.setup`, `system.cli` and `system.compositor`. |
| `system.user_id.set` | A `Spawn` for another user or with `login_session`, and `KillLoginSession`. |
| `system.processes.read` | `GetInfo` and `List` of processes of other users. |
| `system.users.authenticate` | `Accounts.Authenticate`. |
| `system.display.control` | `Device.OpenDisplay`. |
| `system.input.control` | The connection to the instances of `device.input`. |
| `admin.power.control` | The connection to `mikros.service.Control` for a shutdown. |
| `system.prompts.use` | `Broker.RegisterPrompter`. |
| `system.boot_state.set` | `Attempts.MarkGood`. |

The package also carries the file `session.yaml`, which the build installs as `/system/config/session.yaml`. The file in the package holds one key, `desktop: false`, which keeps the desktop off, as [the greeter](greeter.md#when-a-desktop-is-installed) describes. A build of the desktop system leaves the file out when a stand-in program that enables the desktop is part of it.

## Behavior

### Start-up

```mermaid
flowchart TD
    A["executor and startup message"] -- "fails" --> X["return 1: the process ends"]
    A --> B["connect to the accounts service, twice"]
    B -- "the first fails" --> X1["log, return: the process ends"]
    B -- "the second fails, or a channel cannot be made" --> X2["return with no log line: the process ends"]
    B --> C["OpenElevations of the launcher"]
    C -- "fails" --> C1["log, go on: no process is ever elevated"]
    C --> D["spawn the task that registers the prompter"]
    D --> E["spawn the provider loop"]
    E --> E1["make the Seat and TextLogin channels"]
    E1 -- "fails" --> X5["return with no log line: the process ends"]
    E1 --> F["read the compositor's program manifest and session.yaml"]
    F --> F1["make the console's argument block"]
    F1 -- "fails" --> X5
    F1 --> G["spawn the console"]
    G -- "fails" --> X3["log, return: the process ends"]
    G --> H["spawn the task that marks the boot good"]
    H --> I["Seats: SetScreen to the console, spawn switches and keep_giving"]
    I --> J{"desktop installed, and a third accounts connection?"}
    J -- "yes" --> K["spawn greeter::run"]
    J -- "no" --> L["serve TextLogin until the console closes it"]
    K --> L
    L --> X4["log, return: the process ends"]
```

`main` takes the `Provider` handle from the startup handles and the directories `/system` and `/system/config` from its namespace. A kernel log handle given with `USER` id 2 is used for the log; without one, the log goes to the log service. Everything else runs as tasks of one executor. `main` returns 1 when the executor or the startup message fails, and 0 when the future that runs the start-up and `TextLogin` returns, by one of the branches of the diagram. The service has no restart, so the service manager does not start it again, and the connections to its protocols then fail with `NOT_FOUND`, as [the supervisor](../../servicemgr/supervisor.md) describes for a service that ended.

The provider loop runs before the console starts. The console is spawned before `Seats` exists, and `Seats::new` sends it `SetScreen` as its first act: screen 1 without a desktop, and screen 2, which is its console 1, with one.

The prompter registration connects to the broker through the directory, calls `RegisterPrompter` with the client end of a new `Prompter` channel, and then serves `Ask` on it. When the connection or the call fails, it logs the error and ends, and nothing tries again. The same is true when the prompter channel closes later.

### Shutdown

The code has no stop step. The service manager's shutdown stops the services in the reverse of the order they started, with `TERM` and, after the stop timeout of 10 seconds, `KILL` ([Running and restarting services](../../servicemgr/supervisor.md#shutdown)). The session manager installs no handler for `TERM`, so the default action of the signal terminates it at once, as [Signals and exceptions](../../../kernel/processes/signals.md) describes. It does not end the console, the compositors or any session first: the service manager supervises none of them, and the process manager gives the children of a process that ended the parent 1 ([Launching and ending processes](../../processmgr/launcher.md)).

### Marking the boot good

After a successful spawn of the console, a task connects to `mikros.boot.Attempts` through the directory and calls `MarkGood`. It logs the result and does not retry. The login does not wait for it.

### Sessions in one picture

```mermaid
flowchart LR
    C["text console"] -- "TextLogin" --> S["sessionmgr"]
    S -- "Seat client" --> C
    G["compositor, greeter mode"] -- "Login" --> S
    S -- "Seat client, Compositor client" --> G
    U["compositor, user session"] -- "Session" --> S
    S -- "Seat client, Compositor client" --> U
    B["permission broker"] -- "Authorization, Prompter.Ask" --> S
    A["apps"] -- "wayland, Opener, FilePicker" --> S
    S -- "forwarded to Compositor" --> U
```

## Implementation

The package has ten modules in one binary.

| Module | Holds |
|---|---|
| `main` | The start-up, the provider loop and the start of the console. |
| `authorize` | `Requests`, the front ends of questions, the answers, and the `Authorization` and `Prompter` servers. |
| `elevate` | The `Elevation` server. |
| `login` | The `TextLogin` server, the sessions of the consoles, setup and the handover. |
| `greeter` | The check for an installed desktop, the loop of the compositor in greeter mode, and the `Login` server. |
| `desktop` | The `Desktop` server, the desktop of a user, the `Session` server and the forwarding of connections. |
| `seat` | `Seats`. |
| `spawn` | The argument block and the standard handles of a spawn request. |
| `wait` | `Slot`, `Waiters` and `select`. |
| `boot` | `MarkGood`. |

The tasks of one executor share the state through `Rc` and `RefCell`, and no borrow is held across an `await`. Three small types connect the tasks without polling: a `Slot` holds one value that one task gives, once, and another waits for; `Waiters` holds the wakers of the tasks that wait for a condition and wakes them all when something changed, and each waiter then looks again; `select` returns the output of whichever of two futures completes first. A timer is a call of the reactor's `sleep_until`. The package forbids `unsafe` code.

It holds up to three connections to the accounts service. One serves the logins and the setup of the text console, one the questions, the lookups of users and the start of a desktop, and one the greeter's `Login`, made when a desktop is installed. The greeter makes a new connection for each retry of a user list.

Each protocol server reads one request at a time. Where the card says that a request runs in a task of its own, the loop goes on reading while it runs. The other requests are answered in the loop, so a request that waits holds up the later ones of its connection.

## Invariants

- Every question is open on exactly one front end, and a front end has at most one open question.
- A question gets one outcome. The first of an answer, a cancel and the end of the wait wins, and the others fail with `NOT_FOUND`.
- A console has at most one session, and at most one handover.
- At most one desktop of a user's session runs or starts: the link is made with no `await` between its check and its creation.
- The seat has one owner. Giving it to another owner signals every revocation event of the connections given out before it opens new ones.
- Only the broker is served `Authorization`.

Deliberately absent: a retry of the prompter registration after it failed or its channel closed, a restart of the console, a time limit on a question that waits for its front end, a limit on the open questions of all front ends, overwriting of the password strings that requests carry, and handing out more than one display.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The service ends | The accounts service cannot be reached at start, the console cannot be started, or the console closes `TextLogin` | The process exits with code 0. Its protocols give `NOT_FOUND`, so the broker's administrator questions are `DENIED`, `Elevate` and `StartDesktop` cannot be called, and no login runs. | None by itself. `ServiceControl.Start` starts it. |
| No `Elevations` | The process manager refuses `OpenElevations` or fails | `Elevate` ends with `BAD_STATE`, and no process counts as elevated for `Authorize`. | None. |
| The prompter is not registered | The broker is not reachable at start, `RegisterPrompter` fails, or the channel closes later | The broker has no prompter, so `user` permissions that nobody decided are `DENIED`. | None. |
| The accounts service fails later | A connection closes or a call on it fails | A console `Login` ends with `PEER_CLOSED`, an `Answer` of a question with `ACCESS_DENIED` and the question as denied, and a greeter `ListUsers` waits until a new connection answers, one try a second. | The greeter's list is retried. The other connections are not made again. |
| A question is not answered | The front end is slow, absent or does not answer within 60 seconds | The question ends as denied, or as undetermined for the prompter, and the front end is told with `OnAuthorizeEnded`. | The client asks again. |
| The client of a question ends | Its kernel object ID no longer belongs to its process ID, found at the next look of one second | The question is closed and no reply is sent. | None needed. |
| The greeter's compositor fails | It exits three times within 60 seconds | The text console's login takes over for as long as the service runs. | A new start of the service. |
| A device is not opened | The driver refuses `OpenDisplay` or `Open`, or its connection is held by another owner for more than 2 seconds | An error line, and the device is tried again at the next poll, one second later. | The next poll. |
| A desktop does not start | The spawn fails, or the compositor exits before it settles | The link is removed, and the greeter is wanted again. | The user logs in again. |

The exact states after each call are in the cards. The failures of the questions are in [authorization and elevation](authorization.md#failure-modes), of the sessions in [text login](text-login.md#failure-modes), and of the seat in [seats](seats.md#failure-modes).

## Security considerations

- A caller of `Authorization` is checked by the app ID that the service manager forwarded, so only the broker's connection is served. The broker is the only holder of a `Prompter` channel too, and the console and compositors hold the `TextLogin`, `Login` and `Session` channels, which are not in the manifest and so cannot be connected through the directory.
- A question is asked only on the front end of the client's own login session, and only when the launcher describes the process of the client's process ID with the same kernel object ID, user, app ID and portable checksum. A client whose process ID went to another process is refused, and a question that waits notices it within a second.
- An administrator's answer needs the credentials of an administrator, checked with the accounts service. One wrong answer ends the question as denied.
- A process that an administrator elevated is allowed `Authorize` without a question while that user is still an administrator.
- The console answers the questions of every console, and the compositor of a user's session answers only those of its own desktop. A question of a console cannot be answered from the desktop's `Session`.
- The `Session` channel is public: whoever holds it can end the desktop's login session and, with `Shutdown`, ask the service manager to power off or restart, with the permission `admin.power.control` of the session manager itself.
- `Elevation` and `Desktop` are open to every process; each call checks the caller's login session itself.
- The session manager holds `system.user_id.set` and `system.identity.set`, which let it start a program as any user with any app ID of the system. It starts only the programs of its own constants.

## Considerations

**The broker asks users through the session manager alone.** The session manager registers the `Prompter` channel at start, and the broker accepts a registration from the app ID `system.sessionmgr` only.

**The boot counts as good once the console has started.** The console can then show the login prompt or run setup, and the login does not wait for the call.
