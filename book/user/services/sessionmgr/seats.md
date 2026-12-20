---
title: Session manager seats
description: How the session manager opens the display and input devices and gives them to the text console, the greeter's compositor or a user's compositor, and takes them back when the screen changes.
---

## Overview

The seat is the set of displays and input devices that one process at a time may use. The session manager opens them through the instances of `device.gpu` and `device.input` that the device manager publishes, and gives them through the `Seat` channel to the owner of the screen that is shown: the text console, the compositor in greeter mode, or the compositor of a user's session. To change the owner it signals the revocation events of the connections that it gave out, which makes the drivers close them, and then opens and gives new ones to the new owner.

The console and each compositor serve `Seat`, and the session manager holds its client end. It owns the screen numbers and which screen is shown. What the console and the compositors do with a device and with `SetScreen` is described with [the console](../../programs/console/index.md) and [the compositor](../../programs/compositor/index.md#the-output). The device instances are described in [the device manager](../devicemgr/index.md). [Text login](text-login.md), [the greeter](greeter.md) and [desktops](desktop.md) describe how the owners start.

## Model

### Screens and owners

A screen is a number that the function keys name. With a desktop installed, screen 1 is the desktop and screens 2 to 7 are the text consoles 1 to 6. Without one, screens 1 to 6 are the consoles.

| Screen | Owner |
|---|---|
| Any screen but 1, or any screen when no desktop is installed | The text console. |
| Screen 1 with a desktop installed, while a user's compositor has a seat | The compositor of the user's session. |
| Screen 1 with a desktop installed, with no user's compositor but the greeter's compositor with a seat | The compositor in greeter mode. |
| Screen 1 with a desktop installed, with no compositor | The text console. |

`Seats` holds the console's `Seat`, the `Seat` of the greeter's compositor and of the user's compositor while they run, the owner now, the screen that is shown, which starts at 1, and the sets of what the owner was given.

### What is given

An owner gets one display and every input device that it can open, each through a connection that is opened with a revocation event of its own.

| Device | Which instances | Given |
|---|---|---|
| Display | The instances of `device.gpu`, in the order of the directory's list, whose `GetInfo` says that the device has the capability `DISPLAY` | The first one that opens. The owner gets no other display until the owner changes. |
| Input | The instances of `device.input` whose name starts with a lowercase ASCII letter, which are the device names such as `input0` and not the numbers that publish the same device | Each one that opens, once for each owner. |

The calls on `Seat` are one-way messages that the session manager sends and does not wait for.

| Message | Ordinal | Direction | Fields |
|---|---|---|---|
| `AddDisplay` | 1 | To the owner | `instance: string<64>`, `display`, a client end of `mikros.gpu.Display` |
| `AddInput` | 2 | To the owner | `instance: string<64>`, `device`, a client end of `mikros.input.Device`, `accepted: bool`, always true |
| `OnAccepted` | 3 | From the owner | `instance`. Not read. |
| `OnSwitchRequested` | 4 | From the owner | `screen: u8`. The owner asks for another screen. |
| `SetScreen` | 5 | To the console only | `screen: u8`. The console shows that screen. |
| `OnScreenShown` | 6 | From the owner | `screen: u8`. The owner changed the screen by itself. It is taken only from the owner that holds the seat. |

## Behavior

### Giving the seat to an owner

`give(owner)` makes `owner` the owner. It runs when the owner of the shown screen is not the owner now, and for a loan, and does these steps.

1. Every revocation event that it holds is signaled with `SIGNALED`, which the drivers wait on. They close the connections of the previous owner.
2. The sets of given displays and inputs are cleared, the owner is set, and a counter of changes of owner goes up.
3. The log line "the seat's owner is the console", "greeter" or "desktop" is written.
4. `hand_out` runs: it opens the displays and then the inputs that the new owner has not got.

`hand_out` runs once at a time; a second call sleeps 50 milliseconds and looks again. It remembers the counter and stops as soon as the counter changes, so a slow open does not give a device to an owner that has gone.

A display is opened like this. The session manager connects to the instance through the directory, calls `GetInfo`, and skips it when the capability `DISPLAY` is missing. It then makes a new event as the revocation event, keeps one end and sends a duplicate with `OpenDisplay` as the `revoke` argument. When the driver answers `ALREADY_EXISTS` because the previous owner's connection is still being closed, it tries again every 50 milliseconds for 2 seconds from the first call, with a new event each time. Any other answer, or the end of the 2 seconds, is logged as "opening {instance}" and the next instance is tried. An opened display is sent with `AddDisplay`. When the send fails, "the owner took no display" is logged and the display still counts as given.

An input device is opened the same way, with `Input.Open`. When `AddInput` cannot be sent, the loop over the input devices ends without counting the device, and the next poll tries again.

```mermaid
flowchart TD
    A["screen shown, or the compositors that run, changed"] --> B{"owner of the shown screen = owner now?"}
    B -- "yes" --> Z["nothing"]
    B -- "no, but the console has the seat for a question" --> Z
    B -- "no" --> C["signal every revocation event"]
    C --> D["clear the given sets, set the owner, count"]
    D --> E["open the display and the inputs for the owner"]
    E -- "the owner changed meanwhile" --> F["stop"]
    E -- "a device does not open" --> G["log, go on; the next poll tries it again"]
    E --> H["AddDisplay and AddInput to the owner"]
    H -- "the send fails" --> I["logged for the display; the loop of inputs ends"]
```

### The poll

A task, `keep_giving`, calls `hand_out` once a second for as long as the service runs, so that a device that appears later reaches the owner, and a device that did not open is tried again. While the owner has its display, a poll only lists the instances of both classes, and opens nothing that it has given.

### Switching screens

`switch(screen)` ignores a screen that does not exist and logs "there is no screen". Otherwise it sets the shown screen, clears a lend, and then:

- when the console owns that screen, makes the console the owner when it is not and sends it `SetScreen`;
- otherwise looks for the owner of the screen as above.

The owner asks for a screen with `OnSwitchRequested`. With a desktop installed, a request for screen 1 while no compositor runs makes the compositor in greeter mode wanted, unless the text console's login has taken over, when the request is ignored and "no desktop runs for screen 1" is logged. `OnScreenShown` sets the shown screen only when it comes from the seat of the owner now. One task reads the events of each `Seat` channel until it closes: one for the console, and one for each compositor that starts.

### Lending the seat

A question on a text console needs the console to show it. `lend_to_console`, which runs before the question is sent, does nothing when the console owns the seat already. Otherwise it records that the console has the seat for a question and makes it the owner, without changing the shown screen, and returns true. While the loan lasts, the compositor in greeter mode does not take the seat when it starts. `give_back`, which runs when the question has closed, ends the loan and gives the seat to the owner of the shown screen. A `switch` or the start of a user's compositor ends the loan, and the question stays open.

## Implementation

`Seats` is one shared value of `Rc`, with its state in `Cell` and `RefCell`. Its tasks are `keep_giving`, and `switches` for each `Seat` channel. The sets `displays` and `inputs` hold the instance names that the owner was given since the last change of owner, and `leases` holds the revocation events that the session manager kept. A lease is added for each try to open a device, whether it succeeds or not, and all are signaled and dropped at the next change of owner.

## Invariants

- Only one owner has the seat, and its connections are the only ones open from the seat's devices through the session manager.
- A device is never given to an owner after the owner changed: every step of `hand_out` looks at the counter again before it sends.
- A screen that does not exist is never shown.

Deliberately absent: a second display for an owner, a retry that depends on the driver restarting, and an acknowledgement from the owner: `AddInput` is sent with `accepted` true and `OnAccepted` is read by nobody.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A device does not open | The driver refuses, or still holds the previous owner's connection for more than 2 seconds | An error line. The device is not given. | The next poll, one second later. |
| A failing device | Its open fails every time | The error line is written again at every poll, and a lease is added each time. The leases stay until the next change of owner. | A change of owner. |
| No display | No `device.gpu` instance has the capability `DISPLAY`, or none opens | The owner has input devices and no display. | The next poll. |
| The owner takes none | The send of `AddDisplay` fails because the owner's channel closed | "the owner took no display" is logged. The display counts as given. | A change of owner. |
| A driver restarts | Its connection to the owner closes | The device manager registers the instance again under the same name. The name is in the given set, so the device is not offered to the same owner again. | A change of owner. |
| A screen that does not exist | `switch` or a request names it | Logged and ignored. | None. |

## Performance

The poll costs two `Directory.List` calls each second when everything is given. A change of owner costs a connection, a `GetInfo` and an open for the display, and a connection and an open for each input device, one after the other. The 50 millisecond retries of a still-closing connection are the only waits.

## Security considerations

- The session manager holds `system.display.control` for `OpenDisplay` and `system.input.control` for the `device.input` instances. The owners hold neither: the devices come to them as channels.
- Every connection that the session manager gave out can be ended by it with the revocation event, so a previous owner loses its devices when the owner changes. The driver closes the connection when the event is signaled.
- The compositor in greeter mode that starts while the console has the seat for a question does not take it.
- Only the owner of the shown screen is sent devices, and the screen is changed only by the owner's request, by the session manager's own logic, or by `OnScreenShown` from the owner.

## Considerations

**Each connection has a revocation event of its own.** To change the owner, the session manager signals the events, which make the drivers close the connections, and opens and gives new ones.

**The devices are looked for again every second.** The poll makes the devices that are added later reach the owner, and the devices that did not open reach it when they can.
