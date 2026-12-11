---
title: Virtio GPU driver
description: The virtio GPU driver runs a modern virtio-gpu device for display only, with a connector, a CRTC, a primary plane and a cursor plane for each scanout, and commits that copy to the host and flush.
---

## Overview

The virtio GPU driver drives a modern virtio-gpu PCI device, vendor `1af4`, device `1050`. It initializes the device through the [virtio transport](../../shared.md#virtio-transport) with a control queue and a cursor queue, accepting the EDID feature when the device offers it, reads the device's scanouts, and publishes a GPU device with the [GPU device library](../index.md), with the capability `DISPLAY` only. The library lets one client at a time own the display, and shows the log on the first connected scanout while none does. This driver is a normal driver: it replaces the [basic graphics driver](../basicgraphics/index.md), which the device manager stops.

It depends on the [PCI bus driver](../../platform/pcibus/index.md) for the device's capabilities, interrupts and DMA, on the [device manager](../../../services/devicemgr/index.md) for the `DMA` resource and the published device, and on the [permission broker](../../../services/permbroker/index.md) and [log service](../../../services/logsvc/index.md) through the library. The protocols' cards are on [the GPU protocols page](../index.md), and [the reference](reference.md) lists the limits.

## Model

### The device and the manifest

| Key | Value | Effect |
|---|---|---|
| `match` | `pci:v1af4d1050` | A virtio GPU, in the modern PCI form. |
| `kind` | `normal` | A normal driver, which takes the display from the fallback driver. |
| `needs` | `dma` | Granted only when DMA is isolated. |
| `permissions` | `system.permissions.read`, `admin.logs.read` | To check clients' permissions and to read the log. |

`Start` needs the bus channel and a `DMA` resource, or fails with `INVALID_ARGS`; it fails with the bus driver's status when that refused a request and with `INTERNAL` when the device cannot be initialized. The package is `image = "boot"`, built on `mikros-rt` without the standard library, with the modules `protocol` (the commands and responses as little-endian bytes) and `edid`, which the host tests check, and, on Mikros only, `driver` with `gpu`, `log` and `display`.

### The scanouts

At start, and again after each change that the device reports, the driver asks the device for its display information and, with EDID, each scanout's EDID. The device's configuration gives the number of scanouts, at most 16. A scanout is enabled when the device says so and its width and height are above 0. Its modes are: its current size first, at 60 Hz (the refresh rate is not told), flagged preferred, and then, with EDID, the modes that its EDID base block lists that differ from the current size, at most 64 in all.

The EDID parser reads the 128-byte base block: a block whose header or checksum is wrong lists none. It lists the detailed timings, then the standard timings and then the established timings, in that order, each once, without interlaced modes.

For each scanout `i` (from 0) the display has the connector `i + 1` (type `VIRTUAL`, connected when the scanout is enabled, with the scanout's EDID), the CRTC `i + 1`, a primary plane `2i + 1` and a cursor plane `2i + 2`.

| Plane | Formats | Largest |
|---|---|---|
| Primary | XRGB8888 (`XR24`) and ARGB8888 (`AR24`), linear | 16384 by 16384 |
| Cursor | ARGB8888, linear | 64 by 64 |

A buffer is a 2D resource of the device in `B8G8R8X8` or `B8G8R8A8`, 4 bytes for each pixel, whose backing is pinned memory that the driver maps and the client maps too. A dumb buffer is that resource; an imported memory object is copied into a resource of the driver's own whenever it is shown. A buffer larger than 16384 pixels in a side is refused with `OUT_OF_RANGE` and an unknown format with `INVALID_ARGS`.

### The device's commands

The driver sends commands to the device on the control queue and the cursor queue. Each command is written into a pinned page of its own, with room for the response at offset 2048, and 16 pages are in flight at most; a command too large for a page goes in pinned memory of its own. The driver checks the type of every response. A command that does not get the answer it expects fails the call that needs it with the status of the failure. The commands are: get display info, get EDID, create a 2D resource, unreference a resource, attach and detach backing, set a scanout, transfer to the host, flush, and update and move the cursor. A fence is set on the last command of a commit.

## Behavior

### Start

`Start` initializes the transport, builds the device (the queues and the pages for the commands), reads the scanouts, finds the first enabled scanout, creates the log screen on it, publishes the GPU device, and starts a task that watches for display changes. It logs `virtiogpu: serving N scanouts, EDID on|off`.

### The log screen

While no client owns the display, the library draws the log into a resource of the first enabled scanout, in its preferred mode: a task of the driver copies the rows written since its last turn to the host and flushes them, setting the scanout to the resource first whenever another buffer was shown meanwhile. When a client owns the display the log screen leaves the scanouts alone, and when the owner closes its connection the next flush sets the scanout to the log's resource again, once the library draws it.

### A commit

```mermaid
flowchart TD
    A["Commit"] --> B{"Checked against the outputs?"}
    B -- "no" --> X1["INVALID_ARGS or SHOULD_WAIT"]
    B -- "yes" --> C["ID returned, CRTCs marked pending"]
    C --> D["Wait for the acquire timelines"]
    D --> E["For each CRTC: copy to the host, set the scanout, flush"]
    E --> F["The last command of the commit is fenced"]
    F --> G["Show the cursors"]
    G --> H["Clear pending, OnCommitComplete"]
```

The check refuses a commit with `ASYNC`, or with `vrr`, a gamma table, HDR metadata or a colorspace other than default on a CRTC; a CRTC that does not exist, or an active CRTC whose connector is not its own or whose mode the connector does not list; a plane that is not on the output of its CRTC; a buffer that does not exist; a `src` that is not within the buffer, or `src` and `dst` of different sizes; for a primary plane, a `dst` that is not the whole screen in the CRTC's mode; for a cursor plane, a buffer that is not ARGB8888 of 64 by 64 with `src` the whole buffer. A cursor's position is the image's top-left corner kept on the screen. A plane or a cursor on an inactive CRTC is refused. A commit that touches a CRTC with a commit in flight gets `SHOULD_WAIT`. A `TEST_ONLY` commit returns an ID.

The presenting, for each CRTC the commit changes: copy the parts of the plane's buffer that changed to the host (the whole buffer when the buffer, the rectangle or the mode is not what the scanout was last set to, or the commit has no damage; otherwise the damage within `src`), set the scanout to the resource when the buffer or rectangle is not what it was last set to, and flush the box around what was copied with a fence on the last command of the commit. A plane turned off sets the scanout to resource 0. The cursor image, ARGB8888 of 64 by 64, is copied to the host and set with `UPDATE_CURSOR`; a move alone uses `MOVE_CURSOR`. The driver tracks what each buffer's host copy lacks of what a plane showed last, keeping up to 64 rectangles before it keeps the whole buffer.

A commit that takes more than 2 s is logged with the phase it is in (waiting for the acquire timelines, waiting for the device's answer to a command, showing the cursors), and one that takes more than 100 ms logs where the time went. A commit whose owner closed its connection while it waited ends without changing anything.

### Display changes

A task waits for changes in the device's configuration. When the events register has the display bit, it reads the scanouts again, clears the event, keeps as many outputs as at the start (the number of CRTCs is fixed when the driver starts), moves the log to the first enabled scanout, and sends `OnHotplug` to the owner.

### When the owner closes

The driver destroys every buffer and sync object of the connection except those that the scanouts show: they stay on the scanouts, and in memory, until the next owner commits another buffer to the scanout, and the cursors are hidden. The library draws the log after a second.

### Ending

`Stop` resets the device through the transport, replies and exits with code 0. `Reconnect` replaces the device's bus channel and replies `BAD_STATE` before a start. `PrepareShutdown`, `ResetChild` and `ConnectChild` fail with `NOT_SUPPORTED`.

## Invariants

- A CRTC has at most one commit in flight.
- A buffer is freed only when no CRTC shows it and no commit in flight will.
- The device never shows content that the host does not have: the copy comes before the scanout and the flush.

Deliberately absent: 3D rendering and the render part, multiple planes other than primary and cursor, gamma, HDR and variable refresh rate, and scanouts that appear after the start.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| `Start` fails | No bus channel or no `DMA` resource; the device is not modern, refuses features or has no queue | `INVALID_ARGS`, the bus driver's status or `INTERNAL`. | None. |
| The device refuses a command | A response of an unexpected type | The call that needs it fails with the status. | The client repeats. |
| A commit is slow | The device or a timeline does not answer | The commit waits for good and is logged after 2 s. | None. |
| The display changes | The device reports it | The scanouts are read again; the owner hears `OnHotplug`. | The owner reads `GetResources`. |

## Security considerations

- The device reaches only the pages that the driver pinned for it with the function's bus transaction initiator, and the driver needs `dma`.
- A client's image is read as plain memory: a client that changes it before the commit completes only tears its own frame.
