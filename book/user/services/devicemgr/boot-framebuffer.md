---
title: The boot framebuffer
description: The device manager decides which device owns the boot framebuffer, a root device or the PCI function of the display, hands the framebuffer to its driver, and releases the kernel console.
---

## Overview

The platform information can describe a framebuffer that the bootloader set up, with the PCI function that provides it. The device manager gives the framebuffer's memory object to the driver of exactly one device, and releases the kernel console before the first display driver runs. The device is the root device `boot-framebuffer`, or the PCI function itself once the driver of its host bridge adds it. This page describes how the device manager chooses between the two, and what it does when the choice changes.

It uses the root devices and the binding of [Devices and binding](devices.md), and the start of a driver of [Supervising drivers](supervision.md#starting-a-driver). The fields of the platform information are in the [startup message](../../../kernel/startup/reference.md#the-startup-message).

## Model

The device manager reads three things at start: the framebuffer handle, which the service manager gives when init had one, the header flags `FRAMEBUFFER_PRESENT` (bit 0) and `FRAMEBUFFER_PCI_VALID` (bit 2), and the PCI function at offset `0x5C`. A framebuffer counts as present when the handle is given and the flag is set. The function counts as known when its flag is set and an MCFG entry covers its segment and its bus.

The name of the function is `pci-<segment>:<bus>:<device>.<function>`: the segment in four, the bus and the device in two lowercase hexadecimal digits, and the function in one. The host bridge of the function is the device whose MCFG entry covers it.

The state of the choice is `Given`, kept for the host bridge, which is the only case where it matters:

```mermaid
stateDiagram-v2
    [*] --> Waiting: the function is known, and its host bridge was added
    Waiting --> Function: the host bridge's driver adds a device with the function's name
    Waiting --> Platform: the host bridge has no driver at start, or its driver replied to Start and did not add the function
    Function --> Function: the device is added again after a restart
```

| Case | Result |
|---|---|
| No framebuffer | No device, no handle for any driver. |
| A framebuffer, and the function is not known | The root device `boot-framebuffer`, added at start. |
| A framebuffer, the function is known and its host bridge was added | `Waiting`. No root device yet. |
| The function is known, and the kernel refused the host bridge's resource | No device has the framebuffer. |

## Behavior

### Giving the framebuffer to a device

A driver gets the memory object as a `USER` startup handle with id 1, a duplicate with the rights of the device manager's own, when `has_framebuffer` holds for its device. It holds for a root device that has the hardware ID `platform:boot-framebuffer`, and for the device that is a child of the host bridge, has the function's name, and was added while the state is `Function`. A hardware ID alone does not decide, because a driver may give any device it adds a `display:` or `platform:` ID. When the device manager has no handle to give, because init gave none or the duplicate failed, the start fails with "there is no framebuffer".

When the host bridge's driver adds a device with the function's name, the device gets the extra hardware ID `display:boot-framebuffer` after the IDs that the driver gave, and the framebuffer's properties after its properties, as [the root device](devices.md#root-devices) lists them. This happens while the state is not `Platform`.

### The fallback

```mermaid
sequenceDiagram
    participant M as Device manager
    participant H as Host bridge's driver
    M->>M: bind drivers at start
    alt the host bridge has no driver
        M->>M: state Platform, add boot-framebuffer, bind it
    else it has one
        M->>H: Start
        H-->>M: reply, or an error
        alt it added the function before or while replying
            M->>M: state Function, nothing more
        else it did not
            M->>M: state Platform, add boot-framebuffer, bind it, start its supervisor
        end
    end
```

The check runs when `Start` replied with success or with an error, and not when the channel closed before a reply. The line is "{name} was not added, so the framebuffer gets a device of its own". When the host bridge has no driver, the root device is added at start-up and its supervisor starts with the others, and in the other case the device manager starts the supervisor of the new device when it is added.

### Taking the framebuffer from the root device

Before a driver of the kind `normal` starts for a device, the device manager looks at the device's `MMIO` resources. When one resource covers the whole framebuffer, from its base for its size, and a device with the hardware ID `platform:boot-framebuffer` that is not the device itself and is not being removed exists, the device manager removes that device first. Removing it stops its driver, as [Removing devices and shutting down](shutdown.md#removing-a-device) describes, so the framebuffer's memory is free for the new driver. A `fallback` driver starts without this step.

### Releasing the console

The kernel console draws on the framebuffer. The device manager keeps a duplicate of its `log_manage` boot handle and calls `log_console_release` on it once, and logs "released the kernel console", or an error with the status. It does this at the first of these:

- Before the spawn of a driver for a device with the hardware ID `platform:boot-framebuffer` or one that starts with `pci:c03`, the class of PCI display controllers, as part of the spawn.
- Before the spawn of the driver of the host bridge of the function, so that nothing draws while its bus is sized first.

The release comes before the permissions of the driver are registered and before the spawn, so a driver that does not start still releases the console. Without the log handle there is nothing to release, and the console stays.

## Invariants

- The root device `boot-framebuffer` and the function never both qualify for the handle: the function does only in the state `Function`, and the root device exists only without a host bridge to wait for or in the state `Platform`.
- The state of `Given` never goes back from `Platform`, and a device that is added with the function's name after `Platform` gets no framebuffer.
- The console is released once.

Deliberately absent: a second framebuffer, a hand-back of the framebuffer to the root device when the function's driver ends, and a release of the console when no display driver runs.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| No device has the framebuffer | The function is known, and the kernel refused the `MMIO` resource of its host bridge | The framebuffer is not given to any driver. The console is released when another display driver starts. | None. |
| The function is never added | The host bridge's driver does not add it, or declines | The root device `boot-framebuffer` is added and its driver gets the framebuffer. | None needed. |
| A device of a driver has the platform ID | A driver gives a device it adds the hardware ID `platform:boot-framebuffer` | When a normal driver starts for a device that holds the framebuffer's memory, the first device with that ID that is not being removed is removed, whichever device it is. | None. |
| The host bridge's driver closes its channel before replying | It ends while `Start` waits | The fallback does not run then. The supervisor restarts the driver, and the check runs at the next reply. | As [Supervising drivers](supervision.md#restarts) says. |

## Security considerations

- The framebuffer's memory object is given only to the driver of the device that has it, as a duplicate, and to no other driver.
- A driver cannot claim the framebuffer by a hardware ID. It gets the handle only through the position of its device in the tree: a root device that the device manager added, or the child of the host bridge with the function's name.
