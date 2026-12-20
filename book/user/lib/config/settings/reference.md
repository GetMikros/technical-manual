---
title: Settings client C interface
description: The C functions, types and constants of the settings client library, with the values they return, the status codes, and the limits of texts and lists.
---

## Overview

The header `mikros/settings_client.h` gives C programs the settings of the app they run in, on the connection that [the library](index.md) keeps for the process. The library opens it on the first call, with the process's app ID, and keeps one handle for the process. A read function never fails: it returns the fallback that the caller passes. A change function returns a status, and waits for the service's reply at most 5 seconds. The first call of any kind opens the connection, which waits at most 5 seconds more, so even a read can wait that long once. The comments of the header and of the source that say a read never blocks are out of date. A service that refuses the app is asked again by each call, and each of them can wait that long.

## Operations

### Reads

| Function | Returns |
|---|---|
| `mikros_settings_get_bool(key, fallback)` | The boolean value, or the fallback when the key has no value of that type or any problem arises |
| `mikros_settings_get_int(key, fallback)` | The integer, or the fallback |
| `mikros_settings_get_number(key, fallback)` | The number, or an integer converted to a number, or the fallback |
| `mikros_settings_get_text(key, fallback, buffer, size)` | The length in bytes, without a `NUL`, of the text, or of the fallback (empty for a null fallback). Writes at most `size - 1` bytes and a `NUL`; the cut is at a byte, which can end a character in the middle. |
| `mikros_settings_get_list(key, fallback, fallback_count, buffer, size, count)` | The bytes that the whole list needs, each item with its `NUL`; stores the number of all the items in `*count` when it is not null. It writes each item that fits in the buffer at its place in the whole list, and does not stop at the first one that does not fit, so a short later item can be written after a long earlier one that was left out. A null item of the fallback is skipped. |

### Changes

Each of these waits for the service's reply for at most 5 seconds and returns `UNAVAILABLE` when there is no handle or no reply, and `NOT_ALLOWED` when the service refused the app on the first connection. A null key gives `UNKNOWN_KEY`.

| Function | Behavior |
|---|---|
| `mikros_settings_set_bool`, `_set_int`, `_set_number` | A durable change of one key |
| `mikros_settings_set_text(key, value)` | A null value gives `INVALID_VALUE` |
| `mikros_settings_set_list(key, items, count)` | A null item gives `INVALID_VALUE`; a list that fails the check of the setting, more than 16 items among others, is refused as `INVALID_VALUE` |
| `mikros_settings_reset(key)` | Removes the user's stored value, so that the default shows |

### Watches

`mikros_settings_watch(key, trampoline, function, context, &watch)` registers a function for a key and returns a status; a null key gives `UNKNOWN_KEY`, and the number of the watch is stored in `*watch` when it is not null. The calls come from the library's thread with the value: a text and the items of a list are copies ended by a `NUL`, with any `NUL` inside them removed. `mikros_settings_unwatch(watch)` gives `UNKNOWN_KEY` for a number that is not known, and otherwise waits until the function is not running on another thread; a watch may stop itself.

## Types

| Name | Value | Meaning |
|---|---|---|
| `mikros_settings_status_t` | `int32_t` | `OK` 0, `UNKNOWN_KEY` 1, `INVALID_VALUE` 2, `NOT_ALLOWED` 3, `DENIED` 4, `NO_SPACE` 5, `UNAVAILABLE` 6, `NO_RESOURCES` 7 |
| `mikros_settings_origin_t` | `int32_t` | `INITIAL` 1, `SELF` 2, `OTHER` 3 |
| `mikros_settings_watch_t` | `uint64_t` | The number of a watch |
| `mikros_settings_value_t` | A structure | `int32_t kind`, `bool boolean`, `int64_t integer`, `double number`, `const char *text`, `const char *const *items`, `size_t count` |
| `mikros_settings_trampoline_t` | A function | `void (*)(const value_t *, origin_t, void (*function)(void), void *context)` |

The kinds of a value are `BOOL` 1, `INT` 2, `NUMBER` 3, `TEXT` 4 and `LIST` 5. A text has at most 1024 bytes, a list at most 16 items of at most 64 bytes, and `LIST_BYTES` is 16 times 65, the room for a list with the `NUL` of each item.

## Errors

The status of an operation is the error of the library: `UNKNOWN_KEY` for a key that the schema does not declare, `INVALID_VALUE` for a value that fails its schema, `NOT_ALLOWED` when the app may not change it, `NO_SPACE` when the service cannot store it, `UNAVAILABLE` without a connection or a reply in time, and `NO_RESOURCES` for too many changes at once or too many values. `DENIED` is in the header and the library does not produce it.
