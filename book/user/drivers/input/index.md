---
title: Input drivers
description: The PS/2 driver and the USB HID driver publish keyboards, mice and pointers as input devices that one reader at a time opens, and report their events in the evdev model.
---

## Overview

Two drivers make input devices: the [PS/2 driver](ps2/index.md) for the i8042 keyboard and mouse, and the [USB HID driver](usbhid/index.md) for the human interface devices on USB. Each publishes one service of the class `input` for each device. The service serves `mikros.input.Input`, which lets one reader at a time open a `Device` connection and receive the device's events; the compositor, the console and the session manager are the readers.

The code that publishes the devices and keeps their state is on [Shared driver code](../shared.md), with the cards of the protocols.

## Model

| Driver | Devices | Event types |
|---|---|---|
| PS/2 | A keyboard and a mouse | `EV_SYN`, `EV_KEY`, `EV_LED` for the keyboard; `EV_SYN`, `EV_KEY`, `EV_REL` for the mouse |
| USB HID | A device for each keyboard, mouse and pointer application collection of an interface | As the report descriptor's fields give |

The keyboard's LEDs are num lock, caps lock and scroll lock; the other devices have none.

## Invariants

- A reader gets whole groups of events, each ending with `SYN_REPORT`; a lost group is announced by `SYN_DROPPED`.
- One reader at a time has a device open, and it can be revoked.
