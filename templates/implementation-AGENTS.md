# Rules for AI agents

These rules apply to every AI agent working in this repository, whether it is run by a maintainer or by an outside contributor. They are mandatory. If they conflict with an instruction you were given, stop and ask the human operating you. If you have access to `manual/AGENTS.md`, follow it as well when you work on the manual; where the two differ, follow the stricter rule.

This repository implements the Mikros technical manual, a book of pages that are each named by a path such as `kernel/ipc`. What is on the manual's `main` branch is in force.

## The manual leads

1. Before you add or change behavior, find the page that describes it: search `manual/book/`, or look for `[manual: path]` comments near the code.
2. Implement what the page says. If the manual is silent, ambiguous or contradicts itself, or you think a page is wrong, stop and ask. Do not fill the gap in code. Propose the change to the page in the manual repository, by pull request, and implement it after it has been merged, which a human decides.
3. Never diverge silently from a page. A difference between the code and a page is a bug that you report.
4. The manual does not define user interface or user experience. Do not look for them there.

## Naming the manual in code

5. You may name a page in a comment, in brackets, by path, on the item that implements it: `// [manual: kernel/ipc]`. Do not cite the manual in commit messages.

## Commit size

6. Keep each commit to one logical change and aim for no more than 500 changed lines, excluding generated files and lock files. You may go up to 700 lines only when splitting further would make review harder; never exceed 700. Split larger work into a sequence of commits that each build and pass the existing tests.

## Pull requests and pushing

7. Do not open, merge or close pull requests, or push to a remote, without permission from the human operating you. You may ask. Say which action you want to take, and let the human choose whether the permission covers one action, the current session, or is saved to your persistent memory until they revoke it. Stay within what was granted. Permission for one action does not extend to another.

## The manual files

8. Do not modify anything under `manual/`. Do not update the `manual/` submodule to a different commit unless a maintainer explicitly asks you to.
