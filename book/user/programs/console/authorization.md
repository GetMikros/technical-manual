---
title: The console's authorization prompt
description: How the console asks the user for a name and password or an answer for the session manager. The lines it shows, the keys it reads, how it answers and cancels, and how it keeps the secrets.
---

## Overview

The session manager asks the console to show a question when a program needs an administrator's authority or a permission that a person must decide. The console takes the keyboard for the question, shows lines on the console that is shown, reads a name and a password, or a yes or no, and gives the answer back; the keys of the question never reach a terminal. The protocol, with its timeouts, is that of the [authorization questions](../../services/sessionmgr/authorization.md) of the session manager. The page depends on [the console](index.md), which owns the keyboard and the screen.

## Behavior

### The questions

| Event | Question |
|---|---|
| `OnAuthorize` | A name and a password: the console writes `[authorize] WHO wants ACTION: REASON`, `WHO` being the app ID, or `APP through VIA`, and then asks `name: ` unless the request names the user, and `password for NAME: ` with a star for each character; for the action `admin.run` the lines begin `[sudo] ` and the request line is left out |
| `OnAsk` | A yes or no: `[authorize] WHO wants PERMISSION: REASON [y/N]` |
| `OnAuthorizeEnded` | The session manager ended a question: a waiting one is dropped, a shown one ends |

Requests wait in the order that they came and one is shown at a time. While one is shown it owns the keyboard (the owner is `Secure(request)`), the keys go to no terminal, and a switch of the screen is refused.

### Keys

In a question for a name and a password: Enter ends the field, going from the name to the password and from the password to the answer; Backspace (0x7F or 0x08) removes a character, Ctrl-U the field; Escape alone cancels; other escape sequences and control bytes are ignored. The name has at most 32 bytes and the password 1024. While the answer is awaited the keys do nothing. In a yes or no, `y` or `Y` allows, and `n`, `N` or Enter denies; other keys are ignored.

### Answering

The console sends `Answer(request, name, password)`, `AnswerAsk(request, allowed)`, or `Cancel(request)` (for Escape), each as a task of its own. An answer is refused only when the reply is `AccessDenied`: the prompt then shows `[authorize] authorization failed` for 2 seconds and ends. Any other reply, a failure of the call included, ends the prompt at once as if it had been accepted. The console has no time limit of its own; the session manager ends a question after 60 seconds. When a prompt ends, its lines, stars and failure line included, are written into the terminal's normal screen as a transcript, and the keyboard goes back to the terminal.

### Where it is drawn

The prompt is drawn on the whole screen of the console that is shown. Its background and its cursor are those of the console that the request names (no switch is made to that console); its lines start on the cursor row when the cursor is in column 0 of an empty row and on the row below otherwise, and the screen scrolls up when they do not fit.

### Secrets

The prompt's name and password are wiped by volatile writes when the prompt is dropped, and the keys of a question are wiped when they are dropped; keys that arrive for a question that is not shown are dropped. Only the bytes that are in the text at that time are zeroed: the characters removed with Backspace, earlier copies of the buffer and the copies that are made to send the answer are not.

### Log records

The console writes `console: authorization N shown: ACTION` when a question is shown and `console: authorization N ended` when it ends, `N` counting from 1 in the process.

## Invariants

- The keys of a question go to no terminal, and no key of a terminal goes to a question.
- A question that is shown is answered, cancelled, or ended by the session manager.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The answer is refused | The name or password is wrong | `authorization failed` for 2 seconds and the prompt ends | Ask again |
| The answer fails otherwise | The session manager answers with another status, or not at all | The prompt ends as if it had been accepted | None |
| The user does not answer | Nothing is typed | The session manager ends the question after 60 seconds | None |
