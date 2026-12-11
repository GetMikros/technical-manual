---
title: USB HID driver
description: The USB HID driver reads a HID interface's report descriptor, publishes an input device for each keyboard, mouse and pointer, and turns reports into events and LED changes into output reports.
---

## Overview

The USB HID driver drives each USB interface of class `03` (human interface device), the ones that the [xHCI driver](../../platform/xhci/index.md) adds. `Start` reads the interface's report descriptor, whose length the interface's HID descriptor gives, selects the report protocol on boot interfaces, sends SET_IDLE to keyboards, and publishes an input device with the [shared input code](../../shared.md#input-devices) for each keyboard, mouse and pointer application collection that the descriptor has. It then keeps interrupt IN transfers queued on the interface's input endpoint and turns each report into events for the devices. The compositor, the console and the session manager read them.

The driver depends on the xHCI driver for the interface, on the device manager for the devices it publishes, and on the libraries `mikros-evdev` and `mikros-inputdev`. [The reference](reference.md) has the limits.

## Model

### The device and the manifest

| Key | Value | Effect |
|---|---|---|
| `match` | `usb:c03` | Any interface of class 03, whatever its subclass and protocol. |
| `kind` | `normal` | A normal driver. |
| `needs` | none | The driver reaches the device only through the interface's channel. |

The device manager does not let an installed driver bind to `usb:c03`: only this system driver does. `Start` needs the bus channel, which is the interface's `mikros.usb.Interface`, or fails with `INVALID_ARGS`. The package is `image = "boot"`, built on `mikros-rt` without the standard library, with the module `hid` (the report descriptor parser and the mapping of usages to events, which the host tests check) and, on Mikros only, `driver`.

### The report descriptor

The driver finds the HID descriptor of the interface, alternate setting 0, in the configuration descriptor, and the length of its report descriptor; it then fetches the report descriptor with a control request. A descriptor that cannot be found, or an interface without an interrupt IN endpoint, fails `Start` with `NOT_SUPPORTED`; so does a descriptor that does not parse. The parser accepts main, global and local items and the long item prefix, pushes and pops up to 16 deep, collections nested to 64, and reports of at most 1024 bytes (8192 bits); report ID 0, a pop without a push, an end of collection without a collection, an item that runs past the end and a longer report are errors. An interface of the boot subclass (1) is put in the report protocol with SET_PROTOCOL.

Each top-level application collection with the usage Generic Desktop keyboard (`0x06`), mouse (`0x02`) or pointer (`0x01`) becomes a device. Other applications, such as a consumer control, are ignored.

### What each application becomes

| Usage | Becomes |
|---|---|
| Keyboard page usages | Key events with the evdev key code of the usage; the usages that have no code are left out. |
| Button page 1 to 5 | `BTN_LEFT`, `BTN_RIGHT`, `BTN_MIDDLE`, `BTN_SIDE`, `BTN_EXTRA`. |
| Generic Desktop X and Y | Relative `REL_X` and `REL_Y` when the field is relative, otherwise absolute `ABS_X` and `ABS_Y` with the field's logical range. |
| Generic Desktop wheel | `REL_WHEEL`. |
| Consumer AC Pan | `REL_HWHEEL`. |
| LED page, usages 1 to 3 | The LEDs `LED_NUML`, `LED_CAPSL` and `LED_SCROLLL`. |

The device's name is the interface's product string and the kind, as `Logitech keyboard`, or `USB keyboard`, `USB mouse` or `USB pointer` without a product string, cut at 128 bytes. Its bus is USB, with the vendor, product and version of the USB device, and the event types, keys, relative axes, absolute axes and LEDs that the descriptor's fields give.

## Behavior

### Start

```mermaid
flowchart TD
    A["Start with the interface channel"] --> B["GetInfo, the configuration descriptor"]
    B --> C{"HID descriptor and an interrupt IN endpoint?"}
    C -- "no" --> X1["NOT_SUPPORTED"]
    C --> D["Fetch and parse the report descriptor"]
    D -- "invalid" --> X1
    D --> E["Boot interface: SET_PROTOCOL report"]
    E --> F["Keyboard: SET_IDLE 0, a stall is ignored"]
    F --> G["Publish an input device for each application"]
    G --> H["Queue interrupt IN transfers"]
```

`Start` replies when the devices are published. A reply to a control request is waited for 1 s at most. A stalled `SET_IDLE` is ignored, since a device that does not support idle rates stalls it; any other failure fails `Start`.

### Reading reports

Two interrupt IN transfers are queued at all times on the input endpoint, each of the length of the largest input report (at most 1024 bytes) and with no deadline, so that one is outstanding while the other's report is handled. A report goes to each device of the interface: its decoder compares the values with the previous ones and gives events:

- A variable field that is a key gives a key event when its down state changes, and a variable relative field gives a relative event for each report in which its value is not 0. An absolute field gives an event when its value changes.
- An array field, as a boot keyboard's six keys, gives a release for each held key that is no longer in the array, then a press for each key that is newly in it. A report that holds the error roll over usage (`0x01`) gives no events at all.

Each report is stamped with the monotonic time at which the driver took it and sent to the input device as one group.

### LEDs

`SetLeds` builds the LED output report from the descriptor: the report ID byte when the descriptor has report IDs, and the bits of the LED fields set to their logical maximum, usually 1. It sends the report on the interrupt OUT endpoint when the interface has one, and with SET_REPORT (output report, 1 s limit) otherwise. A device without LED fields fails with `NOT_SUPPORTED`.

### Reconnect and ending

`Reconnect` gives a new interface channel when the xHCI driver restarted; the driver replaces its client and starts the interrupt IN transfers again on the new channel, and the old polling task ends. If reading stops, the driver logs `usbhid: reading interface N stopped: <status>`; it does not restart reading by itself. `Stop` replies and exits with code 0. A second `Start` gets `BAD_STATE`. `PrepareShutdown`, `ResetChild` and `ConnectChild` fail with `NOT_SUPPORTED`.

## Invariants

- Two interrupt IN transfers are outstanding on the input endpoint, or none after a failure.
- A key press is reported once and its release once, whatever repeats the device sends.

Deliberately absent: other usage pages (consumer controls, other than AC Pan), feature reports, a device with more than one report that a mouse and a keyboard share, rumble, and polling of a device whose transfers failed.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| `Start` fails | No HID descriptor, no interrupt IN endpoint, or an invalid report descriptor | `NOT_SUPPORTED`, logged. | None. |
| Reading stops | An interrupt transfer fails, as when the device is unplugged | A warning is logged and no more reports come. | The xHCI driver removes the interface; a reconnect starts reading again. |
| LEDs do not light | The device has no LED fields, or the report fails | `SetLeds` fails with `NOT_SUPPORTED` or the transfer's status. | None. |

## Security considerations

- The driver reaches only the interface that it was started for, through the xHCI driver's checks, and the bytes of a report are decoded against the descriptor's fields, never taken as lengths.
- A device that reports keys or buttons of its own is a keyboard or a mouse to the system: the driver does not tell a keyboard from a device that pretends to be one.
