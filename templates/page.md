---
title: <Title, unique in the book>
description: <One sentence of at most 200 characters.>
---

<!-- Keep only the sections that apply, in this order, and delete this comment. The rules are in book/manuals.md. -->

## Overview

<What it is, what it owns, what it depends on. At most 12 lines.>

## API

<The interface: operations with exact types, sizes, ranges and limits; the error each returns and when; atomicity, ordering, blocking.>

## Behavior

<How it works: the concepts and who owns which state, state machines, sequences, hot paths and limits.>

```mermaid
flowchart TD
    A["Start"] --> B{"Check"}
    B -- "ok" --> C["Done"]
    B -- "fails" --> D["The failing branch, drawn"]
```

## Implementation

<Data structures and invariants, algorithms, lock and ordering rules, resource budgets, crate or module names. No line numbers.>

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| <what fails> | <why> | <what the system does> | <how it recovers> |

## Considerations

**<Decision>.** <Alternatives rejected and why.>

## Future

- **<What is deferred>**: not built. Trigger: <the condition that gets it built>.
