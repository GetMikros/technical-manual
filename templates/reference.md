---
title: <Subject> reference
description: <What the page covers, in one or two sentences of at most 200 characters.>
---

<!-- A reference page: folder/reference.md, beside the concept page index.md. Keep only what applies and delete this comment. The rules are in book/manuals.md. -->

## Overview

<What this lists and who uses it. At most 12 lines.>

## Operations

### `operation_name`

```text
operation_name(argument: Type, ...) -> Status
```

| Field | Value |
|---|---|
| Parameters | <meaning of each argument, and each limit with its value, unit and the error beyond it> |
| Rights | <handle rights needed on each handle argument> |
| Blocks | <whether it waits, and what ends the wait> |
| Effects | <what changes: signals, resource charges, who owns handles in transit> |

| Error | Returned when | State after |
|---|---|---|
| `ERROR_NAME` | <the exact condition> | <what is unchanged or changed> |

<A short example, taken from the implementation.>

## Types

| Name | Value | Meaning |
|---|---|---|
| `LIMIT_NAME` | <value and unit> | <what it limits> |

A layout is a table of offsets, sizes and fields, after a sentence that gives the byte order.

| Offset | Size | Field |
|---|---|---|
| 0 | <size in bytes> | <field> |

## Errors

<Only when this page defines the error codes itself.>
