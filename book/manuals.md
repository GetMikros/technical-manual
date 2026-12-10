---
title: Manuals
description: How the manual is organized, how a page is laid out and written, and how a change gets in.
---

## Overview

The manual is a book of Markdown pages in `book/`, built into a searchable static site. What is on `main` is in force. A page describes a system as it is meant to work, and the [Roadmap](roadmap/index.md) says whether it is built. The manual covers technical behavior and does not define user interface or user experience.

## Two kinds of page

A system has a **concept page**, which explains how it works and how it fails, and a **reference page**, which lists every operation as a fixed card. They live in one folder: `kernel/channel/index.md` is the concept page and `kernel/channel/reference.md` is the reference page. A page named `reference.md` is a reference page, and every other page is a concept page. A subject without operations, layouts, limits, constants or error codes has only a concept page. A subject with layouts, limits, constants or error codes but no operations has a reference page with only the sections that apply, for example `Overview` and `Types`. A subject with few operations may put `## Operations` after `## Model` on its concept page.

A page starts with `## Overview` of at most 12 lines, and then has only the sections that apply to its subject, in the order below. It leaves out a section that does not apply and never fills it with a sentence that says it is empty. A page may add sections of other names between them.

| Concept page section | Holds |
|---|---|
| Overview | What it is, what it owns, what it depends on. |
| Model | The concepts, their names, and which component owns which state. |
| Operations | The operations as cards, on a concept page whose subject has few of them. The cards are described below. |
| Behavior | How it works: ordering, state machines, and sequences as mermaid diagrams with the failing branches drawn. |
| Implementation | Data structures, lock and ordering rules, resource budgets, module names. No line numbers. |
| Invariants | What always holds, including what is deliberately absent. |
| Failure modes | A table with the columns `Failure`, `Cause`, `Effect`, `Recovery`: the cause, the effect across operations, and the recovery. The exact state after each call is only in the `Error` tables of the reference page. Only for something that can fail. |
| Performance | Hot paths with the messages, copies and context switches on each, and the limits. |
| Security considerations | What a caller or an attacker can do, and what stops it. |
| Considerations | The decisions made, and the alternatives rejected and why. |
| Future | What is deferred. Each entry says `Trigger:` and the condition that gets it built. |

A reference page has `Overview` and then `Operations`, `Types` and `Errors` only when they apply. `Types` holds the limits, constants and layouts, with offsets, sizes and byte order, and `Errors` is only for a page that defines the error codes itself. `Operations` has one `###` heading per operation with this card, and a row or section appears only when it applies:

- The signature in a code block.
- A two-column table with the rows `Parameters` (meaning, and each limit with its value, unit and the error beyond it), `Rights` (the handle rights needed on each handle argument), `Blocks` (whether it waits, and what ends the wait) and `Effects` (what changes: signals, resource charges, who owns handles in transit).
- An `Error` table with the columns `Error`, `Returned when`, `State after`.
- A short example, taken from the implementation and never invented.

## Pages

A page is one Markdown file whose frontmatter is these two lines and nothing else:

```markdown
---
title: Channel
description: What the page covers, in one or two sentences of at most 200 characters.
---
```

- `title` is unique in the book.
- `description` is the intro of the page: one or two sentences that say what the page covers without repeating the title, as a statement of fact. It is also the meta description of the page.
- A frontmatter value is wrapped in double quotes when it contains `: ` or ` #`, when it starts with a character that YAML reads as syntax (a backtick, a bracket, a brace, `&`, `*`, `!`, `|`, `>`, `%`, `@` or `#`, or `-`, `?` or `:` followed by a space), or when it is a number or `true`, `false`, `yes`, `no`, `on`, `off` or `null`. A quoted value ends on its line. The check reports each case.
- Headings start at `##`, do not skip a level and go no deeper than `####`. File and folder names are lowercase kebab-case, and a page has at most 800 lines.
- A link to another page is a relative path: `[Channel](../kernel/channel/index.md#model)`.
- `book/SUMMARY.md` lists every page once and builds the sidebar. Pages before the first `##` part are front pages, a `##` heading is a part, a list item is a chapter, and an item two spaces deeper is a section page. Pages after a `---` line are back pages. A page with section pages is the `index.md` of its own folder. A section page is in the folder of its parent page, or is the `index.md` of a folder directly under it, so a chapter can have groups of section pages, each in its own folder.
- Code that implements a page may name it in a comment, in brackets, by path: `// [manual: kernel/channel]`. Commit messages do not cite the manual.

## Writing

- State facts in the present tense: "The kernel returns `PEER_CLOSED`." A rule for a caller is written as what happens when the caller breaks it. The words `MUST`, `SHOULD` and `MAY` are not used.
- Every limit has its value, its unit and the error returned beyond it. A layout has offsets, sizes and byte order.
- Names of functions, types, constants, fields, files and commands are in code font, spelled as in the implementation.
- Nothing is left open: no `TBD`, no hedges, no open questions. A point that is not decided is left out until it is.
- Every fact is in one page, and other pages link to it. Diagrams are mermaid.

## Changing the manual

The manual changes first, by pull request, and a human decides when it is merged. An agent that finds the manual silent or wrong stops and proposes the page change, and never guesses in code. A design that is not decided stays in the pull request and never becomes a page. `npm run check` checks the structure of the pages, and `npm run build` builds the site. The README has all the commands.

## Future

- **Reference cards generated from and checked against the interface definitions**: not built. Trigger: a generator and a check exist in the Mikros repository for `kernel/syscalls.yaml` and the MIDL files. Until then the cards are written by hand from those definitions.
