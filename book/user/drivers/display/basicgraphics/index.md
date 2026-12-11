---
title: Basic graphics driver
description: The basic graphics driver is the fallback display driver. It serves the boot framebuffer as one connector with a primary plane, and a render device whose buffers are memory objects.
---

## Overview

The basic graphics driver is a fallback driver that runs as one process for each of two kinds of device that share nothing. Both report the name `Basic Graphics Adapter`, and both publish a GPU device with the [GPU device library](../index.md). The display instance runs on the device that has the boot framebuffer, `platform:boot-framebuffer` or the PCI function that provides it, `display:boot-framebuffer`, and serves `Display` over the framebuffer. The render instance runs on `platform:basic-render`, which has no hardware, and serves `Render`. A normal driver, such as the [virtio GPU driver](../virtiogpu/index.md), takes the display over from the display instance: the device manager stops it, and it unmaps the framebuffer.

It depends on the [device manager](../../../services/devicemgr/index.md), which adds the devices and the framebuffer's description ([the boot framebuffer](../../../services/devicemgr/boot-framebuffer.md)), the [permission broker](../../../services/permbroker/index.md) and the [log service](../../../services/logsvc/index.md), through the library. The protocols' cards are on [the GPU protocols page](../index.md), and [the reference](reference.md) lists the driver's limits.

## Model

### The devices and the manifest

| Key | Value | Effect |
|---|---|---|
| `match` | `platform:boot-framebuffer`, `display:boot-framebuffer`, `platform:basic-render` | The three devices that the driver can serve. |
| `kind` | `fallback` | A driver that a normal driver replaces. |
| `permissions` | `system.permissions.read`, `admin.logs.read` | To check clients' permissions and to read the log through the log service. |
| `needs` | none | The driver reaches the framebuffer through a memory object, not a resource. |

The package is `image = "boot"`, built on `mikros-rt` without the standard library. A start with a device that has the hardware ID `platform:basic-render` is the render instance; any other is the display instance.

### The display instance

`Start` takes the framebuffer's memory object from the startup handle with the role `USER` and ID 1, and its description from the device's properties: `size`, `width`, `height`, `stride` (in pixels) and `format`, in decimal, and `red_mask`, `green_mask`, `blue_mask` and `reserved_mask` as `0x` and lowercase hexadecimal digits. A description that is not valid fails `Start` with `INVALID_ARGS`: it needs every property, a width and height above 0, a stride of at least the width, and 4 bytes for each pixel of `stride * height` within `size`. A framebuffer that cannot be mapped, or whose format has no converter, fails with `NOT_SUPPORTED`. A start without the framebuffer's handle fails with `BAD_STATE`. The driver never uses its bus channel, but keeps it open, because the bus driver stops the PCI function decoding once it closes, and the framebuffer would become unreachable.

The display it serves has one connector, one CRTC and one primary plane, all with ID 1:

| Part | Value |
|---|---|
| Connector | Type `BOOT_FRAMEBUFFER`, connected, no EDID, one mode: the framebuffer's width and height at 60 Hz (60000 millihertz), preferred. |
| CRTC | Active at the start, shown in its one mode. |
| Plane | Primary, up to the framebuffer's size, with the one format XRGB8888 (`XR24`) and the linear modifier. |

A buffer is a dumb buffer or an imported memory object, in XRGB8888. A dumb buffer has a pitch of `width * 4`, at most the framebuffer's size.

### Presenting a commit

A commit may name the CRTC (its mode must be the framebuffer's, and, when active, its connector 1) and the plane (a buffer; `src` within the buffer; `dst` on the screen; `src` and `dst` of the same size). It is refused with `INVALID_ARGS` when it has `ASYNC`, `vrr`, a gamma table, HDR metadata or a colorspace other than default, a CRTC or plane other than 1, or a plane shown on an inactive CRTC. Only one commit may be in flight, so another that is not `TEST_ONLY` gets `SHOULD_WAIT`.

```mermaid
flowchart TD
    A["Commit accepted, ID returned"] --> B["Wait for the acquire timeline"]
    B --> C["Wait until one frame, 1/60 s, passed since the last presented commit"]
    C --> D{"Is the owner's connection still open?"}
    D -- "no" --> F["Nothing is drawn; the screen shows the log"]
    D -- "yes" --> E{"Plane on?"}
    E -- "no" --> G["Fill the framebuffer black"]
    E -- "yes" --> H["Copy the damaged parts of the plane's buffer, converted pixel by pixel"]
    G --> I["Complete: OnCommitComplete"]
    H --> I
    F --> I
```

The copy converts each XRGB8888 pixel into the framebuffer's format with the masks and writes it to the line and pixel that `dst` gives, leaving out what lies beyond the visible width. The whole plane is copied when the commit is the first, when the log drew on the screen since, or when the source or destination rectangle changed from the plane's last; otherwise only the damage rectangles, within `src`. A commit with no damage copies the whole plane.

When the owner closes its connection, every buffer and sync object of it is destroyed, but the plane's buffer is kept until nothing shows it, and the log is drawn again after a second.

### The render instance

The render instance serves `Render` as [the GPU protocols page](../index.md) describes: buffers are anonymous memory objects that clients create and draw into themselves, or memory objects of their own that cannot fault when mapped, shared between connections through tokens. The instance runs no GPU work: driver commands are refused and priorities change nothing. A connection may create buffers up to half of the system's memory.

### Ending

`Stop` of the display instance unmaps the framebuffer, and its memory object is closed, so that nothing is presented or drawn once a GPU driver takes the display; the process then replies and exits with code 0. `Reconnect`, `PrepareShutdown`, `ResetChild` and `ConnectChild` fail with `NOT_SUPPORTED`.

## Invariants

- The driver only writes the framebuffer; it never reads it.
- A commit is presented at most once every 1/60 s.
- A plane's buffer is not freed while the plane shows it.

Deliberately absent: other modes, hotplug, more than one connector, overlay and cursor planes, scaling, and any GPU work.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| `Start` fails | The framebuffer's description is not valid, the format has no converter, or the framebuffer cannot be mapped | `INVALID_ARGS` or `NOT_SUPPORTED`, logged. | None. |
| A commit is refused | It asks for something the driver does not have | `INVALID_ARGS` or `SHOULD_WAIT`. | The client repeats. |
| No frame is shown | The owner's connection closed before the commit was presented | The commit completes without a copy, and no event is sent. | None. |

## Security considerations

- The driver maps the framebuffer's memory object for writing only through its startup handle, and keeps no other access to the hardware.
- A client's image is read as plain memory: a client that changes it during a commit tears only its own frame.
