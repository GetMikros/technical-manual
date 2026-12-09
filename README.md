# Mikros technical manual

The technical and implementation manual of Mikros, written as a book of Markdown pages. It describes systems, interfaces, behavior and failure modes in detail and is the source of truth for how Mikros works. What is on `main` is in force. It does not describe user interface or user experience.

Read [`book/manuals.md`](book/manuals.md) first. It has the rules for writing and changing pages.

## Layout

| Path | Holds |
|---|---|
| `book/` | The manual: Markdown pages in parts. `book/SUMMARY.md` is the table of contents. |
| `templates/` | `concept.md` and `reference.md`, the templates for the two kinds of page, and `implementation-AGENTS.md` for implementation repositories. |
| `tools/` | `check.mjs`, which checks the structure of the book. It is plain Node with no dependencies of its own; its diagram check uses the site's `mermaid` and `jsdom`, so run `npm run setup` first. |
| `site/` | The Astro and Starlight project that builds the book into a static site with search. |
| `AGENTS.md` | The rules for AI agents that work in this repository. |

## Use

```bash
npm run setup     # install the site's dependencies, once
npm run check     # check the structure of every page
npm run dev       # serve the site on 127.0.0.1:4321 with reload (search works only in a build)
npm run build     # check, then build the site into site/dist with search
npm run preview   # serve site/dist
```

## Changing the manual

Change the manual first, by pull request, and then implement it. Settle every question before the pull request, because pages leave nothing open. A human decides when the pull request is merged, and merging puts the change in force.

## Using the manual from an implementation repository

Add this repository as the submodule `manual/` and copy `templates/implementation-AGENTS.md` to the root of the implementation repository as `AGENTS.md`, with a `CLAUDE.md` that contains `@AGENTS.md`. Code may name a page in a comment as `[manual: kernel/ipc]`.

## Building the site

`npm run build` writes the static site, with its search index, to `site/dist`. `.github/workflows/manual.yml` checks the book and builds the site on every pull request and on every push to `main`. It does not host or deploy the site.

## License

GNU General Public License, version 3 or (at your option) any later version. See [LICENSE](LICENSE). The file `templates/implementation-AGENTS.md` is an exception: it is meant to be copied into other repositories, and anyone may use, copy, modify and distribute it, in whole or in part, without restriction.
