---
name: setup
description: Set up a new machine with Rex or tmux, leaf, Alt shortcuts, Claude Code settings and this skills repo. macOS (Rex first) or Linux (incl. WSL).
disable-model-invocation: true
---

# Setup

Brings a machine to the standard dev setup: tmux with Alt shortcuts, mouse copy and tabs named after their Claude session's title, tmux auto-start, Claude Code with in-process agent teams, user preferences and the team panel, a global git ignore, the skills repo in `~/.claude/skills`, and leaf. Under Rex, tmux is left out.

The first-class setup is macOS, Rex and leaf. Linux, other terminals (with tmux) and machines without leaf must still work: every skill falls back to chat when leaf can't open a pane.

Every step is **idempotent**: check first, change only what differs, and report a step that already matches as `already done`. Back up any file before changing it (`<file>.bak-<YYYYMMDD>`).

When a command needs a password or a GUI (`sudo`, an installer, a terminal's preferences window), hand it to the user: give the exact command as `! <command>`, or the exact menu path, and wait for them to confirm.

## Rex

Rex is a macOS terminal app that is its own multiplexer: tabs, panes, and sessions that outlive the window. The user installs the app; setup only wires it up. tmux inside it would nest one multiplexer in another. The user runs Rex when `$REX_BLOCK` is set (Rex sets it in each of its terminals, as tmux sets `$TMUX`). Under Rex:

- Step 2 installs everything but tmux.
- Step 3 is `skipped: Rex`.
- Step 4 adds the block as usual: its `$REX_BLOCK` check keeps tmux from starting.
- Step 5, on macOS, is the OS file's Rex entry alone: Option must send Alt, for Claude Code's Alt+E. Elsewhere it is `skipped: Rex`.
- Step 8 also wires leaf and Claude Code into Rex.
- Step 10 shows the check list's *Every machine* and *Rex only* rows.

## Steps

1. **Pick the OS file.** An argument (`linux`, `mac-os`) wins. Else run `uname -s`: `Darwin` → [`setup-mac-os.md`](setup-mac-os.md), `Linux` → [`setup-linux.md`](setup-linux.md). Anything else: stop and say it is unsupported. Read the whole OS file now. Done when you know the OS file, the clipboard command, the shell rc file, the terminal app, and whether the user runs Rex.
2. **Install packages** per the OS file's *Install* section. Done when `tmux -V` (3.2 or later; not under Rex), `git --version` and `claude --version` all succeed.
3. **tmux config.** Copy [`tmux.conf`](tmux.conf) to `~/.tmux.conf`, replacing `@CLIPBOARD@` with the OS file's clipboard command. Carry any line from the old file that the template does not cover into its *Machine-specific* section. Copy [`claude-tab-names.sh`](claude-tab-names.sh) to `~/.config/tmux/claude-tab-names.sh` and make it executable: tmux runs it to name each tab after the title of the main Claude session in it. Apply the OS file's *tmux* section, if it has one. Done when `tmux -L setup-check -f ~/.tmux.conf new-session -d \; kill-server` exits 0, and, inside tmux, `tmux source-file ~/.tmux.conf` exits 0 and running the script exits 0.
4. **Shell start-up.** Append this block to the OS file's shell rc file, once (skip if `# setup: tmux autostart` is already there; if that older block's tmux line lacks the `$REX_BLOCK` check, add the check):

   ```sh
   # setup: tmux autostart
   # Start in ~/dev when a shell opens in the home directory
   mkdir -p "$HOME/dev"
   if [[ $- == *i* ]] && [[ "$PWD" == "$HOME" ]]; then
     cd "$HOME/dev"
   fi
   # Attach to session "main" or create it (skip if already in tmux, in Rex, or in VS Code's terminal)
   if command -v tmux >/dev/null 2>&1 && [[ $- == *i* ]] && [[ -z "$TMUX" ]] && [[ -z "$REX_BLOCK" ]] && [[ "$TERM_PROGRAM" != "vscode" ]]; then
     tmux new-session -A -s main
   fi
   ```

   Done when the block appears exactly once, its tmux line checks `$REX_BLOCK`, and `bash -n` (or `zsh -n`) on the rc file passes.
5. **Terminal keys** per the OS file's *Terminal* section. The terminal must pass Alt (Option) keys through to tmux and must not bind them itself. Done when every conflicting binding is removed or handed to the user as a manual step.
6. **Claude Code config.** Deep-merge [`claude-settings.json`](claude-settings.json) into `~/.claude/settings.json`: its keys win, every other key already in the file stays. Merge [`keybindings.json`](keybindings.json) into `~/.claude/keybindings.json` (create it from the template if missing): add each of its bindings to the same context, and keep every other binding; if a key it binds is already bound to something else, keep the user's and report it as `manual`. Then set `"remoteControlAtStartup": true` in `~/.claude.json`, so every session can be reached from the Claude app and mobile. That file is Claude Code's own state, rewritten while it runs: change only that key, and write through a temp file and a rename. Copy [`user-claude.md`](user-claude.md) to `~/.claude/CLAUDE.md` (user preferences for every session). Copy [`git-ignore`](git-ignore) to git's global ignore file, `~/.config/git/ignore` (or the path in `git config --global core.excludesFile`, if set), creating its folder if needed; it keeps per-machine Claude Code permissions out of every repo. Done when `~/.claude/settings.json` parses as JSON and contains every key from `claude-settings.json` with the same value, `~/.claude/keybindings.json` parses and binds every key from `keybindings.json` (or a clash is reported), `~/.claude.json` parses with `remoteControlAtStartup` true, and `cmp` finds `~/.claude/CLAUDE.md` identical to `user-claude.md` and the global ignore file identical to `git-ignore`.
7. **Skills repo.** Install `https://github.com/tituswe/skills.git` into `~/.claude/skills`:
   - Already a git repo with that origin: `git -C ~/.claude/skills pull --ff-only`.
   - Missing or empty: `git clone https://github.com/tituswe/skills.git ~/.claude/skills`.
   - Has other files (synced or third-party skills): `git init -b main`, `git remote add origin <url>`, `git fetch origin`, `git checkout -t origin/main` inside it. Leave the existing files in place; if a tracked path collides with one, stop and ask.

   Done when `git -C ~/.claude/skills status` shows branch `main` tracking `origin/main`, and `setup/SKILL.md` exists there.
8. **leaf and Rex.** leaf is the terminal reader and reviewer the skills hand specs, diffs and PRs to. It runs on macOS and Linux.
   - If `leaf version` fails, install it: `curl -fsSL https://leaf.dipxsy.app | sh`. Else run `leaf upgrade`.
   - `leaf agent setup --yes`: puts leaf's skills in `~/.claude/skills` (gitignored there) and a hook that opens Claude's plans in leaf before it builds.
   - Under Rex: `leaf rex install` (leaf in Rex's command palette) and `rex skill setup --agent claude --session-naming` (Rex's skill, and a hook that tells each session its pane and has it name the session).
   - Outside Rex, leaf opens its panes in tmux (step 3).

   Done when `leaf version` succeeds and `leaf agent setup --dry-run` reports nothing to change, and, under Rex, `rex skill status` shows Claude Code's skill and hook as `current`.
9. **Team panel.** Install the `team-board` plugin from this repo's marketplace, at the user scope: `claude plugin install team-board --marketplace tituswe/skills`. It is the panel beside the chat that shows each teammate's activity, PR and gate (see [`plugins/team-board`](../plugins/team-board/README.md)). Done when `claude plugin list` shows `team-board` enabled.
10. **Report.** One line per step: `done`, `already done`, or `manual: <what the user must do>`. Then this check list for the user to try in a new terminal window:

   *Every machine:*

   | Keys | Expect |
   |---|---|
   | Start `claude` and give it a task, then `/sidebar` | the team panel opens beside the chat, on the chat's own background; `/sidebar` again closes it |
   | `/sidebar`, then Alt+E, then Esc | Alt+E puts the keyboard on the panel; Esc returns to the prompt |
   | In `claude`, Shift+Tab to plan mode and ask for a small plan | the plan opens in leaf beside the chat; `S` sends a verdict back |

   *Rex only:*

   | Keys | Expect |
   |---|---|
   | Cmd+Shift+P, type `Leaf` | leaf's actions show in the palette |
   | Start `claude` in a new tab and give it a task | the tab takes a name for the task |

   *tmux only:*

   | Keys | Expect |
   |---|---|
   | `cd` somewhere, then Alt+D / Alt+Shift+D | split right / split down, new pane opens in the same directory |
   | Alt+T, then Alt+1 | new tab in the same directory, back to tab 1; the selected tab is blue |
   | Alt+arrows | move between panes; Left/Right at the edge changes tab |
   | Alt+W once, wait 2 s, then Alt+W twice | first press only shows a prompt; the double press closes the pane |
   | Alt+T, then Alt+R, then `<` and Esc | a yellow CONFIG tag shows; `<` moves the tab left; Esc leaves the mode |
   | Start `claude` in a new tab and give it a task | within ~5 s the tab takes the session's title |
   | Click a pane or tab | selects it |
   | Drag over text, paste elsewhere | text was copied |

   Done when every step has a status and the check list is shown.
