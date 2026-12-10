---
title: <Title, unique in the book>
description: <What the page covers, in one or two sentences of at most 200 characters.>
---

<!-- A concept page: folder/index.md. Keep only the sections that apply, in this order, and delete this comment. The rules are in book/manuals.md. -->

## Overview

<What it is, what it owns, what it depends on. At most 12 lines.>

## Model

<The concepts, their names, and which component owns which state.>

## Behavior

<How it works: ordering, state machines, sequences. Draw the failing branches.>

```mermaid
flowchart TD
    A["Start"] --> B["Outcome"]
    A -- "fails" --> C["The failing branch, drawn"]
```

## Implementation

<Data structures, lock and ordering rules, resource budgets, module names. No line numbers.>

## Invariants

<What always holds, including what is deliberately absent.>

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| <what fails> | <why> | <what the system does> | <how it recovers> |

## Performance

<Hot paths: messages, copies and context switches on each. Limits.>

## Security considerations

<What a caller or an attacker can do, and what stops it.>

## Considerations

**<Decision>.** <Alternatives rejected and why.>

## Future

- **<What is deferred>**: not built. Trigger: <the condition that gets it built>.
