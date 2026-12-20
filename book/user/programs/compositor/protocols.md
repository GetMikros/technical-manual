---
title: The Wayland protocol of the compositor
description: How the compositor speaks Wayland to its clients. The messages and limits, the globals and who sees them, the core objects, the seat, selections, activation, and the errors that end a connection.
---

## Overview

The compositor is a Wayland server. A client is a program that connects to it over a channel and speaks the Wayland protocol, and the compositor does the rest of the work of a desktop: it shows the surfaces, gives the keyboard and the pointer to one client at a time, and keeps the selection. This page describes what the compositor accepts and answers for the core protocols and for the small extensions: the message format and its limits, the globals, and for each object its requests, its events and its errors. The window protocol (`xdg_wm_base` and the layer shell) and the Mikros shell protocols are on [the page on windows](windows.md); the arrangement of windows is on [tiling](tiling.md) and the grabs on [interaction](interaction.md). How the compositor draws a surface is not described.

The compositor does not read the XML of the core protocols itself: its build generates the code for the interfaces from the XML files of the core protocols and of the others, which [the ports](../../ports/wayland.md#wayland-protocols) stage, and from the Mikros extensions in its `protocols/` folder, and a request that an object's version does not have is refused. The page depends on [the compositor](index.md), which makes the connections, and on the [Wayland message library](../../lib/wire/index.md) for the byte layout, which the compositor does not use for its own messages.

## Model

### Messages

A connection is a channel. A channel message holds one or more whole Wayland messages and at most 64 handles; the descriptors of the Wayland messages are those handles, taken in order. The bytes of a channel message are at most 65536. A Wayland message has a header of two 32-bit words in the byte order of the machine, the object that it is for and then the size in the high 16 bits and the opcode in the low 16, followed by arguments of whole 32-bit words.

The compositor decodes a message as follows:

- The size has to be at least 8 and a multiple of 4 and has to fit in the bytes that are left. Otherwise the message is broken.
- A string has a length word that counts its terminating zero; length 0 is a null string, and a string whose last byte is not zero or that is not UTF-8 is an error. An array has a length word and is padded to 4 bytes.
- An object that is 0 is null, which only an argument declared nullable may be. A new ID of 0 is an error.
- A descriptor takes the next handle of the channel message, and none left is an error. The handles of a channel message are shared by its Wayland messages in order: those left after a message go to the next, and those left after the last are dropped without an error.
- Fewer or more bytes than the signature needs is an error.

Events are sent in whole messages, packed into one channel message while the total stays within 65536 bytes and 64 handles; the first message of a channel message is always taken. An event larger than 65535 bytes is not sent: the message writer asserts, so the compositor itself would panic.

### Objects

Objects are named by a 32-bit ID. The client chooses the IDs of the objects that it makes, which have to be below `0xff000000` and not in use; the compositor chooses the IDs of the objects that it makes, from `0xff000000` upward, and never reuses them. ID 1 is the `wl_display`. When a client destroys an object that it made, the compositor sends `wl_display.delete_id` and the client may use the ID again; it does not report the objects that it made itself. A client has at most 16384 objects. Destroying a surface removes only the surface object: the objects that depend on it, such as a subsurface or a popup, stay until the client destroys them.

A request carries the object's interface and version. The opcode has to belong to the interface and to a version no later than the one of the object, else the request is refused. A client may bind a global at a version lower than the global's, and the object has that version.

### Globals

The registry lists the globals in the order below, each with a name that is its position, starting at 1. A client sees only the globals offered to it, and binds only those.

| Global | Version | Offered to |
|---|---|---|
| `wl_compositor` | 6 | Every client |
| `xdg_wm_base` | 3 | Every client |
| `mikros_buffer_v1` | 1 | Every client |
| `wl_output` | 3 | Every client |
| `mikros_shell_v1` | 2 | Shell components only |
| `mikros_material_v1` | 1 | Every client |
| `mikros_theme_v1` | 1 | Every client |
| `mikros_window_buttons_v1` | 1 | Every client |
| `mikros_window_preview_manager_v1` | 1 | Components with the role `taskbar`, `switcher` or `snap-offer` |
| `mikros_snap_offer_v1` | 1 | Components with the role `snap-offer` |
| `mikros_settings_v1` | 1 | The client whose app ID is `system.mikros.settings` |
| `wl_seat` | 8 | Every client |
| `wp_cursor_shape_manager_v1` | 2 | Every client |
| `wl_data_device_manager` | 3 | Every client |
| `wp_presentation` | 1 | Every client |
| `zwp_keyboard_shortcuts_inhibit_manager_v1` | 1 | Every client |
| `wp_viewporter` | 1 | Every client |
| `wp_fractional_scale_manager_v1` | 1 | Every client |
| `xdg_activation_v1` | 1 | Every client |
| `wl_subcompositor` | 1 | Every client |
| `zwlr_layer_shell_v1` | 5 | Every client |

A global is offered to a client when all of these hold: the client is a shell component or the global is not for components only; the global is tied to no app, or the client's app ID is that app; the global has no roles, or the client has one of them. A connection that the program makes for a shell component has roles; a connection made for an app has only its app ID and no roles. The program decides which connections are components, which is described on [the page of the program](index.md). A client that binds a name that it has not been offered, or the right name with another interface, is refused with `invalid global INTERFACE (NAME)`; a version of 0 or above the global's is refused with `invalid version V of INTERFACE`. There are no globals for primary selections, tablets, touch screens, pointer constraints or relative pointers.

On a bind some globals send their state at once:

| Global | What is sent |
|---|---|
| `mikros_buffer_v1` | The name of the device, then one `format` event for each pair of pixel format and modifier, then `done` |
| `wl_output` | The description of the output |
| `mikros_shell_v1` | For the role `taskbar`, the form of the task bar; for the role `desktop`, the name of the wallpaper |
| `mikros_theme_v1` | The theme |
| `mikros_settings_v1` | The settings that the app needs |
| `wl_seat` | The capabilities, and the name `seat0` when the bound version is 2 or more |
| `wp_presentation` | `clock_id` with the monotonic clock (1) |

## Behavior

### Surfaces

`wl_compositor.create_surface` makes a `wl_surface` of the version that the compositor was bound at, with no role. `create_region` makes an empty `wl_region`; `add` and `subtract` append a rectangle, up to 1024 for a region, and the 1025th is refused with `NO_MEMORY` on the display (`more than 1024 rectangles in a region`).

Requests on a surface only change its pending state; `commit` makes it current. A commit runs, in order, the checks of the role (window, panel, layer), of the points of the buffer and of the viewport, then stages the pending state: the buffer, its acquire and release points, the damage, the offset, the frame callbacks and the presentation feedback move to the commit, and the opaque and input regions, the scale, the transform, the materials and the viewport are copied. A surface that is held by a synchronized parent is not applied until the parent is applied.

| Request | Behavior |
|---|---|
| `attach(buffer, x, y)` | Sets the pending buffer, which may be null. With version 5 or later and an offset other than (0, 0) the error is `INVALID_OFFSET`, `attach with an offset`. |
| `damage`, `damage_buffer` | Appended to the pending damage. When the damage and the buffer damage together pass 256 rectangles they are merged into one rectangle that contains them. |
| `frame(callback)` | Makes a `wl_callback`; the callback is answered when the compositor shows a frame after the commit, with the time in milliseconds, and then it is destroyed. |
| `set_opaque_region`, `set_input_region` | The region's rectangles are copied when the request is made; a null opaque region is empty, and a null input region is the whole surface. |
| `set_buffer_transform` | A value that is negative or above 7 is `INVALID_TRANSFORM`, `an unknown transform`. |
| `set_buffer_scale` | A scale below 1 is `INVALID_SCALE`, `a scale below 1`. |
| `offset` | Sets the pending offset. |
| `destroy` | Removes the surface and its release points; its subsurface, layer and popup entries are forgotten. |

A commit that attaches a buffer with an acquire point puts the buffer on a waiting list of at most 16, which holds it until the point is reached; when the list is full the oldest is dropped, its release is queued and its damage is kept for the next. The newest waiting buffer whose point has been reached is shown, and older ones are dropped with their releases. A commit of a buffer with no acquire point, or of no buffer, replaces the current buffer at once, queues the release of the old one and drops the waiting ones. The acquire and release points belong to the buffer protocol `mikros_buffer_v1`, which the page on [the program](index.md) describes. The frame callbacks of a commit are moved to the surface at the commit, also when its buffer still waits for a point, so the next frame answers them.

### Subsurfaces

`wl_subcompositor.get_subsurface(id, surface, parent)` makes a subsurface. The surface has to have no role or the role subsurface, no window state and no subsurface entry, else the error is `BAD_SURFACE`, `a surface that has another role or a subsurface`; a parent that is the surface or one of its descendants is `BAD_PARENT`, `a parent that is the surface or its descendant`. The subsurface begins synchronized, at (0, 0), on the top of its parent's stack.

| Request | Behavior |
|---|---|
| `set_position(x, y)` | Applied when the parent is next applied |
| `place_above(sibling)`, `place_below(sibling)` | Reorders the parent's pending stack; the sibling has to be in that stack, the parent's own surface included, and not the subsurface itself, else `BAD_SURFACE`, `a sibling that is not the parent or another subsurface of it`. Takes effect when the parent is next applied. |
| `set_sync` | The subsurface is synchronized |
| `set_desync` | Not synchronized; what was held is applied |
| `destroy` | The object goes at once; the surface keeps the role, and what was held is given up: its release is queued, its frame callbacks go to the surface and its feedback is discarded |

A subsurface is synchronized when it or any ancestor that has a parent is. The commit of a synchronized subsurface is held, and a later commit is merged into the held one: the later buffer wins, the buffer that it replaces is released, and damage and frame callbacks add up. A held state is applied when the parent's state is applied. When the parent is destroyed its children have no parent and are not held. A request on a subsurface object that is no longer the live one is accepted and does nothing.

### The seat

There is one seat, `seat0`. It always has the capability pointer, and it has the capability keyboard once the compositor has a keymap; the capabilities are sent again to every seat object when the first keymap arrives, and not for later keymaps. It has no touch screen. There is one pointer position, which is kept within the screen.

| Request | Behavior |
|---|---|
| `get_pointer` | Makes a `wl_pointer` of the seat's version. When the client's surface already has the pointer, it gets `enter` at once. |
| `get_keyboard` | Makes a `wl_keyboard`; without a keymap the error is `MISSING_CAPABILITY`, `the seat has no keyboard`. |
| `get_touch` | The error is `MISSING_CAPABILITY`, `the seat has no touch screen` |
| `release` | Destroys the seat object |

One counter gives the serial of all events that carry one (`enter`, `leave`, `button`, `key`, `modifiers`, and the answer to `wl_display.sync`); it wraps at 32 bits.

**The pointer.** The surface that has the pointer is the topmost shown window or panel whose input region holds the point; the buttons that a window draws are not part of this. The focus does not change while any button is held. The client of the old surface gets `leave` and the client of the new gets `enter` with the position in surface coordinates, scaled from the size on the screen to the size of the buffer. A destroyed surface loses the focus without a `leave`. `motion` goes to the client that has the focus, unless a move or resize is in progress. A `button` event carries a new serial for each press and release, and goes to the focused client; a press on a window raises it and gives it the keyboard. The press is not shown to a client when the compositor takes it (the Super key with the left button starts a move). An `axis` event for a wheel sends `axis_source` (wheel) to version 5 or later, `axis_value120` to version 8, `axis_discrete` to versions 5 to 7, and `axis` with 15 surface units for each notch; each group of events ends with `frame` for version 5 or later.

`set_cursor(serial, surface, hotspot_x, hotspot_y)` is ignored unless the serial is that of the last `enter` that the compositor sent to the client. A null surface hides the cursor. Any other surface has to have no role or the role cursor and no window state, else the error is `ROLE`, `a cursor surface that has another role`; it gets the role cursor. The cursor that is shown is that of the client that has the pointer; a cursor surface that is gone gives the default shape.

When the last device that moved the pointer goes away, the pointer leaves its surface; the buttons that a device held are released, with a `release` for the client that was given the press.

**The keyboard.** The compositor makes one keymap in the text format and sends it to each keyboard as a new memory object in `keymap` (the format is the xkb text format, ended by a zero byte). Keyboards of version 4 or later get `repeat_info`, by default 25 keys a second after 600 ms. `enter` carries the keys that are held, then `modifiers`; `key` carries the serial, time, key code and state, and is followed by `modifiers` only when the modifiers changed. A key that a compositor shortcut takes is not sent; a key press records its serial for activation. A new keymap is sent to every keyboard and `modifiers` to the focused client. The keyboard belongs to the client of one window: a press on a window gives it, and when the focused surface is no longer a shown window the focus goes to the topmost shown window, or to none. A layer surface with exclusive keyboard interactivity keeps the focus. The compositor gives the focus to the new client only after the selection has been announced to it. No keyboard request carries a serial that is checked.

### Selections

The compositor serves `wl_data_device_manager` at version 3 for the clipboard only.

| Object | Behavior |
|---|---|
| `get_data_device(seat)` | The seat has to be a seat of the client. When the client has the keyboard, it is told the selection. |
| `wl_data_source` | `offer(mime)` appends a type; `set_actions` is ignored; `destroy` clears the selection if it was this source. |
| `wl_data_device.set_selection(source, serial)` | Ignored unless the client has the keyboard; the serial is not checked. The previous source gets `cancelled`, and the new selection is announced to the client that has the keyboard. |
| `wl_data_device.start_drag` | The source gets `cancelled`; no drag is served. |
| `wl_data_offer` | `receive(mime, fd)` asks the source's client to `send(mime, fd)` with the descriptor; `accept`, `finish` and `set_actions` do nothing; `destroy` removes the offer. |

To announce the selection, the compositor makes a `wl_data_offer` of version 3 for each data device of the client with `data_offer`, one `offer` for each type, and `selection`; with no selection it sends `selection` with no offer. When a client goes away its sources and offers are removed, and the selection is cleared if it was the client's.

### Cursor shapes

`wp_cursor_shape_manager_v1.get_pointer(device, pointer)` makes a shape device for a pointer of the client. `get_tablet_tool_v2` is refused with `INVALID_OBJECT`, `no tablet tools are offered`. `set_shape(serial, shape)` takes a shape from 1 to 34 for version 1 of the device and 1 to 36 for version 2, else the error is `INVALID_SHAPE`, `a shape that the device's version does not have`; like `set_cursor` it is ignored unless the serial is that of the last `enter`.

### Shortcut inhibitors

`inhibit_shortcuts(id, surface, seat)` makes an inhibitor. A surface that already has one, on any seat, gives `ALREADY_INHIBITED`, `the surface has an inhibitor for the seat`. While the surface has the keyboard, the inhibitor is active and the compositor's own shortcuts do not run; the client is told `active` and `inactive` as the focus comes and goes. Destroying the manager does not remove its inhibitors.

### Fractional scale and viewports

Every output is at scale 100 percent, which is the scale 1 that `wl_output` reports and which this protocol counts as 120 (in 120ths). `get_fractional_scale(id, surface)` sends `preferred_scale` of 120 at once, once, and never again; a second object for a surface is `FRACTIONAL_SCALE_EXISTS`, `the surface has a fractional scale object`.

`get_viewport(id, surface)` makes a viewport; a second one for a surface is `VIEWPORT_EXISTS`, `the surface has a viewport`. `set_source(x, y, w, h)` takes 24.8 fixed-point numbers and unsets the source when all four are -1; a negative origin or an empty area is `BAD_VALUE`, `a source with a negative origin or no area`. `set_destination(w, h)` unsets with (-1, -1); a size that is not positive is `BAD_VALUE`, `a destination without area`. A request on a viewport whose surface is gone is `NO_SURFACE`, `the surface is gone`. At a commit, a source of fractional size and no destination is `BAD_SIZE`, `a source of fractional size and no destination`, and a source that does not fit the buffer (its size divided by the scale, swapped for a transform of 90 or 270 degrees, flipped or not) is `OUT_OF_BUFFER`, `a source that reaches past the buffer`. The size of the surface is the destination, else the size of the source, else the size of the buffer.

### Presentation feedback

`wp_presentation.feedback(surface, callback)` makes a feedback object that belongs to the surface's next commit. When a frame shows the commit, the client gets `sync_output` for each output that it has bound and then `presented` with the time of the frame on the monotonic clock, the refresh interval 0 (unknown), the sequence 0 and no flags; the object is then destroyed. A commit that is replaced before it was shown, or a surface that is gone, gives `discarded`. The feedback of a buffer that waits for an acquire point is kept with the buffer and moves when it is shown.

### Activation

`xdg_activation_v1.get_activation_token(id)` makes a token object. `set_serial(serial, seat)` records the serial of the seat (which has to be a seat of the client); `set_app_id` and `set_surface` are ignored. `commit` sends `done` with a string of 16 hexadecimal digits, and a second `commit` is `ALREADY_USED`, `a token that was committed already`.

A token can be used when it was made by a shell component, which always counts, or by another client whose serial is that of a button or key press that the client got while it held the keyboard, at most 10 seconds old; the last 64 presses are kept. A token expires after 10 seconds and at most 256 are kept. `activate(token, surface)` removes a valid token and activates the surface: when it is a window, it is raised and given the keyboard; when it is not yet a window, it is remembered and activated when it becomes one. An invalid token does nothing.

## Invariants

- A connection that broke the protocol makes no further requests: the rest of the channel message that held the broken request is ignored.
- A surface has at most one role, one viewport, one fractional scale object and one shortcut inhibitor.
- One serial counter orders the events of all clients.
- The compositor's own object IDs are never reused.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A protocol error | A request that is broken, unknown, out of its version, or that breaks a rule of its interface | The compositor sends `wl_display.error` with the object, the code and the text, flushes it, writes `compositor: client N broke the protocol` to the log and closes the connection | The client reconnects |
| A broken message | A size below 8 or not a multiple of 4, or beyond the channel message | `INVALID_METHOD` on the display, `a broken message: Size` | None |
| An unknown object | A request for an ID that is not in use | `INVALID_OBJECT` on the display, `invalid object N` | None |
| An unknown opcode | An opcode that the interface or the object's version does not have | `INVALID_METHOD` on the object, `invalid opcode N for INTERFACE` | None |
| Bad arguments | The arguments do not fit the signature | `INVALID_METHOD` on the object, `invalid arguments for INTERFACE.MESSAGE: REASON` | None |
| A wrong object type | An argument names an object that is another interface | `INVALID_OBJECT` on the display, `object N of a request of M is not a INTERFACE`, where M is the object that made the request | None |
| A bad new ID | An ID at `0xff000000` or above, or already in use | `INVALID_OBJECT` on the display, `invalid new ID N for INTERFACE` | None |
| Too many objects | More than 16384 objects, those the compositor made included | `NO_MEMORY` on the display, `more than 16384 objects` | Destroy objects |
| A destroyed surface | A request for a surface that was destroyed | `INVALID_OBJECT`, `a destroyed surface` | None |
| A request on `wp_presentation_feedback` or `mikros_theme_v1` | They have no requests | `INVALID_METHOD`, `feedback has no requests` or `the theme has no requests` | None |
| No keymap memory | The compositor cannot make the memory object for a keyboard | The keyboard is made with `repeat_info` and no keymap, and no error | None |

## Security considerations

The globals that serve the shell, the window previews and the settings are offered only to the components and to the settings app, and the check is made at the registry: a client that is not offered a global cannot bind it. A selection is announced only to the client that has the keyboard, and is set only by it. The compositor does not see the data of a selection: it passes the descriptor of the receiver to the source's client. A token that lets a client bring itself to the front is given only to a shell component or after a recent input event that the client itself received while it held the keyboard. A client may have 16384 objects, and the objects that the compositor makes for it, the selection offers among them, count toward them without being refused themselves, so a client that never destroys its offers reaches the limit and gets `NO_MEMORY` for its next new object.
