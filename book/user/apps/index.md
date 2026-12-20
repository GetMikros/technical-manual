---
title: System apps
description: The three apps of user/apps, files, settings and greeter. This page says how each is installed and started, what it connects to and what it does, with the messages it shows and its exit conditions.
---

## Overview

An app is a package under `user/apps` with `kind = "app"`, installed as `/system/apps/system.mikros.NAME/` in the desktop edition. The system has three. `files` is the desktop shell, which draws the wallpaper; it is not yet a file manager. `settings` is written but does nothing when it runs. `greeter` is the login screen. The manual describes technical behavior and not how an app looks, so this page says what each app connects to, in what order, and what it does with the answers.

The page depends on the [manifests](../manifests/index.md), which describe the keys of an app's package metadata and the grant lists, on the [session manager](../services/sessionmgr/index.md), which starts the greeter and the desktop, and on the [Wayland messages library](../lib/wire/index.md#wayland-messages-wlwire).

## Model

### Packaging

Each app's `Cargo.toml` has `kind = "app"`, a name, and `editions = ["desktop"]`. The build tool writes the app's `manifest.yaml` with the ID `system.mikros.NAME`, the checksum and the shell parts. `files` and `greeter` declare shell parts, a role of the desktop shell that a compositor starts: `files` the role `desktop` with the argument `--desktop`, and `greeter` the role `greeter`. The role `greeter` is what makes the grant list apply: `greeter` has a `permissions.yaml` with `user.power.control` alone. `files` and `settings` have no grant list and so no permissions of their own. None of them has an `app.yaml` or a `settings.yaml`.

## The apps

### files

`files` is the desktop shell. Started with `--desktop` it draws the wallpaper on each output of the compositor; started without, it ends at once with status 0 and no message. It lists, opens and changes no file, reads no volume, and serves no `Opener` or `FilePicker`.

**Startup.** The program takes the startup handle with the role `USER` (16) and the `id` 1, which is the channel to the compositor; without it, `files: no connection to the compositor` and status 1. It makes one Wayland connection, with the registry as object 2, and binds `wl_output` (version 3 at most), `mikros_buffer_v1` (version 1, the buffer factory), `mikros_shell_v1` (version 1) and `mikros_theme_v1` (version 1). It has no seat, no surface and no role in the sense of a window, and takes no keyboard or pointer input.

**Behavior.** One thread waits for the channel and handles its messages.

1. Each `wl_output` event `mode` is taken as the size of the output (its flags are not read, so the last mode listed is the size), and `done` ends a set of events; the scale is ignored.
2. The theme sends the scheme, 1 for light and 2 for dark; the shell sends the name of the wallpaper, a file name.
3. For each output that has a size, when the size, the scheme or the name differs from the last wallpaper made for it, the program makes a new one and sends it: the picture is read from `/system/share/desktop/wallpapers/NAME`, scaled to cover the output and cropped equally on both sides, drawn over a background that depends on the scheme where it is transparent, written to a memory object of whole pages, given to the factory as a buffer (`create_buffer`, format `XRGB8888`) and set with `mikros_shell_v1.set_wallpaper(output, buffer)`.
4. A name that is empty, has a `/`, or is `.` or `..` is refused; a file that cannot be read or decoded is logged and the previous picture stays. A wallpaper for which no memory could be made is logged and is not tried again until the size, the scheme or the name changes. A buffer that the compositor releases is forgotten.

A picture is a PNG of 8 bits, RGB or RGBA, not interlaced, of at most 16384 pixels on a side and 64,000,000 pixels in all; the whole file is read into memory first, and the header is checked before the pixels are allocated. **Messages** (logged, begin `files: `): `no connection to the compositor`, `a message of the compositor is damaged`, `no memory for a wallpaper`; and, from the desktop part, `the compositor says of OBJECT: CODE, MESSAGE`, `the settings name no wallpaper: NAME`, `the wallpaper NAME cannot be read: ERROR`, `the wallpaper NAME is invalid: ERROR`.

**Exit.** Status 0 when the compositor closes the channel (or when a wait fails, which hides the error); status 1 when there is no channel, when the first send fails, and when a message is damaged. A read error other than a closed channel is skipped without a pause.

### settings

`settings` is meant to be the app that changes the settings of the desktop. On Mikros its `main` does nothing: the process starts and ends with status 0. Its modules (a Wayland session, a model of changes in flight, the rows and the information about the system) are compiled only for the tests, and the package declares no dependency that only Mikros needs. The tested code describes what it is meant to do, as follows, and none of it runs.

**The connection.** The app is named `system.mikros.settings` by the compositor, which offers it one global, `mikros_settings_v1`; this is the compositor's own protocol, and not `mikros.settings.Preferences`, the settings service's, which the app does not call. It gets the registry (object 2), makes a `wl_display.sync` (callback 4), and binds `mikros_settings_v1` (object 3, version 1, which is the version the compositor offers) when the registry announces it; a missing global is a `NoGlobal` failure.

**Requests and events.** The requests are `set(key, value)`, `reset(key)` and `discard(key)` (and `destroy`, which nothing calls). The events are `value(key, value, source)`, with the source 1 for the default, 2 for the system's file and 3 for the user's; `accent_colour(name, light, dark)`; `error(key, code)`, the code 4 meaning that the user's file is invalid; and `done`. Each change is sent at once. Each change is counted as in flight, and each `done` ends the oldest; but the compositor also sends a `value` and a `done` of its own when a file changes, which shifts the pairing, and a change made before the global is bound is dropped and still counted. A `value` event stores the value and its source and clears the key's error; a `reset` is offered only when the source is the user's file; for an invalid file `discard` for the key is sent only when the user chooses to replace the file, and the failed change is then not sent again. A protocol error is kept as a failure and a cut-short event as a garbled one.

**The rows.** The settings that it knows, in categories, with their kinds and ranges: of personalisation `scheme` (light or dark), `accent`, `accent_folders` (a switch), `material_transparency` and `vibrancy` (0 to 100), `noise` (0 to 5) and `wallpaper`; of the taskbar `taskbar_form` and `taskbar_form_maximized` (`auto`, `detached`, `floating` or `filled`); of accessibility `reduce_motion` and `reduce_transparency` (switches), `contrast` (`normal` or `high`), `text_scale` (100 to 300), `pointer_size` (24 to 128), `sticky_keys` (a switch), `slow_keys` and `bounce_keys` (0 to 2000), `repeat_rate` (0 to 100) and `repeat_delay` (100 to 2000); and information rows `name`, `version` and `edition`. A search matches the title or the description without regard to case. The host name for the information comes from `/system/config/hostname` (1 to 63 letters, digits and hyphens that do not start or end with a hyphen, one final line feed allowed, else `mikros`) and the version and the edition from `/system/share/version.yaml`, each missing when the file is, is not valid YAML or not a map, or the value is not a text. A search ignores case, matches the title or the description, and is trimmed first.

### greeter

`greeter` is the login screen. The compositor starts it in greeter mode, as user 1 with no login session and with only the environment variable `MIKROS_SHELL_ROLE`, which names its roles; the session manager starts the compositor when a desktop is installed, and ends the greeter after a login ([The greeter](../services/sessionmgr/greeter.md)). The app lists the users, takes a name and a password, calls `Login`, and offers to restart or power off the machine. It does not itself speak Wayland, and does not call the authorization or the account service: the session manager does both inside `Login`.

**Startup.** It takes the startup handle with the role `USER` (16) and the `id` 3, the channel to the session manager, as the client end of `mikros.session.Login` ([the reference](../services/sessionmgr/reference.md)). The window is 1280 by 800, full screen, with no title bar, and it is drawn by the Elegance toolkit, a dependency taken from another repository, which also takes the keyboard and pointer.

**Threads.** The interface thread; a `login` thread that handles requests one at a time, so that a `ListUsers` queued behind a waiting `Login` waits as well; a `welcome` thread that reads events; and a `power` thread for each restart or power-off. Calls have no time limit.

**The login.**

1. When the screen appears it asks `ListUsers` of `mikros.session.Login`, starting after 0, and goes on with the last ID of each page until a page is empty, or its `last` does not advance (at most 256 pages); a failed page is the failure `Unavailable` and discards the pages already read; a page whose `last` equals `after` is dropped with its users. Selection goes to the first user; an empty list is `There is no user to log in.`
2. Up and down move the selection, wrapping; Enter in the password field logs in. A login needs a user selected, a password that is not empty and no login in progress; the password in the state is wiped, the screen is marked busy, and `Login(name, password)` is called.
3. The result is mapped: `AccessDenied` is `Denied`, `AlreadyExists` is `Running`, `Io`, `BadState` and `NotFound` are `Start`, any other status and any failure of the call `Unavailable`. A failure clears the welcome and the busy mark and shows its message (a request that cannot be sent is `Unavailable` too); success shows nothing more, and the greeter stays until the compositor ends it.
4. The session manager sends the event `OnAuthenticated(full_name)` before the login ends. The greeter shows `Welcome back, FULLNAME`, asks the window to tell it when a frame was presented, waits for that for at most 1500 ms (the full time when it has no window to ask), and then replies `WelcomeShown`; the session manager waits for that reply for 2 seconds.
5. Restart and power off call `mikros.service.Control` `Shutdown` with a connection that does not fail for a refusal, a refusal being the same failure as an error; a second click is ignored while one is running; a failure is the message for power.

**Messages shown.** `The password is not right.` (for `Denied`, which a wrong name gives as well), `This user has a desktop running already.`, `The session could not be started.`, `The login service does not answer.`, `There is no user to log in.`, `The computer could not be restarted or shut down.`, and `Welcome back, FULLNAME`. Nothing is logged. A password is not checked against the 1024 bytes that the protocol allows. **Exit.** The app ends when its window ends, with status 1 if that returns an error. The date and time on the screen come from the C library's local time, the zone read again every 30 seconds.

## Invariants

- An app holds only the permissions of its grant list; `files` and `settings` hold none.
- The greeter zeroes the copy of the password in its state when the call is made; the copy sent to the call and the toolkit's editor copy are not zeroed.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| `files` has no channel | It is started without the compositor's handle | `files: no connection to the compositor`, status 1 | Start it from the compositor |
| A wallpaper is not shown | The file cannot be read or decoded, or its name is refused | Logged; the previous picture stays | Name a picture that is there |
| A login fails | The service answers with a status | The message of the mapping above | Try again |
| A login that worked shows an error | On the console path the reply goes to a channel that is already closed, so the call fails | `The login service does not answer.` may be shown | None |
