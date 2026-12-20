---
title: Moves, resizes, shortcuts and settings protocols of the compositor
description: How the compositor handles the keyboard shortcuts, the window switcher, moves, resizes and grid handles, what a frame shows and how damage is kept, and the settings, theme and material protocols.
---

## Overview

This page describes how input becomes an action on a window: the shortcuts that the compositor takes before a client sees the key, the switcher, the pointer grabs that move and resize windows and drag the lines between tiled windows, and the probes that ask a client for its size. It also says which surfaces a frame shows, in which order, and how the damage of a frame is found, and describes three small protocols of the compositor: `mikros_settings_v1`, `mikros_theme_v1` and `mikros_material_v1`. What a request does to the arrangement of tiles is on [tiling](tiling.md), the window protocol on [windows](windows.md), and the program, the input devices and the settings files on [the compositor](index.md). How the ghosts, the handles and the cursors are drawn is not described.

## Model

### Grabs

A grab is a pointer action that the compositor owns until a button is released: a move, a resize or a drag of a handle. At most one runs; starting one ends the running one. While a grab runs, the pointer's motion is taken and the client gets no `motion`; when it starts the client gets `leave`. The compositor sets no cursor of its own for a grab; the pointer has no surface while it runs, so the cursor is the default shape, and the client's last cursor is not shown until the grab ends.

### Shortcuts

The server sees every key press before the client. A key that a shortcut takes is added to a set of swallowed keys, and its release is also not sent. "Super" and "Alt" mean either key of the pair. When the focused window has a shortcut inhibitor (see [the protocol page](protocols.md)), all the shortcuts of the server are off (those of the program, Ctrl+Alt with F2 to F7, are not), pending arrows are dropped, and the key goes to the client.

## Behavior

### Shortcuts

| Keys | Condition | Effect |
|---|---|---|
| Alt+Tab, Shift+Alt+Tab | Ctrl not held | Opens the switcher on all windows, or moves its selection, forward or backward |
| Alt+`grave` (the key above Tab) | Ctrl not held | Opens the switcher on the windows of the focused window's group, or moves within it; with Shift it moves backward |
| Release of Alt | Switcher open and no Alt held | Ends the switcher and chooses the selected window |
| Escape | Switcher open | Closes the switcher and changes nothing |
| Escape | A snap offer is open | Ends the offer |
| Escape | A pointer move is running | Cancels the move |
| Escape | An arrow operation is pending | Cancels it |
| Super alone (press and release, no other key or button between) | | Toggles the start menu; the key itself is passed on to the client |
| Super+Up, Down, Left or Right | A focused window that is not fullscreen | Starts an arrow operation, described on [tiling](tiling.md#snapping-with-the-keys) |
| Super+Shift+arrow | A focused window | Resizes it by one step, see below |
| Super+F | A focused window that is not fullscreen | Maximizes, or restores if it is maximized |
| Super+R | A focused window | Restores the window: a maximized or tiled one gets its earlier frame |
| Super+M | A focused window; or none | Minimizes it, and the keyboard moves to the next window; with no focused window, restores the last one minimized |
| Alt+F4 | Ctrl not held | Closes the focused window by `xdg_toplevel.close` |

Ctrl+Alt with F2 to F7 are the program's and are on [the compositor page](index.md#input). A shortcut with no focused window is taken and does nothing.

**The arrow operation.** Held arrows add up to a vector: left is -1 in x, right +1, up -1 in y and down +1. The first arrow press fixes the window, the key repeat of a held arrow does nothing, and the release of the last arrow makes the request from the vector held just before it. Escape cancels until all arrows are up. While it is pending, a ghost shows what it would do.

**The keyboard resize.** Each press of Super+Shift+arrow is one step of 12 pixels. A free window changes its right edge or its bottom edge: right and left change the width, down and up the height, clamped to the window's sizes and to at least 1 pixel, not to the usable area. A tiled window moves the line on the right or bottom edge of its region, or the opposite edge when the region has none, within what the grid and the other windows allow. A maximized or fullscreen window does not change. The window counts as being resized, and gets its final size 1 second after the last press, or, when a pointer grab holds it then, when that grab ends.

### The switcher

The switcher lists the windows in the order of their last keyboard focus, then the others from the top of the stack down, minimized ones included. While it is open the keyboard focus is cleared and the focus from before is remembered. Alt+Tab selects the second entry (the only entry, when there is one), and with Shift the last. Tab moves forward and Shift+Tab backward, wrapping. A session that was opened with grave lists only the windows of the focused window's group (and opens nothing for a window with no slot) and moves only on grave; a session that was opened with Tab ignores grave. A window that appears while the switcher is open does not take the keyboard. At the release of Alt the selected window is restored, raised and given the keyboard; Escape gives the keyboard back to the window it was on and raises nothing. A shell part with the role `switcher` may choose an entry, which is the same as releasing Alt on it.

Parts with the role `switcher` are told: `show`, one `item` for each entry with the app ID and the title, one `member` for each member of a group with its slot in thousandths of the group's rectangle, `own` (version 2 and later), `select` as the selection moves, and `hide`. Parts with the role `start-menu` get `toggle_start_menu` with their output.

### Moves

A move starts when the left button is pressed with Super held on a window (not on a panel), or on the request `xdg_toplevel.move` when the serial is that of a press that the client got, a button is held and the pointer is in the window. A fullscreen window is not moved. A maximized window is restored for the move, and the pointer keeps the same fraction of the width of the frame, and of its height when the window has a free frame; otherwise it keeps its distance from the top edge. A tiled window keeps its frame.

The window follows the pointer. The point where the pointer holds the window is kept inside the usable area on each axis separately: outside it, the window stops on that axis and goes on moving on the other. A tiled window is torn from its slot when the pointer is 96 pixels from where the move began, and takes its free frame with the pointer at the same relative place; a window with none asks its client with a probe.

Nothing is snapped while the window moves. At the release of the button the target is chosen as [tiling](tiling.md#snapping-with-the-pointer) says, and a ghost shows it during the move. Escape puts the frame, slot and group back as they were, and maximizes again a window that the move had restored. When the pointer device goes away the move ends with no snap.

### Resizes

A resize starts when the left button is pressed in the band around a window: 12 pixels outside the frame and 6 inside it, with both edges taken within 24 pixels of a corner along an edge. It also starts with Super and the right button, with the edges of the nearest corner of the frame, and by the request `xdg_toplevel.resize` with the same conditions as `move`. A press in the band raises the window. A press is taken, and nothing changes, when the window is fullscreen or tiled and its region has no line on the edges asked for.

A free window changes its size with the pointer, clamped to the sizes the client gave and to at least 1 pixel; the edge that does not move stays. A tiled window moves the lines along the edges that were grabbed, and the windows next to a line change with it, each move limited by the sizes of every window of the group. The compositor keeps at most one configure outstanding and sends the latest size after the client commits. The release of the button ends the resize and sends the final size at once, to the tiled neighbours as well.

### Handles

Between two tiled windows that meet on a line there is an area 20 pixels across that centres on the gap of 6 pixels; a press that is within 7 pixels of the gap starts a drag of the line, with the primary button only. It is not a handle where the group has a maximized or fullscreen window, or where a window of another group lies above at that point. Where areas overlap, the nearest line wins, and a corner of a window that overlaps resizes the window. The line follows the pointer within the limits of the windows; keyboard moves of the line during the drag are kept. The release of the button ends it. A fill of 16 pixels across the gap is shown after the pointer has been near for 200 ms, and at once during a drag.

### Probes

When a window has to go back to a free size that nobody remembers (after it is unmaximized, restored, leaves fullscreen, is torn or starts a move), the compositor asks the client for its own size. It sends a configure of 0 by 0 with only the activated state, waits for the client to acknowledge it and for the first commit after it, and uses the size the client then draws; the rule that asked then runs again with that size. The probe has 100 ms from the start of the case, and when the time passes the compositor uses a fallback size. The configure is sent at once when none is outstanding and after the answer to the outstanding one otherwise. A probe is dropped when another rule changed the window's state or slot, or the window is minimized.

### What a frame shows

A frame shows the surfaces in this order, from the bottom: the layer surfaces of the layers background and bottom; the windows that are not minimized, in stacking order, each with its subsurfaces and popups, the popups above the whole tree; the panels that are configured; the layer surfaces of the layer top; the focused window when it is fullscreen; the layer surfaces of the layer overlay. A surface without a buffer, an unconfigured panel and a subsurface without a buffer, with what depends on it, are left out. The ghosts that show what a request would do are drawn above the topmost window that is not minimized. Two at a time is the usual limit, the wanted one and the one it replaced; quicker changes show more until the older ones have faded out, and with `reduce_motion` they appear and go at once.

The damage of a frame is found by comparing what is shown with the last frame. A new surface, and one that moved or changed size, damages its old and its new rectangle; one that is unchanged damages what its client reported, clipped to the output; a stretched one damages the whole rectangle when it committed; a surface no longer shown damages its old rectangle. A buffer committed with no damage damages the whole surface. Rectangles are joined when their union adds at most 65,536 pixels, and more than 128 rectangles become one; a commit to the display takes at most 16 rectangles, joined further if needed.

### The settings protocol

`mikros_settings_v1` is offered only to the client whose app ID is `system.mikros.settings`; the others do not see it in the registry.

| Message | Direction | Arguments | Meaning |
|---|---|---|---|
| `set` | Request | `key`, `value` | Changes a key in the user's file; the value is a string |
| `reset` | Request | `key` | Removes the key from the user's file |
| `discard` | Request | `key` | Removes the key's user file when it is invalid; for a valid file it does nothing and still ends the batch with `done` |
| `destroy` | Request | | Destroys the object |
| `value` | Event | `key`, `value`, `source` | The value of a key; the source is 1 for the default, 2 for the system layer and 3 for the user |
| `accent_colour` | Event | `name`, `light`, `dark` | An accent and its two colours |
| `error` | Event | `key`, `code` | A request failed |
| `done` | Event | | The batch is complete |

When the object is bound the compositor sends `accent_colour` for each of the eight accents, `value` for all 19 keys and `done`. A request is one batch. On success the compositor sends `value` for each key that changed since the compositor last told the settings objects, to every settings object, and then `done` when something changed; the requested key is sent even if it did not change, to the requesting object only. On failure only the requester gets `error` and `done`. The codes are 1 `UnknownKey` (the key does not exist, for `reset` and `discard` too), 2 `InvalidValue`, 3 `WriteFailed` and 4 `InvalidFile` (the key's user file is invalid, and nothing is written); they are tried in the order unknown key, value, file, write, so an invalid value in an invalid file is code 2. A request that cannot be decoded is `INVALID_METHOD`.

A value is checked like this: a choice is one of its words, exactly; a boolean is `true` or `false`; a number is 1 to 9 decimal digits and then, for the keys of the theme, clamped to its range and, for the other keys, refused outside it; an accent is one of the eight names or `#rrggbb`, kept in lower case; a wallpaper is a file name that is not empty, not `.` or `..`, and has no `/`. The keys, their ranges and the files are on [the compositor page](index.md#files-and-settings). The defaults are:

| Section | Defaults |
|---|---|
| theme | `scheme` light, `accent` blue, `accent_folders` false, `material_transparency` 50, `vibrancy` 50, `noise` 2 |
| shell | `taskbar_form` and `taskbar_form_maximized` auto, `wallpaper` empty |
| accessibility | `reduce_motion`, `reduce_transparency` and `sticky_keys` false, `contrast` normal, `text_scale` 100, `pointer_size` 24, `slow_keys` and `bounce_keys` 0, `repeat_rate` 25, `repeat_delay` 600 |

A key's value is the user's file's value, else the system file's, else the default; the repeat keys' system layer is `/system/config/keyboard.yaml`. A user file that is invalid gives none of its keys, so the system file's values or the defaults apply, and a value that is invalid is left out of its file. A `set` or `reset` edits only the key's line of the user file and keeps the rest, and writes it through the compositor's file write. The accent colours are sent only at the bind: a change of the accent table is not sent to an object that is already bound.

### The theme protocol

`mikros_theme_v1` is offered to every client and has no requests; any request is `INVALID_METHOD`, `the theme has no requests`. At the bind and at every change the compositor sends all of `accent(red, green, blue)`, `scheme(1 light, 2 dark)`, `font(family, size)`, `accent_folders(0 or 1)` and `material_transparency(value)`, then `done`, to every theme object. A change of the accent, the scheme, the font, its size, the accent folders or the transparency causes it; the cursor theme, the noise and the vibrancy do not.

### The material protocol

`mikros_material_v1` is offered to every client. `get_material(id, surface)` makes a `mikros_surface_material_v1` for a surface; a second one is `SURFACE_EXISTS`, `a second material object of a surface`, until the first is destroyed. A material is one of 0 none, 1 haze, 2 blur, 3 frost and 4 progressive.

| Request | Behavior |
|---|---|
| `set_region(material, region)` | The region is the area of that material; the rectangles are taken out of the areas of the other materials. A material above 4 is `INVALID_MATERIAL`, `a material from none to progressive` |
| `set_frost(radius, tint)` | Stores the frost's radius and tint, with no check |
| `set_progressive(radius_from, radius_to, direction)` | Stores the radii and the direction (1 top to bottom, 2 bottom to top), with no check |
| `set_radius(material, radius)` | For a material 1 to 4, else `INVALID_MATERIAL`, `a radius of a material that is none or unknown`; the radius is cut to 256 |
| `destroy` | Releases the surface's material object, so that another can be made; the regions it set stay applied until they are replaced |

All of them are pending until the next commit of the surface. A request of a material whose surface is gone is `NO_SURFACE`, `a request of a material whose surface is gone`. The protocol has no events.

## Invariants

- At most one grab runs.
- A key that a shortcut took is not sent to a client, and neither is its release.
- The settings protocol writes only the user's three files.
- No window is snapped while it moves; the target is decided at the release of the button.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A resize does not start | The window is fullscreen, or tiled with no line on the edge | The press is taken and nothing changes | None |
| A probe times out | The client does not commit a size within 100 ms | The fallback size is used | None |
| A settings request fails | An unknown key, an invalid value or file, or a write that fails | `error` with the code 1 to 4, then `done`, to the requester | Correct the request or the file |
| A move is cancelled | Escape, or the pointer device is lost | The window is back as it was, or floats when it was torn | None |
| A material request is wrong | A material out of range or a surface that is gone | `INVALID_MATERIAL` or `NO_SURFACE` and the connection ends | Correct the request |

## Security considerations

Only the settings app can change the settings, and the compositor writes only the user's own files and only after checking the value. A client cannot take a key from the compositor: the shortcuts are taken first, and a client can switch them off only for itself, by a shortcut inhibitor, while its window has the keyboard, and not those of the compositor program (Ctrl+Alt with F2 to F7). A client cannot start a move or resize without a press it got. The theme and material protocols are open to every client and carry no secret.
