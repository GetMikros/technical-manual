---
title: The text console
description: The console is the program of the six text consoles of Mikros. This page says how it starts, what it connects to and serves, how its consoles log in and switch, and what its log view shows.
---

## Overview

The console is the program that gives the machine its text consoles. It owns the display and the keyboards that the session manager gives it, draws six consoles on the screen, shows each a login prompt, a setup terminal, or the terminal of a session, emulates a terminal for them, and passes the keyboard's keys to the terminal of the console that is shown. It does not start the user's shell: the session manager does, with the terminal that the console gives it. It has no mouse and no selection; how it draws is not described.

The program is started by the [session manager](../../services/sessionmgr/index.md) as `system.console`. It depends on the [seat that the session manager serves](../../services/sessionmgr/seats.md), the [text login](../../services/sessionmgr/text-login.md), the [authorization questions](../../services/sessionmgr/authorization.md), the [terminal service](../../services/termsvc/index.md) and the [log service](../../services/logsvc/index.md). The terminal that it emulates is on [the terminal page](terminal.md) and its authorization prompt on [the authorization page](authorization.md).

## Model

### Packaging and start

The package is a program of the system image with the app ID `system.console`, the binary `/system/bin/console`, started only by the session manager and holding the permission `admin.logs.read`; the diagnostic image's manifest adds `system.diagnostics.read` for the overview. The session manager starts it as the user `u32::MAX` with no environment, and with the argument `--desktop` when a desktop is installed; the console reads no other argument. It takes from its startup transfer the handles of the role `USER` (16): the id 3 is the channel of `mikros.session.TextLogin` and the id 7 the channel of the seat. With either missing it writes `console: the TextLogin and Seat channels are missing` and ends with status 1. It also duplicates its directory handle, twice, for its directory client and for the log; a failure of the first duplicate, or of making its executor, ends it with status 1, and a failure of the second only leaves the console without the log connection. The console runs on one thread with an executor, and every wait is a task of it. When the `TextLogin` channel closes the console ends.

### Screens and consoles

There are six consoles. Without a desktop the screens 1 to 6 are the consoles 1 to 6; with `--desktop` the screen 1 is the desktop, which the console asks the session manager to show (`OnSwitchRequested(1)`), and the screens 2 to 7 are the consoles. The keys `Ctrl-Alt-F1` to `Ctrl-Alt-F7` (the keysyms `XF86Switch_VT_1` to `XF86Switch_VT_7`) select a screen; `F7` without a desktop is accepted and does nothing. A switch of a console by a key is refused while an authorization question owns the keyboard (the request for the desktop's screen is still sent). When the screen changes to another console the console sends `OnScreenShown(screen)` to the seat. `Ctrl-Alt-F12` shows the log over the whole screen while it is held, and, in the diagnostic build, `Ctrl-Alt-F11` the overview.

What a console shows is its layout: a console with a session takes all the rows; otherwise the login prompt takes at most 8 rows and the log the rest; the whole screen is the log while `Ctrl-Alt-F12` is held and for a console that is only a log (a console other than the first, while the system needs its setup) and for an authorization question. The grid is the display's mode in cells, 80 by 24 before there is a display. A resize gives the session's terminal all the rows and sets its window size (`SetWindowSize` of the terminal's master); a login or setup screen gets at most 8.

### The seat

The seat is a channel served by the console, and the session manager its client:

| Message | Direction | What the console does |
|---|---|---|
| `AddDisplay(instance, display)` | To the console | Takes the first display and remembers its instance before it is set up; any other instance is ignored from then on (also when the first could not be used) and the same one is drawn again. A display that cannot be used is `console: the display cannot be used: WHY` |
| `AddInput(instance, device, accepted)` | To the console | Asks the device `GetInfo`; a device with no key `KEY_A` is dropped; a keyboard with `accepted` false is `console: the keyboard NAME (INSTANCE) is not accepted`; otherwise it compiles a keymap of the layout `us` (`console: the keymap cannot be compiled`) and reads its events, using key events whose value is not 2 (a repeat by the driver is dropped) |
| `SetScreen(screen)` | To the console | Shows that screen: with a desktop, 1 is ignored and `n` shows console `n-1`; a screen beyond the consoles does nothing; it is refused while an authorization question owns the keyboard |
| `OnSwitchRequested(screen)` | From the console | Asks for the desktop's screen, 1 |
| `OnScreenShown(screen)` | From the console | Told after the console's own screen changed |

`OnAccepted` is neither sent nor read. The layout is always `us`: the console reads no keyboard configuration file. The display is driven with the [display protocol](../../drivers/display/index.md): the first connected connector, its preferred mode or the first, a dumb buffer in XRGB8888 mapped into the process, and a commit with damage rectangles (at most 16) that waits for the completion event; the ids of the crtc, the connector and the plane that the commit names are fixed at 1.

## Behavior

### A console's login

Each console runs a loop. When the system needs its first setup (`NeedsSetup` of the text login), the console 1 asks for a terminal and calls `RunSetup(console, terminal)`; the other consoles show only the log and ask `NeedsSetup` again every second. When setup is done, or not needed, a console writes the screen clear, `Mikros (console N)`, a blank line and `login: `, and reads a user name; then `Password: `, and reads a password. Then it opens a terminal, as large as the grid, and calls `Login(console, name, password, terminal)` of the text login. A terminal is `Open` of `mikros.terminal.Factory` with the size of the grid (the rows and columns of the screen, or of the login screen), and the console keeps the master stream and the master's control.

A name is at most 32 bytes and a password at most 1024, taken as UTF-8 characters, a character that would not fit being dropped whole. Enter (CR or LF) ends the line; Backspace (0x7F or 0x08) removes the last character and Ctrl-U the whole line; bytes below 0x20 are dropped, Tab and Escape among them, but not the printable bytes that follow an Escape, so that the `[` and the letter of an arrow key are typed as text; the name is echoed as typed, the password as one `*` for each character; an empty name is not accepted and an empty password is. The keys typed while no prompt reads are queued without a limit, and are not discarded after a failed login or at the start of a session.

| Result of `Login` | What the console does |
|---|---|
| Success | Shows the terminal of the session (the session manager started the shell on it) until `OnSessionEnded` for that console, then closes the terminal and goes back to the prompt |
| `AccessDenied` | Writes `Login incorrect`, waits 1 second and asks again |
| Any other status | Writes `Login failed: STATUS`, waits 1 second and asks again |
| A failure of the call | The console's login loop ends for good |

A login can also arrive from outside: `OnHandover` (a session handed over from the desktop) makes a prompt in progress return, and the console calls `LoginHandover(console, handover, terminal)`; a failure is `The session of NAME failed: STATUS` and the prompt again. When a terminal cannot be made the text is `No terminal for the session.`. The login loop of a console also ends for good when `NeedsSetup` cannot be asked (`console: the session manager does not answer`), when there is no terminal for setup (`console: no terminal for setup`; a failure of `RunSetup` is `console: RunSetup failed: STATUS` and the loop goes on), and, for the setup screen only, when the terminal has no token (a login with no token tries again).

### Keys to the terminal

A key from an accepted keyboard is turned into text or a keysym by the keymap, and into the bytes of a terminal by [the encoder](terminal.md#keys-and-their-bytes). When a terminal is shown the bytes go to it, through its master stream, in a task of their own; when a prompt is shown they are queued for the prompt. A key that is held repeats after 500 ms every 33 ms, when the keymap says that it repeats and until it is released or the owner of the keyboard changes; the repeat encodes the key again with the modes of then. A key pressed before the owner was set is dropped.

### The log view

The log view shows the last 512 lines of the system log, read from `mikros.log.Reader` in batches of 32 records: it calls `Follow`, then `Read` from the latest sequence until a batch is empty, and then takes the `OnRecords` events. A line is `mikros_logview::line` of the record, cut to the width. It writes `console: the log cannot be read` or `console: the log cannot be followed` when it cannot, and a failed `Read` after `Follow` ends the pane silently. In the diagnostic build the overview asks `mikros.diag.Overview` for a `Snapshot` every second while it is shown (`The diagnostic service cannot be reached.`, `The diagnostic service refused the overview: STATUS`, `The diagnostic service closed the connection.`).

## Invariants

- One terminal is shown at a time, and only its console's keys go to it.
- A password is shown as stars and wiped from the prompt's memory when the prompt ends.
- The console ends when the `TextLogin` channel closes.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A channel is missing | Started without the `TextLogin` or seat handle | `console: the TextLogin and Seat channels are missing`, status 1 | Start it from the session manager |
| A display fails | No connected connector, no mode, a buffer that cannot be made or mapped | `console: the display cannot be used: WHY`; nothing is drawn, and no other display is taken | Restart the console |
| A login loop ends | The session manager does not answer, or a call fails | That console shows no prompt again | Restart the console |
| A session ends | The shell exits | `OnSessionEnded`; the console closes the terminal and shows the login prompt | None |
