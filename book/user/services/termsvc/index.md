---
title: Terminal service
description: The terminal service makes pseudo-terminals whose master side is a stream and whose slave side is served by token, with a line discipline and job control. This page covers its model and behavior.
---

## Overview

The terminal service, `termsvc`, makes terminals. A terminal has a master side, which the creator holds as a stream, and a slave side, which any holder of the terminal's token reaches through `mikros.terminal.Terminal`. Between them a line discipline turns what is typed on the master into lines, echo and signals, and turns what is written on the slave into output for the master. The service also keeps, for each terminal, the session that it controls and that session's foreground process group, and sends the signals that job control needs.

It is started on demand by the first connection, and depends on the [service manager](../../servicemgr/index.md) for that, on the process manager's `Launcher` to look at callers and to signal process groups, and on the log service for its log connection. The creator is the text console. [Terminal line discipline](line-discipline.md) describes the termios attributes and the discipline, [Terminal job control](job-control.md) sessions, foreground groups and signals, and the [reference](reference.md) every method, type and limit.

## Model

### What it owns

| State | Owner | Page |
|---|---|---|
| The terminals, by the koid of the event behind each token, each with that event | `Service.ttys` | This page |
| The attributes, the line being edited, the queued input and the output column of a terminal | `Tty.discipline`, a `Discipline` | [Terminal line discipline](line-discipline.md#model) |
| The window size, the output queued for the master, and whether the master hung up | `Tty` | This page |
| The session, its leader's koid and the foreground group of a terminal | `Tty.session`, `Tty.leader`, `Tty.foreground` | [Terminal job control](job-control.md#model) |
| The readiness events of the connections, one for each connection and terminal | `Connection.readiness` and, as weak references, `Tty.readiness` | [Readiness](#readiness) |

### Protocols

| Protocol | Served on | Callers in the tree |
|---|---|---|
| `mikros.terminal.Factory` | A connection that the directory forwards. `Open` makes a terminal. | The text console. |
| `mikros.terminal.Master` | The channel that `Open` returns as `master_control`. It has `SetWindowSize`. | The holder of that channel, the console. |
| `mikros.terminal.Terminal` | A connection that the directory forwards. Each request names its terminal by a token. | The C library, for its terminal descriptors; the pager of the `mikros-cli` library, for the window size. |

The manifest names no permission for `Factory` and `Terminal`, so the service directory lets any process connect. The service reads the identity that comes with a `Terminal` connection, to find the caller's process, and never reads that of a `Factory` connection.

### The token

`Open` makes an event, keeps it, and returns a duplicate with the rights `DUPLICATE`, `TRANSFER` and `INSPECT`: the token. The koid of the event is the key of the terminal. A request names its terminal with a handle that the decoder checks to be an event with those rights, and the service finds the terminal by the koid of the handle. A handle of another object type, or with fewer rights, cannot be decoded, and the runtime closes the connection. A handle that is an event with the rights but whose koid no terminal has, such as the token of another service instance, gives `BAD_HANDLE`.

Any process that holds a duplicate of the token, which the creator can pass on, reaches the terminal. Nothing in the token says whose it is.

### The manifest

| Key | Value |
|---|---|
| `name`, app ID | `termsvc`, `system.termsvc`. |
| `start`, `after`, `restart` | `on-demand`, none, not given (so `never`). |
| Image | `system`, with the runtime `mikros-rt` and no `std`. |
| `permissions` | `system.processes.control`, to signal process groups, `system.processes.read`, to look at the processes of every user, and `system.permissions.read`, which the code does not use. |
| `provides` | `mikros.terminal.Factory` and `mikros.terminal.Terminal`, with no permission. |
| Boot handles | None. |

The service manager starts it at the first connection to either protocol, and the connections wait until it runs ([The service directory](../../servicemgr/directory.md#connecting)). When it ends, it is not started again by the manifest. It returns to `Idle`, as every on-demand service that ended without a restart does, and starts again at the next connection ([States](../../servicemgr/index.md#states)). The new instance has no terminals, so every token of the old one gives `BAD_HANDLE`.

## Behavior

### Start-up

The service receives the startup transfer, connects its log to the log service, takes the `PROVIDER` handle and makes the `Launcher` client from the transfer. A failed transfer or a missing `PROVIDER` handle ends the process with -1, and so does the close of the provider channel later. It serves `Provider.Connect` for the protocols `Factory` and `Terminal` with no instance name, each connection by a task of its own, and drops any other.

### Opening a terminal

```mermaid
sequenceDiagram
    participant C as Creator
    participant T as termsvc
    C->>T: Factory.Open(size)
    T->>T: stream_create, event_create, a token from the event
    alt a creation fails
        T-->>C: NO_RESOURCES, nothing registered
    end
    T->>T: Tty with the smallest free number, four tasks
    T-->>C: master stream, master_control, token
    C->>T: Master.SetWindowSize(size), later
```

`Open` makes a stream, keeps one end as the terminal's master side and returns the other. It makes the event and the token, and the channel of `Master`. The terminal gets the smallest number that no open terminal has, where open means that its master has not hung up. It starts four tasks: one that reads the master stream, one that writes the output queue to it, one that sends the signals of job control, and one that serves `Master`. The window size is taken as given.

The terminal starts with the default attributes ([Terminal line discipline](line-discipline.md#defaults)), no session and no foreground group.

### The master side

The task `read_master` reads the stream in pieces of 4096 bytes and passes each byte to the discipline, which queues input, produces echo, stops or starts output, flushes, and asks for a signal ([Terminal line discipline](line-discipline.md#input)). Echo goes through the output processing and into the output queue. A signal becomes an event for job control. After each piece the readiness events and the waiting calls are updated.

The task `write_master` writes the output queue to the stream, at most 4096 bytes at a time, and waits when the stream is full. It does not write while output is stopped by the stop character. A write that fails for another reason than a full stream hangs the terminal up.

When the stream's other end is closed and the bytes that were queued in it are read, `read_master` ends and the terminal hangs up: the readiness events say readable and writable, and job control gets a hang-up event.

### Reading and writing on the slave side

A call of `Read` or `Write` names the terminal by its token, and waits for a change of the terminal until its deadline. [Reference](reference.md#terminalread) has the conditions of each. A connection serves one request at a time, so a `Read`, a `Write` or a `Drain` that waits holds up every other request of that connection. The C library connects once for each terminal description, at its first call, and calls with no deadline unless the description is non-blocking, when it passes a deadline of 0.

After a hang-up, a `Read` returns the input that is queued, and then an empty reply, which reads as end of input. A partial line of canonical input that has no delimiter is not returned. A `Write` fails with `PEER_CLOSED`.

### Readiness

`GetReadiness` gives the caller an event that the service keeps up to date: the signal `USER0` is set while input is readable by the rule of [the discipline](line-discipline.md#reading) or the terminal has hung up, and `USER1` while a `Write` would be accepted, which is when the output queue is below its limit and output is not stopped, or the terminal has hung up. The client holds a duplicate with the rights `TRANSFER`, `WAIT` and `INSPECT`, so it can wait on the event and cannot set a signal. The service keeps one event for each connection and terminal, and a weak reference to it in the terminal. When the connection ends, the event is closed and the weak reference stops working.

### The end

The service has no handler for `TERM`, so the signal that the service manager sends to stop it ends the process with its default action ([Running and restarting services](../../servicemgr/supervisor.md#stopping-a-service)). The handles of a process are destroyed when it terminates ([Processes](../../../kernel/processes/index.md#termination)), so the service's ends of the master streams close with it, and the terminals are gone.

## Implementation

The package has two modules. `terminal` holds the termios attributes and the discipline and builds on the host with its tests. `service` runs on Mikros only: `mod` has the start, `Service` and `Factory.Open`, `tty` the `Tty` with its master tasks and readiness, `serve` the `Terminal` connections, `jobs` job control, and `notify` the `Notify` that tasks wait on for a change.

All tasks run on one executor thread. A `Tty` keeps its parts in `Cell`s and `RefCell`s, borrowed only between two waits. The calls that wait use `Notify`: `changed` is notified when input, output or the foreground group changes, `output_queued` when output is queued or started, and `event_queued` for the job-control task.

## Invariants

- A terminal's token names exactly one terminal for the life of the process, and a terminal is never removed from the table.
- The terminal has at most one controlling session, and a session has at most one controlling terminal.
- A signal reaches a process group only through the process manager, which applies its own checks.
- The output queue holds at most 65536 bytes plus what one write adds, except for echo.

Deliberately absent: a limit on the number of terminals, the removal of a terminal after its master hung up, a check that the token's holder is the one that opened the terminal, and the break of a line (`SendBreak` checks the token and does nothing).

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The service ends | The provider channel closes, or the transfer failed | The process ends with -1. The terminals are gone, and the masters' streams close. | The next connection starts a new instance. |
| `Open` fails | A stream, event, token or channel cannot be made | `NO_RESOURCES`, and nothing is registered. | Try again. |
| An unknown token | A token of an earlier instance, or an event that is not a terminal's | `BAD_HANDLE`. | None. |
| A token of the wrong kind | The handle is not an event with `DUPLICATE`, `TRANSFER` and `INSPECT` | The request cannot be decoded and the connection is closed. | Connect again. |
| The master closes | The creator closes its end, or a write to the stream fails | The terminal hangs up: reads end, writes fail with `PEER_CLOSED`. The table keeps the terminal. | None. |
| The process manager does not answer | The call of `GetInfo`, `List`, `KillGroup` or `KillChecked` fails | See [Terminal job control](job-control.md#failure-modes). | None. |
| A caller does not read | The master stream is not read | The output queue grows through echo, and `Write` waits at 65536 bytes. | Read the master. |

## Performance

A `Read` that has input is one request, one check of the caller with the process manager when the terminal has a session, and one reply. A `Write` is the same, and one pass over the data for output processing. Each byte typed on the master is handled by the discipline one at a time, and the master is read 4096 bytes at a time. Each change of a terminal wakes every task that waits on it.

## Security considerations

- The token is the only capability: whoever holds a duplicate reaches the terminal, reads what is typed and changes the attributes. The terminal is not tied to a process or a user.
- Job control checks the caller's process through the process manager, by the process ID in the connection's identity, so a connection passed to another process is judged as its first owner.
- The service signals process groups with its own permission, `system.processes.control`, and the process manager checks it as for any other caller. A caller cannot name the group that is signaled by `Read` or `Write`: it is the caller's own group, or the foreground group.
- `MakeControlling` and `SetForeground` need the caller to be in the terminal's session, with the exceptions that [Terminal job control](job-control.md) lists.
- The table of terminals and their tasks grow with each `Open`, and the service does not limit them.
