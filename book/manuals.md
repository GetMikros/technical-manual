---
title: Manuals
description: How the Mikros technical manual is structured, written, changed and built.
---

## Overview

The manual is a book of Markdown pages in `book/`, built into a searchable static site. What is on `main` is in force. A change is a pull request, and merging it puts the change in force. A design that is not decided yet stays in the pull request and never becomes a page.

A page describes a system as it is meant to work. The [Roadmap](roadmap/index.md) records whether it is built. The manual covers technical behavior and does not define user interface or user experience.

## API

### Pages

A page is one Markdown file whose frontmatter is these two lines and nothing else:

```markdown
---
title: IPC
description: One sentence of at most 200 characters, shown in search results.
---
```

- `title` is unique in the book. A value that contains `: ` or ` #`, or starts with a backtick, a bracket or a quote, is wrapped in double quotes.
- Headings start at `##`, do not skip a level and go no deeper than `####`.
- File and folder names are lowercase kebab-case. A page has at most 800 lines.
- A chapter that outgrows 800 lines becomes a folder: `kernel/ipc.md` becomes `kernel/ipc/index.md` with section pages beside it, and its path `kernel/ipc` stays the same.
- A link to another page is a relative path: `[IPC](../kernel/ipc.md#send)`.

### Sections

A page starts with `## Overview` of at most 12 lines. The other sections come in this order, and a page has one only when it applies:

| Section | Holds |
|---|---|
| Overview | What it is, what it owns, what it depends on. |
| API | The interface: operations with exact types, sizes, ranges and limits; the error each returns and when; atomicity, ordering, blocking. |
| Behavior | How it works: the concepts and who owns which state, state machines, sequences as mermaid diagrams with the failing branches drawn, hot paths and limits. |
| Implementation | Data structures and invariants, algorithms, lock and ordering rules, resource budgets, crate or module names. No line numbers. |
| Failure modes | A table with the columns `Failure`, `Cause`, `Effect`, `Recovery`. |
| Considerations | The decisions made, and the alternatives rejected and why. |
| Future | What is deferred. Each entry says `Trigger:` and the condition that gets it built. |

A section is left out when it does not apply, and is never filled with a sentence that says it is empty. Only something that can fail has `Failure modes`. A page may add sections of other names between these.

### Writing

- State facts in the present tense: "The kernel returns `ERR_PEER_CLOSED`." A rule for a caller is written as what happens when the caller breaks it. The words `MUST`, `SHOULD` and `MAY` are not used.
- Every limit has its value, its unit and the error returned beyond it. A layout has offsets, sizes and byte order.
- Names of functions, types, constants, fields, files and commands are in code font, spelled as in the implementation.
- Nothing is left open: no `TBD`, no hedges, no open questions. A point that is not decided is left out until it is.
- Every fact is in one page, and other pages link to it.
- Diagrams are mermaid. Tables hold lists of things that share columns, and prose holds reasons.

### SUMMARY.md

`book/SUMMARY.md` lists every page once, and the sidebar is built from it.

```markdown
# Mikros technical manual

[Introduction](index.md)

## Kernel

- [IPC](kernel/ipc.md)
- [Memory](kernel/memory/index.md)
  - [Address spaces](kernel/memory/address-spaces.md)

---

[Roadmap](roadmap/index.md)
```

Pages before the first part are front pages, a `##` heading is a part, a list item is a chapter, and an item two spaces deeper is a section page of the chapter above it. Pages after the `---` line are back pages. A page with section pages, whether a chapter or a front or back page, is written as a list item and is the `index.md` of its own folder under `book/`.

### Naming a page in code

Code that implements a page may name it in a comment, in brackets, by path: `// [manual: kernel/ipc]`. It is optional, goes on the item that implements the page, and is found with a text search. Commit messages do not cite the manual. A page path is stable, and when a page moves, a search for the old path finds the comments to update.

## Behavior

The manual changes first, and the code follows. An agent that finds the manual silent or wrong stops and proposes the page change. It never guesses in code. When an implementation and a page disagree, the page is right unless a human says otherwise, and the difference is a bug.

```mermaid
flowchart TD
    A["A page is missing or wrong"] --> B["Settle every question with the human in chat"]
    B --> C["Branch, then edit the pages"]
    C --> D["npm run check and npm run build"]
    D -- "fail" --> C
    D -- "pass" --> E["Pull request with the decisions it makes"]
    E --> F{"CI and human review"}
    F -- "CI fails or changes requested" --> C
    F -- "merged" --> G["The pages are in force and the implementation follows"]
```

A pull request description lists the decisions the change makes and who made each. It lists a divergence when the implementation disagrees with a page.

On a push to `main`, CI checks and builds the site and deploys `site/dist` to GitHub Pages. A pull request is checked and built and nothing is published.

## Implementation

- `tools/book.mjs` reads pages, frontmatter and `SUMMARY.md`. `tools/check.mjs` enforces the structure: frontmatter, headings, section order, the Overview limit, the Failure modes columns, links and anchors, `SUMMARY.md`, the line limit, placeholders, requirement keywords and mermaid syntax. Wording, completeness, whether a section applies, the `Trigger:` of each Future entry and the failing branches of a diagram are the reviewer's job. It is plain Node with no dependencies of its own, and the diagram check loads `mermaid` and `jsdom` from `site/node_modules`, so `npm run setup` comes first.
- `site/` is an Astro project with Starlight. Its collection loads `../book`, the sidebar is built from `SUMMARY.md`, a remark plugin rewrites relative `.md` links to routes, and the mermaid integration is listed before Starlight so that diagrams are drawn and not shown as code. Search is Pagefind, built from the built HTML and run in the browser.
- `.github/workflows/manual.yml` installs `site/`, runs the check and the build, and deploys on a push to `main`.
- `npm run setup` installs the site's dependencies once. `npm run check` runs the check, which exits 1 on problems and prints one `file:line: message` each. `npm run dev` serves the site on `127.0.0.1:4321` with reload, restarts itself when a page is added, removed or renamed or `SUMMARY.md` changes, and has no search, which works only in a build. `npm run build` checks the book and builds the site with its search index into `site/dist`, and `npm run preview` serves that build.

## Considerations

**One state.** Rejected: a status on each page or each requirement. What is on `main` is in force, so a reader never has to ask whether a page applies.

**Paths, not identifiers.** Rejected: numbered documents with numbered requirements. A path such as `kernel/ipc` says what it is.

**One chapter per system, interface first.** Rejected: one document per requirement. Many small documents hide how a system fits together. A chapter gives the interface, then the behavior underneath it.

**Facts, not requirement keywords.** A page says what happens, and a rule for a caller is the result of breaking it.

**Starlight with Pagefind and mermaid.** Rejected: mdBook, which has no frontmatter to validate and weaker search. Starlight is what the Elegance documentation runs. Mermaid renders in the browser and its source is indexed as text.

## Future

- **Images**: not supported. Trigger: the first chapter that needs a figure that mermaid cannot draw.
- **Interface definitions embedded in pages and checked against the implementation**: not built. Trigger: the first protocol page that embeds an interface definition.
