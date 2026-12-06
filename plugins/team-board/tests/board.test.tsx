import { expect, test } from 'claude-code/testing'
import type { AgentInfo } from 'claude-code'

import {
  activityLine, age, askLine, questionOf, asksAbout, barCells, clockTime, endsInQuestion, groupOf, leadNeed, mergePrs, needLabel, nowLine,
  orderWindows, paceLine, parseAccountUsage, parsePrs, percentShort, phaseOf, prColor, prFor, prsNamed, resetLine, teammateNeed,
} from '../hooks/register'
import type { Activity, PrRow } from '../types'
import type { AgentRow } from '../types'

const PANE = {
  plugin: 'team-board',
  component: 'Pane',
  requestId: 'team-board',
  props: {
    title: 'Team',
    isFocused: false,
    bodyColumns: 48,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const AGENTS: AgentInfo[] = [
  { id: 'a1', teammateId: 'abc-479@team', name: 'abc-479', description: 'abc-479', type: 'teammate', status: 'running' },
  { id: 'a2', teammateId: 'abc-497@team', name: 'abc-497', description: 'abc-497', type: 'teammate', status: 'idle' },
  { id: 'a3', teammateId: 'abc-498@team', name: 'abc-498', description: 'abc-498', type: 'teammate', status: 'running' },
  { id: 'r1', description: 'PR 392 round 2 code review', type: 'general-purpose', status: 'running' },
]

const RUN = {
  origin: { kind: 'composer' },
  presentation: { isFullscreen: true, columns: 200 },
} as const

const check = (name: string, conclusion = 'SUCCESS') => ({
  __typename: 'CheckRun', name, status: 'COMPLETED', conclusion,
})
const gate = (state: string, description = '') => ({
  __typename: 'StatusContext', context: 'pr-review', state, description,
})

const PRS = [
  {
    number: 391, title: 'feat: add the widget (ABC-479)', headRefName: 'feat/abc-479-widget',
    state: 'OPEN', isDraft: false,
    statusCheckRollup: [check('server tests'), gate('FAILURE', '0 blockers, 1 important open')],
  },
  {
    number: 392, title: 'fix: handle empty input (ABC-497)', headRefName: 'fix/abc-497-empty-input',
    state: 'OPEN', isDraft: false,
    statusCheckRollup: [check('server tests')],
  },
  {
    number: 390, title: 'docs: add a decision record', headRefName: 'docs/decision-record',
    state: 'MERGED', isDraft: false, statusCheckRollup: [],
  },
]

test('the panel shows each teammate, its phase, its activity and its PR', async ($, on) => {
  // Nothing sits beneath the mod: each hook here stands for the engine.
  on('command.register', () => ({ value: { command: 'sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('agent.list', () => ({ value: AGENTS }))
  on('ui.panes', () => ({ value: [] }))
  on('clock.every', () => ({ value: undefined }))
  on('process.run', (_, e) =>
    e.argv[0] === 'gh'
      ? { value: { exitCode: 0, stdout: JSON.stringify(PRS), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
      : { value: { exitCode: 0, stdout: '/repo\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } },
  )
  on('tool.call', () => ({ result: {} }))

  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  // `/sidebar` refreshes agents and PRs; `/sidebar repo` waits for the PR fetch.
  await $.command.run({ command: 'sidebar', args: '', ...RUN })
  await $.command.run({ command: 'sidebar', args: 'repo /repo', ...RUN })
  await $.tool.call({ tool: 'Bash', command: 'npm test', description: 'Run the server tests', agentId: 'a1' })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const text = async (pattern: RegExp) => (await ui.find({ type: 'Text', text: pattern }))?.text

  expect(await text(/^ *Fixing · /)).toMatch(/^  Fixing · running: Run the server tests/) // abc-479: gate failed
  expect(await text(/^ *In review · /)).toBe('  In review · waiting for a message') // abc-497: a reviewer names #392
  expect(await text(/^ *Coding · /)).toBeDefined() // abc-498: no PR, working, a ticket ID in its name
  // Color sits on the mark and the PR number alone: the status line is dim.
  expect((await ui.find({ type: 'Text', text: /^ *Fixing · / }))?.props.dimColor).toBe(true)
  expect(await text(/Run the server tests/)).toContain('running: Run the server tests ✓')
  // Each PR's number, in agent view's colors: #391's gate failed, so yellow.
  const pr391 = await ui.find({ type: 'Text', text: /^#391$/ })
  expect(pr391?.props.color).toBe('warning')
  expect(await text(/1 agent$/)).toContain('1 agent')
  await ui.unmount()
})

test('the name whose conversation is in view is highlighted, the lead included', async ($, on) => {
  on('command.register', () => ({ value: { command: 'sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('agent.list', () => ({ value: AGENTS }))
  on('ui.panes', () => ({ value: [] }))
  on('clock.every', () => ({ value: undefined }))
  on('process.run', () => ({
    value: { exitCode: 1, stdout: '', stderr: 'not a repo', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  await $.command.run({ command: 'sidebar', args: '', ...RUN })

  const highlighted = async (view: { agentId?: string }) => {
    const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, view }, surface: 'terminal' })
    const names = await ui.findAll({ type: 'Text', text: /^(lead|abc-\d+)$/ })
    const lit = names.filter(n => n.props.bold).map(n => n.text)
    await ui.unmount()
    return { lit, shown: names.map(n => n.text).sort() }
  }

  // The lead's own conversation: the lead is lit, no teammate is.
  expect(await highlighted({})).toEqual({ lit: ['lead'], shown: ['abc-479', 'abc-497', 'abc-498', 'lead'] })
  // A teammate's conversation: that teammate alone.
  expect((await highlighted({ agentId: 'a2' })).lit).toEqual(['abc-497'])
  expect((await highlighted({ agentId: 'a3' })).lit).toEqual(['abc-498'])
})

test('/sidebar opens the panel, and closes it when it is open', async ($, on) => {
  let isOpen = false
  let background: unknown
  on('command.register', () => ({ value: { command: 'sidebar' } }))
  on('ui.open', ($, e) => {
    isOpen = true
    background = e.backgroundColor
    return { value: { isPlaced: true } }
  })
  on('ui.close', () => {
    isOpen = false
    return { value: undefined }
  })
  on('ui.panes', () => ({
    value: isOpen
      ? [{ id: 'team-board', title: 'Team', isShown: true, isFocused: false, isPlaced: true }]
      : [],
  }))
  on('agent.list', () => ({ value: [] }))
  on('process.run', () => ({
    value: { exitCode: 1, stdout: '', stderr: 'not a repo', isStdoutTruncated: false, isStderrTruncated: false },
  }))

  const opened = await $.command.run({ command: 'sidebar', args: '', ...RUN })
  expect(isOpen).toBe(true)
  expect(background).toBe('transparent')
  expect(JSON.stringify(opened)).toContain('Sidebar opened.')

  const closed = await $.command.run({ command: 'sidebar', args: '', ...RUN })
  expect(isOpen).toBe(false)
  expect(JSON.stringify(closed)).toContain('Sidebar closed.')
})

test('the activity line says what a teammate is doing now', () => {
  const running: AgentRow = { id: 'a1', name: 'abc-479', type: 'teammate', status: 'running', description: 'abc-479' }
  const at = 1_000_000

  expect(nowLine(running, { kind: 'thinking', text: 'thinking…', since: at }, at)).toBe('thinking…')
  expect(nowLine(running, { kind: 'writing', text: 'writing a reply…', since: at }, at)).toBe('writing a reply…')
  // A tool shows its elapsed time from 5 seconds on.
  const tests = { kind: 'tool', text: 'running: Run the server tests', since: at } as const
  expect(nowLine(running, tests, at + 3_000)).toBe('running: Run the server tests')
  expect(nowLine(running, tests, at + 83_000)).toBe('running: Run the server tests · 1m 23s')
  expect(nowLine(running, { ...tests, kind: 'done' }, at)).toBe('running: Run the server tests ✓')
  expect(nowLine(running, { kind: 'approval', text: 'waiting for approval: Bash', since: at }, at)).toBe(
    'waiting for approval: Bash',
  )
  // The loop's own status wins over the last activity.
  expect(nowLine({ ...running, status: 'idle' }, tests, at)).toBe('waiting for a message')
  expect(nowLine({ ...running, status: 'waiting' }, tests, at)).toBe('waiting on background work')
  expect(nowLine(running, undefined, at)).toBe('working…')
  expect(activityLine({ kind: 'idle', text: 'idle', since: at }, at)).toBe('working…')
})

test('a model request streams through unchanged, and the panel follows it', async ($, on) => {
  const CHUNKS = [
    { kind: 'thinking', index: 0, text: 'Let me look.' },
    { kind: 'thinking', index: 0, text: ' More.' },
    { kind: 'text', index: 1, text: 'Running the tests.' },
    { kind: 'tool', index: 2, id: 'tu1', name: 'Bash' },
  ] as const
  const RESULT = {
    turnId: 't1', index: 0, answer: 'Running the tests.', toolUses: [],
    stopReason: 'tool_use', usage: null,
  } as const
  on('turn.step', async function* () {
    for (const chunk of CHUNKS) yield chunk
    return RESULT
  })
  on('agent.list', () => ({ value: [AGENTS[0]!] }))
  on('ui.panes', () => ({ value: [] }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('process.run', () => ({
    value: { exitCode: 1, stdout: '', stderr: 'no repo', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  on('command.register', () => ({ value: { command: 'sidebar' } }))

  const stream = $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1, agentId: 'a1' })
  const seen: unknown[] = []
  let result: unknown
  for (;;) {
    const step = await stream.next()
    if (step.done) {
      result = step.value
      break
    }
    seen.push(step.value)
  }
  expect(seen).toEqual([...CHUNKS])
  expect(result).toEqual(RESULT)

  await $.command.run({ command: 'sidebar', args: '', ...RUN }) // loads the agent list
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /preparing/ }))?.text).toContain('preparing Bash…')
  await ui.unmount()
})

test('who waits on the person, and the order rows take', () => {
  const at = 1_000_000
  const row: AgentRow = { id: 'a1', name: 'abc-479', type: 'teammate', status: 'running', description: 'abc-479' }
  const open = { number: 392, title: 't', branch: 'b', state: 'OPEN', isDraft: false, hasConflicts: false, ci: 'pass', gate: 'pass' } as const
  const approval = { kind: 'approval', text: 'waiting for approval: Bash', since: at } as const
  const asking = { kind: 'tool', text: 'waiting for your answer', since: at, isForYou: true } as const

  expect(teammateNeed(row, approval, undefined, { label: 'coding' })).toBe('waiting for approval: Bash')
  expect(teammateNeed(row, asking, undefined, { label: 'coding' })).toBe('waiting for your answer')
  expect(teammateNeed({ ...row, status: 'idle' }, undefined, open, { label: 'ready to merge' })).toBe(
    '#392 ready to merge',
  )
  // A stale approval on a teammate that has since gone idle is no longer waiting.
  expect(teammateNeed({ ...row, status: 'idle' }, approval, undefined, { label: 'no PR yet' })).toBeUndefined()
  expect(teammateNeed(row, { kind: 'thinking', text: 'thinking…', since: at }, undefined, { label: 'coding' })).toBeUndefined()

  expect(leadNeed({ kind: 'idle', text: 'Ship it?', since: at, isQuestion: true })).toBe('Ship it?')
  expect(leadNeed({ kind: 'idle', text: '', since: at, isQuestion: true })).toBe('asked you something')
  expect(leadNeed({ kind: 'idle', text: 'idle', since: at })).toBeUndefined()
  expect(leadNeed(approval)).toBe('waiting for approval: Bash')

  expect(endsInQuestion('Should I merge it?')).toBe(true)
  expect(endsInQuestion('Want me to add it to the panel?**\n')).toBe(true)
  expect(endsInQuestion('Done.')).toBe(false)

  expect(groupOf(row, { label: 'coding' }, 'waiting for your answer')).toBe(0)

  // The lead's question names a PR: that PR's teammate waits on you too, whatever its own state.
  const leadAsks: Activity = { kind: 'tool', text: 'asks you: Merge #392?', since: at, isForYou: true, asksAbout: [392] }
  const idle = { ...row, status: 'idle' }
  expect(teammateNeed(idle, undefined, open, { label: 'ready to merge' }, leadAsks)).toBe('the lead asks you about #392')
  expect(teammateNeed(idle, undefined, { ...open, number: 393 }, { label: 'awaiting review' }, leadAsks)).toBeUndefined()
  expect(teammateNeed(idle, undefined, undefined, { label: 'no PR yet' }, leadAsks)).toBeUndefined()
  // Once answered (`done`), nothing waits.
  expect(teammateNeed(idle, undefined, { ...open, number: 393 }, { label: 'awaiting review' }, { ...leadAsks, kind: 'done' })).toBeUndefined()
  expect(groupOf(row, { label: 'coding' }, undefined)).toBe(1)
  expect(groupOf({ ...row, status: 'idle' }, { label: 'awaiting review' }, undefined)).toBe(2)
  expect(groupOf({ ...row, status: 'idle' }, { label: 'merged' }, undefined)).toBe(3)

  // An idle teammate whose last act was a message to the lead waits on the lead.
  const told = { kind: 'idle', text: 'messaging team-lead', since: at } as const
  expect(nowLine({ ...row, status: 'idle' }, told, at)).toBe('waiting on lead')
})

test('teammates waiting on you come first, each marked yellow', async ($, on) => {
  const TEAM: AgentInfo[] = [
    { id: 'a1', teammateId: 'abc-479@team', name: 'abc-479', description: 'abc-479', type: 'teammate', status: 'running' },
    { id: 'a2', teammateId: 'abc-497@team', name: 'abc-497', description: 'abc-497', type: 'teammate', status: 'idle' },
    { id: 'a3', teammateId: 'abc-498@team', name: 'abc-498', description: 'abc-498', type: 'teammate', status: 'running' },
    { id: 'a4', teammateId: 'abc-480@team', name: 'abc-480', description: 'abc-480', type: 'teammate', status: 'idle' },
  ]
  const READY = [
    {
      number: 392, title: 'fix (ABC-497)', headRefName: 'fix/abc-497', state: 'OPEN', isDraft: false,
      statusCheckRollup: [check('server tests'), gate('SUCCESS', '0 blockers, 0 important open')],
    },
    { number: 380, title: 'feat (ABC-480)', headRefName: 'feat/abc-480', state: 'MERGED', isDraft: false, statusCheckRollup: [] },
  ]
  // The question to the person stays open until the test answers it.
  let answer: () => void = () => undefined
  const answered = new Promise<void>(resolve => (answer = resolve))
  on('tool.call', async () => {
    await answered
    return { result: {} }
  })
  on('command.register', () => ({ value: { command: 'sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [] }))
  on('agent.list', () => ({ value: TEAM }))
  on('process.run', (_, e) =>
    e.argv[0] === 'gh'
      ? { value: { exitCode: 0, stdout: JSON.stringify(READY), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
      : { value: { exitCode: 0, stdout: '/repo\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } },
  )

  await $.command.run({ command: 'sidebar', args: 'repo /repo', ...RUN })
  await $.command.run({ command: 'sidebar', args: '', ...RUN }) // loads the agent list
  const asking = $.tool.call({ tool: 'AskUserQuestion', questions: [], agentId: 'a1' })
  // A round trip through the mod (`/sidebar repo` with no path only reports), so the call's activity write lands first.
  await $.command.run({ command: 'sidebar', args: 'repo', ...RUN })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const marks = await ui.findAll({ type: 'Text', text: /^✻ $/ })
  expect(marks.filter(m => m.props.color === 'warning')).toHaveLength(2)
  const names = (await ui.findAll({ type: 'Text', text: /^abc-\d+$/ })).map(found => found.text)
  // abc-480 is merged: it folds into one count line until that line is pressed.
  expect(names).toEqual(['abc-479', 'abc-497', 'abc-498'])
  expect((await ui.find({ type: 'Text', text: /^Done/ }))?.text).toBe('Done ›')
  expect((await ui.find({ type: 'Text', text: /your answer/ }))?.text).toContain('Waiting for your answer')
  expect((await ui.find({ type: 'Text', text: /Ready to merge/ }))?.text).toContain('Ready to merge')
  expect((await ui.find({ type: 'Text', text: /^#392$/ }))?.props.color).toBe('success')
  await ui.unmount()

  answer()
  await asking
})

test('a question says what it asks, and the PRs it names', () => {
  expect(askLine([])).toBe('waiting for your answer')
  expect(askLine([{ question: 'Merge #392 (abc-497)?', header: 'Merge' }])).toBe('asks you: Merge #392 (abc-497)?')
  expect(askLine([{ question: 'Merge #392?' }, { question: 'Unblock #391?' }])).toBe('asks you: Merge #392? (+1 more)')
  expect(prsNamed('Merge PR 392, then #391 and PR #392 again; issue-7 is not a PR')).toEqual([392, 391])
  expect(asksAbout([{ header: '#392', question: 'Merge it?' }, { header: 'Blocked', question: 'Stop PR 391?' }])).toEqual([392, 391])
  expect(asksAbout([{ header: 'Scope', question: 'Ship the export now?' }])).toEqual([])
})

test("the lead's question shows in the panel, on its own line and on the row of the PR it names", async ($, on) => {
  const TEAM: AgentInfo[] = [
    { id: 'a1', teammateId: 'abc-479@team', name: 'abc-479-widget', description: 'abc-479-widget', type: 'teammate', status: 'running' },
    { id: 'a2', teammateId: 'abc-497@team', name: 'abc-497-empty-input', description: 'abc-497-empty-input', type: 'teammate', status: 'idle' },
  ]
  const READY = [
    {
      number: 392, title: 'fix (ABC-497)', headRefName: 'fix/abc-497', state: 'OPEN', isDraft: false,
      statusCheckRollup: [check('server tests'), gate('SUCCESS', '0 blockers, 0 important open')],
    },
  ]
  let answer: () => void = () => undefined
  const answered = new Promise<void>(resolve => (answer = resolve))
  on('tool.call', async () => {
    await answered
    return { result: {} }
  })
  on('classic.PermissionRequest', () => ({}))
  on('command.register', () => ({ value: { command: 'sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [] }))
  on('agent.list', () => ({ value: TEAM }))
  on('process.run', (_, e) =>
    e.argv[0] === 'gh'
      ? { value: { exitCode: 0, stdout: JSON.stringify(READY), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
      : { value: { exitCode: 0, stdout: '/repo\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } },
  )
  await $.command.run({ command: 'sidebar', args: 'repo /repo', ...RUN })
  await $.command.run({ command: 'sidebar', args: '', ...RUN })

  const asking = $.tool.call({
    tool: 'AskUserQuestion',
    questions: [{
      question: 'Merge #392 (abc-497, 0 blockers, 0 important)?', header: 'Merge #392', multiSelect: false,
      options: [{ label: 'Merge', description: 'Merge it now' }, { label: 'Hold', description: 'Leave it open' }],
    }],
  })
  // The question's own dialog must not turn it into `waiting for approval`.
  await $.classic.PermissionRequest({ tool_name: 'AskUserQuestion', tool_input: {} })
  await $.command.run({ command: 'sidebar', args: 'repo', ...RUN }) // a round trip, so the writes land

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const text = async (pattern: RegExp) => (await ui.find({ type: 'Text', text: pattern }))?.text
  expect(await text(/Merge #392/)).toContain('Merge #392 (abc-497, 0 blockers, 0 important)?') // the question itself
  expect(await text(/lead asks you about/)).toContain('The lead asks you about #392')
  expect(await text(/approval/)).toBeUndefined()
  const names = (await ui.findAll({ type: 'Text', text: /^(lead|abc-[\w-]+)$/ })).map(found => found.text)
  expect(names).toEqual(['lead', 'abc-497-empty-input', 'abc-479-widget']) // lead and its PR's teammate on top
  await ui.unmount()

  answer()
  await asking
  const after = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await after.find({ type: 'Text', text: /lead asks you about/ }))?.text).toBeUndefined()
  await after.unmount()
})

test('only a real approval dialog marks an agent as waiting on you', async ($, on) => {
  const TEAM: AgentInfo[] = [
    { id: 'a1', teammateId: 'abc-479@team', name: 'abc-479', description: 'abc-479', type: 'teammate', status: 'running' },
  ]
  // The kit raises PermissionRequest for every ask (nobody can be asked in a test),
  // so an ask auto mode settles without a dialog can't be played here.
  on('tool.call', () => ({ result: {} }))
  on('classic.PermissionRequest', () => ({}))
  on('command.register', () => ({ value: { command: 'sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [] }))
  on('agent.list', () => ({ value: TEAM }))
  on('process.run', () => ({
    value: { exitCode: 1, stdout: '', stderr: 'no repo', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  await $.command.run({ command: 'sidebar', args: '', ...RUN }) // loads the agent list
  const header = async () => {
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    const marks = await ui.findAll({ type: 'Text', text: /^✻ $/ })
    const found = marks.some(m => m.props.color === 'warning') || undefined
    const line = (await ui.find({ type: 'Text', text: /approval|running:/ }))?.text
    await ui.unmount()
    return { found, line }
  }

  expect((await header()).found).toBeUndefined()

  // A real dialog: the agent waits on you until the call ends.
  await $.classic.PermissionRequest({ tool_name: 'Bash', tool_input: {}, agent_id: 'a1' })
  await $.command.run({ command: 'sidebar', args: 'repo', ...RUN }) // a round trip, so the write lands
  const asking = await header()
  expect(asking.found).toBe(true)
  expect(asking.line).toContain('Waiting for approval: Bash')

  await $.tool.call({ tool: 'Bash', command: 'ls', description: 'List files', agentId: 'a1' })
  await $.command.run({ command: 'sidebar', args: 'repo', ...RUN })
  const after = await header()
  expect(after.found).toBeUndefined()
  expect(after.line).toContain('running: List files ✓')
})

const pr = (number: number, more: Partial<PrRow> = {}): PrRow => ({
  number, title: `PR ${number}`, branch: `feat/x-${number}`, state: 'OPEN', isDraft: false,
  hasConflicts: false, ci: 'pass', gate: 'pass', ...more,
})

test('a teammate finds its PR by the PR its description names, else by its ticket ID', () => {
  const list = [pr(401, { branch: 'docs/end-date', title: 'docs: end date' }), pr(399, { branch: 'feat/abc-480-export' })]
  expect(prFor('docs-401', list, 'Look after PR 401')?.number).toBe(401)
  expect(prFor('abc-480', list, 'Look after PR 399')?.number).toBe(399)
  expect(prFor('abc-480', list, 'abc-480')?.number).toBe(399)
  // A description naming a PR that isn't listed falls back to the ticket ID.
  expect(prFor('abc-480', list, 'Look after PR 999')?.number).toBe(399)
  expect(prFor('docs-401', list, 'docs-401')).toBeUndefined()
  // A name that says what the work is still finds its PR by the ID at its front.
  expect(prFor('abc-480-csv-export', list, 'abc-480-csv-export')?.number).toBe(399)
})

test('merge conflicts block ready to merge, and a working teammate is not waiting on you', () => {
  const row: AgentRow = { id: 'a1', name: 'abc-479', type: 'teammate', status: 'idle', description: 'abc-479' }
  const clashing = pr(391, { hasConflicts: true })
  const phase = phaseOf(row, clashing, 0)
  expect(phase.label).toBe('merge conflicts')
  expect(teammateNeed(row, undefined, clashing, phase)).toBeUndefined()

  const ready = pr(391)
  expect(phaseOf(row, ready, 0).label).toBe('ready to merge')
  expect(teammateNeed(row, undefined, ready, { label: 'ready to merge' })).toBe('#391 ready to merge')
  expect(teammateNeed({ ...row, status: 'running' }, undefined, ready, { label: 'ready to merge' })).toBeUndefined()

  const parsed = parsePrs(JSON.stringify([
    { number: 1, title: 't', headRefName: 'b', state: 'OPEN', isDraft: false, mergeable: 'CONFLICTING' },
    { number: 2, title: 't', headRefName: 'b', state: 'OPEN', isDraft: false, mergeStateStatus: 'DIRTY' },
    { number: 3, title: 't', headRefName: 'b', state: 'OPEN', isDraft: false, mergeable: 'MERGEABLE', mergeStateStatus: 'UNSTABLE' },
  ]))
  expect(parsed.map(p => p.hasConflicts)).toEqual([true, true, false])
  // Open PRs keep their check data; the recent list only adds closed and merged ones.
  expect(mergePrs([pr(5, { gate: 'fail' })], [pr(5), pr(4, { state: 'MERGED' })]).map(p => `${p.number}${p.gate}`)).toEqual([
    '5fail',
    '4pass',
  ])
})

test('the panel fetches checks for open PRs only, and says when gh output is cut off', async ($, on) => {
  const TEAM: AgentInfo[] = [
    { id: 'a1', teammateId: 'docs-401@team', name: 'docs-401', description: 'Look after PR 401', type: 'teammate', status: 'idle' },
  ]
  const OPEN = [{
    number: 401, title: 'docs: end date', headRefName: 'docs/end-date', state: 'OPEN', isDraft: false,
    mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY', statusCheckRollup: [check('server tests'), gate('SUCCESS')],
  }]
  const calls: string[][] = []
  let isCutOff = false
  on('command.register', () => ({ value: { command: 'sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [] }))
  on('agent.list', () => ({ value: TEAM }))
  on('process.run', (_, e) => {
    if (e.argv[0] !== 'gh') return { value: { exitCode: 0, stdout: '/repo\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    calls.push([...e.argv])
    const isOpen = e.argv.includes('open')
    return {
      value: {
        exitCode: 0, stdout: isOpen ? JSON.stringify(OPEN) : '[]', stderr: '',
        isStdoutTruncated: isOpen && isCutOff, isStderrTruncated: false,
      },
    }
  })

  await $.command.run({ command: 'sidebar', args: 'repo /repo', ...RUN })
  await $.command.run({ command: 'sidebar', args: '', ...RUN }) // loads the agent list
  const all = calls.find(argv => argv.includes('all'))
  expect(all?.join(' ')).not.toContain('statusCheckRollup')
  expect(calls.find(argv => argv.includes('open'))?.join(' ')).toContain('statusCheckRollup')

  let ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /^ *Merge conflicts · / }))?.text).toBeDefined()
  expect((await ui.find({ type: 'Text', text: /^#401$/ }))?.props.color).toBe('warning')
  expect(await ui.find({ type: 'Text', text: /ready to merge/i })).toBeUndefined()
  await ui.unmount()

  isCutOff = true
  await $.command.run({ command: 'sidebar', args: 'repo /repo', ...RUN })
  ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /^PRs:/ }))?.text).toContain('output was cut off')
  await ui.unmount()
})

test('plan usage: reset times, percentages, bars and the weekly pace', () => {
  const now = new Date(2026, 10, 11, 15, 0).getTime() // Wed 11 Nov, 3:00 PM local
  expect(clockTime(new Date(2026, 10, 11, 20, 10))).toBe('8:10 PM')
  expect(clockTime(new Date(2026, 10, 11, 0, 5))).toBe('12:05 AM')
  expect(clockTime(new Date(2026, 10, 14, 12, 0))).toBe('12:00 PM')

  expect(percentShort(56)).toBe('56%')
  expect(percentShort(7.25)).toBe('7.3%')
  expect(barCells(56, 40)).toEqual({ used: 22, left: 18 })
  expect(barCells(130, 10)).toEqual({ used: 10, left: 0 })

  expect(orderWindows([
    { kind: 'seven_day', percentUsed: 40 },
    { kind: 'five_hour', percentUsed: 56 },
  ]).map(w => w.kind)).toEqual(['five_hour', 'seven_day'])

  // 40% used with the week 4.5 days gone (resets Sat noon): on track.
  const saturday = new Date(2026, 10, 14, 12, 0).toISOString()
  expect(paceLine({ kind: 'seven_day', percentUsed: 40, resetsAt: saturday }, now)).toEqual({
    text: 'on track',
    isAhead: false,
  })
  // 90% used by the same point: ahead of pace.
  const ahead = paceLine({ kind: 'seven_day', percentUsed: 90, resetsAt: saturday }, now)
  expect(ahead?.isAhead).toBe(true)
  expect(ahead?.text).toMatch(/^limit by ((Mon|Tue|Wed|Thu|Fri|Sat|Sun) )?\d{1,2}:\d\d [AP]M$/)
  // In the week's first hours, no pace yet.
  const fresh = new Date(now + 7 * 86_400_000 - 3_600_000).toISOString()
  expect(paceLine({ kind: 'seven_day', percentUsed: 2, resetsAt: fresh }, now)).toBeUndefined()
})

test('a window says when it resets: the time today, else the day and time', () => {
  const now = new Date(2026, 11, 5, 14, 0).getTime()
  const at = (d: Date) => ({ kind: 'five_hour', percentUsed: 10, resetsAt: d.toISOString() })
  expect(resetLine(at(new Date(2026, 11, 5, 20, 10)), now)).toBe('resets 8:10 PM')
  expect(resetLine(at(new Date(2026, 11, 8, 9, 0)), now)).toBe('resets Tue 9:00 AM')
  expect(resetLine(at(new Date(2026, 11, 5, 13, 0)), now)).toBeUndefined()
  expect(resetLine({ kind: 'five_hour', percentUsed: 10 }, now)).toBeUndefined()
})

test('the panel shows plan usage at its foot, and follows the engine\'s measurements', async ($, on) => {
  const inFiveHours = new Date(Date.now() + 2 * 3_600_000).toISOString()
  const inThreeDays = new Date(Date.now() + 3 * 86_400_000).toISOString()
  on('command.register', () => ({ value: { command: 'sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [] }))
  on('agent.list', () => ({ value: [] }))
  on('clock.every', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.run', () => ({
    value: { exitCode: 1, stdout: '', stderr: 'no repo', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  on('session.usage', () => ({
    value: {
      startedAt: 0,
      context: { window: 200_000 },
      rateLimits: [
        { kind: 'seven_day', percentUsed: 40, resetsAt: inThreeDays },
        { kind: 'five_hour', percentUsed: 56, resetsAt: inFiveHours },
      ],
    },
  }))
  on('session.measure', (_, e) => ({ changed: e.changed }))

  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'sidebar', args: '', ...RUN })

  let ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const text = async (pattern: RegExp) => (await ui.find({ type: 'Text', text: pattern }))?.text
  // A line per window: `Session 56%` on the left, `resets Sat 9:00 AM` on the right.
  expect(await text(/^Session $/)).toBe('Session ')
  expect(await text(/^56%$/)).toBe('56%')
  expect(await text(/^Week $/)).toBe('Week ')
  expect(await text(/^40%$/)).toBe('40%')
  expect(await text(/^resets \w{3} \d{1,2}:\d{2} [AP]M$/)).toMatch(/^resets/)
  expect(await text(/on track/)).toBeUndefined()
  await ui.unmount()

  await $.session.measure({
    context: { window: 200_000 },
    rateLimits: [
      { kind: 'five_hour', percentUsed: 61, resetsAt: inFiveHours },
      { kind: 'seven_day', percentUsed: 41, resetsAt: inThreeDays },
    ],
    changed: ['rateLimits'],
  })
  ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await text(/^61%$/)).toBe('61%')
  expect(await text(/^41%$/)).toBe('41%')
  await ui.unmount()
})

const ACCOUNT_BODY = (session: number, week: number) => JSON.stringify({
  five_hour: { utilization: session, resets_at: new Date(Date.now() + 2 * 3_600_000).toISOString() },
  seven_day: { utilization: week, resets_at: new Date(Date.now() + 3 * 86_400_000).toISOString() },
  seven_day_opus: null,
  extra_usage: { is_enabled: false },
})

test('the account usage body becomes the session and weekly windows', () => {
  const windows = parseAccountUsage(ACCOUNT_BODY(76, 42.04))
  expect(windows.map(w => [w.kind, w.percentUsed])).toEqual([['five_hour', 76], ['seven_day', 42]])
  expect(parseAccountUsage(JSON.stringify({ five_hour: null, seven_day: { utilization: null } }))).toEqual([])
})

test('the open panel shows the account usage, and it outranks the session figures', async ($, on) => {
  const fetched: Array<{ url: string; auth?: string }> = []
  let body = ACCOUNT_BODY(76, 42)
  on('command.register', () => ({ value: { command: 'sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [{ id: 'team-board', title: 'Team', isShown: true, isFocused: false, isPlaced: true }] }))
  on('ui.close', () => ({ value: undefined }))
  on('agent.list', () => ({ value: [] }))
  on('clock.every', () => ({ value: undefined }))
  on('process.run', () => ({
    value: { exitCode: 1, stdout: '', stderr: 'no repo', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [] } }))
  on('session.authorize', () => ({ value: { handle: 'h1', kind: 'bearer' } }))
  on('http.fetch', (_, e) => {
    fetched.push({ url: e.url, auth: e.init?.auth })
    return { value: { status: 200, ok: true, headers: {}, text: body } }
  })
  on('session.measure', (_, e) => ({ changed: e.changed }))

  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const text = async (pattern: RegExp) => (await ui.find({ type: 'Text', text: pattern }))?.text
  expect(fetched[0]).toEqual({ url: 'https://api.anthropic.com/api/oauth/usage', auth: 'h1' })
  expect(await text(/^76%$/)).toBe('76%')
  expect(await text(/^42%$/)).toBe('42%')

  // A fresh account reading is not overwritten by this session's own figures.
  body = ACCOUNT_BODY(77, 42)
  await $.session.measure({
    context: { window: 200_000 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 50 }, { kind: 'seven_day', percentUsed: 30 }],
    changed: ['rateLimits'],
  })
  expect(await text(/^50%$/)).toBeUndefined()
  await ui.unmount()
})

test('when the account usage fails, the session figures stand in and the panel says why', async ($, on) => {
  on('command.register', () => ({ value: { command: 'sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [{ id: 'team-board', title: 'Team', isShown: true, isFocused: false, isPlaced: true }] }))
  on('agent.list', () => ({ value: [] }))
  on('clock.every', () => ({ value: undefined }))
  on('process.run', () => ({
    value: { exitCode: 1, stdout: '', stderr: 'no repo', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [] } }))
  on('session.authorize', () => ({ value: { handle: 'h1', kind: 'bearer' } }))
  on('http.fetch', () => ({ value: { status: 401, ok: false, headers: {}, text: '' } }))
  on('session.measure', (_, e) => ({ changed: e.changed }))

  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await $.session.measure({
    context: { window: 200_000 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 50 }],
    changed: ['rateLimits'],
  })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const text = async (pattern: RegExp) => (await ui.find({ type: 'Text', text: pattern }))?.text
  expect(await text(/^50%$/)).toBe('50%')
  expect(await text(/^ this session only$/)).toBe(' this session only')
  await ui.unmount()
})

test('a row reads as agent view does: the need itself, an age, the PR number in its colors', () => {
  expect(needLabel('asks you: Merge #392?')).toBe('Merge #392?')
  expect(needLabel('#392 ready to merge')).toBe('Ready to merge')
  expect(needLabel('waiting for approval: Bash')).toBe('Waiting for approval: Bash')

  expect(age(40_000)).toBe('40s')
  expect(age(12 * 60_000)).toBe('12m')
  expect(age(3 * 3_600_000)).toBe('3h')
  expect(age(2 * 86_400_000)).toBe('2d')

  expect(prColor(pr(1))).toBe('success')
  expect(prColor(pr(1, { gate: 'fail' }))).toBe('warning')
  expect(prColor(pr(1, { ci: 'pending' }))).toBe('warning')
  expect(prColor(pr(1, { hasConflicts: true }))).toBe('warning')
  expect(prColor(pr(1, { isDraft: true }))).toBe('subtle')
  expect(prColor(pr(1, { state: 'MERGED' }))).toBe('merged')
})

test('the header counts merged work and gives way on a short pane; done rows open on a press', async ($, on) => {
  const TEAM: AgentInfo[] = [
    { id: 'a1', teammateId: 'abc-479@team', name: 'abc-479', description: 'abc-479', type: 'teammate', status: 'running', startTime: Date.now() - 12 * 60_000 },
    { id: 'a4', teammateId: 'abc-480@team', name: 'abc-480', description: 'abc-480', type: 'teammate', status: 'idle' },
  ]
  const LIST = [
    { number: 380, title: 'feat (ABC-480)', headRefName: 'feat/abc-480', state: 'MERGED', isDraft: false, statusCheckRollup: [] },
  ]
  on('command.register', () => ({ value: { command: 'sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [] }))
  on('agent.list', () => ({ value: TEAM }))
  on('process.run', (_, e) =>
    e.argv[0] === 'gh'
      ? { value: { exitCode: 0, stdout: JSON.stringify(LIST), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
      : { value: { exitCode: 0, stdout: '/work/booking-app\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } },
  )
  await $.command.run({ command: 'sidebar', args: 'repo /work/booking-app', ...RUN })
  await $.command.run({ command: 'sidebar', args: '', ...RUN })

  let ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const text = async (pattern: RegExp) => (await ui.find({ type: 'Text', text: pattern }))?.text
  expect(await text(/^booking-app$/)).toBe('booking-app')
  expect(await text(/merged$/)).toBe('1 of 2 merged')
  expect(await text(/^12m$/)).toBe('12m')
  expect(await text(/^abc-480$/)).toBeUndefined()

  await ui.press({ key: 'toggle-done' })
  expect(await text(/^abc-480$/)).toBe('abc-480')
  expect(await text(/^Done/)).toBe('Done ‹')
  await ui.unmount()

  // A short pane keeps the rows and drops the header.
  ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, scroll: { offset: 0, bodyRows: 8 } }, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /^booking-app$/ }))?.text).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /^abc-479$/ }))?.text).toBe('abc-479')
  await ui.unmount()
})

test('the question the lead ends on, in its own words', () => {
  expect(questionOf('Done.\n\nShould I stop the demo teammates and ship the 0.6.1 fixes?')).toBe(
    'Should I stop the demo teammates and ship the 0.6.1 fixes?',
  )
  expect(questionOf('It works. Want me to start?')).toBe('Want me to start?')
  expect(questionOf('- **Merge #392?**')).toBe('Merge #392?')
})

test('work with no ticket ID is working, not coding; idle and done rows take one line', async ($, on) => {
  const TEAM: AgentInfo[] = [
    { id: 'a1', teammateId: 'demo-working@team', name: 'demo-working', description: 'demo', type: 'teammate', status: 'running', startTime: Date.now() - 60_000 },
    { id: 'a2', teammateId: 'demo-idle@team', name: 'demo-idle', description: 'demo', type: 'teammate', status: 'idle' },
  ]
  on('command.register', () => ({ value: { command: 'sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [] }))
  on('agent.list', () => ({ value: TEAM }))
  on('tool.call', () => ({ result: {} }))
  // Outside a repo: no PRs, and no error line.
  on('process.run', () => ({
    value: { exitCode: 1, stdout: '', stderr: 'failed to run git: fatal: not a git repository (or any of the parent directories): .git', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  await $.command.run({ command: 'sidebar', args: '', ...RUN })
  await $.tool.call({ tool: 'Bash', command: 'npm test', description: 'Run the tests', agentId: 'a1' })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const text = async (pattern: RegExp) => (await ui.find({ type: 'Text', text: pattern }))?.text
  expect(await text(/Run the tests/)).toBe('  Running: Run the tests ✓')
  expect(await text(/Coding/)).toBeUndefined()
  expect(await text(/^idle$/)).toBe('idle') // demo-idle: one line, its state on the right
  // Each group under a dim title and its count, a blank line between its rows.
  // The title on the left, its count on the right.
  expect(await text(/^Working$/)).toBe('Working')
  expect(await text(/^Idle$/)).toBe('Idle')
  expect((await ui.findAll({ type: 'Text', text: /^1$/ })).length).toBe(2)
  expect(await text(/^Lead$/)).toBe('Lead')
  expect((await ui.find({ type: 'Text', text: /^Working/ }))?.props.dimColor).toBe(true)
  expect((await ui.findAll({ type: 'Box' })).some(box => box.props.gap === 1)).toBe(false)
  // Docked, a line clear of the close mark and a column clear of the divider.
  const root = await ui.find({ type: 'Box' })
  expect([root?.props.paddingTop, root?.props.paddingLeft]).toEqual([1, 1])
  expect(await text(/waiting for a message/)).toBeUndefined()
  expect(await text(/^PRs:/)).toBeUndefined()
  expect(await text(/merged$/)).toBeUndefined() // no repo: no header
  await ui.unmount()
})

test('one-line rows stack tight; a two-line row keeps a blank line beside it', async ($, on) => {
  const TEAM: AgentInfo[] = [
    { id: 'a1', teammateId: 'idle-a@team', name: 'idle-a', description: 'demo', type: 'teammate', status: 'idle' },
    { id: 'a2', teammateId: 'idle-b@team', name: 'idle-b', description: 'demo', type: 'teammate', status: 'idle' },
    { id: 'a3', teammateId: 'busy-a@team', name: 'busy-a', description: 'demo', type: 'teammate', status: 'running' },
    { id: 'a4', teammateId: 'busy-b@team', name: 'busy-b', description: 'demo', type: 'teammate', status: 'running' },
  ]
  on('command.register', () => ({ value: { command: 'sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [] }))
  on('agent.list', () => ({ value: TEAM }))
  on('process.run', () => ({
    value: { exitCode: 1, stdout: '', stderr: 'fatal: not a git repository', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  await $.command.run({ command: 'sidebar', args: '', ...RUN })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  // Each row sits in a Box whose marginTop is the blank line above it, in order:
  // Working (busy-a, busy-b), then Idle (idle-a, idle-b), then the usage line.
  const names = (await ui.findAll({ type: 'Text', text: /^(idle|busy)-[ab]$/ })).map(t => t.text)
  expect(names).toEqual(['busy-a', 'busy-b', 'idle-a', 'idle-b'])
  const margins = (await ui.findAll({ type: 'Box' })).map(box => box.props.marginTop).filter(m => m !== undefined)
  expect(margins.slice(0, 4)).toEqual([0, 1, 0, 0]) // busy-b apart from busy-a; idle-b tight under idle-a
  await ui.unmount()
})

test('Enter on a name shows that conversation and hands the keyboard back to the prompt', async ($, on) => {
  const calls: string[] = []
  let isOpen = false
  let isFocused = false
  on('command.register', () => ({ value: { command: 'sidebar' } }))
  on('ui.open', (_, e) => {
    calls.push(e.focus ? 'open focused' : 'open')
    // A pane opened again without focus comes back without the keys.
    if (!isOpen) isFocused = Boolean(e.focus)
    isOpen = true
    return { value: { isPlaced: true } }
  })
  on('ui.close', () => {
    calls.push('close')
    isOpen = false
    return { value: undefined }
  })
  on('ui.panes', () => ({
    value: isOpen ? [{ id: 'team-board', title: 'Team', isShown: true, isFocused, isPlaced: true }] : [],
  }))
  let viewDeny: string | undefined
  on('ui.view', (_, e) => {
    if (viewDeny) return { value: { deny: viewDeny } }
    calls.push(`view ${e.agentId ?? 'lead'}`)
    return { value: {} }
  })
  on('agent.list', () => ({ value: AGENTS }))
  on('clock.every', () => ({ value: undefined }))
  on('process.run', () => ({
    value: { exitCode: 1, stdout: '', stderr: 'not a repo', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  await $.command.run({ command: 'sidebar', args: '', ...RUN })

  // Focused: the view moves, then the panel opens again without the keys.
  let ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, isFocused: true }, surface: 'terminal' })
  calls.length = 0
  isFocused = true
  await ui.press({ key: 'view-a2' })
  await ui.unmount()
  expect(calls).toEqual(['view a2', 'close', 'open'])

  // Not focused (a click elsewhere took the keys): the view moves, the panel stays.
  calls.length = 0
  ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, view: { agentId: 'a2' } }, surface: 'terminal' })
  await ui.press({ key: 'view-lead' })
  await ui.unmount()
  expect(calls).toEqual(['view lead'])

  // The lead in view is still a name to press: Enter there hands the keys back.
  calls.length = 0
  isFocused = true
  ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, isFocused: true }, surface: 'terminal' })
  await ui.press({ key: 'view-lead' })
  await ui.unmount()
  expect(calls).toEqual(['view lead', 'close', 'open'])

  // A view the engine refuses keeps the panel and its keys.
  calls.length = 0
  isFocused = true
  viewDeny = 'teammate stopped'
  ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, isFocused: true }, surface: 'terminal' })
  await ui.press({ key: 'view-a1' })
  await ui.unmount()
  expect(calls).toEqual([])
})

test('focusing the panel lands on the first name not in view, so Enter switches at once', async ($, on) => {
  on('command.register', () => ({ value: { command: 'sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('agent.list', () => ({ value: AGENTS }))
  on('ui.panes', () => ({ value: [] }))
  on('clock.every', () => ({ value: undefined }))
  on('process.run', () => ({
    value: { exitCode: 1, stdout: '', stderr: 'not a repo', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  await $.command.run({ command: 'sidebar', args: '', ...RUN })

  const landsOn = async (view: { agentId?: string }) => {
    const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, view }, surface: 'terminal' })
    const buttons = await ui.findAll({ type: 'Button' })
    await ui.unmount()
    return buttons.filter(b => b.props.autoFocus).map(b => b.key)
  }

  // Working comes first: abc-479 (a1), then abc-498 (a3); then Idle abc-497 (a2); then the lead.
  expect(await landsOn({})).toEqual(['view-a1'])
  // In abc-479's conversation: the next name, not the one already on screen.
  expect(await landsOn({ agentId: 'a1' })).toEqual(['view-a3'])
  expect(await landsOn({ agentId: 'a3' })).toEqual(['view-a1'])
})
