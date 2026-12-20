---
title: Wayland wire, keymap and cursor theme libraries
description: The libraries for the graphical session. This page covers the Wayland message format that clients speak over a channel, the keyboard map wrapper, and the cursor theme file with its rasterizer.
---

## Overview

Three libraries serve the graphical session. `mikros-wlwire` reads and writes the messages that a Wayland client exchanges with the compositor over a channel; the compositor has a reader and writer of its own and does not use the library. `mikros-xkb` wraps the keyboard map library `xkbcommon`, which turns key presses into symbols and text. `mikros-curpack` reads and writes the cursor theme file, `.curpack`, and rasterizes a cursor's frame. They use the standard library; `mikros-xkb` links the `xkbcommon` port, which the build tool makes before the programs that use it.

The page depends on [the compositor](../../programs/compositor/index.md) and [the seats](../../services/sessionmgr/seats.md) for what they do with these formats. The settings app and the files app use `wlwire`, the compositor and the console use `xkb`, and the compositor and the build tool use `curpack`.

## Wayland messages: wlwire

A channel message holds one or more Wayland messages. All integers are in the byte order of the machine. A message has an 8-byte header and arguments in whole words of 4 bytes.

| Offset | Size | Field |
|---|---|---|
| 0 | 4 | The object that the message is for |
| 4 | 4 | The size of the whole message in the high 16 bits, and the opcode in the low 16 |

A size must be at least 8, a multiple of 4, and not more than the bytes that are left. `parse(bytes)` returns the messages of one channel message, each with its object, its opcode and the bytes of its arguments, and gives `Short` for bytes that end inside a header and for a size that breaks the rules. The arguments are read with `Args`: `uint()` reads a word, and `string()` reads a length that counts the string's end, then the string padded to a whole word; a string with no end, of length 0, or that is not UTF-8 gives `String`, and a read past the end `Short`.

`Out` holds the bytes and the handles of the messages to send. A handle, such as the `fd` argument of Wayland, is put in a list beside the bytes, in order, and the bytes hold no word for it. `Out::message(object, opcode, writer)` appends a message: the writer adds words with `uint`, strings with `string` (the length with the end, the bytes, and zeros to a whole word) and handles with `handle`, and the size is filled in at the end.

The library knows the object `DISPLAY` (1) that every connection has, the requests of `wl_display` (`SYNC` 0, `GET_REGISTRY` 1) and its event `ERROR` (0), and the request `BIND` (0) and the event `GLOBAL` (0) of `wl_registry`. `get_registry(out, id)` writes the request that makes the registry, and `bind(out, registry, name, interface, version, id)` writes the bind of a global.

## Keyboard maps: xkb

`Keymap::new(names)` compiles the keymap of the rules `evdev`, with the model, the layout, the variant and the options of `Names`, which come from the keys of `/system/config/keyboard.yaml`, and gives nothing when `xkbcommon` ([the port](../../ports/input.md#xkbcommon)) cannot. A `Keymap` holds the context, the keymap and the state of the modifiers.

| Function | Behavior |
|---|---|
| `update(code, pressed)` | Takes in a press or a release of an evdev key code, which it offsets by 8 for xkb, and tells whether the modifiers or the layout changed |
| `modifiers()` | The depressed, latched and locked modifiers and the layout in effect, as `wl_keyboard.modifiers` gives them |
| `keysym(code)` | The symbol of the key with the current modifiers |
| `text(code)` | The text of the key with the current modifiers, at most 63 bytes; empty when it is not valid UTF-8 |
| `repeats(code)` | Whether the key repeats while held |
| `modifier(name)` | Whether the modifier of that name is active |
| `text_v1()` | The keymap in the xkb text format, version 1, ending with a zero byte, or nothing when `xkbcommon` cannot write it |

## Cursor themes: curpack

A `.curpack` file holds the cursors of a theme, each with a name, a hotspot and frames of vector paths. The build tool writes it from SVG sources, and the compositor reads it and rasterizes a frame. The file is little-endian and read from the front.

| Part | Fields |
|---|---|
| The file | The magic `CURPACK` and a zero byte; the version as 2 bytes (1); the size in theme units across a cursor, 2 bytes; the number of cursors, 2 bytes; the cursors |
| A cursor | The length of the name as 1 byte; the name; the hotspot as two 4-byte floats; the number of frames, 2 bytes; the frames |
| A frame | The duration in milliseconds, 4 bytes; the number of paths, 2 bytes; the paths |
| A path | A kind byte whose bit 0 says a fill and bit 1 a stroke; for a fill, the rule (0 non-zero, 1 even-odd) and a paint; for a stroke, the width as a float, the join (0 miter, 1 round, 2 bevel), the cap (0 butt, 1 round, 2 square), the miter limit as a float, and a paint; then the number of verbs as 4 bytes, the verbs as bytes (0 move, 1 line, 2 quadratic, 3 cubic, 4 close), the number of points as 4 bytes, and the points as pairs of floats |
| A paint | 0 and four bytes of colour; or 1 and a linear gradient: the start and end points, the spread (0 pad, 1 reflect, 2 repeat), a transform of six floats and the stops; or 2 and a radial gradient: the centre, the radius, the focal point, the spread, the transform and the stops |
| The stops | The count as 1 byte, then for each an offset as a float and four bytes of colour |

The verbs take 1, 1, 2, 3 and 0 points. The colours are not premultiplied. A gradient's transform is `[a, b, c, d, e, f]` of `x' = a x + c y + e` and `y' = b x + d y + f`.

`Pack::parse(bytes)` reads a file and gives an error for a wrong magic, a version other than 1, a file that ends inside a record (`Truncated`), bytes after the last cursor, a value that is out of its range (`Invalid` with what it is), a theme with no cursor `default`, and a name twice. `to_bytes` writes a file after the same checks. The limits are 256 cursors, 1 to 256 frames to a cursor, a name of 1 to 64 bytes that is UTF-8, and 1 to 32 stops to a gradient. A path with no verbs and no points is accepted. A theme size of 0, a path that is neither filled nor stroked, one that does not start with a move, one whose points do not match its verbs, a number that is not finite, a stroke whose width is not above 0 or whose miter limit is under 1, a radial gradient whose radius is not above 0, and stops whose offsets are not within 0 to 1 and in order are refused.

`cursor(name)` finds a cursor and `cursor_or_default(name)` falls back to `default`. `rasterize(cursor, frame, size)` draws frame `frame` of a cursor `size` pixels across and gives an `Image`: its size, its premultiplied pixels as `0xAARRGGBB` row by row, and the hotspot in pixels. It gives nothing for a frame that the cursor lacks and for a size of 0.

## Invariants

- A `.curpack` that `parse` returns has a cursor named `default`, and no two cursors with the same name.
- A message that `parse` returns lies inside the bytes it was given.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A message is cut short | A header or a size that does not fit | `Short`, and no message of that channel message is returned | Close the connection |
| A string is bad | No end, length 0 or not UTF-8 | `String` | Close the connection |
| The keymap is refused | `xkbcommon` cannot compile the names | `Keymap::new` gives nothing | Use other names |
| A theme is refused | A rule of the file is broken | An error that says what | Make the theme again |
