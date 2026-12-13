---
title: Display drivers and the GPU protocols
description: How the display drivers publish a GPU device, who owns the display, how the log is shown while nobody does, and the cards of the mikros.gpu Device, Display and Render protocols that they serve.
---

## Overview

A display driver, the [basic graphics driver](basicgraphics/index.md) or the [virtio GPU driver](virtiogpu/index.md), publishes one GPU device with the library `mikros-gpudev`: the service class `gpu`, whose protocol `device.gpu` serves `mikros.gpu.Device`. A client opens the display or the render part of the device through it. One client at a time owns the display, with a `Display` connection; while none does, the library shows the system log on the driver's screen. The compositor and the console are the clients of the display.

This page describes the part that the drivers share: the library, the log screen and the three protocols, `Device`, `Display` and `Render`, with a card for each method. What a driver does differently is on its own pages. It depends on the [device manager](../../services/devicemgr/index.md) for the device, on the [permission broker](../../services/permbroker/index.md) for the permission to own the display, and on the [log service](../../services/logsvc/index.md) for the records it shows.

## Model

### The GPU device

A driver implements `Backend` for its device: what `GetInfo` reports, how it serves a `Display` connection, what it frees when that connection closes, how it answers `OpenRender`, and the screen on which the log is drawn. The library does the rest.

| Capability | Meaning |
|---|---|
| `DISPLAY` | The device has a display; `OpenDisplay` works, and the log is shown while nobody owns it. |
| `RENDER` | The device has a render part; `OpenRender` works. |

`OpenDisplay` and `OpenRender` fail with `NOT_SUPPORTED` on a device whose capabilities lack the one they need, and a device without `DISPLAY` reads no log. The basic graphics driver publishes two devices, one with each capability; the virtio GPU driver one with `DISPLAY`. The library connects to the permission broker through the directory when it publishes; when that fails, no client holds a permission and nobody can own the display.

### Owning the display

`Device.OpenDisplay` hands the server end of a `Display` channel to the library, which serves it with the driver. At most one such connection is open: the place of the owner is taken before the connection is first served, so a second `OpenDisplay` fails. The connection ends when the client closes it, or when the optional `revoke` event that the client gave is signaled: then the driver frees what the connection had, and the library clears the owner. The permission needed is `system.display.control`, checked with the broker's `Check` when `OpenDisplay` is called.

### The log screen

While no client owns the display, the library draws the system log on the driver's screen. It connects to the log service's `Reader` through the directory, follows from the latest record, reads up to it in batches of 32 records, and keeps the last 512 lines; it draws nothing before the log service has answered. Each record is one line: the record's time, app ID and message, cut to the width of the screen. Text is light grey (`0x00D0D0D0`) on black in the built-in 8 by 16 pixel bitmap font, whose glyphs cover printable ASCII, and every other character is drawn as `?`; the log scrolls up once the screen is full.

The records go on being read while a client owns the display, so the screen shows the latest ones when the client closes its connection. After a close, the screen keeps the client's last frame for 1 s; when no connection was opened since, the library draws the whole log again. Drawing is done a part at a time, 4 rows between other tasks, because drawing a whole screen can take seconds and the owner must not wait for it.

### Pixels and rectangles

The library `mikros-display` has the logic that needs no system: converting XRGB8888 pixels to a framebuffer's format (formats `RGBX` 1 and `BGRX` 2 with fixed layouts, and format 3 with masks, each a single run of bits; a channel is scaled to its bits), limiting a copy to its damage rectangles, and drawing text.

## Operations

All methods return `mikros.base.Status` errors. `Device` is served on connections that the service directory makes to `device.gpu`; `Display` on the channel that `OpenDisplay` gave; `Render` on the one that `OpenRender` gave. The policies that the drivers keep: every method is `public` on the channel it is served on, except `Device.OpenDisplay`, which needs `system.display.control`.

### `Device.GetInfo`

| Part | Value |
|---|---|
| Ordinal | 1 |
| Reply | `info`: `name` (64 bytes), `driver` (64), `driver_version` u32, `vendor_id` u32, `device_id` u32, `capabilities` (`DISPLAY` 1, `RENDER` 2) |
| Errors | none |

### `Device.OpenDisplay`

| Part | Value |
|---|---|
| Ordinal | 2 |
| Request | `display` server end of `Display`, `revoke` optional event with `WAIT` |
| Reply | none |
| Access | `permission:system.display.control` |

| Error | Condition | State |
|---|---|---|
| `NOT_SUPPORTED` | The device has no `DISPLAY` capability. | Nothing changed. |
| `ACCESS_DENIED` | The client does not hold the permission, or the broker cannot be reached. | Nothing changed. |
| `ALREADY_EXISTS` | A client owns the display. | Nothing changed. |

### `Device.OpenRender`

| Part | Value |
|---|---|
| Ordinal | 3 |
| Request | `render` server end of `Render` |
| Reply | none |
| Access | `public` |

| Error | Condition | State |
|---|---|---|
| `NOT_SUPPORTED` | The device has no `RENDER` capability. | Nothing changed. |

The driver serves each `OpenRender` on a connection of its own.

### `Display.GetResources`

| Part | Value |
|---|---|
| Ordinal | 1 |
| Reply | `resources`: `flags` (`HAS_VBLANK`, never set by these drivers), up to 8 `connectors`, up to 8 `crtcs`, up to 16 `planes` |

A connector has `id`, `type` (`UNKNOWN` 0, `VIRTUAL` 1, `EDP` 2, `HDMI` 3, `DISPLAYPORT` 4, `DVI` 5, `VGA` 6, `BOOT_FRAMEBUFFER` 7), `connected`, `possible_crtcs`, `caps` (`VRR`, `HDR`, `ASYNC_FLIP`, none set), `gamma_size` (0), up to 64 `modes` (`width`, `height`, `refresh_millihertz`, `flags` with `PREFERRED`) and the EDID, up to 1024 bytes. A plane has `id`, `type` (`PRIMARY` 1, `CURSOR` 2, `OVERLAY` 3), `possible_crtcs`, the largest size and up to 64 formats, each with a modifier (always linear, 0). What each driver reports is on its page. The errors: none.

### `Display.CreateDumbBuffer`

| Part | Value |
|---|---|
| Ordinal | 2 |
| Request | `width` u32, `height` u32, `format` u32 (a DRM fourcc code) |
| Reply | `buffer`: `buffer` u32, `stride` u32, `size` u64, `memory` handle |

| Error | Condition | State |
|---|---|---|
| `INVALID_ARGS` | The format is not one the driver supports, or a size is 0. | Nothing changed. |
| `OUT_OF_RANGE` | A size is above the driver's largest. | Nothing changed. |
| `NO_MEMORY`, `NO_RESOURCES` | Memory or a handle could not be made. | Nothing changed. |

The buffer is a memory object of `stride * height` bytes rounded up to a page, with 4 bytes for each pixel, which the client maps and draws into. The buffer ID is nonzero and unique on the connection.

### `Display.ImportBuffer`

| Part | Value |
|---|---|
| Ordinal | 3 |
| Request | `token`, `width`, `height`, `format`, `modifier`, `stride`, `offset` |
| Reply | `buffer` u32 |

| Error | Condition | State |
|---|---|---|
| `NOT_FOUND` | Always: neither display driver exports buffers, so no token is its own. | Nothing changed. |

### `Display.DestroyBuffer`

| Part | Value |
|---|---|
| Ordinal | 4 |
| Request | `buffer` u32 |
| Reply | none (a request with no reply) |

The buffer is marked destroyed. It is freed once no plane shows it and no commit in flight will; a plane goes on showing it until another buffer replaces it. An unknown buffer is ignored.

### `Display.ImportSync`, `Display.DestroySync`

| Part | Value |
|---|---|
| Ordinals | `ImportSync` 5, `DestroySync` 6 |
| Request | `ImportSync`: `timeline` handle with `WAIT`; `DestroySync`: `sync` u32 |
| Reply | `ImportSync`: `sync` u32; `DestroySync`: none |
| Errors | none |

A sync object is a timeline that a commit's plane can wait on before the commit is presented. The drivers register it and do not check it until a commit names it.

### `Display.Commit`

| Part | Value |
|---|---|
| Ordinal | 7 |
| Request | `commit`: `flags` (`TEST_ONLY` 1, `ASYNC` 2), up to 8 `crtcs` (`crtc`, `active`, `connector`, `mode`, `vrr`, `gamma`, `colorspace`, `hdr`), up to 16 `planes` (`plane`, `crtc`, `buffer`, `src`, `dst`, up to 16 `damage` rectangles, `acquire_sync`, `acquire_value`) |
| Reply | `commit_id` u64 |
| Event | `OnCommitComplete` (ordinal 8): `commit_id`, `timestamp` |

| Error | Condition | State |
|---|---|---|
| `INVALID_ARGS` | `ASYNC` is set; a CRTC or plane that does not exist; `vrr`, a gamma table, a colorspace other than default or HDR metadata is set; an active CRTC with a connector or mode that the driver does not report; a plane's `src` that is not within the buffer, or `src` and `dst` of different sizes, or a `dst` that is not what the driver requires; an unknown buffer or sync object; a plane shown on an inactive CRTC. | Nothing changed. |
| `SHOULD_WAIT` | A commit is in flight (for the basic graphics driver, any; for the virtio GPU driver, one that touches the same CRTC). | Nothing changed. |

A `TEST_ONLY` commit is checked and returns an ID without being presented. Any other commit returns its ID at once, and is presented in a task of its own: the driver waits for the timeline of each plane's `acquire_sync` to reach `acquire_value`, shows the buffer and sends `OnCommitComplete` with the time at which it was done, when the owner's connection is still open. A plane with `crtc` 0 turns the plane off. The damage rectangles are in the buffer's coordinates and say what may differ from what the plane showed before, whichever buffer that was.

### `Display.ImportMemory`

| Part | Value |
|---|---|
| Ordinal | 10 |
| Request | `memory` handle with `READ`, `MAP`, `INSPECT`; `width`, `height`, `format`, `stride`, `offset` |
| Reply | `buffer` u32 |

| Error | Condition | State |
|---|---|---|
| `INVALID_ARGS` | An unsupported format, a size of 0, `stride` below the line length or not a multiple of 4, `offset` not a multiple of 4, an image that does not fit in the memory object, or a memory object whose mapping could fault (one that is not fully backed). | Nothing changed. |

### `Display.OnHotplug`

An event (ordinal 9) with no fields that the virtio GPU driver sends to the owner when the device reports that its display changed. The basic graphics driver never sends it.

### `Render.CreateBuffer`

| Part | Value |
|---|---|
| Ordinal | 1 |
| Request | `size` u64, `flags` (`CPU_VISIBLE`, `SCANOUT`, `DEVICE_LOCAL`) |
| Reply | `buffer` u32, `memory` handle |

| Error | Condition | State |
|---|---|---|
| `INVALID_ARGS` | `size` is 0. | Nothing changed. |
| `NO_RESOURCES` | The connection's created buffers would exceed half of the system's memory, or the size overflows. | Nothing changed. |
| `NO_MEMORY` | The memory object could not be made. | Nothing changed. |

The size is rounded up to a page, and the flags are not looked at: every buffer is an anonymous memory object that the client maps and draws into.

### `Render.DestroyBuffer`, `Render.ExportBuffer`, `Render.ImportBuffer`

| Part | Value |
|---|---|
| Ordinals | `DestroyBuffer` 2, `ExportBuffer` 3, `ImportBuffer` 4 |
| Request | `DestroyBuffer`: `buffer`; `ExportBuffer`: `buffer`; `ImportBuffer`: `token` |
| Reply | `ExportBuffer`: `token`; `ImportBuffer`: `buffer`, `size`, `memory` |

| Error | Condition | State |
|---|---|---|
| `NOT_FOUND` | `ExportBuffer` of a buffer that the connection does not have; `ImportBuffer` of a token that names no buffer. | Nothing changed. |
| `NO_RESOURCES` | The token or a handle could not be made. | Nothing changed. |

The token is an event whose object ID names the buffer; the same buffer is exported with the same token each time. A buffer lives while any connection has it.

### `Render.ImportSync`, `Render.DestroySync`

Ordinals 5 and 6, as for `Display`: a registered timeline with `WAIT` and `SIGNAL`, never checked.

### `Render.DriverCommand`

| Part | Value |
|---|---|
| Ordinal | 7 |
| Request | `op` u32, `data` up to 16384 bytes, up to 8 `handles` |
| Reply | `data`, `handles` |

| Error | Condition | State |
|---|---|---|
| `NOT_SUPPORTED` | Always: the basic graphics driver runs no GPU work. | Nothing changed. |

### `Render.SetPriority`

| Part | Value |
|---|---|
| Ordinal | 8 |
| Request | `priority` (`LOW` 0, `NORMAL` 1, `HIGH` 2) |
| Reply | none |

| Error | Condition | State |
|---|---|---|
| `ACCESS_DENIED` | `HIGH` without the permission `system.gpu_priority.use`, as the broker says. | Nothing changed. |

The priority changes nothing.

### `Render.GetMemoryInfo`

| Part | Value |
|---|---|
| Ordinal | 9 |
| Reply | `info`: `device_local_total` and `device_local_used` (both 0), `system_total` (the system's memory), `system_used` (all the instance's buffers), `connection_used` (the buffers created on the connection), `connection_limit` (half of the system's memory) |

### `Render.ImportMemory`

| Part | Value |
|---|---|
| Ordinal | 11 |
| Request | `memory` handle with `READ`, `WRITE`, `MAP`, `INSPECT` |
| Reply | `buffer` u32, `size` u64 |

| Error | Condition | State |
|---|---|---|
| `INVALID_ARGS` | The memory object is one whose mapping could fault, or has no ID. | Nothing changed. |
| `NO_RESOURCES` | The buffer could not be registered. | Nothing changed. |

A memory object that is already a buffer gives that buffer, which counts once.

### `Render.OnReset`

An event (ordinal 10) with `guilty` bool, for a GPU reset. The basic graphics driver never sends it.

## Invariants

- At most one `Display` connection is open on a device, and only the client that holds `system.display.control` can open it.
- The log is drawn only while no client owns the display, and not for one second after a close.
- A buffer is freed only when no plane shows it and no commit in flight will.

Deliberately absent: asynchronous commits, variable refresh rate, HDR, gamma tables, overlay planes, exported display buffers and driver commands for render work.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| Nobody can own the display | The broker cannot be reached | `OpenDisplay` fails with `ACCESS_DENIED`. | Restart the driver. |
| The log is not shown | The log service does not answer, or cannot be followed | Nothing is drawn; the library logs `gpudev: the log cannot be read` or `... followed`. | None. |
| A commit is refused | It names something the driver does not have | `INVALID_ARGS`. | The client repeats with a valid commit. |

## Security considerations

- Owning the display needs `system.display.control`. A client without it cannot own the display, whatever else it may do.
- A buffer's memory object is the client's: the drivers read it as plain memory, and a client that changes an image before its commit completes only tears its own frame.
- `HIGH` render priority needs its own permission.
