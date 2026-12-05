# skills

Personal [Claude Code](https://claude.com/claude-code) skills that take an idea to merged PRs, with Claude running a team of agents for you.

## The workflow

You bring an idea. Claude, as the **lead**, plans it with you, cuts it into tickets, and hands each ticket to a **teammate**. Teammates code and open PRs. The lead reviews them. You make the calls and merge.

```mermaid
flowchart LR
    A([Idea]) --> B["Plan<br/>grilling, domain-modeling"]
    B --> C["Tickets<br/>ticket"]
    C --> D["Code and PR<br/>code, pr"]
    D --> E["Review<br/>pr-review"]
    E -- findings --> D
    E -- gate passes --> F([You merge])
    F -- unblocks next tickets --> D
```

## 1. Set up a machine (once)

```sh
git clone https://github.com/tituswe/skills.git ~/.claude/skills
claude
```

Then type `/setup`. It works on macOS, Linux and WSL. The first-class setup is macOS with Rex and [leaf](https://leaf.dipxsy.app); without them, everything still works in tmux and chat. It sets up:

- tmux with Alt shortcuts. Each tab takes its Claude session's title. On Rex, which already does this job, tmux is skipped.
- Claude Code with agent teams, so teammates run inside the lead's session.
- Your `CLAUDE.md`: preferences for every session.
- The [team-board](./plugins/team-board) panel.
- leaf, a terminal reader and reviewer. Specs, diffs and PRs open in it beside the chat. Under Rex, leaf joins Rex's command palette.

Then run `gh auth login`, and connect a tracker to Claude Code (Linear by default).

## 2. Run a project

In the repo, start `claude` and type `/project <idea, problem or spec link>`. Claude becomes the lead. It writes no code itself.

1. **Plan.** The lead grills you until every decision is made. It writes the spec, a glossary and ADRs (decision records). You approve the spec, in leaf if you have it.
2. **Ticket.** The lead cuts the spec into tickets, one PR each, and notes what blocks what. You approve the list. It files them in the tracker.
3. **Code.** For each ticket with nothing blocking it, the lead starts a teammate, at most 3 at once. Each teammate codes in its own worktree (a separate checkout), proves the work with tests, and opens a PR.
4. **Review.** The lead reviews each PR. The teammate fixes the findings and pushes. This repeats until the `pr-review` gate passes. After 3 rounds with blockers left, the lead asks you.
5. **Merge.** The lead opens each clean PR in leaf beside the chat, then asks you to merge it. A merge unblocks the next tickets, and step 3 starts again.
6. **Close.** When every ticket is merged, the lead reports the final board.

Each ticket moves like this:

```mermaid
stateDiagram-v2
    direction LR
    state "in review" as review
    [*] --> ready: blockers merged
    ready --> coding: teammate starts
    coding --> review: PR opened
    review --> fixing: findings
    fixing --> review: fixes pushed
    review --> approved: gate and CI pass
    approved --> merged: you say merge
    merged --> [*]
```

### Watch the team

Type `/sidebar` to open the panel beside the chat. It shows what each teammate is doing, and its PR, CI and gate. Anyone waiting on you is pinned to the top. Alt+E moves the keyboard to the panel. Esc moves it back.

Every decision you owe comes as a question in the lead's chat: merge a PR, unstick a blocked one, or answer a teammate.

## 3. Use a skill alone

Each step is also a skill you can run by itself.

| Skill | Use it to |
|---|---|
| [`/project`](./project) | Run the whole workflow above. |
| [`/grilling`](./grilling) | Stress-test a plan, one round of questions at a time. |
| [`/grill-with-docs`](./grill-with-docs) | Grill, and write the glossary and ADRs as you go. |
| [`/domain-modeling`](./domain-modeling) | Sharpen the project's terms in `GLOSSARY.md`, and record ADRs. |
| [`/ticket`](./ticket) | Turn a spec or description into tickets in your tracker. |
| [`/code ABC-10`](./code) | Code one ticket in a new worktree, up to a tested local commit you've reviewed. |
| [`/pr`](./pr) | Write a PR body a reviewer reads in 30 seconds. |
| [`/pr-review 123`](./pr-review) | Review a PR by pillar, post inline comments, and set the merge gate. |
| [`/writing-for-agents`](./writing-for-agents) | Write skills, `CLAUDE.md` or `AGENTS.md`. |
| [`/setup`](./setup) | Set up a new machine. |

To make the gate block merges, require the `pr-review` status check in the repo's branch protection.

## Repo notes

- Each folder is one skill. Claude Code finds them on its own.
- The repo is also a plugin marketplace: `claude plugin install team-board --marketplace tituswe/skills`.
- `grilling`, `grill-with-docs`, `domain-modeling` and `writing-for-agents` are copies of [Matt Pocock's skills](https://github.com/mattpocock/skills) (MIT). `pr` started from his.
- Synced and third-party skills (like `use-railway`) also land in this folder. They are gitignored.
