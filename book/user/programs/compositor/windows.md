---
title: Windows, popups, layers and the shell protocol
description: How the compositor treats toplevel windows and popups, the layer shell and its permission, and the Mikros shell protocols for panels, window lists, window buttons and window previews.
---

## Overview

A window is a surface that its client gave the role of an `xdg_toplevel`. This page describes what the compositor does with the protocols that make windows and things that sit over them: the window protocol (`xdg_wm_base` and its toplevels, positioners and popups), the layer shell (`zwlr_layer_shell_v1`), and the Mikros protocols of the shell parts (`mikros_shell_v1` with its panel, window list and handle, the window buttons and the window previews). It says what the compositor accepts, what it sends, and which errors end a connection. How a window is placed in a tile or snapped is on [tiling](tiling.md), how it is moved and resized on [interaction](interaction.md), and the core objects (surfaces, seat, selections) on [the protocol page](protocols.md). How windows look is not described. The page depends on [the compositor](index.md) for the shell parts and the roles, and on the [permission broker](../../services/permbroker/index.md) for the permission to use the top layers.

## Model

### A window

The server holds for each mapped toplevel its surface, its frame (a rectangle in logical pixels on the one output), whether it is minimized, its placement, its attention flag and a target size. A surface is a window when its role is toplevel and it has a buffer; it takes the size of the buffer, or the target that the compositor set. The placement is one of three: free, away (parked, with the free frame to return to) and tiled (in a slot of a tile group, with the free frame to return to). A maximized or fullscreen window keeps the frame to return to. Each `xdg_surface` has its own record: the serials sent, whether it was configured and initialized, the title, the application ID that the client set, whether the window is fullscreen, maximized, minimized or being resized, its minimum and maximum size, its geometry, its parent and its buttons.

A window is known to the shell by two values that the client does not set. The application ID is the app ID of the client's identity, which the session manager forwarded or the compositor gave to a part; `xdg_toplevel.set_app_id` is stored and not read. The title is the one that `set_title` gave.

### Stacking and focus

Windows are kept in a list from the bottom up, and the layers stand around them: background, bottom, the windows, top, overlay. A focused fullscreen window stands between top and overlay. Within a layer, a surface that was mapped later is above. Popups stand above their parent and below the next layer. A new window gets focus and the top place when its client activated it with a token, when it is a child of the focused window, or when no window has focus; otherwise it is placed below the focused window and above its parent, outside a tile group, and gets the attention flag. Raising a window raises its descendants and its tile group with it, in their order. A minimized window stays in the list and is not shown.

### The usable area

The usable area, for placing and for maximizing, is the output less the exclusive panels of the shell (the panels that are configured and have asked to be exclusive) and then less the exclusive zones of the layer surfaces of the layers top and overlay. The zones on one edge add up. A maximized window is the usable area less a gap of 6 pixels on each side; the gap is made smaller, down to none, so that the window's minimum size fits, and there is none when the area is 12 pixels or less wide or high. A window that has no frame to return to is asked for its own size by a probe (see [interaction](interaction.md#probes)); when no answer comes, its frame is two thirds of the usable area, within its size limits.

## Behavior

### The window protocol

`xdg_wm_base` is at version 3. It makes positioners and `xdg_surface` objects; `pong` is ignored and the compositor never sends `ping`.

`get_xdg_surface(id, surface)` is refused with `ROLE`, `the surface has a role`, when the surface has a role, and with `INVALID_SURFACE_STATE`, `the surface has a buffer`, when it has a buffer or waiting commits. A second `get_toplevel` or a `get_popup` for an `xdg_surface` that has a role is `ALREADY_CONSTRUCTED`, `a toplevel already` or `a role already`. `set_window_geometry` with a width or height of 0 or less is `INVALID_SIZE`, `an empty geometry`. `xdg_surface.destroy` while its toplevel is alive is `DEFUNCT_ROLE_OBJECT`, `the toplevel lives`.

| Request of the toplevel | Behavior |
|---|---|
| `set_title`, `set_app_id` | Stored with no check and no configure |
| `set_min_size`, `set_max_size` | A negative value is `INVALID_SIZE`, `a negative minimum size` or `a negative maximum size`. Stored, with 0 for no limit; the minimum is not compared with the maximum. A tiled window is fitted again. |
| `set_maximized`, `unset_maximized` | Ignored while the window is fullscreen or minimized. While the window is being moved or resized the request is held and applied when the grab ends. Otherwise the window is maximized or restored, and the client is configured. When the maximized frame does not fit the window's size limits, the state stays as it was and the client is configured. A request made before the first buffer makes the window appear maximized. |
| `set_fullscreen`, `unset_fullscreen` | The output argument is ignored. A request is ignored while the window is minimized or already fullscreen; it makes the window fullscreen at the size of the screen and remembers whether it came from maximized. Leaving fullscreen restores the maximized state or the frame that it had. |
| `set_minimized` | A Mikros addition to the toplevel that minimizes the window's whole tile group |
| `move(seat, serial)` | Starts a move when the serial is that of a press that the client got, a button is held and the pointer is in the window; see [interaction](interaction.md) |
| `resize(seat, serial, edges)` | The edges must be 0 or one of the combinations of the four edges that the protocol names, else `INVALID_RESIZE_EDGE`, `an edge that xdg_toplevel does not name`; then the rules of `move` |
| `set_parent` | The parent must be a toplevel of the same client, else `INVALID_PARENT`, `a parent that is not a toplevel`; a parent that is a descendant of the window is `INVALID_PARENT`, `a parent that is a descendant`; null clears it |
| `show_window_menu` | Ignored without an error |
| `destroy` | Clears the toplevel, its probe and held request; the surface keeps its role and, if it has a buffer, stays a window |

A toplevel that has not been configured is configured at its first commit. The configure is `xdg_toplevel.configure(width, height, states)` and then `xdg_surface.configure(serial)`, with a serial of the shared counter. The size is the screen's for a fullscreen window, the maximized frame for a maximized one, and otherwise the size that the compositor asked for, or 0 by 0, which lets the client choose. The states that are ever sent are activated, fullscreen, maximized and resizing; activated is sent in every configure, so a client never sees that it lost the focus, and no tiled state is sent for a snapped window. A configure is also sent when a fullscreen or maximized window's screen or usable area changes, and when a resize changes the size. `wm_capabilities` and `configure_bounds` are not sent. A fullscreen window that is configured waits for a buffer of its size, and shows another size after 2 seconds.

`ack_configure(serial)` must name a serial that was sent, else `INVALID_SERIAL`, `no such configure`; older serials are dropped. A commit of a surface with no role is `NOT_CONSTRUCTED`, `an xdg_surface without a role`; a buffer before the first acknowledgement is `UNCONFIGURED_BUFFER`, `a buffer before a configure`. A commit of a popup without a parent at its first commit is `NOT_CONSTRUCTED`, `a popup without a parent at its first commit`.

The compositor closes a window by sending `xdg_toplevel.close`, and nothing else; it never forces the client to end.

### Positioners and popups

A positioner holds a size, an anchor rectangle, an anchor, a gravity, a constraint adjustment, an offset, `reactive` and the parent's size. Every error is `INVALID_INPUT`: `set_size` with an empty size is `a size without area`; `set_anchor_rect` with an empty rectangle is `an anchor rectangle without area`; an anchor or gravity above 8 is `an anchor that does not exist` or `a gravity that does not exist`. `set_reactive`, `set_parent_size` and `set_parent_configure` are stored or ignored and used nowhere.

An anchor and a gravity name a direction: 0 is the centre, 1 top, 2 bottom, 3 left, 4 right, 5 top-left, 6 bottom-left, 7 top-right and 8 bottom-right. The popup is placed so that the point on the anchor rectangle named by the anchor meets the point of the popup that the gravity names (a gravity to the left puts the popup to the left of the point), moved by the offset. Then the compositor adjusts it in this order, each only as far as the adjustment bits ask: flip in x (bit 4) and flip in y (8), each taken only when the flipped popup fits; slide in x (1) and in y (2), which move the popup into the bounds; and resize in x (16) and in y (32), which cut it to the bounds, at least 1 pixel. The bounds are the whole screen, in the coordinates of the parent's window geometry, and not the usable area.

`get_popup(id, parent, positioner)` makes a popup. The parent must be a toplevel or a popup, else `INVALID_POPUP_PARENT`, `a parent that is no toplevel or popup`, unless it is null, in which case a layer surface adopts the popup later. A positioner that has no size or no anchor rectangle is `INVALID_POSITIONER`, `a positioner without a size or an anchor rectangle`. The configure of a popup is `xdg_popup.configure(x, y, width, height)` and `xdg_surface.configure(serial)`, sent at the first commit and at a reposition. `reposition(positioner, token)` checks the positioner as above, sends `repositioned(token)` and then a configure.

`grab(seat, serial)` needs a seat of the client and must come before the popup is mapped, else `INVALID_GRAB`, `a grab after the popup was mapped`; the serial is not checked. A button press dismisses the grabbing popups whose client is not the client of the surface that was pressed, with the popups that depend on them: each gets `popup_done`. A popup whose parent surface is destroyed is dismissed. Destroying a popup dismisses its child popups. A popup is shown when it is configured and has a buffer, and a dismissed popup is not shown. A layer surface makes a popup with `get_popup`; one that already has a parent is `INVALID_SURFACE_STATE`, `a popup that has a parent already`, and a request on a closed layer is ignored.

### The layer shell

`zwlr_layer_shell_v1` is at version 5. `get_layer_surface(id, surface, output, layer, namespace)` takes a surface with no role, or a layer surface whose layer object was destroyed; a live layer surface or any other role is `ROLE`, `a surface that has another role`, and a surface that has a buffer is `ALREADY_CONSTRUCTED`, `a surface that has a buffer`. A layer is 0 background, 1 bottom, 2 top or 3 overlay, else `INVALID_LAYER`, `a layer that is not 0 to 3`.

| Request | Behavior |
|---|---|
| `set_size(width, height)` | A size of 0 is valid only on an axis whose two edges are anchored, else `INVALID_SIZE`, `a size of 0 without anchors to both edges of its axis`, found at the commit |
| `set_anchor(anchor)` | The edges are top 1, bottom 2, left 4 and right 8; a higher bit is `INVALID_ANCHOR`, `an anchor with a bit that is not an edge` |
| `set_exclusive_zone(zone)` | A zone of 0 or less reserves nothing, and -1 is the same as 0 |
| `set_margin(top, right, bottom, left)` | Stored |
| `set_keyboard_interactivity(mode)` | 0 none, 1 exclusive, 2 on demand (version 4 or later); another value or an unavailable one is `INVALID_KEYBOARD_INTERACTIVITY`, `an interactivity that the version does not have`. The layers background and bottom always have 0. |
| `set_layer(layer)` | As above; moving a surface to top or overlay asks for the permission at the surface's next commit |
| `set_exclusive_edge(edge)` | One of the four edges, or 0 to deduce it, else `INVALID_EXCLUSIVE_EDGE`, `an edge that is not one of the four`; an edge the surface is not anchored to is refused at its next commit with `INVALID_EXCLUSIVE_EDGE`, `an exclusive edge that the surface is not anchored to` |
| `get_popup(popup)` | See above |
| `ack_configure(serial)` | A serial that no configure sent is `INVALID_SURFACE_STATE`, `a serial that no configure sent`; a buffer before an acknowledged configure is `INVALID_SURFACE_STATE`, `a buffer before a configure was acknowledged` |

A surface is placed against the whole output, not the usable area. Anchored to one edge it is at that edge, moved by the margin; anchored to both edges of an axis it is centred between the margins; anchored to neither it is centred. The compositor sends `configure(serial, width, height)` at the first commit, at a commit that changes the size, and when the screen changes; it sends `closed` when the surface is closed, and ignores later requests.

A layer surface in the layer top or overlay that has an exclusive zone reserves that depth, plus the margin, on one edge: the edge that was set, or the only one that it is anchored to, or, for three anchored edges, the anchored edge that is opposite the edge that is not anchored; two or four anchored edges without a set edge reserve nothing. Layers background and bottom reserve nothing. Only a surface that is mapped, configured and not closed counts.

The keyboard goes to the exclusive layer surface that is highest in the layers and, among equals, mapped last; it keeps the focus. A click gives the focus to an on-demand surface.

**The permission.** A client may use the layers top and overlay only with the permission `user.layer_surfaces.use`. At the first commit that puts a surface of a client in one of them, when the client has no permission yet, the compositor asks the permission broker through the client's identity, one question at a time for a client. Until the answer comes the commit and the later ones of such surfaces are held: they are not applied, configured or shown, and requests still change the pending state. When the answer is `Allowed`, the held commits are applied in order and the client is remembered as allowed until its permission is revoked or it disconnects. Any other answer, no identity, or a broker that fails, discards the held commits and closes all the client's top and overlay surfaces with `closed`; nothing is remembered and the closed surfaces stay closed; a new layer surface of the client asks again at its first commit above the windows. When the broker reports a revocation, the client's top and overlay surfaces are closed and the compositor answers `RevocationDone`. A shell component has no identity at the broker, so its commit to these layers is always refused.

### The shell protocol

`mikros_shell_v1` is at version 2 and is offered only to shell components. Four of its requests are served; every other request ends the client's connection with `wl_display` `IMPLEMENTATION`, `a request of the shell global that is not served yet`.

| Request | Role needed | Behavior |
|---|---|---|
| `get_panel(id, surface, edge)` | `menubar` or `taskbar` | Makes a `mikros_panel_v1`; else `FORBIDDEN`, `get_panel needs the role menubar or taskbar` |
| `get_toplevel_list(id)` | `menubar`, `taskbar` or `capture-picker` | Makes a window list; else `FORBIDDEN`, `get_toplevel_list needs the role menubar, taskbar or capture-picker` |
| `set_wallpaper(output, buffer)` | `desktop` | Copies the buffer's pixels as the wallpaper and releases the buffer; if it cannot be copied, `NO_MEMORY` on the display, `the wallpaper's buffer cannot be copied`; else `FORBIDDEN`, `set_wallpaper needs the role desktop` |
| `switcher_choose` | `switcher` | Chooses a window in the switcher; else `FORBIDDEN`, `switcher_choose needs the role switcher` |

The requests that are not served are those that make an overlay, an app list, a launch, a menubar, a background and a secure surface, and those for logout, shutdown, activation tokens, dialogs, capture answers, and the answers to asks, authorizations and confirmations. The objects that they would make exist in the protocol file and are never made.

On a bind the compositor sends `taskbar_form` to the role `taskbar` (the task bar's form, 1 to 4), and the wallpaper's name to the role `desktop`; it sends them again when they change.

**The panel.** `get_panel` takes an edge, 1 top, 2 bottom, 3 left or 4 right, else `INVALID_EDGE`, `an edge that is not 1 to 4`; and a surface that has another role, an `xdg` state or a panel is `SURFACE_HAS_ROLE`, `a panel of a surface that has a role or a panel`. The panel is as wide as the screen on the top and bottom edges and as thick as `set_thickness` says; on the left and right it is as high as the screen. `set_exclusive(1)` makes it exclusive, which reduces the usable area; any other value makes it not. The compositor sends `configure(serial, width, height)` after a commit that changed the size and at each change of the screen. `ack_configure` with a serial that was not sent is `INVALID_SERIAL`, `an acknowledged serial that no configure carried`; a buffer before an acknowledgement is `UNCONFIGURED_BUFFER`, `a buffer before a configure was acknowledged`; a request after the surface is gone is `NO_SURFACE`, `a request of a panel whose surface is gone`. Destroying the panel leaves the surface the role, and a new panel may be made for it.

**The window list.** A `mikros_toplevel_list_v1` gets, for each window, a `mikros_toplevel_handle_v1` and keeps it up to date. For a changed window, one group of events follows: `title`, `app_id`, `state`, `group`, `output`, `parent`, then `done`, of which only the changed ones are sent; `closed` when the window goes away. The state is a list of 1 focused (it has the keyboard), 2 minimized, 3 maximized, 4 fullscreen and 5 attention. `group` has the number of the tile group and the rectangle of the window's slot in thousandths of the usable area, and zeros for a window outside a group. `stop` makes the list send `finished` and no more updates.

| Request of a handle | Behavior |
|---|---|
| `activate(seat)` | The seat must be a seat of the client; restores the window if it is minimized and activates it |
| `minimize` | Minimizes the window |
| `close` | Sends `xdg_toplevel.close` |
| `set_minimize_target(surface, x, y, width, height)` | Checks the surface; the rectangle is not stored |
| `destroy` | Destroys the object |

### The window buttons

`mikros_window_buttons_v1` is offered to every client. A client asks for the buttons of a window before its first buffer. The compositor then gives the window no title bar of its own, and the three buttons are over the window's contents. `get_buttons(id, toplevel)` is `ALREADY_MAPPED`, `buttons for a toplevel that had a buffer`, after the window had a buffer, and `BUTTONS_EXISTS`, `a second buttons object of a toplevel`, for a second one. The compositor answers with `room(60, 12)`, the width and height of the space that the three buttons of 12 pixels take with 12 pixels between them. `set_position(x, y)` places the room in the window's geometry (15, 14 by default), at the next commit of the surface; `destroy` removes the object and the window keeps having no title bar.

A press with the left button on one of the buttons of a window that is not minimized or fullscreen is taken by the compositor and not sent to the client. The release over the same button acts: the first closes the window with `xdg_toplevel.close`, the second minimizes it and the third maximizes it or, if it is maximized, restores it.

### The window previews

`mikros_window_preview_manager_v1` is offered to components with the role `taskbar`, `switcher` or `snap-offer`. `create_preview(id, preview_surface, window)` takes a surface of the client and a window handle of the same client, and the compositor then draws the window, live, in a rectangle of that surface, with the other members of its tile group as ghosts when the window is tiled. The handles come from a window list, so a part needs a role that may make one.

| Request | Behavior |
|---|---|
| `set_rectangle(x, y, width, height)` | Takes effect at the surface's next commit; the position is limited to ±2²⁴ and the size to the larger of 4096 and four times the larger screen side |
| `set_radius(radius)` | Takes effect at the next commit; at drawing it is at most half the shorter side |
| `destroy` | Removes the preview; destroying the manager does not remove its previews |

The compositor sends `gone` once, when the window is no longer a window. A preview is drawn when its rectangle has an area, the window is mapped and has a frame with an area, and the part's surface is shown. A minimized window is drawn too.

## Invariants

- A surface has one role at a time.
- A configure that the compositor sent has a serial that it remembers until it is acknowledged.
- A client of an app never gets a global that is for components.
- A top or overlay layer surface is never shown before the broker has allowed its client.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| An `xdg` protocol error | One of the errors named above | `wl_display.error` with the text and the connection is ended | The client reconnects |
| A layer surface is closed | The broker refused or revoked the permission | `closed` for each of the client's top and overlay surfaces | The client asks again with a new commit |
| A request of the shell global is not served | The request is one of those not yet implemented | `IMPLEMENTATION`, and the connection ends | Do not send it |
| A fullscreen window does not give its size | The client's buffer has another size | After 2 seconds the buffer is shown as it is | The client commits the right size |
| A popup does not fit | The bounds are too small for the size | It is flipped, slid and cut as the adjustment asks | None |

## Security considerations

The shell protocol and the window list are for components, whose roles the compositor gave. A client of an app cannot make a panel, read the list of windows with their titles, set the wallpaper or end another's window. A client cannot pose as a window of another app: the application ID that the shell sees is the one from the client's identity. A client may draw over the windows only after the permission broker has allowed it. A client that sets the buttons of its window takes away the compositor's title bar, and the compositor takes only the three presses over the room it gave.
