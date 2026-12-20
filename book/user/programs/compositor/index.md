---
title: The compositor
description: The display server of the desktop. Its start and handles, the shell parts it runs, the output and input devices, the files and settings it reads, the buffers it imports, and the frame loop.
---

## Overview

The compositor is the display server of a desktop session. The session manager starts it when a desktop is wanted, gives it the display and the input devices through the seat, and forwards to it the connections of the programs that want to show windows. It serves the Wayland protocol to them, arranges their windows, draws the screen with the graphics processor through Vulkan, and starts and keeps running the parts of the desktop's shell: the task bar, the desktop background, the switcher and the others. It runs in two modes. In the user's session it serves every app. In greeter mode, before anyone has logged in, it serves only the greeter and the apps that it started.

This page describes how the program is built and run. The protocol that clients speak is on [the Wayland protocol](protocols.md), windows, popups and the shell on [windows and the shell](windows.md), tiling and snapping on [tiling](tiling.md), and moves, resizes, shortcuts and settings protocols on [interaction](interaction.md). The programs that draw the screen, its colours, materials, shadows and blur, and the shaders, are not described. The page depends on the [session manager's seats](../../services/sessionmgr/seats.md), which give the program its display and input devices, on the [forwarding of connections](../../services/sessionmgr/desktop.md#forwarding-connections), on the [permission broker](../../services/permbroker/index.md), and on [the keyboard map library](../../lib/wire/index.md#keyboard-maps-xkb).

## Model

### The program

The compositor is one program, `/system/bin/compositor`, of the package `system.compositor`, that belongs to the desktop edition. Its manifest has the app ID `system.compositor`, the binary, the starter (`spawned_by`) `system.sessionmgr`, and the permissions `system.identity.set`, `system.prompts.use`, `system.gpu_priority.use`, `system.permissions.request` and `system.permissions.read`. The manifest names no service that it provides and no argument or environment variable; the services that it uses and serves are in its code. The package installs the files `accents.yaml`, `shell.yaml`, `theme.yaml` and two wallpapers with their license under `desktop`, and the cursor theme `default`.

It takes no arguments and reads one environment variable, `HOME`. Everything runs on one thread, in an executor with a reactor that waits for channels. A second thread, `settings-files`, with a 256 KiB stack, only reads files. Every state of the server, the windows and the clients is touched on the executor's thread alone.

### What it receives

The session manager starts it with four startup handles:

| Handle | What | When |
|---|---|---|
| `USER 7` | The `Seat` channel, which the compositor serves | Always; without it the program exits with status 1 |
| `USER 3` | The `Login` channel, which the compositor passes on to the greeter | Greeter mode only; its presence decides the mode |
| `USER 2` | The `Session` channel of the user's session | User session |
| `USER 1` | The `Compositor` channel, on which the session manager forwards connections | Always |

It also has the directory of its process, through which it finds the services, and the launcher of its process, through which it starts the shell parts. Its output goes only to the log service; it has no standard error.

### Services

| Service | Use |
|---|---|
| `device.gpu` | The instances are listed to find the render device; the compositor asks for the information of each and takes the first whose name starts with a lowercase letter and that has the capability `RENDER`. Clients are told its name as `gpu/NAME` |
| `mikros.permissions.Broker` | `Request`, `WatchConfirmed` and `RevocationDone`, for the permission of a client to use the top and overlay layers (see [windows](windows.md)) |
| The log service | All messages |
| `Seat` (served) | `AddDisplay` and `AddInput` from the session manager (it sends `SetScreen` to the console only, and the compositor would ignore it); the compositor sends `OnSwitchRequested` |
| `Compositor` (served) | `Connect`; `ConnectOpener` and `ConnectFilePicker` are refused with a log line, since the compositor serves neither |
| One Wayland channel per client (served) | Described in [the protocol page](protocols.md) |

### Shell components

A client of the compositor is either an app or a shell component. An app is a connection that the session manager forwarded, and has only its app ID. A component is a connection that the compositor made itself for a part that it started; it has the app ID of the part's package and its roles. The roles are named in the package manifest, in `shell_parts`, and are one or more of `menubar`, `taskbar`, `start-menu`, `desktop`, `switcher`, `file-picker`, `capture-picker`, `greeter`, `prompts` and `snap-offer`. The manifest reference lists the first nine only; the compositor takes any name that the manifest gives, and `snap-offer` is the role that it checks for the snap offer and the window previews. The compositor gives the roles to the part in the environment variable `MIKROS_SHELL_ROLE`, space-separated, and its Wayland channel as `USER 1`; a part in greeter mode gets the login channel as `USER 3`. A client cannot claim a role. The globals that are for components only are offered by role, as [the protocol page](protocols.md) says.

## Behavior

### Starting

`main` does these steps in order, and a failure of one of the first five ends the program with status 1:

1. Duplicate the directory handle, connect to the log service, and make panics go to the log.
2. Take the startup handles; the seat is required.
3. Make the Vulkan renderer.
4. Make the executor.
5. Make the launcher.
6. Make the server state, with the formats of the buffers and a random seed for activation tokens.
7. Make the program's state, in greeter mode when the login handle exists.
8. In the executor: find the render device; start the tasks that watch the theme, the permission broker and the frames; start the greeter (greeter mode) or the shell parts; serve the session channel and the connections; and serve the seat in the foreground.

### Connections

For each `Connect` on the `Compositor` channel, the program checks the app ID: in a user session every app is served, and in greeter mode only an app that the compositor started itself. A refused client is logged and its connection dropped. A served client gets its own task that reads the channel until it closes or breaks the protocol. Each channel message is dispatched to the server, the events are sent, and the frame loop is woken. A client that leaves more than 4 MiB of events or 1024 handles unread is disconnected. A protocol error is sent to the client as `wl_display.error`, logged as `client N broke the protocol` and ends the connection.

### The shell parts

The compositor starts the parts of the shell from the session packages named in `shell.yaml`: the keys `shell`, `file-picker` and `capture-picker` in a user session (the shell is required; the others are skipped when the file does not name them), and the key `greeter` in greeter mode. The file is `/system/config/desktop/shell.yaml` when it exists and `/system/share/desktop/shell.yaml` otherwise; one never adds to the other. Each package's `manifest.yaml` under `/system/apps` gives the `shell_parts`, and each part is started with its executable, its arguments, and the environment above. A part that ends is started again, but a part gets at most 5 restarts within 60 seconds, and the first start is not counted, so it can start six times in that time; the compositor then logs an error and leaves the roles of that part with nothing to serve them. A start that fails counts as a restart and is tried again at once.

### The output

The compositor drives one output. It is shown when the first `AddDisplay` arrives on the seat. A later `AddDisplay` with another instance is ignored, and one with the same instance replaces the output. The compositor opens the display's connector and its planes through the GPU device:

- the connector is the first one of the resources that is connected; the CRTC is the first one in its possible set; the plane is a primary plane of that CRTC; a cursor plane is used when there is one, in the format ARGB8888, up to the smaller of its width and height;
- the display's key is the manufacturer, product and serial from its identification data, as `MAKER PRODUCT SERIAL`, or `gpu/INSTANCE CONNECTOR` when there are none, when they are under 16 bytes, or when the manufacturer is not three letters;
- the mode is the one that `displays.yaml` names for that key when the connector offers it, and otherwise the mode of the preferred size with the highest refresh rate (the largest size when none is preferred). The other modes of the same size, from the highest refresh down, and then the preferred size's mode, follow as fallbacks: when the first commit with a mode fails, the next is tried;
- there are two images in the format XRGB8888, imported as memory objects, which take turns.

A hot-plug event makes the loop read the resources again. When the connector is gone nothing changes. When the mode and the preferred size are the same nothing changes. Otherwise the mode is chosen again, the images are made again when their size changed, and the compositor makes the new screen size known to the server, which moves the pointer into the screen and configures the panels, layers and maximized windows. When a commit fails with the peer closed, the display is lost: the pointer loses its buttons and its surface, and the output stays in place, to be used again if the seat adds the same instance again. A `SetScreen` on the seat is ignored; the compositor shows only the desktop's screen.

Each `wl_output` object is described once, when it is bound: the position is (0, 0), the physical size 0, the make and the model empty, the subpixel unknown, the transform normal, the mode current and preferred with the size of the screen (0 by 0 before a display exists) and a refresh rate of 60000 mHz, and the scale 1. The description is not sent again when the mode changes.

`displays.yaml` is `/system/config/desktop/displays.yaml`, read when a display is added. It has a list `displays`, each item with a `display` key and optional `width`, `height` and `refresh` (all or none, each from 1), `x` and `y` (together, from -32768 to 32767), and `scale` (100 to 400 in steps of 5). The mode is applied. The position and the scale are checked and used nowhere. A missing file gives no settings; an invalid file is logged with its line and column, and gives none.

### Input

Each input device that the seat adds is read by a task. A device is a keyboard when it has the key `KEY_A`, and a pointer when it has relative X and Y axes or absolute X and Y axes. Reports from a pointer are applied at the `SYN_REPORT`. An absolute axis is scaled to the screen. The wheel's sign is inverted. The buttons are `BTN_LEFT` and the eight after it; the value 2 (repeat) is ignored. When a device stops, the keys and buttons that it held are released.

The keyboard state is shared by all keyboards. The key map is made with the xkb library from the model, layout, variant and options that `/system/config/keyboard.yaml` gives, and from the library's defaults when the file is missing or invalid or the map does not compile. It is compiled when the first keyboard appears, again on a change of layout with the held keys applied again, and sent to the server, which sends it to the clients. A key repeat from the device (value 2) is dropped, since clients repeat keys themselves from `repeat_info`. The rate is 0 to 100 keys a second, 25 by default, and the delay 100 to 2000 ms, 600 by default; the user's accessibility file may change both.

Two kinds of key are taken by the compositor. The program takes Ctrl+Alt with F2 to F7 (or the keysyms `XF86Switch_VT_1` to `XF86Switch_VT_7`): it sends the screen number (the F-key's number) to the session manager as `OnSwitchRequested` on the seat, and neither the press nor the release goes to a client. Ctrl+Alt+F1 is not taken and goes to the client. The other shortcuts, such as the window switcher, are the server's and are on [the interaction page](interaction.md).

The pointer is drawn on the cursor plane when the output has one and the image fits it, and into the frame otherwise. The size is 24 pixels by default and 24 to 128 when the accessibility file sets it. The cursor image comes from the theme in `/system/share/cursors/NAME.curpack`; a theme that is missing or invalid gives a built-in arrow.

### Files and settings

| File | Read | Meaning |
|---|---|---|
| `/system/share/desktop/theme.yaml`, `/system/config/desktop/theme.yaml` | By the thread `settings-files` | The accent, the scheme, the font; the config file replaces the share file as a whole |
| `/system/share/desktop/accents.yaml` | With the theme | Each accent's name with its colour in the light and the dark scheme: blue, purple, pink, red, orange, yellow, green and graphite |
| `/system/share/desktop/shell.yaml`, `/system/config/desktop/shell.yaml` | By the thread, and at the start of the shell parts | The session packages, the task bar's form and the wallpaper; the config file replaces the share file |
| `/system/share/desktop/accessibility.yaml`, `/system/config/desktop/accessibility.yaml` | By the thread | `pointer_size`; the config file replaces the share file |
| `/system/config/desktop/displays.yaml` | When a display is added | The mode of a display |
| `/system/config/keyboard.yaml` | When the first keyboard is added | The layout and the repeat |
| `HOME/apps/system.compositor/data/theme.yaml`, `shell.yaml`, `accessibility.yaml` | By the thread | The user's choices, over those above; the accessibility file may also set the repeat |

A missing file gives the defaults of its reader, and an invalid file is logged with the line and the column. An invalid or missing config file of the theme, shell and accessibility falls back to the share file; only when neither reads does the default apply. The share files that the package installs are `theme.yaml` (accent `blue`, scheme `light`, font `sans-serif`, size 10), `accents.yaml` and `shell.yaml` (the packages of the shell, the file picker, the greeter and the prompts, and the wallpaper `default.png`; the compositor starts no part for the key `prompts`); the files for the accessibility, the displays and the keyboard are not installed, so their defaults apply. The compositor writes only the user's three files, each by writing `NAME.new` next to it and renaming it over the file; it never writes a system file. The thread `settings-files` reads the files again every 500 milliseconds and when asked, and the changes are then applied.

The Settings app changes these through the protocol `mikros_settings_v1`, which only the client of the app `system.mikros.settings` may bind. The compositor does not use the settings service. The keys, each in a section with its range, are:

| Section | Keys |
|---|---|
| theme | `scheme` (`light` or `dark`), `accent` (a name or `#rrggbb`), `accent_folders` (boolean), `material_transparency` (0 to 100), `vibrancy` (0 to 100), `noise` (0 to 5); values out of range are clamped |
| shell | `taskbar_form` and `taskbar_form_maximized` (`auto`, `detached`, `floating` or `filled`, which are 1 to 4 for the task bar), `wallpaper` (a file name; a name that contains `/`, or is `.` or `..`, is taken as the empty name) |
| accessibility | `reduce_motion`, `reduce_transparency`, `sticky_keys` (booleans), `contrast` (`normal` or `high`), `text_scale` (100 to 300), `pointer_size` (24 to 128), `slow_keys` and `bounce_keys` (0 to 2000), `repeat_rate` (0 to 100), `repeat_delay` (100 to 2000) |

A key has three sources, the default, the system layer and the user layer, and the user's value wins. Of the accessibility keys the compositor uses only `pointer_size`, `repeat_rate` and `repeat_delay`; the other seven are stored and checked and nothing reads them.

### Buffers

Clients make buffers through `mikros_buffer_v1`. A client may allocate on the device whose name the global sends, in the formats `XRGB8888` and `ARGB8888` with the modifier `LINEAR`, which are the only pairs the compositor offers. Neither dmabuf nor fences exist; the buffers are either export tokens of the render device or memory objects, and synchronization is by kernel timelines.

| Request | Behavior |
|---|---|
| `create_from_token(id, token, width, height, format, modifier, stride, offset)` | Imports the export token of a render buffer as a `wl_buffer` |
| `create_from_memory(id, memory, width, height, format, stride, offset)` | Imports a memory object of linear pixels as a `wl_buffer`; the modifier is linear |
| `import_timeline(id, timeline)` | Takes a handle that is a kernel timeline and makes a `mikros_timeline_v1`; another handle is `INVALID_TIMELINE`, `not a timeline` |
| `get_surface_sync(id, surface)` | Makes the `mikros_surface_sync_v1` of a surface; a second one is `SURFACE_EXISTS`, `a sync object already` |

A buffer of width or height 0 is `INVALID_BUFFER`, `an empty buffer`; a pair of format and modifier that is not offered, or a buffer that the renderer cannot import, is `INVALID_BUFFER`, `the buffer cannot be imported`. The `wl_buffer` has version 1 and `destroy`. A buffer or timeline is dropped from the renderer when no object and no surface state, pending, current, waiting or held, uses it.

`mikros_surface_sync_v1` sets the points for the next commit of the surface: `set_acquire_point(timeline, point)` and `set_release_point(timeline, point)`, the point being two 32-bit halves of a 64-bit value on a timeline of the client; `destroy` removes the sync object and clears the pending points. A request of a sync object whose surface is gone is `NO_SURFACE`, `the surface was destroyed`. At a commit of a surface that has a sync object and a buffer, both points have to be set, else `MISSING_POINT`, `a buffer without both points`, and when both are on the same timeline the release has to be later than the acquire, else `CONFLICTING_POINTS`, `a release point not after the acquire point`. The compositor shows a buffer when the timeline has reached its acquire point, and signals the release point when no frame reads the buffer any more. A timeline whose value cannot be read is taken as having reached the point.

### The frame loop

One task makes the frames. It waits until something has changed, and then goes through these steps for one frame:

1. Take the output. If a hot-plug event came, read the resources again and update the screen.
2. Update the server's clock, expire the pending probes and key resizes, refocus the pointer and end the pointer's event group.
3. Show the buffers whose acquire points have been reached, and start a wait for those that have not.
4. Update the pictures that the frame needs: the fills of gaps and outlines, the picture of the cursor, and the previews.
5. Collect the damage of the surfaces, the cursor and the extras, and make the list of layers, from the wallpaper through the windows and their previews to the cursor.
6. Draw the layers into the back image, only where there is damage.
7. Make the release points of the buffers that no frame reads reach their value.
8. Commit the image to the display with its damage, and wait for the commit to complete. A frame whose only change is the cursor moves the cursor plane. A failed commit loses the display or tries the next mode.
9. Send `done` to every frame callback of every surface, whether or not the frame changed what it shows, and `presented` to the feedback of the surfaces that the frame showed. The time of `presented` is the monotonic time at the end of the commit.
10. Send the events to the clients.
11. Wait: 16 ms while the haze fades or the cursor is animated, until the next probe, key resize, picker or fullscreen size-wait deadline, or until the next change.

There is no fixed frame rate. One commit is in flight at a time, and the next frame starts when the display has completed it and something has changed. A change wakes the loop: a message from a client, an input report, a display added or removed, a hot-plug event, an acquire point reached, a revocation of a layer permission, a drawing error and a timer. A drawing error is logged and the loop is woken again at once.

### Statistics

Once a second, when frames were drawn, the compositor logs one line at the level Info: the number of frames, how many of them were whole and how many were fading, the screen size, the total and longest times of drawing and showing, the display's times of asking, delivery and wake, the longest gap between the starts of frames, the counts of the buffers, timelines, objects, surfaces, regions and acquire waits that it holds, and the slowest request.

### The session channel

In a user session the compositor is the client of the `Session` channel. The session manager sends the questions of the session's processes there, and the compositor cancels each as it arrives, logging it, because no part with the role `prompts` runs. The compositor handles no message that asks it to stop; it ends when its process is ended.

## Invariants

- The compositor serves one output and one seat; every window is on that output.
- The server and every client's state change only on the executor's thread.
- A part that the compositor started has its roles from its manifest and never from what it asks.
- The compositor writes no system file.
- In greeter mode no app that the compositor did not start is served.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The program ends with status 1 | No seat, no Vulkan, no executor, no launcher or no directory | The session manager sees the process end | The session manager decides |
| A client breaks the protocol | See [the protocol page](protocols.md) | The connection is closed | The client reconnects |
| A client leaves its events unread | More than 4 MiB or 1024 handles queued | The connection is closed | The client reads |
| The keyboard file is invalid | A bad key or value | The line and column are logged, and the library's defaults are used | Correct the file |
| `displays.yaml` is invalid | A bad key or value | Logged; no settings | Correct the file, and add the display again |
| A mode fails | The first commit with it is refused | The next mode of the list is tried | None needed |
| The display is lost | The commit fails with the peer closed | The pointer loses its surface; the output waits for the seat to add the display again | The session manager adds it |
| A drawing error | The renderer fails | An error line, and a new frame at once | None |
| A part cannot stay up | More than 5 restarts in 60 seconds | An error is logged and the part's roles stay unserved | Fix the part |

## Security considerations

The compositor decides who sees which global, who may take a layer above the windows, and who may bring a window to the front (see [the protocol page](protocols.md) and [windows](windows.md)). A client's identity is the app ID that the session manager forwarded, which the client cannot change; a component's roles come from its package's manifest. The Settings app is recognized only by its app ID, so only the app with that ID may change the shell and theme settings. The user's three files are the only things that the compositor writes, and the write goes through a temporary file and a rename.
