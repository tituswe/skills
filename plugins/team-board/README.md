# team-board

A Claude Code panel beside the chat that shows your agent team at a glance: who waits on you, what each teammate is doing, and its PR. It reads like Claude Code's own agent view: the same marks, colors and row shape.

```
 booking-app                          1 of 5 merged
 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

 Needs you                                        2
 ✻ abc-497-empty-input                          12m
   Ready to merge                              #392

 ✻ abc-501-date-picker                           9m
   Native date input on mobile, or keep ours?

 Working                                          1
 ✽ abc-479-widget                               31m
   Fixing · running: Run the server tests      #391

 Idle                                             1
 ✻ abc-503-auth-copy                           idle

 Lead
 ✽ lead
   Reviewing #393 · 3 agents

 Done ›                                           1

 Session 56%                         resets 8:10 PM
 Week 40%                        resets Sat 9:00 AM
```

## What it shows

- **Each teammate in two lines** while it works or waits on you: its mark, name and age; then its phase and what it is doing, or what it asks of you, with its PR's number on the right. Color sits on the mark and the PR number alone. An idle teammate with no PR, and a finished one, take one line.
- **The name in view** (whose conversation is on screen) is bold, as in Claude Code's own agent list.
- **Marks**, as agent view draws them: yellow `✻` waits on you, `✽` in Claude's color is working, a dim `✻` is idle. Waiting on you comes first, then working, then idle. Alphabetical within a group.
- **Groups**: Needs you, Working, Idle, Lead and Done, each under a dim title, its count on the right. A two-line row keeps a blank line beside it; one-line rows stack tight.
- **Done teammates** (merged, closed or ended) fold under the `Done ›` title. Press it to show them. A teammate whose conversation is on screen keeps its row.
- **What each is doing now**: `thinking…`, `writing a reply…`, `editing booking.ts`, `running: … · 1m 23s`, `waiting on lead`. Ticket work with no PR yet reads `Coding`; other work shows only what it does.
- **Its PR**, the one its spawn description names (`Look after PR 401`), else matched by the ticket ID in the teammate's name (`abc-479-widget` → a branch or title holding `ABC-479`). Its number is green when CI and the `pr-review` gate pass, yellow while anything waits, fails or conflicts, purple once merged, grey as a draft or closed. Refreshed every 30 s and right after any `gh pr` or `git push`.
- **Its phase**, from the PR: `coding`, `merge conflicts`, `awaiting review`, `in review`, `fixing`, `CI running`, `CI failing`, `ready to merge`, `merged`. A PR with merge conflicts is never ready to merge, and a teammate still working is never shown as waiting on you to merge.
- **Waiting on you**: a real approval dialog, a question (`AskUserQuestion`, in its own words: `Merge #392?`), a PR ready to merge, or the lead's turn ending on a question, shown in its own words. A question from the lead that names a PR (`#392`, `PR 392`) also marks that PR's teammate as waiting on you.
- **The lead**: its own activity and how many subagents it runs (review pillars).
- **The header**: the repo's name and how many teammates' PRs are merged, once one is. It gives way on a short pane so the rows stay in view.
- **Outside a git repo** the panel looks up no PRs and shows no error.
- **Your usage**, at the foot: the current session (5-hour) and this week's (7-day) limits, a line each, with the time it resets on the right. If this week's pace runs out before the reset, a yellow `limit by Thu 3:20 PM` (or `limit reached`) follows the week's share. A share from 75% turns yellow, from 90% red. While the panel is open it asks your account every 60 s, and up to every 15 s while a session is working, so it counts usage from every terminal, claude.ai and the apps. The request goes through Claude Code's own sign-in: the panel never sees your token. That account endpoint is undocumented; if it fails, the panel shows this session's own figures, marked `this session only`, which update after each reply. Claude subscriptions only.

Teammates must run in-process (`"teammateMode": "in-process"` in `~/.claude/settings.json`). A teammate in a tmux pane of its own shows only working or idle.

## Use

- `/sidebar` opens or closes the panel. It also opens by itself when the first teammate appears.
- `/sidebar repo <path>` sets the repo PRs come from (default: the session's folder).
- Focus it from the keyboard with `ctrl+x tab` (or bind `abovePrompt:focus`, e.g. to `alt+e`). The focus lands on the first name whose conversation isn't on screen: the top teammate (those waiting on you come first), or the lead while you're in a teammate's conversation with no other above. `Tab` walks the names, `Enter` opens that teammate's conversation and hands the keyboard back to the prompt (focus the panel again to pick another), `Esc` returns to the prompt.
- The name whose conversation is on screen is highlighted, the lead's as much as any teammate's.

## Install

At the prompt of a terminal session:

```
/plugin install team-board --marketplace tituswe/skills
```

From a shell:

```
claude plugin install team-board --marketplace tituswe/skills
```

Needs the GitHub CLI (`gh`) signed in for the PR lines.

## Develop

`claude plugin test plugins/team-board` runs the tests; `claude --plugin-dir plugins/team-board` runs a session with the working copy loaded.
