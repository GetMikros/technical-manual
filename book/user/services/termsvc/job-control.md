---
title: Terminal job control
description: How the terminal service ties a terminal to a session and a foreground process group, checks background callers, lets a session leader take a terminal, and sends signals through the process manager.
---

## Overview

A terminal can be the controlling terminal of one session, which has one foreground process group on it. The terminal service keeps that pair, asks the process manager which group and session a caller is in, makes a background caller of the session wait for a signal instead of reading, and sends the signals that the typed characters, a window change and a hang-up cause. [Terminal service](index.md) describes the service, [Terminal line discipline](line-discipline.md) the characters, and the [reference](reference.md) the methods. The process manager's groups and sessions are in [Process manager](../../processmgr/index.md#groups-sessions-and-login-sessions).

## Model

### What a terminal keeps

| Field | Meaning |
|---|---|
| `session` | The session whose controlling terminal this is: its ID, which is the process ID of its leader. None until `MakeControlling` succeeds. |
| `leader` | The koid of the process that called `MakeControlling`. |
| `foreground` | The process group in the foreground. `GetForeground` returns 0 when there is none. |

The terminal does not look at the process manager for any of these after it stored them. Whether the session or the group still exists is not checked.

A caller is the process whose ID is in the `ClientIdentity` of its `Terminal` connection. For each check the service calls `Launcher.GetInfo` for that process ID and reads the process ID, the process group and the session, as the process manager has them at that moment. The service holds `system.processes.read`, so the process manager answers for the processes of every user ([GetInfo](../../processmgr/launcher.md#getinfo)).

### The signals

| Cause | Signal | To |
|---|---|---|
| The interrupt character | `SIGINT`, 2 | The foreground group. |
| The quit character | `SIGQUIT`, 3 | The foreground group. |
| The suspend character | `SIGTSTP`, 20 | The foreground group. |
| A change of the window size | `SIGWINCH`, 28 | The foreground group. |
| A read by a background caller | `SIGTTIN`, 21 | The caller's own group. |
| A write by a background caller, with `TOSTOP` set | `SIGTTOU`, 22 | The caller's own group. |
| The hang-up of the master | `SIGHUP`, 1 | The session leader's process only. |

The group signals go through `Launcher.KillGroup` and the hang-up through `Launcher.KillChecked`, with the service's own identity and its permission `system.processes.control` ([KillGroup](../../processmgr/launcher.md#killgroup)). The result of every one of these calls is ignored. A signal for the foreground group, when the terminal has none, is dropped.

## Behavior

### Checks of a caller

`Read` calls `check_read`, and `Write` calls `check_write`, which does nothing unless the attribute `TOSTOP` is set. Both come to the same check:

```mermaid
flowchart TD
    A["the terminal has a session?"] -- "no" --> OK["allowed"]
    A -- "yes" --> B["GetInfo for the caller's process ID"]
    B -- "the process manager answers with an error" --> D1["ACCESS_DENIED"]
    B -- "the call fails" --> D2["PEER_CLOSED"]
    B --> C{"the caller's session is the terminal's?"}
    C -- "no" --> OK
    C -- "yes" --> E{"the caller's group is the foreground group?"}
    E -- "yes" --> OK
    E -- "no" --> F["KillGroup the caller's group with SIGTTIN or SIGTTOU"]
    F --> G["INTERRUPTED"]
```

A process outside the terminal's session is not held back, whatever its group. The check runs on every pass of the waiting loop of `Read` and `Write`, so a process that is put in the foreground while it waits goes on. A caller whose group is in the background gets the signal and `INTERRUPTED` each time it calls. The other methods make no check of the caller's group: `SetAttributes`, `SetWindowSize`, `Drain`, `Flush` and `SendBreak` work for a background caller as for any other.

### Taking the terminal

`MakeControlling` makes the terminal the controlling terminal of the caller's session. It needs all of these, and fails with `ACCESS_DENIED` when any is missing:

- The caller is the leader of its session: its process ID is the session's ID.
- No terminal of the service has the caller's session already, this one included.
- This terminal has no session, or has the caller's.

The second condition makes a repeated call by the same leader fail. On success the terminal stores the session, the koid of the caller and the caller's own process group as the foreground group. The call does not check that the caller opened the terminal: any session leader that holds the token, and has no controlling terminal, can take a terminal that has none.

### The foreground group

`SetForeground(pgid)` needs the caller to be in the terminal's session, which it is not when the terminal has no session, and `pgid` to be a group of that session. The group is found as follows: when `GetInfo` for the process ID `pgid` returns a process whose group is `pgid`, that process's session decides. Otherwise the service lists every process ID and takes the first process whose group is `pgid`, and its session decides. No such process gives `ACCESS_DENIED`. The caller need not be in the foreground group. The change wakes every `Read` and `Write` that waits, which check again.

### The events task

Each terminal has a task that waits for events and sends the signals. The discipline posts an event for each signal character, the master's task posts `HungUp`, and a changed window size posts `WindowChanged`: `SetWindowSize` on `Terminal` or on `Master` posts one only when the size differs from the old one.

On `HungUp` the task calls `KillChecked` with the session as the process ID, the stored koid and `SIGHUP`, when the terminal has a session and a leader. Then it clears the session, the leader and the foreground group, so another session may take the terminal.

## Invariants

- A session has at most one controlling terminal at a time, and a terminal at most one session.
- The foreground group is set only by `MakeControlling`, which stores the caller's group, and by `SetForeground`, which checks that the group is in the terminal's session.

Deliberately absent: a check that the foreground group still exists, a check of orphaned groups, and a look at whether a process ignores or blocks the signal that it is sent.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The caller is unknown | `GetInfo` returns an error, for example because the process ended | `ACCESS_DENIED` from `Read`, from `Write` with `TOSTOP`, from `SetForeground` and from `MakeControlling`, when the terminal has a session. A terminal with no session does not ask. | None. |
| The process manager is gone | The `Launcher` channel fails | `PEER_CLOSED` from the same calls. | None. |
| A signal fails | `KillGroup` or `KillChecked` returns an error | Nothing is reported. A background caller still gets `INTERRUPTED`. | None. |
| The session's leader has exited | The process ended while its session kept the terminal | The terminal keeps the session until the master hangs up. `KillChecked` with the leader's koid finds nobody. | A hang-up clears the session. |

## Considerations

**The hang-up goes to the session leader by koid.** The terminal stores the koid of the process that took it and calls `KillChecked`, so that the hang-up reaches only that process, and not another that has taken the same process ID.
