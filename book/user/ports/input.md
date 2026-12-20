---
title: Input, fonts and time zones ports
description: The ports xkbcommon, xkeyboard-config, freetype, dejavu and tzdata. The keyboard map library and its data, the font rasterizer, the system fonts, and the time zone database compiled into zone files.
---

## Overview

Five ports give the system its keyboard layouts, its fonts and its time zones. `xkbcommon` turns key presses into symbols and text with the layouts that `xkeyboard-config` holds as data. `freetype` rasterizes fonts and `dejavu` is the system fonts. `tzdata` is the time zone database, compiled into zone files. All are in every edition. The page depends on [the ports chapter](index.md), on [the graphics session libraries](../lib/wire/index.md#keyboard-maps-xkb), whose `mikros-xkb` wraps `libxkbcommon`, and on [the time service](../services/timesvc/index.md) and the [C library's time zone](runtime.md), which read the zone files.

## xkbcommon

The port is libxkbcommon 1.13.2, built with Meson with its X11 and Wayland tools and its keyboard registry library switched off (the registry needs libxml2, which Mikros does not have), and without its documentation and shell completions. It produces `libxkbcommon.dlib`, with its headers and `xkbcommon.pc`, in the sysroot, and the library in every image; the program `xkbcli` is built and checked, not installed. The console and the compositor link it through `mikros-xkb`, and SDL3 links it.

The library looks for keyboard maps in its default folder, `/system/share/X11/xkb`, and in two folders of extensions that it would otherwise derive only from an installed `xkeyboard-config`: `/system/share/X11/xkb.d` (versioned) and `/system/share/xkeyboard-config.d` (unversioned). The build gives it these folders as options. It also gives the tests' data folder on Mikros, `/system/share/xkbcommon-tests/test/data`, which is below the port's test source.

### The patches

**0001, the test data folder.** A Meson option `test-data-dir`, a string that is empty by default, names the folder that the tests read `test/data` from when they run; when it is empty the folder is `test/data` in the source, as before. The port gives it the path above.

**0002, no merge-mode tests.** The tests of the merge modes are optional and generated on the build host when its Python has `jinja2`. Mikros leaves them out whatever the host has, so that the test suite is the same everywhere.

### The tests

`xkbcommon` is the one port whose tests xtask runs: its `[tests]` table names `test/data`, and a file `tests.txt` in the port says what each test of its suite is expected to do on Mikros. A line is a test's name and `pass`, `host` (it passes on the build host instead), `expected-fail` (it fails until something is there) or `excluded` (it is not run); the last two also carry the reason. The test runner is part of a boot image of its own; it runs a test with ten times the time that Meson gives it, since it may run emulated.

## xkeyboard-config

The port is xkeyboard-config 2.48, the data that `xkbcommon` compiles layouts from, without the translations of the layout descriptions (`nls=false`). It is built with Meson, and xtask checks that `rules/evdev`, `symbols/us` and `keycodes/evdev` are in its installed `share/xkeyboard-config-2`. The files are in the system image under `share/X11/xkb`, which is the library's default folder. The file `COPYING` of the project is in the port directory.

## freetype

The port is FreeType 2.15.0, which rasterizes the system fonts. It is built with Meson with its own zlib for compressed fonts and without Brotli, bzip2, HarfBuzz and libpng, and without its tests, which need fonts that it does not ship. xtask checks that `libfreetype.dlib` is made, with that soname; the library is in every image, and the console's build uses it. The port directory holds the project's license files, `FTL.TXT`, `LICENSE.TXT` and `ZLIB-LICENSE.txt`.

## dejavu

The port is the DejaVu fonts, version 2.37, the system fonts. Its archive is a `.tar.bz2`, which xtask unpacks with the host's `tar`, and xtask copies four files into the image at `share/fonts/dejavu`: `DejaVuSans.ttf`, `DejaVuSans-Bold.ttf`, `DejaVuSansMono.ttf` and `DejaVuSansMono-Bold.ttf`, with the archive's `LICENSE`. It also copies the repository's `fonts.conf` to `share/fonts/fonts.conf`. All are in every edition.

## tzdata

The port is the time zone database, release 2026f. Its archive has no folder of its own, so xtask unpacks it into a folder named for the release. The host's `zic` compiles the ten source files into zone files in the fat format, under `zoneinfo`, which are installed in the image at `share/zoneinfo`, in every edition. The C library reads a zone from `/system/share/zoneinfo/NAME` ([the patch on the time zone](runtime.md#the-musl-patches)), and the FAT and exFAT drivers read the folder, with the right to read only, for the local times of a volume. The port directory holds the database's `LICENSE`.

## Invariants

- The keyboard maps, the fonts and the zone files are data in the image; no program has them built in.
- The folders that `libxkbcommon` is built with are the folders that the image installs the data in.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A layout is not found | The data is not in `/system/share/X11/xkb` | `xkbcommon` fails to compile the keymap | Install the data |
| The zone files cannot be made | The host has no `zic` | The step fails with a message that names the package that has it | Install the package |
| A test of `xkbcommon` fails unexpectedly | Its result differs from `tests.txt` | The runner reports it | Change the expectation, or the code |

## Security considerations

A keymap, a font and a zone file are parsed by libraries that a program links. The fonts and the keyboard data are the ports' own files, installed by the system; the zone name that the C library uses comes from the time service, which refuses a name that is empty, absolute, has a part equal to `.` or `..`, or has a character other than letters, digits, `_`, `-`, `+`, `.` and `/`.
