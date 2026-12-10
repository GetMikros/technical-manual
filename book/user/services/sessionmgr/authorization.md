---
title: Session manager authorization and elevation
description: How the session manager asks administrators and users for the broker, on the text console or the desktop, the answers it accepts, and how it elevates a process.
---

## Overview

The session manager is where the permission broker's questions reach a person. For an `admin` permission the broker calls `Authorization.Authorize`, and for a `user` permission it calls `Prompter.Ask`. Both end in a question on the front end of the client's login session: the text console, through `TextLogin`, or the desktop's compositor, through `Session`. `Elevation.Elevate` is the same question for the action `admin.run`, followed by the mark that makes the caller an elevated process.

This page covers the front ends, the life of a question, the answers and the elevation, with the cards of the answering side of `TextLogin` and `Session`. The cards of `Authorize`, `Ask` and `Elevate` are in [the reference](reference.md). The broker's side of the questions is in [the permission broker](../permbroker/index.md), and the process manager's side of elevation in [Permissions in the process manager](../../processmgr/permissions.md).

## Model

### Front ends

A question is asked on one front end, which is found from the client's login session.

| Front end | Found when | Asked with | Answered by |
|---|---|---|---|
| A text console, 1 to 6 | The client's login session is the session that `sessions` holds for that console, and the `TextLogin` server exists. | `TextLogin.OnAuthorize` or `OnAsk`, with the console number. | The text console, with `TextLogin.Answer`, `AnswerAsk` or `Cancel`. |
| The desktop | The client's login session is the one that the running desktop's compositor leads, and its `Session` server exists. | `Session.OnAuthorize` or `OnAsk`. | The compositor, with `Session.Answer`, `AnswerAsk` or `Cancel`. |

A client of any other login session, or of none, has no front end.

### The questions in progress

`Requests` keeps the open questions by number. A question holds its front end, whether it is an `OnAsk` question rather than an `OnAuthorize` one, and the `Slot` that its task waits on for the outcome. The number comes from a counter that starts at 1 and skips 0 when it wraps. A front end has at most one open question: a question that finds its front end busy waits until the other has closed, and then opens.

An outcome is one of three values: an answer of an administrator's credentials, which holds the administrator's user ID or nothing, an answer of `AnswerAsk`, which holds `allowed`, or a cancel. A `Slot` takes one value, so the first of these that arrives is the outcome.

### Who answers

The text console answers the questions of every text console front end, whatever its console number. The desktop's compositor answers the questions of the desktop front end only. A request to answer a question of the other kind of front end fails with `NOT_FOUND`, as if the question did not exist. An `Answer` answers an `OnAuthorize` question only, and an `AnswerAsk` an `OnAsk` question only. A `Cancel` ends either kind.

## Operations

The cards of the answering side. A card of `TextLogin` is served on the console's channel, and a card of `Session` on the channel of the compositor of the user's session. Both have the policy `public`, because the only holder of each channel is the process that the session manager gave it to.

### `TextLogin.Answer`

```text
Answer(request: u32, name: string<32>, password: string<1024>) -> () error Status
```

Ordinal 6.

| Field | Value |
|---|---|
| Parameters | `request` is the number from `OnAuthorize`. `name` and `password` are the credentials of an administrator, who need not be the client's user. |
| Access | Public. It answers the questions of the text console front ends only. |
| Blocks | It runs in a task of its own while the accounts service checks the credentials, so the channel's other requests go on. |
| Effects | `Accounts.Authenticate` checks the credentials, and the account must be an administrator's. The outcome goes to the waiting question, once. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_FOUND` | The question is not open, is an `OnAsk` question, belongs to the desktop, or ended while the credentials were checked, for example by a `Cancel`. | The question is as it was, or ended. |
| `ACCESS_DENIED` | The accounts service refuses the credentials or does not answer, or the account is not an administrator's. | The question is closed as denied. It cannot be answered again. |

### `TextLogin.AnswerAsk`

```text
AnswerAsk(request: u32, allowed: bool) -> () error Status
```

Ordinal 10.

| Field | Value |
|---|---|
| Parameters | `request` is the number from `OnAsk`. `allowed` is the user's decision. |
| Access | Public. It answers the `OnAsk` questions of the text console front ends only. |
| Effects | The outcome goes to the waiting question, once. `Ask` replies `ALLOWED` or `DENIED`. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_FOUND` | The question is not open, is an `OnAuthorize` question, belongs to the desktop, or has an outcome already. | Unchanged. |

### `TextLogin.Cancel`

```text
Cancel(request: u32) -> () error Status
```

Ordinal 7.

| Field | Value |
|---|---|
| Parameters | `request`, of either kind. |
| Access | Public. It cancels the questions of the text console front ends only. |
| Effects | The outcome is a cancel. `Authorize` replies denied, and `Ask` replies `UNDETERMINED`. The front end is not sent `OnAuthorizeEnded`, because it ended the question. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_FOUND` | The question is not open, belongs to the desktop, or has an outcome already. | Unchanged. |

### `TextLogin` events

| Event | Ordinal | Fields | Sent when |
|---|---|---|---|
| `OnAuthorize` | 5 | `request: u32`, `console: u8`, `app_id: string<128>`, `via: string<128>`, `action: string<64>`, `reason: string<256>`, `name: string<32>` | An `Authorize` question opens on the console. `app_id` is the client's, `name` is the client's user name when that user is an administrator and empty otherwise. |
| `OnAuthorizeEnded` | 8 | `request: u32` | A question ended without an answer or a cancel from the console: 60 seconds passed, the send of the question failed, or the client ended. |
| `OnAsk` | 9 | `request: u32`, `console: u8`, `app_id: string<128>`, `via: string<128>`, `permission: string<64>`, `reason: string<256>` | An `Ask` question opens on the console. |

An event that cannot be sent is ignored, except that the failed send of `OnAuthorize` or `OnAsk` ends the question as denied, or as `UNDETERMINED` for an `Ask`.

### `Session.Answer`

```text
Answer(request: u32, name: string<32>, password: string<1024>) -> () error Status
```

Ordinal 4. As `TextLogin.Answer`, for the questions of the desktop front end, with these differences.

| Field | Value |
|---|---|
| Blocks | It runs in the loop of the `Session` channel, so the later requests of that channel, `Cancel` among them, wait until the credentials are checked. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_FOUND` | The question is not open, is an `OnAsk` question, belongs to a text console, or ended while the credentials were checked. | The question is as it was, or ended. |
| `ACCESS_DENIED` | The accounts service refuses the credentials or does not answer, or the account is not an administrator's. | The question is closed as denied. It cannot be answered again. |

### `Session.AnswerAsk`

```text
AnswerAsk(request: u32, allowed: bool) -> () error Status
```

Ordinal 8. As `TextLogin.AnswerAsk`, for the questions of the desktop front end. `NOT_FOUND` for a question that is not open, is an `OnAuthorize` question, belongs to a console, or has an outcome already.

### `Session.Cancel`

```text
Cancel(request: u32) -> () error Status
```

Ordinal 5. As `TextLogin.Cancel`, for the questions of the desktop front end. `NOT_FOUND` for a question that is not open, belongs to a console, or has an outcome already.

### `Session` events

| Event | Ordinal | Fields | Sent when |
|---|---|---|---|
| `OnAuthorize` | 3 | `request: u32`, `app_id: string<128>`, `via: string<128>`, `action: string<64>`, `reason: string<256>`, `name: string<32>` | An `Authorize` question opens on the desktop. |
| `OnAuthorizeEnded` | 6 | `request: u32` | As the `TextLogin` event. |
| `OnAsk` | 7 | `request: u32`, `app_id: string<128>`, `via: string<128>`, `permission: string<64>`, `reason: string<256>` | An `Ask` question opens on the desktop. |

`Session.Logout` and `Session.Shutdown` are in [Desktops](desktop.md#the-session-channel).

## Behavior

### The life of a question

```mermaid
sequenceDiagram
    participant B as Broker
    participant S as Session manager
    participant P as Process manager
    participant F as Front end
    participant A as Accounts service
    B->>S: Authorize(client, via, action, reason)
    S->>P: GetAdmin(koid of the client)
    alt elevated by a user who still is an administrator
        S-->>B: allowed, admin
    else
        S->>P: GetInfo(client pid)
        alt no login session with a front end, or another process
            S-->>B: not allowed
        else
            S->>S: wait until the front end has no open question
            S->>F: OnAuthorize(request, app_id, via, action, reason, name)
            alt Answer with an administrator's credentials
                F->>S: Answer(request, name, password)
                S->>A: Authenticate(name, password)
                S-->>B: allowed, admin
            else Answer refused, or Cancel
                S-->>B: not allowed
            else 60 seconds
                S->>F: OnAuthorizeEnded(request)
                S-->>B: not allowed
            else the client ended
                S->>F: OnAuthorizeEnded(request)
                Note over S,B: no reply
            end
        end
    end
```

`Authorize` first reads the administrator who elevated the client's process with `GetAdmin`, by kernel object ID. When that user is nonzero and the accounts service lists the user as an administrator, the answer is `allowed` with that user, and the line "allowed by the elevation of user" is logged. Otherwise `ask` runs. A question for a process that is elevated by a user who is no longer an administrator is asked like any other.

`ask` and `ask_permission` do these steps in order.

1. Find the front end of the client, as the next section says. With none, the answer is denied for `Authorize` and `UNDETERMINED` for `Ask`.
2. For `Authorize`, look up the name of the client's user in the accounts service, kept for `OnAuthorize` only when that user is an administrator.
3. Open the question: wait until the front end has no open question, take the next number, and record it.
4. Lend the seat, as below.
5. Send `OnAuthorize` or `OnAsk`. A failed send ends the question at once, with the front end sent `OnAuthorizeEnded` as for any end without an answer.
6. Wait for the outcome for 60 seconds, looking at the client every second.
7. Close the question, and give the seat back.

The wait has a deadline of 60 seconds from the send. It waits for the outcome or for one second, whichever comes first. After each second it asks the process manager's `GetInfo` for the client's process ID; when the call fails or the kernel object ID is not the client's, the question is closed and `OnAuthorizeEnded` is sent. `Authorize` then sends no reply, and `Ask` replies `UNDETERMINED`. When the deadline passes, the question is closed, `OnAuthorizeEnded` is sent, and the outcome is none.

A credential check consumes the question. `Answer` checks the credentials with the accounts service and then gives the outcome, so one wrong password ends the question as denied; the console cannot ask again for the same number. The check and the outcome are separate steps: a `Cancel` or the 60 seconds may close the question while the password is checked, and `Answer` then returns `NOT_FOUND` although the credentials were right.

### Finding the front end

`front_of` takes the client's process ID and asks the launcher's `GetInfo`.

1. When the call fails, the question is refused and an error is logged.
2. The kernel object ID, user, app ID and portable checksum of the launcher's description must all equal those of the client's identity. Otherwise the process ID has gone to another process: a warning is logged and the question is refused.
3. The description's login session is compared with the leader of each console's session, ignoring 0. A match, with the `TextLogin` server present, gives the console's front end.
4. Otherwise a login session that is the running desktop's, with its compositor's process ID as the leader and its `Session` server present, gives the desktop front end.
5. Otherwise the question is refused and a line is logged.

### The seat during a question

When a compositor owns the seat, the text console could not show a question. For a question on a console, the session manager makes the console the owner of the seat before it sends the question, without changing the screen that is shown, and gives the seat back to the owner of the screen that is shown when the question has closed. A question on the desktop front end does not move the seat. [Seats](seats.md#lending-the-seat) has the rules.

### Elevation

```mermaid
flowchart TD
    A["Elevate(reason)"] --> B{"GetInfo of the caller's process ID"}
    B -- "fails" --> D1["ACCESS_DENIED"]
    B --> C{"login session 0?"}
    C -- "yes" --> D1
    C -- "no" --> E["authorize(client, empty via, admin.run, reason)"]
    E -- "the client ended" --> N["no reply"]
    E -- "not allowed" --> D1
    E -- "allowed by administrator A" --> F{"Elevations channel?"}
    F -- "none" --> D2["BAD_STATE"]
    F --> G["SetAdmin(koid, A)"]
    G -- "OK" --> R["reply A"]
    G -- "BAD_STATE" --> H{"GetAdmin(koid)"}
    H -- "0" --> D2
    H -- "an earlier administrator" --> R2["reply the earlier administrator"]
    G -- "another status" --> D3["that status; the call failing is PEER_CLOSED"]
```

The mark is by kernel object ID, so a process that started with the caller's process ID after the caller ended is never marked. Each `Elevate` logs the process ID, the path, the reason and its outcome. A process that is elevated stays so, and the administrator who elevated it stays the one that `Authorize` finds, for as long as that user is an administrator.

## Implementation

`Requests` is shared by every task through an `Rc`. Its fields are `RefCell`s that are not borrowed across an `await`. Each `Authorize`, `Ask` and `Elevate` runs as a task of its own, so a question that waits does not hold up the connection's other calls, and the servers reply from that task. `Answer` of `TextLogin` runs as a task of its own, and `AnswerAsk` and `Cancel` of both protocols answer in the loop.

A `Slot` is given once and taken by the task of the question. The tasks that wait for a front end to be free sleep on `Waiters`, which every `close` wakes; each looks again, and the first to find the front end free opens its question with no `await` between the look and the entry.

## Invariants

- A question is closed exactly once, by the task that opened it, and a later answer to its number gets `NOT_FOUND`.
- A front end has at most one open question.
- A question names its client by the client's own identity, and is asked only when the launcher describes the same process.
- An `Answer` never allows a question for credentials that are not an administrator's.

Deliberately absent: a second try of a wrong password in one question, a time limit on a question that waits for its front end to be free, a check that a console that answers is the console of the question, and a limit on the number of questions that wait.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| No front end | The client's login session is none of the consoles' and not the desktop's, the `TextLogin` or `Session` server is missing, or the launcher does not describe the same process | `Authorize` replies denied and `Ask` replies `UNDETERMINED`, at once. | None. |
| The front end is gone | Its channel closed, so the send of the question fails | The question ends at once as denied, or `UNDETERMINED`. | The front end returns. |
| No answer | The console or compositor does not answer in 60 seconds | The question ends as denied, or `UNDETERMINED`, and the front end gets `OnAuthorizeEnded`. | The client asks again. |
| A wrong password | `Answer` with credentials that the accounts service refuses or that are not an administrator's | The question ends as denied, and the answer is `ACCESS_DENIED`. | The client asks again. |
| The client ends | Its process ID is another process, or the launcher call fails, at the look of every second | The question is closed, `OnAuthorizeEnded` is sent, and `Authorize` sends no reply. The broker's call for that client is not answered. | None. |
| A queue of questions | Several clients ask on one front end | Each waits for the one before, with no limit of time. The 60 seconds start when its own question is sent. | None. |
| The accounts service fails | Its connection closes | An `Answer` is `ACCESS_DENIED`, and the name of the client's user is left empty in `OnAuthorize`. | None. |
| No `Elevations` | The channel was not opened at start | `Elevate` fails with `BAD_STATE` after the question, and `GetAdmin` always gives 0, so no elevation is recognized. | None. |

## Security considerations

- Only an administrator's credentials allow a question. The credentials are checked with the accounts service on every `Answer`, and the account is looked up in the user list for its kind.
- The credentials may be those of any administrator. A question that the console answers is not tied to the client's user or to the console.
- A question names the client by the identity that the broker or the service manager gave, and is asked only when the process behind the process ID has that identity, so a client cannot have a question shown for another app ID.
- A desktop's compositor cannot answer a console's question, and the console cannot answer the desktop's.
- A process elevated by an administrator is allowed every `Authorize` without a question while that user stays an administrator. The elevation is of the process, by kernel object ID, and lasts as long as it runs. The process manager gives the processes that it starts afterwards the elevated entries, as [Permissions in the process manager](../../processmgr/permissions.md) describes.
- The passwords are in the request strings. The session manager does not overwrite them after use.

## Considerations

**The password is checked in a task of its own.** `TextLogin.Answer` runs as a task, so that the console's other requests, `Cancel` among them, go on while the accounts service checks the credentials. `Session.Answer` is answered in the loop.

**The look at the client compares the kernel object ID.** A process ID may go to another process since the question was asked, so the process ID alone does not tell that the client still runs.

**The console gets the seat for a question.** The console cannot show the question while a compositor owns the seat, so the session manager lends it the seat, without a change of the screen, and takes it back when the question has closed.
