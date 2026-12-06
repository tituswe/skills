import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, ThemeKey, ToolCallInput } from 'claude-code'

import type { Activity, ActivityKind, AgentRow, Board, CheckState, PrRow, UsageWindow } from '../types'

const PANE = 'team-board'
const TITLE = 'Team'
/** How every open asks for the panel. Transparent: it shares the chat's background. */
const PANE_ARGS = { id: PANE, title: TITLE, backgroundColor: 'transparent' } as const
/**
 * The blank line beside a two-line row, so each reads on its own. One-line rows
 * (idle, done) stack with none: a terminal has no half line.
 */
const ROW_GAP = 1
/** The activity key of the session's own loop: the lead. */
const LEAD = 'main'
const AGENT_POLL_MS = 3_000
const PR_POLL_MS = 30_000
/** How often the open panel asks the account for its usage: one small GET. */
const USAGE_POLL_MS = 60_000
/** A turn's measurement asks again sooner, but not more often than this. */
const USAGE_NUDGE_MS = 15_000
/** How long an account reading outranks this session's own rate-limit figures. */
const ACCOUNT_FRESH_MS = 3 * USAGE_POLL_MS
/**
 * The account's usage, as claude.ai's usage page and Claude Code's /usage read it:
 * every surface's usage (other terminals, claude.ai, the apps), not this session's
 * alone. Undocumented, so any failure falls back to the session's own figures.
 */
const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage'
const TICK_MS = 5_000

// Change a tag when that value's fields change: it declines what an earlier
// version stored, which outlives a reload.
const activity = atom(
  { plugin: 'team-board', key: 'activity' } as const,
  {} as Record<string, Activity>,
  { shape: 'activity-4' },
)
const tick = atom({ plugin: 'team-board', key: 'tick' } as const, 0, { shape: 'tick-1' })
const agents = atom({ plugin: 'team-board', key: 'agents' } as const, [] as AgentRow[], {
  shape: 'agents-2',
})
const prs = atom({ plugin: 'team-board', key: 'prs' } as const, [] as PrRow[], {
  shape: 'prs-2',
})
const board = atom({ plugin: 'team-board', key: 'board' } as const, {} as Board, {
  shape: 'board-1',
})
const usage = atom({ plugin: 'team-board', key: 'usage' } as const, [] as UsageWindow[], {
  shape: 'usage-1',
})

type Api = EngineInterface

/** Starts work nobody waits for, so a failure never surfaces as an unhandled rejection. */
const quietly = (work: Promise<unknown>) => void work.catch(() => undefined)

// ---------- what an agent is doing ----------

const baseName = (path: unknown) => String(path ?? '').split('/').pop() ?? ''
const firstLine = (text: unknown) => String(text ?? '').split('\n')[0] ?? ''

/** A tool's name as people say it: `mcp__claude_ai_Linear__get_issue` → `get_issue`. */
const toolName = (tool: string) => (tool.startsWith('mcp__') ? tool.split('__').slice(2).join(' ') : tool)

/** What a tool call is doing, as a verb: `running: Run the tests`, `editing booking.ts`. */
export function describe(e: ToolCallInput): string {
  const a = e as unknown as Record<string, unknown>
  const tool: string = e.tool
  switch (tool) {
    case 'Bash':
      return `running: ${firstLine(a.description || a.command)}`
    case 'Read':
      return `reading ${baseName(a.file_path)}`
    case 'Edit':
    case 'NotebookEdit':
      return `editing ${baseName(a.file_path ?? a.notebook_path)}`
    case 'Write':
      return `writing ${baseName(a.file_path)}`
    case 'Grep':
    case 'Glob':
      return `searching ${firstLine(a.pattern)}`
    case 'Skill':
      return `skill: ${String(a.skill ?? '')}`
    case 'Agent':
      return `delegating: ${firstLine(a.description)}`
    case 'SendMessage':
      return `messaging ${String(a.to ?? '')}`
    case 'AskUserQuestion':
      return askLine((a.questions as Question[] | undefined) ?? [])
    case 'WebSearch':
      return 'searching the web'
    case 'WebFetch':
      return 'reading a web page'
    default:
      return `using ${toolName(tool)}`
  }
}

type Question = { question?: string; header?: string }

/** An `AskUserQuestion` call as one line: `asks you: Merge #392?`, and how many more it holds. */
export function askLine(questions: Question[]): string {
  const first = firstLine(questions[0]?.question).trim()
  if (!first) return 'waiting for your answer'
  const more = questions.length > 1 ? ` (+${questions.length - 1} more)` : ''
  return `asks you: ${first}${more}`
}

/** The PRs a text names, in order and once each: `PR 392`, `#392`. */
export function prsNamed(text: string): number[] {
  const found = [...text.matchAll(/(?:\bPR\s*#?|#)(\d+)\b/gi)].map(m => Number(m[1]))
  return [...new Set(found)]
}

/** The PRs an `AskUserQuestion` call is about, from each question and its header. */
export const asksAbout = (questions: Question[]) =>
  prsNamed(questions.map(q => `${q.header ?? ''} ${q.question ?? ''}`).join('\n'))

const elapsed = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`
}

/** The activity as one line; a tool running 5s or more shows how long. */
export function activityLine(act: Activity, now: number): string {
  switch (act.kind) {
    case 'tool':
      return now - act.since >= 5_000 ? `${act.text} · ${elapsed(now - act.since)}` : act.text
    case 'done':
      return `${act.text} ✓`
    case 'idle':
      return 'working…'
    default:
      return act.text
  }
}

/** What a teammate is doing now: its loop's status first, then its activity. */
export function nowLine(a: AgentRow, act: Activity | undefined, now: number): string {
  switch (a.status) {
    case 'idle':
      // Its last act was a message to the lead: the lead owes it an answer.
      return act?.kind === 'idle' && /^messaging \S*lead\b/.test(act.text)
        ? 'waiting on lead'
        : 'waiting for a message'
    case 'waiting':
      return 'waiting on background work'
    case 'pending':
      return 'starting…'
    case 'completed':
      return 'finished'
    case 'failed':
      return 'failed'
    case 'killed':
      return 'stopped'
    default:
      return act ? activityLine(act, now) : 'working…'
  }
}

// ---------- what waits on the person ----------

/** Whether the lead's open question names this PR: the lead asks you about the teammate's work. */
export const leadAsksAbout = (lead: Activity | undefined, pr: PrRow | undefined) =>
  pr !== undefined && lead?.kind === 'tool' && lead.isForYou === true && (lead.asksAbout ?? []).includes(pr.number)

/**
 * Why a teammate waits on the person, or undefined: an approval, a question, the
 * lead's question about its PR, a PR to merge.
 */
export function teammateNeed(
  a: AgentRow,
  act: Activity | undefined,
  pr: PrRow | undefined,
  phase: { label: string },
  lead?: Activity,
): string | undefined {
  if (isLive(a) && act?.kind === 'approval') return act.text
  if (isLive(a) && act?.kind === 'tool' && act.isForYou) return act.text
  if (pr && leadAsksAbout(lead, pr)) return `the lead asks you about #${pr.number}`
  // A teammate still at work on its PR is not waiting on you, whatever the checks say.
  if (pr && phase.label === 'ready to merge' && !isLive(a)) return `#${pr.number} ready to merge`
  return undefined
}

/** Why the lead waits on the person, or undefined. */
export function leadNeed(act: Activity | undefined): string | undefined {
  if (act?.kind === 'approval') return act.text
  if (act?.kind === 'tool' && act.isForYou) return act.text
  if (act?.kind === 'idle' && act.isQuestion) return act.text || 'asked you something'
  return undefined
}

/**
 * The question a turn ends on, as one plain line: the last sentence ending in `?`
 * on its last line, its markdown dropped.
 */
export function questionOf(answer: string): string {
  const line = answer.trim().split('\n').map(l => l.trim()).filter(Boolean).pop() ?? ''
  const plain = line.replace(/[*_`]/g, '').replace(/^[->#\s]+/, '')
  // A sentence ends at `.`, `!` or `?` before a space, so `0.6.1` stays whole.
  const sentences = plain.replace(/([.!?])\s+/g, '$1\n').split('\n')
  return sentences.filter(part => /\?["')\]]*$/.test(part)).pop()?.trim() ?? plain
}

/** A turn's last words read as a question: `…?`, past closing markdown or quotes. */
export const endsInQuestion = (answer: string) => /\?[\s*_)`"'\]]*$/.test(answer)

/**
 * The panel's order: waiting on you, then working, then idle, then done
 * (merged, closed or ended); by name within each, so rows move only when a
 * teammate changes group.
 */
export function groupOf(a: AgentRow, phase: { label: string }, need: string | undefined): number {
  if (need) return 0
  if (phase.label === 'merged' || phase.label === 'PR closed') return 3
  if (a.status === 'completed' || a.status === 'failed' || a.status === 'killed') return 3
  return isLive(a) ? 1 : 2
}

/** Sets one loop's activity; a tool call's `done` replaces only its own `tool`, or an approval. */
async function setActivity($: Api, key: string, act: Activity) {
  await update($, activity, map => {
    const current = map[key]
    // A call's end clears its own `tool`, and any approval it waited on.
    if (act.kind === 'done' && current?.kind !== 'approval' && current?.toolUseId !== act.toolUseId) return map
    return { ...map, [key]: act }
  })
}

const STREAM_KIND: Record<string, ActivityKind | undefined> = {
  thinking: 'thinking',
  text: 'writing',
  tool: 'preparing',
}

// ---------- PRs ----------

type RollupItem = {
  __typename?: string
  name?: string
  context?: string
  status?: string
  conclusion?: string
  state?: string
  description?: string
}

const FAILED = new Set(['FAILURE', 'ERROR', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE'])

function itemState(item: RollupItem): CheckState {
  if (item.__typename === 'StatusContext') {
    if (item.state === 'SUCCESS') return 'pass'
    if (item.state === 'PENDING' || item.state === 'EXPECTED') return 'pending'
    return 'fail'
  }
  if (item.status !== 'COMPLETED') return 'pending'
  return FAILED.has(item.conclusion ?? '') ? 'fail' : 'pass'
}

/** Folds a PR's checks: any failure fails, else any pending is pending. */
export function summarise(rollup: RollupItem[]): { ci: CheckState; gate: CheckState; gateNote?: string } {
  const gateItem = rollup.find(item => item.context === 'pr-review')
  const states = rollup.filter(item => item !== gateItem).map(itemState)
  const ci: CheckState =
    states.length === 0
      ? 'none'
      : states.includes('fail')
        ? 'fail'
        : states.includes('pending')
          ? 'pending'
          : 'pass'
  return {
    ci,
    gate: gateItem ? itemState(gateItem) : 'none',
    gateNote: gateItem?.description || undefined,
  }
}

export function parsePrs(stdout: string): PrRow[] {
  const raw = JSON.parse(stdout) as Array<{
    number: number
    title: string
    headRefName: string
    state: PrRow['state']
    isDraft: boolean
    statusCheckRollup?: RollupItem[]
    mergeable?: string
    mergeStateStatus?: string
  }>
  return raw.map(pr => ({
    number: pr.number,
    title: pr.title,
    branch: pr.headRefName,
    state: pr.state,
    isDraft: pr.isDraft,
    hasConflicts: pr.mergeable === 'CONFLICTING' || pr.mergeStateStatus === 'DIRTY',
    ...summarise(pr.statusCheckRollup ?? []),
  }))
}

/** Open PRs (with their checks) first, then the recent closed and merged ones not already listed. */
export function mergePrs(open: PrRow[], recent: PrRow[]): PrRow[] {
  const seen = new Set(open.map(pr => pr.number))
  return [...open, ...recent.filter(pr => !seen.has(pr.number))]
}

/**
 * Runs one `gh pr list`. Check data is heavy (tens of checks a PR), so only open PRs
 * carry it: the whole list with checks outgrows what `$.process.run` keeps of stdout.
 */
async function listPrs($: Api, repoDir: string, state: 'open' | 'all', fields: string): Promise<PrRow[]> {
  const run = await $.process.run(
    ['gh', 'pr', 'list', '--state', state, '--limit', '40', '--json', fields],
    { cwd: repoDir, timeoutMs: 20_000 },
  )
  if (run.exitCode !== 0) throw new Error(firstLine(run.stderr) || `gh exited ${run.exitCode}`)
  if (run.isStdoutTruncated) throw new Error(`gh pr list --state ${state} output was cut off`)
  return parsePrs(run.stdout)
}

async function refreshPrs($: Api) {
  const { repoDir } = await read($, board)
  if (!repoDir) return
  try {
    const [open, recent] = await Promise.all([
      listPrs($, repoDir, 'open', 'number,title,headRefName,state,isDraft,statusCheckRollup,mergeable,mergeStateStatus'),
      listPrs($, repoDir, 'all', 'number,title,headRefName,state,isDraft'),
    ])
    const rows = mergePrs(open, recent)
    await update($, prs, () => rows)
    await update($, board, b => ({ ...b, error: undefined, isNoRepo: false, fetchedAt: Date.now() }))
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err)
    // A session outside a repo has no PRs to show: that is no error.
    if (/not a git repository/i.test(error)) {
      await update($, prs, () => [])
      await update($, board, b => ({ ...b, error: undefined, isNoRepo: true }))
      return
    }
    await update($, board, b => ({ ...b, error }))
  }
}

// ---------- agents ----------

const isTeammate = (a: AgentRow) => a.teammateId !== undefined || a.type === 'teammate'
const isLive = (a: AgentRow) => a.status === 'running' || a.status === 'pending' || a.status === 'waiting'

async function refreshAgents($: Api) {
  const list = await $.agent.list()
  const rows: AgentRow[] = list.map(a => ({
    id: a.id,
    name: a.name ?? a.description,
    teammateId: a.teammateId,
    type: a.type,
    status: a.status,
    description: a.description,
    parentId: a.parentId,
    startTime: a.startTime,
  }))
  const before = await read($, agents)
  if (JSON.stringify(before) !== JSON.stringify(rows)) await update($, agents, () => rows)

  // Open the panel by itself the first time a teammate shows up.
  const state = await read($, board)
  if (!state.isAutoOpened && rows.some(isTeammate)) {
    await update($, board, b => ({ ...b, isAutoOpened: true }))
    quietly($.ui.open(PANE_ARGS))
    quietly(refreshAccountUsage($))
  }
}

// ---------- matching a teammate to its PR, and its phase ----------

/** `abc-479` → `abc-479`; a name without a ticket ID matches on the name itself. */
const ticketOf = (name: string) => (name.match(/[a-z]+-\d+/i)?.[0] ?? name).toLowerCase()

/** The PR a description names: `Look after PR 401`, `#401`. */
const namedPr = (text: string) => Number(text.match(/(?:\bPR\s*#?|#)(\d+)\b/i)?.[1] ?? NaN)

/**
 * A teammate's PR: the one its description names (`Look after PR 401`), else the one
 * whose branch or title holds the ticket ID in its name (`abc-479`).
 */
export function prFor(name: string, list: PrRow[], description = ''): PrRow | undefined {
  const named = list.find(pr => pr.number === namedPr(description))
  if (named) return named
  const ticket = ticketOf(name)
  const hits = list.filter(
    pr => pr.branch.toLowerCase().includes(ticket) || pr.title.toLowerCase().includes(ticket),
  )
  return hits.find(pr => pr.state === 'OPEN') ?? hits.sort((a, b) => b.number - a.number)[0]
}

/** Live agents whose description names the PR: `PR 391 round 3 code review`, `#391`. */
export function reviewersOf(pr: PrRow, all: AgentRow[]): number {
  const names = new RegExp(`(?:\\bPR\\s*#?|#)${pr.number}\\b`, 'i')
  return all.filter(a => !isTeammate(a) && isLive(a) && names.test(a.description)).length
}

export function phaseOf(
  a: AgentRow,
  pr: PrRow | undefined,
  reviewers: number,
): { label: string; color: ThemeKey } {
  // `coding` only for ticket work (a ticket ID in its name); else it just works.
  const isTicket = /[a-z]+-\d+/i.test(a.name)
  if (!pr) {
    if (!isLive(a)) return { label: 'no PR yet', color: 'subtle' }
    return isTicket ? { label: 'coding', color: 'claude' } : { label: 'working', color: 'claude' }
  }
  if (pr.state === 'MERGED') return { label: 'merged', color: 'merged' }
  if (pr.state === 'CLOSED') return { label: 'PR closed', color: 'subtle' }
  if (pr.hasConflicts) return { label: 'merge conflicts', color: 'error' }
  if (reviewers > 0) return { label: 'in review', color: 'suggestion' }
  if (pr.gate === 'fail') return { label: 'fixing', color: 'error' }
  if (pr.gate !== 'pass') return { label: 'awaiting review', color: 'warning' }
  if (pr.ci === 'fail') return { label: 'CI failing', color: 'error' }
  if (pr.ci === 'pending') return { label: 'CI running', color: 'warning' }
  return { label: 'ready to merge', color: 'success' }
}

/**
 * Row marks, as Claude Code's agent view draws its sessions: yellow `✻` waits on
 * you, `✽` in Claude's color works, a dim `✻` is idle, and a finished row says how
 * it ended.
 */
const MARK = {
  need: { mark: '✻', color: 'warning' },
  working: { mark: '✽', color: 'claude' },
  idle: { mark: '✻', color: 'subtle' },
} as const satisfies Record<string, { mark: string; color: ThemeKey }>

export function doneMark(a: AgentRow, phase: { label: string }): { mark: string; color: ThemeKey } {
  if (phase.label === 'merged') return { mark: '✓', color: 'success' }
  if (a.status === 'failed') return { mark: '✗', color: 'error' }
  return { mark: '✓', color: 'subtle' }
}

/** A PR's number in agent view's colors: merged purple, passing green, draft or closed grey, else yellow. */
export function prColor(pr: PrRow): ThemeKey {
  if (pr.state === 'MERGED') return 'merged'
  if (pr.state === 'CLOSED' || pr.isDraft) return 'subtle'
  const isPassing = pr.ci !== 'fail' && pr.ci !== 'pending' && pr.gate === 'pass' && !pr.hasConflicts
  return isPassing ? 'success' : 'warning'
}

export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/**
 * What waits on you, as the row's second line: the question itself, `Ready to
 * merge` (the PR's number sits beside it), else the need as it reads.
 */
export function needLabel(need: string): string {
  if (/^#\d+ ready to merge$/.test(need)) return 'Ready to merge'
  return capital(need.replace(/^asks you: /, ''))
}

/** How long ago, as agent view shows a session's age: `40s`, `12m`, `3h`, `2d`. */
export function age(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86_400) return `${Math.floor(s / 3600)}h`
  return `${Math.floor(s / 86_400)}d`
}

// ---------- plan usage ----------

const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS
const WEEK_MS = 7 * DAY_MS
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** What each window is called on claude.ai's usage page, and the order they take. */
const WINDOW: Record<string, { label: string; order: number }> = {
  five_hour: { label: 'Session', order: 0 },
  seven_day: { label: 'Week', order: 1 },
  spend_limit: { label: 'Spend', order: 2 },
}

const windowLabel = (kind: string) => WINDOW[kind]?.label ?? kind.replace(/_/g, ' ')

/** The windows in claude.ai's order: session, week, then anything else. */
export function orderWindows(list: UsageWindow[]): UsageWindow[] {
  const rank = (w: UsageWindow) => WINDOW[w.kind]?.order ?? 9
  return [...list].sort((a, b) => rank(a) - rank(b))
}

/** `8:10 PM`, in the machine's local time. */
export function clockTime(at: Date): string {
  const h = at.getHours()
  const m = String(at.getMinutes()).padStart(2, '0')
  return `${h % 12 || 12}:${m} ${h < 12 ? 'AM' : 'PM'}`
}

/** `56%`; one decimal only below 10, where it still says something. */
export const percentShort = (p: number) => `${p < 10 ? Math.round(p * 10) / 10 : Math.round(p)}%`

/** Blue while there is room, amber from 75%, red from 90%. */
export const barColor = (p: number): ThemeKey => (p >= 90 ? 'error' : p >= 75 ? 'warning' : 'suggestion')

/** A bar `width` cells wide: the used part and the rest. */
export function barCells(percent: number, width: number): { used: number; left: number } {
  const used = Math.round((Math.min(100, Math.max(0, percent)) / 100) * width)
  return { used, left: width - used }
}

/**
 * Whether this week's pace reaches the reset: the share used against the share of
 * the week gone. Says nothing in the week's first six hours, when a pace means little.
 */
export function paceLine(week: UsageWindow | undefined, now: number): { text: string; isAhead: boolean } | undefined {
  if (!week?.resetsAt) return undefined
  const reset = new Date(week.resetsAt).getTime()
  if (Number.isNaN(reset) || reset <= now) return undefined
  const gone = now - (reset - WEEK_MS)
  if (gone < 6 * HOUR_MS) return undefined
  if (week.percentUsed >= 100) return { text: `limit reached`, isAhead: true }
  const projected = (week.percentUsed / gone) * WEEK_MS
  if (projected <= 100) return { text: 'on track', isAhead: false }
  const hitsAt = new Date(now + ((100 - week.percentUsed) / week.percentUsed) * gone)
  return { text: `limit by ${dayTime(hitsAt, now)}`, isAhead: true }
}

/** `8:10 PM` today, else `Sat 9:00 AM`. */
export function dayTime(at: Date, now: number): string {
  const isToday = at.toDateString() === new Date(now).toDateString()
  return isToday ? clockTime(at) : `${(DAYS[at.getDay()] ?? '').slice(0, 3)} ${clockTime(at)}`
}

/** When a window resets: `resets 8:10 PM`. Nothing once that time has passed. */
export function resetLine(w: UsageWindow, now: number): string | undefined {
  if (!w.resetsAt) return undefined
  const at = new Date(w.resetsAt)
  if (Number.isNaN(at.getTime()) || at.getTime() <= now) return undefined
  return `resets ${dayTime(at, now)}`
}

const sameUsage = (a: UsageWindow[], b: UsageWindow[]) => JSON.stringify(a) === JSON.stringify(b)

async function setUsage($: Api, list: readonly UsageWindow[]) {
  const rows = list.map(w => ({ kind: w.kind, percentUsed: w.percentUsed, resetsAt: w.resetsAt }))
  if (!sameUsage(await read($, usage), rows)) await update($, usage, () => rows)
}

type AccountWindow = { utilization?: number | null; resets_at?: string | null } | null | undefined

/** The usage endpoint's body → the session and weekly windows it reports. */
export function parseAccountUsage(text: string): UsageWindow[] {
  const raw = JSON.parse(text) as Record<string, AccountWindow>
  return ['five_hour', 'seven_day'].flatMap(kind => {
    const w = raw[kind]
    if (!w || typeof w.utilization !== 'number') return []
    return [{ kind, percentUsed: Math.round(w.utilization * 10) / 10, resetsAt: w.resets_at ?? undefined }]
  })
}

const isPaneOpen = async ($: Api) => (await $.ui.panes()).some(pane => pane.id === PANE)

/** A teammate in a tmux pane of its own: its conversation can't be shown here. */
const runsInOwnPane = (a: AgentRow): boolean => a.id.includes('@')

/**
 * Shows an agent's conversation (`{}`: the lead's), then hands the keyboard back
 * to the prompt, so Enter on a name leaves you typing to that agent. The engine
 * has no blur, so a focused panel closes and opens again without the keys.
 * The person's focus chord (`abovePrompt:focus`, ctrl+x tab) takes it back.
 */
async function viewAndRelease($: Api, view: { agentId?: string }): Promise<void> {
  const shown = await $.ui.view(view)
  if (shown.deny) return
  const pane = (await $.ui.panes()).find(p => p.id === PANE)
  if (!pane?.isFocused) return
  await $.ui.close({ id: PANE })
  await $.ui.open(PANE_ARGS)
}

/**
 * Asks the account for its usage. The engine holds the credential: the panel gets
 * an opaque handle, never the token, and the engine signs the request.
 */
async function refreshAccountUsage($: Api) {
  try {
    const auth = await $.session.authorize()
    if (!auth) throw new Error('not signed in to a Claude plan')
    const res = await $.http.fetch(USAGE_URL, {
      auth: auth.handle,
      headers: { 'anthropic-beta': 'oauth-2025-04-20' },
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    await setUsage($, parseAccountUsage(res.text))
    await update($, board, b => ({ ...b, usageAt: Date.now(), usageError: undefined }))
  } catch (err) {
    const usageError = err instanceof Error ? err.message : String(err)
    if ((await read($, board)).usageError !== usageError) await update($, board, b => ({ ...b, usageError }))
  }
}

/**
 * A turn's measurement: this session's figures stand in while no fresh account
 * reading exists, and the open panel asks the account again, at most every 15s.
 */
async function onMeasure($: Api, list: readonly UsageWindow[]) {
  const { usageAt } = await read($, board)
  const age = usageAt === undefined ? Infinity : Date.now() - usageAt
  if (age >= ACCOUNT_FRESH_MS) await setUsage($, list)
  if (age >= USAGE_NUDGE_MS && (await isPaneOpen($))) await refreshAccountUsage($)
}

// ---------- the hooks ----------

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'sidebar',
      description: 'Open or close the team sidebar; `/sidebar repo <path>` sets the repo its PRs come from',
    })
    const state = await read($, board)
    if (!state.repoDir) await update($, board, b => ({ ...b, repoDir: e.cwd }))

    $.clock.every(AGENT_POLL_MS, () => quietly(refreshAgents($)))
    $.clock.every(PR_POLL_MS, () => quietly(refreshPrs($)))
    // Usage only while the panel is open: nobody reads it otherwise.
    $.clock.every(USAGE_POLL_MS, () =>
      quietly(isPaneOpen($).then(isOpen => (isOpen ? refreshAccountUsage($) : undefined))),
    )
    // Redraw elapsed times, only while some tool call is running.
    $.clock.every(TICK_MS, () =>
      quietly(
        read($, activity).then(async map => {
          if (Object.values(map).some(act => act.kind === 'tool')) await update($, tick, () => Date.now())
        }),
      ),
    )
    quietly(refreshAgents($))
    quietly(refreshPrs($))
    quietly($.session.usage().then(u => setUsage($, u.rateLimits)))
    // A reload keeps the panel open: read the account at once, not a minute on.
    quietly(isPaneOpen($).then(isOpen => (isOpen ? refreshAccountUsage($) : undefined)))

    return next(e)
  })

  // The engine pushes this session's rate-limit windows after each turn, and
  // whenever one moves a whole point: the fallback, and a cue to ask again.
  on('session.measure', async ($, e, next) => {
    if (e.changed.includes('rateLimits')) quietly(onMeasure($, e.rateLimits))
    return next(e)
  }).catch(($, e, next) => next(e))

  on('command.run', { command: 'sidebar' }, async ($, e) => {
    const [verb, ...rest] = e.args.trim().split(/\s+/)
    if (verb === 'repo') {
      const asked = rest.join(' ')
      if (!asked) return { text: `PRs come from ${(await read($, board)).repoDir ?? 'nowhere yet'}.` }
      const run = await $.process.run(['bash', '-c', 'cd -- "${1/#\\~/$HOME}" && pwd', '_', asked])
      if (run.exitCode !== 0) return { text: `No folder at ${asked}.` }
      const repoDir = run.stdout.trim()
      await update($, board, b => ({ ...b, repoDir, error: undefined }))
      await refreshPrs($)
      await $.ui.open(PANE_ARGS)
      return { text: `Sidebar PRs now come from ${repoDir}.` }
    }
    if ((await $.ui.panes()).some(pane => pane.id === PANE)) {
      await $.ui.close({ id: PANE })
      return { text: 'Sidebar closed.' }
    }
    const opened = await $.ui.open(PANE_ARGS)
    quietly(refreshAgents($))
    quietly(refreshPrs($))
    quietly(refreshAccountUsage($))
    return { text: opened.isPlaced ? 'Sidebar opened.' : `Sidebar waiting: ${opened.reason}` }
  })

  // The panel never gets in an agent's way: activity writes are never awaited
  // by the work they describe, and every hook below passes its event on as is.

  on('tool.call', async ($, e, next) => {
    const key = e.agentId ?? LEAD
    const text = describe(e)
    const toolUseId = e.tool_use_id
    const questions = e.tool === 'AskUserQuestion' ? ((e as { questions?: Question[] }).questions ?? []) : []
    const about = asksAbout(questions)
    const forYou =
      e.tool === 'AskUserQuestion' ? { isForYou: true as const, ...(about.length > 0 ? { asksAbout: about } : {}) } : {}
    quietly(setActivity($, key, { kind: 'tool', text, since: Date.now(), toolUseId, ...forYou }))
    const ran = await next(e)
    quietly(setActivity($, key, { kind: 'done', text, since: Date.now(), toolUseId }))
    if (e.tool === 'Bash' && /\bgh pr\b|\bgit push\b/.test(e.command)) quietly(refreshPrs($))
    return ran
  }).catch(($, e, next) => next(e)) // a failure here lets the tool call run as if unhooked

  // One model request: thinking, writing a reply, or filling in a tool call.
  // Writes only when the stream switches kind, not per chunk.
  on('turn.step', async function* ($, e, next) {
    const key = e.agentId ?? LEAD
    quietly(setActivity($, key, { kind: 'thinking', text: 'thinking…', since: Date.now() }))
    let last: string | undefined = 'thinking'
    const stream = next(e)
    // Read by hand, not `for await`, to keep what the stream returns: the step's result.
    for (;;) {
      const step = await stream.next()
      if (step.done) return step.value
      const chunk = step.value
      const kind = STREAM_KIND[chunk.kind]
      const label = kind === 'preparing' && chunk.kind === 'tool' ? `${kind}:${chunk.name}` : kind
      if (kind && label !== last) {
        last = label
        const text =
          chunk.kind === 'tool'
            ? `preparing ${toolName(chunk.name)}…`
            : kind === 'writing'
              ? 'writing a reply…'
              : 'thinking…'
        quietly(setActivity($, key, { kind, text, since: Date.now() }))
      }
      yield chunk
    }
  })

  // An approval dialog is about to be shown to the person: the agent waits on
  // them. This fires only for a real dialog, never for an ask that auto mode's
  // classifier settles, so it is the signal (tool.check's 'ask' is not). It
  // answers nothing: the person's dialog decides.
  on('classic.PermissionRequest', async ($, e, next) => {
    // A question is its own dialog: keep the question's words, not `waiting for approval`.
    if (e.tool_name === 'AskUserQuestion') return next(e)
    const text = `waiting for approval: ${toolName(e.tool_name)}`
    quietly(setActivity($, e.agent_id ?? LEAD, { kind: 'approval', text, since: Date.now() }))
    return next(e)
  }).catch(($, e, next) => next(e))

  // A turn ended: idle, keeping the last act's words (a message to the lead
  // means it waits on the lead). The lead's turn ending on a question waits on you.
  on('turn.complete', async ($, e, next) => {
    const key = e.agentId ?? LEAD
    const isAsked = key === LEAD && endsInQuestion(e.answer)
    quietly(
      update($, activity, map => ({
        ...map,
        [key]: isAsked
          ? { kind: 'idle' as const, text: questionOf(e.answer), since: Date.now(), isQuestion: true as const }
          : { kind: 'idle' as const, text: map[key]?.text ?? 'idle', since: Date.now() },
      })),
    )
    return next(e)
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const [doing, all, prList, state, windows] = await Promise.all([
      read($, activity),
      read($, agents),
      read($, prs),
      read($, board),
      read($, usage),
      read($, tick), // subscribes the panel to the elapsed-time redraws
    ])
    const now = Date.now()
    const leadAgents = all.filter(a => !isTeammate(a) && a.parentId === undefined && isLive(a))
    // Whose conversation is on screen: an agent's id, or none for the lead's own.
    // That name is drawn bold, as Claude Code's agent list marks the one in view.
    const viewing = e.props.view.agentId

    const lead = doing[LEAD]
    const leadWants = leadNeed(lead)

    const rows = all
      .filter(isTeammate)
      .map(a => {
        const pr = prFor(a.name, prList, a.description)
        const phase = phaseOf(a, pr, pr ? reviewersOf(pr, all) : 0)
        const act = doing[a.id]
        const need = teammateNeed(a, act, pr, phase, lead)
        return { a, pr, phase, act, need, group: groupOf(a, phase, need) }
      })
      .sort((x, y) => x.group - y.group || x.a.name.localeCompare(y.a.name))

    const isDocked = e.props.placement === 'dock'
    const isDoneShown = state.isDoneShown === true
    // A finished row stays out of view behind one count line, unless its conversation is on screen.
    const done = rows.filter(row => row.group === 3)
    const shown = rows.filter(row => row.group < 3 || isDoneShown || row.a.id === viewing)

    // Where the focus chord (Alt+E, ctrl+x tab) lands: the first name drawn whose
    // conversation is not on screen, so Enter switches at once. That is the top
    // teammate (waiting on you first) from the lead, and the next one (or the
    // lead) from a teammate. A name already on screen is never where it lands.
    const pressable = (list: typeof shown): string[] =>
      list.filter(row => !runsInOwnPane(row.a) && row.a.id !== viewing).map(row => `view-${row.a.id}`)
    const leadKeys: string[] = viewing ? ['view-lead'] : []
    const focusKey: string | undefined = (
      leadWants
        ? [...leadKeys, ...pressable(shown)]
        : [...pressable(shown.filter(row => row.group < 3)), ...leadKeys, ...pressable(shown.filter(row => row.group === 3))]
    )[0]

    /**
     * One row, as agent view draws a session: color on the mark and the PR number
     * alone. A teammate that works or waits on you takes two lines (its name and age;
     * then what it does or asks); an idle one with no PR, or a finished one, takes one.
     */
    /** An idle teammate with no PR, or a finished one: its row is one line. */
    const isOneLine = ({ a, pr, need, group }: Pick<(typeof rows)[number], 'a' | 'pr' | 'need' | 'group'>) =>
      !need && !isLive(a) && (group === 3 || !pr)

    /** Rows in a column: a blank line beside any two-line row, none between one-line rows. */
    const stack = (list: typeof rows, first?: typeof leadBlock) => (
      <Box flexDirection="column">
        {first}
        {list.map((row, i) => {
          const prev = i > 0 ? list[i - 1] : undefined
          const isApart = (first !== undefined && i === 0) || (prev !== undefined && !(isOneLine(row) && isOneLine(prev)))
          return <Box marginTop={isApart ? ROW_GAP : 0}>{teammateRow(row)}</Box>
        })}
      </Box>
    )

    const teammateRow = ({ a, pr, phase, act, need, group }: (typeof rows)[number]) => {
      const inPane = runsInOwnPane(a)
      const helpers = all.filter(s => s.parentId === a.id && isLive(s)).length
      const mark = need ? MARK.need : group === 3 ? doneMark(a, phase) : isLive(a) ? MARK.working : MARK.idle
      const isQuiet = isOneLine({ a, pr, need, group })
      const doing = inPane ? 'working in its own tmux pane' : nowLine(a, act, now)
      const more = helpers > 0 ? ` · ${helpers} agent${helpers > 1 ? 's' : ''}` : ''
      const status = need
        ? needLabel(need)
        : phase.label === 'working'
          ? `${capital(doing)}${more}`
          : `${capital(phase.label)} · ${doing}${more}`
      const prLabel = pr ? <Text color={prColor(pr)}>#{pr.number}</Text> : null
      return (
        <Box flexDirection="column">
          <Box>
            <Box flexGrow={1} flexShrink={1}>
              <Text color={mark.color}>{mark.mark} </Text>
              {inPane ? (
                <Text wrap="truncate-end">{a.name}</Text>
              ) : (
                <Button
                  key={`view-${a.id}`}
                  plain
                  autoFocus={focusKey === `view-${a.id}` || undefined}
                  onPress={() => quietly(viewAndRelease($, { agentId: a.id }))}
                >
                  <Text bold={viewing === a.id} wrap="truncate-end">{a.name}</Text>
                </Button>
              )}
            </Box>
            <Box flexShrink={0} marginLeft={1}>
              {isQuiet ? (
                (prLabel ?? <Text dimColor>{group === 3 ? 'done' : 'idle'}</Text>)
              ) : a.startTime ? (
                <Text dimColor>{age(now - a.startTime)}</Text>
              ) : null}
            </Box>
          </Box>
          {isQuiet ? null : (
            <Box>
              <Box flexGrow={1} flexShrink={1}>
                <Text color={need ? 'warning' : undefined} dimColor={!need} wrap="truncate-end">
                  {'  '}{status}
                </Text>
              </Box>
              {prLabel ? <Box flexShrink={0} marginLeft={1}>{prLabel}</Box> : null}
            </Box>
          )}
        </Box>
      )
    }

    const leadMark = leadWants ? MARK.need : lead && lead.kind !== 'idle' ? MARK.working : MARK.idle
    const leadDoing = lead && lead.kind !== 'idle' ? activityLine(lead, now) : 'idle'
    const leadMore = leadAgents.length > 0 ? ` · ${leadAgents.length} agent${leadAgents.length > 1 ? 's' : ''}` : ''
    const leadBlock = (
      <Box flexDirection="column">
        <Box>
          <Text color={leadMark.color}>{leadMark.mark} </Text>
          {/* Pressable even while in view: Enter then just hands the keys back to the prompt. */}
          <Button key="view-lead" plain autoFocus={focusKey === 'view-lead' || undefined} onPress={() => quietly(viewAndRelease($, {}))}>
            <Text bold={!viewing}>lead</Text>
          </Button>
        </Box>
        {leadWants ? (
          <Text color="warning" wrap="truncate-end">{'  '}{needLabel(leadWants)}</Text>
        ) : (
          <Text dimColor wrap="truncate-end">{'  '}{capital(leadDoing)}{leadMore}</Text>
        )}
      </Box>
    )

    // The project at a glance: its name and how many teammates' PRs are merged. Shown
    // once something is merged in a repo; it gives way first where the pane is short.
    const merged = rows.filter(row => row.phase.label === 'merged').length
    // A row takes its two lines and the blank after it; each group adds a title.
    const isRoomy = e.props.scroll.bodyRows >= shown.length * 3 + 17
    const barWidth = Math.max(10, e.props.bodyColumns - (isDocked ? 2 : 1))
    const bar = barCells(rows.length > 0 ? (merged / rows.length) * 100 : 0, barWidth)
    const header =
      !state.isNoRepo && merged > 0 && isRoomy ? (
        <Box flexDirection="column" marginBottom={1}>
          <Box>
            <Box flexGrow={1} flexShrink={1}>
              <Text bold wrap="truncate-end">{baseName(state.repoDir) || 'team'}</Text>
            </Box>
            <Box flexShrink={0} marginLeft={1}>
              <Text dimColor>{merged} of {rows.length} merged</Text>
            </Box>
          </Box>
          <Box>
            <Text color="success">{'━'.repeat(bar.used)}</Text>
            <Text color="subtle">{'━'.repeat(bar.left)}</Text>
          </Box>
        </Box>
      ) : null

    // Plan usage at the foot, a line per window: its share on the left, when it resets on the right.
    const isAccountFresh = state.usageAt !== undefined && now - state.usageAt < ACCOUNT_FRESH_MS
    const pace = paceLine(windows.find(w => w.kind === 'seven_day'), now)
    const ordered = orderWindows(windows)
    const usageBlock = (
      <Box flexDirection="column" marginTop={1}>
        {windows.length === 0 ? (
          <Text dimColor wrap="truncate-end">No usage reading yet.</Text>
        ) : (
          ordered.map((w, i) => {
            const reset = resetLine(w, now)
            const isLast = i === ordered.length - 1
            return (
              <Box>
                <Box flexGrow={1} flexShrink={1}>
                  <Text wrap="truncate-end">
                    <Text dimColor>{windowLabel(w.kind)} </Text>
                    <Text color={w.percentUsed >= 75 ? barColor(w.percentUsed) : undefined}>{percentShort(w.percentUsed)}</Text>
                    {/* Only a warning: the week runs out before it resets. */}
                    {pace?.isAhead && w.kind === 'seven_day' ? <Text color="warning"> {pace.text}</Text> : null}
                    {/* The account could not be read: these figures are this session's alone. */}
                    {isLast && state.usageError && !isAccountFresh ? <Text dimColor> this session only</Text> : null}
                  </Text>
                </Box>
                {reset ? (
                  <Box flexShrink={0} marginLeft={1}>
                    <Text dimColor>{reset}</Text>
                  </Box>
                ) : null}
              </Box>
            )
          })
        )}
      </Box>
    )

    const needsYou = shown.filter(row => row.group === 0)
    const working = shown.filter(row => row.group === 1)
    const idle = shown.filter(row => row.group === 2)
    const doneShown = shown.filter(row => row.group === 3)

    /** A group under a dim title and its count, as agent view groups its sessions. */
    /** A group's title row: its name on the left, its count on the right, both dim. */
    const titleRow = (title: typeof leadBlock, count?: number) => (
      <Box>
        <Box flexGrow={1} flexShrink={1}>{title}</Box>
        {count === undefined ? null : (
          <Box flexShrink={0} marginLeft={1}>
            <Text dimColor>{count}</Text>
          </Box>
        )}
      </Box>
    )

    /** A group under its dim title and count, as agent view groups its sessions. */
    const group = (title: string, list: typeof rows, first?: typeof leadBlock) => {
      const count = list.length + (first ? 1 : 0)
      if (count === 0) return null
      return (
        <Box flexDirection="column" marginBottom={1}>
          {titleRow(<Text dimColor>{title}</Text>, count)}
          {stack(list, first)}
        </Box>
      )
    }

    return (
      <Box
        flexDirection="column"
        minHeight={isDocked ? e.props.scroll.bodyRows : undefined}
        // Docked: a column clear of the divider, a line clear of the close mark.
        paddingLeft={isDocked ? 1 : 0}
        paddingTop={isDocked ? 1 : 0}
      >
        {header}
        {group('Needs you', needsYou, leadWants ? leadBlock : undefined)}
        {rows.length === 0 && <Text dimColor>No teammates yet.</Text>}
        {group('Working', working)}
        {group('Idle', idle)}
        {leadWants ? null : (
          <Box flexDirection="column" marginBottom={1}>
            {titleRow(<Text dimColor>Lead</Text>)}
            {leadBlock}
          </Box>
        )}

        {done.length > 0 ? (
          <Box flexDirection="column" marginBottom={1}>
            {titleRow(
              <Button
                key="toggle-done"
                plain
                onPress={() => quietly(update($, board, b => ({ ...b, isDoneShown: !isDoneShown })))}
              >
                <Text dimColor>Done {isDoneShown ? '‹' : '›'}</Text>
              </Button>,
              done.length,
            )}
            {doneShown.length > 0 ? (
              stack(doneShown)
            ) : null}
          </Box>
        ) : null}

        {state.error ? (
          <Text color="warning" wrap="truncate-end">PRs: {state.error} {' (/sidebar repo <path>)'}</Text>
        ) : null}

        {isDocked ? <Box flexGrow={1} /> : null}
        {usageBlock}
      </Box>
    )
  })
}
