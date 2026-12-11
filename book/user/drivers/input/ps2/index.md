---
title: PS/2 driver
description: The PS/2 driver sets up the i8042 controller, puts the keyboard in scan code set 2, chooses the mouse's protocol, and publishes the keyboard and the mouse as input devices.
---

## Overview

The PS/2 driver drives the device `i8042` with the hardware ID `acpi:i8042`, which the [ACPI server](../../platform/acpi/index.md) adds from the namespace's PS/2 keyboard and mouse. `Start` takes the controller's data and command ports from the device's `IOPORT` resources and the interrupts of its first and second ports from its `IRQ` resources, sets the controller up, puts the keyboard in scan code set 2, chooses the mouse's protocol, and publishes the keyboard and the mouse as input devices with the [shared input code](../../shared.md#input-devices). The compositor, the console and the session manager read them.

The driver depends on the device manager for the resources and for the devices it publishes. [The reference](reference.md) has the scan code tables' limits and constants.

## Model

### The device and the manifest

| Key | Value | Effect |
|---|---|---|
| `match` | `acpi:i8042` | The one device that the ACPI server adds for the PS/2 keyboard and mouse. |
| `kind` | `normal` | A normal driver. |
| `needs` | `ioports` | The right to enable I/O ports. |

The package is `image = "boot"`, built on `mikros-rt` without the standard library, with the module `ps2` (the controller, scan codes and mouse packets, independent of how the ports are reached, which the host tests check) and, on Mikros only, `driver`. It uses the libraries `mikros-evdev` and `mikros-inputdev`.

### Ports and resources

`Start` takes the resources of the device: the `IOPORT` ones, as (resource, base, size), and the `IRQ` ones, in the order of the device's resources. With one `IOPORT` resource of more than 4 ports, the data port is its first port and the command port the one at offset 4; with two, the one with the lower base is the data port and the other the command port. Anything else, or a base or size that does not fit in 16 bits, fails with `INVALID_ARGS`, logged as `ps2: the device has no usable I/O ports`. The first `IRQ` resource is the first port's interrupt (the keyboard's), the second the second port's (the mouse's). Each interrupt is edge triggered and active high.

### The controller

The setup runs in this order: both ports disabled, the output buffer flushed (at most 64 bytes), interrupts and the translation to scan code set 1 turned off in the configuration byte, the self-test (which must answer `0x55`), the configuration byte written again, the port tests (the second port only if its clock bit showed it exists), the ports that passed enabled, and their devices reset. A device is present when its port passed its test and the device answered its reset with `0xAA`; the mouse's ID byte that follows is read and dropped. Interrupts stay off until the devices are set up. A controller that fails any step fails `Start` with `IO`, logged. The waits are 100 ms for the controller and for a device's acknowledgement, and 1 s for a reset device's answer.

### The keyboard

The keyboard is put in scan code set 2 with the command `0xF0 0x02`, each byte acknowledged; a keyboard that refuses is logged, `ps2: the keyboard refused scan code set 2`, and left out. The decoder turns the bytes into key presses and releases with evdev key codes:

- A byte after the prefix `0xE0` is an extended code, and after `0xF0` a break code (a release); `0xE0 0xF0` is an extended break.
- The prefix `0xE1` starts the Pause key's sequence: after 7 more bytes the decoder reports a press and a release of the Pause key, as the key has no break code.
- The codes `0x12` and `0x59` after `0xE0` are the fake shifts that some keyboards send around extended keys, and stand for no key.
- A make code of a key that is down is a repeat and reports nothing, and a release of a key that is not down reports nothing.

The keyboard's LEDs are num lock, caps lock and scroll lock; `SetLeds` lights them with the command `0xED` and a byte with bit 0 scroll, bit 1 num and bit 2 caps.

### The mouse

The driver chooses the mouse's protocol by the sample rate sequences: after the rates 200, 200 and 80 a mouse that reports the ID 4 uses the five-button protocol; otherwise after 200, 100 and 80 one that reports ID 3 uses the wheel protocol; otherwise the standard protocol. It then enables data reporting. A mouse whose setup fails is left out.

A packet has 3 bytes in the standard protocol and 4 in the others. A first byte without bit 3 set is out of step and dropped. The decoder reports a key event for each button that changed (left, right and middle in the first byte, side and extra in the fourth byte of the five-button protocol), then relative events for X, Y (the sign flipped so that up is positive) and the wheel, with the sign bits of the first byte for X and Y, and a signed byte (wheel protocol) or a signed four-bit value (five-button protocol) for the wheel.

### The devices

| Device | Name | Reports |
|---|---|---|
| Keyboard | `PS/2 keyboard`, bus PS2 | Event types `EV_SYN`, `EV_KEY` and `EV_LED`; the keys of the decoder; the three LEDs. |
| Mouse | `PS/2 mouse`, bus PS2 | `EV_SYN`, `EV_KEY` and `EV_REL`; the buttons of the protocol; `REL_X` and `REL_Y`, and `REL_WHEEL` when it has a wheel. |

Each is published with the service class `input`, which serves `mikros.input.Input`, as [the shared input code](../../shared.md#input-devices) describes. The driver logs `ps2: published the keyboard` and `ps2: published the mouse, protocol N`. The two devices are the driver's own: they are not devices of the device manager.

## Behavior

### Start and reading

After the setup and the publishing, the driver drains bytes that came before the interrupts were on, and starts a task for each interrupt. Each time an interrupt fires, the task reads the controller's output buffer with a limit of 256 bytes at a time, acknowledges the line, and looks again whether a byte waits, because an edge that comes while the line is masked is lost and a full output buffer keeps the controller from taking in any other byte. After 64 rounds in a row it sleeps 1 ms so that the other tasks run. A byte from the first port goes to the keyboard's decoder and one from the second to the mouse's; each report is stamped with the monotonic time at which the byte was read, and each key change is a report of its own.

### Ending

`Stop` replies and the process exits with code 0. A second `Start` gets `BAD_STATE`. `Reconnect` replaces the ACPI server's bus channel, which the driver holds and does not use, and replies `OK` after a start and `BAD_STATE` before. `PrepareShutdown`, `ResetChild` and `ConnectChild` fail with `NOT_SUPPORTED`. A close of the driver channel ends the process with exit code -1.

## Invariants

- The controller's interrupts are off until both devices are set up.
- Each key change is its own report.
- A key that is down reports no repeat.

Deliberately absent: hot plug of the devices, scan code sets other than 2, and the controller's translation to set 1.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| `Start` fails | No usable `IOPORT` resources | `INVALID_ARGS`. | None. |
| The controller fails | The self-test or a command does not answer | `IO`, logged. | None. |
| A device is left out | Its port test or reset fails, the keyboard refuses set 2 or the mouse's setup fails | That device is not published. | None. |
| A reader falls behind | Reports cannot be sent | Whole groups are lost and the reader gets `SYN_DROPPED`, as the shared input code says. | The reader reads `GetState`. |

## Security considerations

- The driver can read and write only the controller's two ports.
- One reader at a time opens each device, and it can be revoked, as the shared input code says.
