---
title: Virtio GPU driver reference
description: The identifiers, limits and constants of the virtio GPU driver. The Device and Display protocols that it serves are on the page of the GPU protocols.
---

## Overview

This page lists the constants of the virtio GPU driver and how it answers the calls of `mikros.driver.Driver`. The protocols have their cards on the [GPU protocols page](../index.md). [The concept page](index.md) explains how the driver works.

## Types

### How the driver answers `mikros.driver.Driver`

| Method | Answer |
|---|---|
| `Start` | The start of the concept page. |
| `Stop` | The device is reset, then `OK`, then the process exits with code 0. |
| `Reconnect` | `OK`, the device's bus channel is replaced; `BAD_STATE` before `Start`. |
| `PrepareShutdown`, `ResetChild`, `ConnectChild` | `NOT_SUPPORTED`. |

### What `GetInfo` reports

| Field | Value |
|---|---|
| `name` | `Virtio GPU` |
| `driver` | `virtiogpu` |
| `driver_version` | 1 |
| `vendor_id`, `device_id` | `0x1af4`, `0x1050` |
| `capabilities` | `DISPLAY` |

### Limits and constants

| Name | Value | Meaning |
|---|---|---|
| `REFRESH_MILLIHERTZ` | 60000 | The refresh rate of every mode of the current size. |
| `MAX_SIZE` | 16384 | The largest side of a buffer. |
| `CURSOR` | 64 | The side of a cursor image. |
| `SLOTS` | 16 | Commands in flight, a page each. |
| `RESPONSE` | 2048 | Where in a command's page the response goes. |
| `MAX_SCANOUTS` | 16 | The most scanouts of the device. |
| Modes | 64 | The most modes of a connector. |
| `WATCH` | 2 s | How long a commit may take before it is logged. |
| `SLOW_COMMIT` | 100 ms | After which the driver logs where the time went. |
| Rectangles kept | 64 | The most rectangles of what a buffer lacks before the whole buffer is kept. |
| Plane IDs | primary `2i + 1`, cursor `2i + 2` | For scanout `i` from 0. |
| Connector and CRTC IDs | `i + 1` | |
| Feature | `F_EDID`, bit 1 | The only feature that the driver offers besides `VERSION_1`. |
| Configuration | `events_read` 0, `events_clear` 4, `num_scanouts` 8 | Byte offsets; `EVENT_DISPLAY` is bit 0. |

### Device commands

| Command | Value |
|---|---|
| `GET_DISPLAY_INFO` | `0x0100` |
| `RESOURCE_CREATE_2D` | `0x0101` |
| `RESOURCE_UNREF` | `0x0102` |
| `SET_SCANOUT` | `0x0103` |
| `RESOURCE_FLUSH` | `0x0104` |
| `TRANSFER_TO_HOST_2D` | `0x0105` |
| `RESOURCE_ATTACH_BACKING`, `RESOURCE_DETACH_BACKING` | `0x0106`, `0x0107` |
| `GET_EDID` | `0x010a` |
| `UPDATE_CURSOR`, `MOVE_CURSOR` | `0x0300`, `0x0301` |

Responses: `OK_NODATA` `0x1100`, `OK_DISPLAY_INFO` `0x1101`, `OK_EDID` `0x1104`. The header is 24 bytes; formats `B8G8R8A8` 1 and `B8G8R8X8` 2.
