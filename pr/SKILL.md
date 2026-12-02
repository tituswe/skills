---
name: pr
description: "Use when writing a PR body."
---

A PR body is read in 30 seconds by someone deciding whether to merge. It holds exactly three sections, written in plain words a non-engineer could follow:

```markdown
## Summary

<1-2 sentences: what changes, and for whom>

## Evidence

**Before:** <screenshot, or one line>
**After:** <screenshot, or one line>

## Merge Danger

**Door:** <one-way or two-way>: <why, in a few words>
**Blast radius:** <small, medium or large>: <who or what it touches>
```

Done when the body matches the template and runs 80 words or fewer, screenshots excluded.

## Summary

Say what changes for the user or the product, in the domain words from `GLOSSARY.md`. Name a file, function or column only when no plain word exists.

## Evidence

- **UI change:** a before and an after screenshot, with the change boxed or highlighted, shown inline in the body. More screens go in a PR comment, linked in one line.
- **Hosting images:** upload with the GitHub CLI's `--attach` flag (`gh pr create`, `gh pr edit` or `gh pr comment`, `gh` 2.99 or newer). Reference each file by its local path, e.g. `![After](./after.png)`, and `gh` swaps in the hosted URL. A link to a tracker, a drive or a local path doesn't count as evidence: the reviewer sees the image on the PR itself. Copies elsewhere (a ticket's attachments) are fine as well, never instead.
- **No UI:** one plain line for each: what happened before, what happens now. Name the one test that proves it, if there is one.

## Merge Danger

- **Door:** two-way when a revert undoes it; one-way when it can't (a migration, a message sent, data deleted).
- **Blast radius:** who or what breaks if this is wrong. Weigh layout shift, API consumers, phones and existing data; write only what applies.

## Style

- Short sentences, one idea each.
- Review notes, file lists, test counts and design live in a PR comment, the ticket or the ADR. The body links there in one line when a reviewer needs them.

## Example

```markdown
## Summary

Adds one shared way to save calendar changes: staff see a Proposal, confirm it, and can undo it. Nothing uses it yet.

## Evidence

**Before:** calendar changes save through separate paths, some unaudited, none undoable.
**After:** `change-apply.test.ts` shows a confirmed Proposal saves every change, records who made it, and undoes cleanly.

## Merge Danger

**Door:** one-way: adds a migration (a new table, two audit columns).
**Blast radius:** small: no screen uses it yet.
```
