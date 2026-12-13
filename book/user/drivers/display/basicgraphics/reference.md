---
title: Basic graphics driver reference
description: The identifiers, limits and constants of the basic graphics driver. The Device, Display and Render protocols that it serves are on the page of the GPU protocols.
---

## Overview

This page lists the constants of the basic graphics driver and how it answers the calls of `mikros.driver.Driver`. The protocols have their cards on the [GPU protocols page](../index.md). [The concept page](index.md) explains how the driver works.

## Types

### How the driver answers `mikros.driver.Driver`

| Method | Answer |
|---|---|
| `Start` | The start of the concept page for the instance that the device selects. |
| `Stop` | The display instance unmaps the framebuffer; then `OK`, then the process exits with code 0. |
| `Reconnect`, `PrepareShutdown`, `ResetChild`, `ConnectChild` | `NOT_SUPPORTED`. |

### What `GetInfo` reports

| Field | Value |
|---|---|
| `name` | `Basic Graphics Adapter` |
| `driver` | `basicgraphics` |
| `driver_version` | 1 |
| `vendor_id`, `device_id` | 0 |
| `capabilities` | `DISPLAY` for the display instance, `RENDER` for the render instance |

### Limits and constants

| Name | Value | Meaning |
|---|---|---|
| Framebuffer handle | role `USER`, ID 1 | The startup handle with the framebuffer's memory object. |
| Hardware ID of the render instance | `platform:basic-render` | |
| Connector, CRTC, plane IDs | 1 | |
| Refresh | 60000 millihertz | The one mode's. |
| Format | `XR24` (XRGB8888), modifier 0 | |
| `FRAME` | 1/60 s | The shortest time between two presented commits. |
| `CONNECTION_SHARE` | 2 | A connection's created buffers may take half of the system's memory. |
| `GPU_PRIORITY` | `system.gpu_priority.use` | The permission that `HIGH` priority takes. |
| Properties | `size`, `width`, `height`, `stride`, `format`, `red_mask`, `green_mask`, `blue_mask`, `reserved_mask` | The framebuffer's description. |
