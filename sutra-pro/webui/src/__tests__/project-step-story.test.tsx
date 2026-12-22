import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { HashRouter } from 'react-router-dom'
import type { TeamAgent } from '../api/chat'
import type { AuditRow, ProjectSnapshot } from '../api/project'
import type { TaskOut } from '../api/sessionFeed'
import { StepList } from '../screens/project/StepList'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import { docReads } from '../test/fixtures/teamNeighbours'
import type { Harness, RouteTable } from '../test/liveHarness'
import { fnRow } from '../test/stripKit'

/* An opened plan step: its agents' story as lines (agent tag + the row's text, the live line marked), the library entries its run used, the files it
 * made (a click opens one in the shared viewer), and the plan's phases, ids and marks on the row itself. Every URL is matched exactly. */

vi.mock('../components/session/AgentSession', () => ({ AgentSession: (p: { sessionId?: string }) => <div data-testid="agent-session" data-sid={p.sessionId ?? ''} /> }))

const PID = 'prj_abc123def456'
const DEPT = 'd_1'

const SNAP: ProjectSnapshot = {
  project: { id: PID, title: 'Inbox digest agent', status: 'running', paused: false, stop_reason: '' },
  nodes: [
    { id: 'nd_plan', project_id: PID, role: 'planner', state: 'done', task_id: 't_0' },
    { id: 'nd_read', project_id: PID, role: 'worker', title: 'Read Gmail', state: 'done', attempt: 1, task_id: 't_1' },
    { id: 'nd_send', project_id: PID, role: 'worker', title: 'Send it on Slack', state: 'running', attempt: 2, task_id: 't_2', depends_on: ['nd_read'] },
    { id: 'nd_rev', project_id: PID, role: 'reviewer', title: 'Check it', state: 'planned', depends_on: ['nd_read', 'nd_send'] },
  ],
  edges: [],
  caps: { plan: [{ ref: 'a1', dept: DEPT }] },
  spend: { calls: 0, usd: 0 },
  approvals: [],
  cards: [],
  system_cards: [],
  questions: [],
  request: 'Read my Gmail and send a short Slack digest.',
  last_message_seq: 0,
} as unknown as ProjectSnapshot

const task = (id: string, run: string): TaskOut =>
  ({ id, dept_id: DEPT, dept_name: 'Pulse', scope_node_id: null, title: id, status: 'done', run_id: run, parent_task_id: null, depends_on: [], outcome: '', created_at: '2026-12-01T10:00:00Z', started_at: null, ended_at: null, usage: {} }) as unknown as TaskOut

const step = (agent: string, label: string, over: Partial<TeamAgent> = {}): TeamAgent => fnRow(agent, { label, kind: 'step', title: `Step ${label}`, run_id: 'r_1', task_id: 't_1', session_id: `cs_${agent}`, ...over })
const READER = step('W-1', 'Reader')
const WRITER = step('W-2', 'Writer', { live: true, state: 'running' })
const AGENTS = [fnRow('identity', { run_id: 'r_1' }), fnRow('audit', { run_id: 'r_1' }), READER, WRITER]

const STATE = {
  status: 'running',
  outcome: '',
  paused: null,
  live: {},
  chat: [
    { id: 1, who: 'system', t: '09:00:00', text: 'A new run started.' },
    { id: 2, who: 'user', t: '09:00:01', text: 'Read my Gmail.' },
    { id: 3, who: 'identity', t: '09:00:05', text: 'Planned it: read, then send.' },
    { id: 4, who: 'W-1', t: '09:01:00', text: 'Funded it: $1.80' },
    { id: 5, who: 'validator', t: '09:01:30', text: 'Gate says ok.' },
    { id: 6, who: 'W-2', t: '09:02:00', text: 'Ran it, 12 mails read.' },
    { id: 7, who: 'audit', t: '09:03:00', text: 'Checking it against the LLD and 6 tests.' },
  ],
}

const TASK = 'GET /api/tasks/t_1'
const AGENTS_URL = 'GET /api/teams/d_1/agents?run=r_1'
const STORY = 'GET /api/state?dept=d_1&since=0&run=r_1'
const LIBRARY = 'GET /api/run-templates?dept=d_1&run=r_1'
const MADE = 'GET /api/artifacts?dept=d_1&run=r_1'
const SCORES = 'GET /api/audit-scores?dept=d_1&run=r_1'

const DECISIONS = {
  decisions: [
    { workflow: 'W-1', artifact: 'prd', section: 'Problem', action: 'reused', template: 'prd-problem', version: 2 },
    { workflow: 'W-2', artifact: 'prd', section: 'Users', action: 'extended', template: 'prd-users', version: 1 },
    { workflow: 'W-2', artifact: 'prd', section: 'Goals', action: 'created', template: 'prd-goals' },
  ],
}
const FILES = {
  deliverables: [
    { name: 'Product requirements', label: 'PRD', file: 'prd.md', form: 'document', workflows: ['W-1'], version: 2 },
    { name: 'Agent', file: 'agent.py', form: 'data', workflows: ['W-1', 'W-2'], version: null },
    { name: 'Digest', file: 'digest.csv', form: 'data', workflows: [], version: null },
  ],
  records: [],
}

let h: Harness | null = null
let errors: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  errors = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  window.location.hash = ''
  const missed = h?.unmatched() ?? []
  h?.restore()
  h = null
  const said = errors.mock.calls.map((c) => c.map(String).join(' '))
  errors.mockRestore()
  vi.restoreAllMocks()
  expect(missed).toEqual([])
  expect(said).toEqual([])
})

function boot(extra: RouteTable = {}, audit: AuditRow[] = [], snapshot = SNAP): void {
  h = routeFetch({ ...docReads('d_1', 'r_1'), [TASK]: task('t_1', 'r_1'), [AGENTS_URL]: AGENTS, [STORY]: STATE, [LIBRARY]: DECISIONS, [MADE]: FILES, ...extra })
  render(
    <HashRouter>
      <StepList snapshot={snapshot} audit={audit} reload={() => {}} />
    </HashRouter>,
  )
}
const open = async (name: RegExp): Promise<void> => {
  fireEvent.click(screen.getByRole('button', { name }))
  await screen.findByRole('list', { name: 'The agents of this run' })
}
const lines = async (): Promise<HTMLElement[]> => {
  const heading = await screen.findByRole('heading', { name: 'What happened' })
  return Array.from((heading.parentElement as HTMLElement).querySelectorAll<HTMLElement>('.ss-lines > li'))
}

describe('the plan on the step list', () => {
  it('groups the steps in phases, each with its id and a mark that says what it is', () => {
    boot()
    expect(screen.getAllByRole('heading', { level: 3 }).map((e) => e.textContent)).toEqual(['The work', 'Finish'])
    const read = screen.getByRole('button', { name: /Read Gmail/ })
    expect(read).toHaveTextContent('W-1')
    expect(within(read).getByRole('img', { name: 'Done' })).toHaveTextContent('✓')
    expect(screen.getByRole('button', { name: /Send it on Slack/ })).toHaveTextContent('W-2')
    expect(screen.getByRole('button', { name: /The reviewer/ })).toHaveTextContent('W-3')
  })

  it('says "Sent back" and "Audit · checking" only where the audit rows say so', () => {
    const rework: AuditRow = { seq: 2, at: 'x', action: 'node.rework', node_id: 'nd_send', reason: 'the reviewer asked for changes' }
    boot({}, [rework], { ...SNAP, nodes: SNAP.nodes!.map((n) => (n.id === 'nd_rev' ? { ...n, state: 'running' as const } : n)) })
    expect(within(screen.getByRole('button', { name: /Send it on Slack/ })).getByText('Sent back')).toBeInTheDocument()
    // sent back and not yet handed in again: the mark says so, though the step is running again
    expect(within(screen.getByRole('button', { name: /Send it on Slack/ })).getByRole('img', { name: 'Sent back, not handed in again' })).toHaveTextContent('↩')
    expect(within(screen.getByRole('button', { name: /Read Gmail/ })).getByText('Audit · checking')).toBeInTheDocument()
    expect(within(screen.getByRole('button', { name: /Read Gmail/ })).queryByText('Sent back')).toBeNull()
  })

  it('has no such chip with no audit rows', () => {
    boot()
    expect(screen.queryByText('Sent back')).toBeNull()
    expect(screen.queryByText('Audit · checking')).toBeNull()
  })
})

describe('an opened step: what its agents said', () => {
  it('lists the lines of the agents of THIS run, in order, each with its tag; the owner, the system and a function the run does not list are not agents', async () => {
    boot()
    await open(/Read Gmail/)
    const rows = await lines()
    expect(rows.map((r) => r.querySelector('.ss-who')?.textContent)).toEqual(['Identity', 'Reader', 'Writer', 'Audit'])
    expect(rows[0]).toHaveTextContent('Planned it: read, then send.')
    expect(rows[1]).toHaveTextContent('Funded it: $1.80')
    expect(within(rows[1]).getByRole('button', { name: 'Reader: open everything it did' })).toBeInTheDocument()
    expect(rows[2]).toHaveTextContent('Ran it, 12 mails read.')
    expect(rows[2]).toHaveTextContent('09:02')
    expect(screen.queryByText('A new run started.')).toBeNull()
    expect(screen.queryByText('Read my Gmail.')).toBeNull()
    expect(screen.queryByText('Gate says ok.')).toBeNull()
    expect(h!.calls().map((c) => `${c.method} ${c.url}`).sort()).toEqual([AGENTS_URL, LIBRARY, MADE, SCORES, STORY, TASK].sort())
  })

  it('marks the line of the agent that works now as live, and only that one', async () => {
    boot()
    await open(/Read Gmail/)
    const rows = await lines()
    expect(rows.map((r) => r.classList.contains('live'))).toEqual([false, false, true, false])
  })

  it('only the NEWEST line of an agent that works now is live: its earlier lines are history', async () => {
    const twice = { ...STATE, chat: [...STATE.chat.slice(0, 5), { id: 20, who: 'W-2', t: '09:01:40', text: 'Read the first mail.' }, ...STATE.chat.slice(5)] }
    boot({ [STORY]: twice })
    await open(/Read Gmail/)
    const rows = await lines()
    const writer = rows.filter((r) => r.querySelector('.ss-who')?.textContent === 'Writer')
    expect(writer.map((r) => r.textContent)).toEqual([expect.stringContaining('Read the first mail.'), expect.stringContaining('Ran it, 12 mails read.')])
    expect(writer.map((r) => r.classList.contains('live'))).toEqual([false, true])
  })

  it('an agent that works now and has said nothing yet gets a live line of its own: the tool the run names, else Working', async () => {
    const quiet = { ...STATE, chat: [], live: { 'W-2': { tool: 'Write' } } }
    boot({ [STORY]: quiet })
    await open(/Read Gmail/)
    const rows = await lines()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveTextContent('Writer')
    expect(rows[0]).toHaveTextContent('Using Write')
    expect(rows[0].classList.contains('live')).toBe(true)
  })

  it('clicking an agent’s tag opens that agent’s record, with its log read by its exact URL', async () => {
    boot({
      [AGENTS_URL]: AGENTS,
      'GET /api/activity?dept=d_1&run=r_1&who=W-1': { schema: 'activity/1', who: 'W-1', found: true, events: [{ kind: 'msg', t: '09:01:00', id: 4, msg: { id: 4, from: 'W-1', sent: true, text: 'Funded it: $1.80' } }] },
    })
    await open(/Read Gmail/)
    const rows = await lines()
    fireEvent.click(within(rows[1]).getByRole('button'))
    const dialog = await screen.findByRole('dialog', { name: 'Reader session' })
    expect(within(dialog).getByTestId('agent-session')).toHaveAttribute('data-sid', 'cs_W-1')
    expect(await within(dialog).findByText('What it did, newest first')).toBeInTheDocument()
    expect(await within(dialog).findByText('Funded it: $1.80')).toBeInTheDocument()
    expect(within(dialog).getByText('Step Reader')).toBeInTheDocument() // what it is for: the step its row names
  })

  it('pages a long story, 12 lines to a page', async () => {
    const many = { ...STATE, chat: Array.from({ length: 14 }, (_, i) => ({ id: i + 1, who: 'W-1', t: `09:00:${String(i).padStart(2, '0')}`, text: `Line ${i + 1}` })) }
    boot({ [STORY]: many })
    await open(/Read Gmail/)
    const first = await lines()
    expect(first).toHaveLength(12)
    expect(first[11]).toHaveTextContent('Line 12')
    fireEvent.click(screen.getByRole('button', { name: /^Next/ }))
    // the last page holds the rest, and the agent that works now without having said a word (the Writer) is on it, not on every page
    await waitFor(async () => expect(await lines()).toHaveLength(3))
    const last = await lines()
    expect(last[1]).toHaveTextContent('Line 14')
    expect(last[2]).toHaveTextContent('Writer')
  })
})

describe('an opened step: the library it used and the files it made', () => {
  it('lists each library entry with what was done with it, its version, its section and the workflow', async () => {
    boot()
    await open(/Read Gmail/)
    const lib = (await screen.findByRole('region', { name: 'Library' })) as HTMLElement
    const items = await within(lib).findAllByRole('listitem')
    expect(items.map((i) => i.textContent)).toEqual(['Reusedprd-problem v2Problem · W-1', 'Extendedprd-users v1Users · W-2', 'Made newprd-goalsGoals · W-2'])
  })

  it('each entry is a link into the app\'s Library: the Templates tab with that template and version, written as the Library reads it', async () => {
    boot({
      [LIBRARY]: {
        decisions: [
          ...DECISIONS.decisions,
          { workflow: 'W-3', artifact: 'prd', section: 'Pricing', action: 'extended', template: 'Landing page (B2B)', version: 3 },
          { workflow: 'W-3', artifact: 'prd', section: 'Odd', action: 'reused', template: 'a/b & c@d', version: 12 },
        ],
      },
    })
    await open(/Read Gmail/)
    const lib = (await screen.findByRole('region', { name: 'Library' })) as HTMLElement
    const links = await within(lib).findAllByRole('link')
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '#/library?entry=prd-problem%402&tab=templates',
      '#/library?entry=prd-users%401&tab=templates',
      '#/library?entry=prd-goals&tab=templates',
      '#/library?entry=Landing%20page%20(B2B)%403&tab=templates',
      '#/library?entry=a%2Fb%20%26%20c%40d%4012&tab=templates',
    ])
    expect(links[0]).toHaveTextContent('Reusedprd-problem v2Problem · W-1')
    // none of them is a link out of the app
    expect(links.some((a) => /^(\/d\/|\/console|\/\?pane)/.test(a.getAttribute('href') ?? ''))).toBe(false)
    fireEvent.click(links[3])
    expect(window.location.hash).toBe('#/library?entry=Landing%20page%20(B2B)%403&tab=templates')
  })

  it('D805: each entry says why the router chose it, in full, and when the need had too few facts for a sure match', async () => {
    boot({
      [LIBRARY]: {
        decisions: [
          { workflow: 'W-1', section: 'Work', action: 'reused', template: 'Test Pulse', version: 3, reason: 'no new fields or rules: an extend of Test Pulse@3 adds nothing, so v3 is reused', too_few_facts: { facts: 2, least: 3 } },
          { workflow: 'W-2', section: 'Menu', action: 'created', template: 'Test Menu', version: 1 },
        ],
      },
    })
    await open(/Read Gmail/)
    const lib = (await screen.findByRole('region', { name: 'Library' })) as HTMLElement
    const [first, second] = await within(lib).findAllByRole('listitem')
    const why = Array.from(first.querySelectorAll('.ss-why')).map((e) => e.textContent)
    expect(why).toEqual([
      'no new fields or rules: an extend of Test Pulse@3 adds nothing, so v3 is reused',
      'The need had 2 facts; a sure match needs 3, so the template was chosen, not matched.',
    ])
    expect(second.querySelectorAll('.ss-why')).toHaveLength(0)
    expect(within(first).getByRole('link')).toHaveAttribute('href', `#/library?entry=${encodeURIComponent('Test Pulse@3')}&tab=templates`)
  })

  it('says a run that used nothing from the library used nothing', async () => {
    boot({ [LIBRARY]: { decisions: [] } })
    await open(/Read Gmail/)
    expect(await screen.findByText('It used nothing from the library.')).toBeInTheDocument()
  })

  it('lists the files it made under Documents, Code and Results, with who made each; a click opens the file in the viewer', async () => {
    boot({ 'GET /api/artifact?name=prd.md&dept=d_1&run=r_1': () => new Response('# The PRD\n\nA real paragraph.', { headers: { 'Content-Type': 'text/plain' } }) })
    await open(/Read Gmail/)
    const made = (await screen.findByRole('region', { name: 'Files it made' })) as HTMLElement
    await within(made).findByRole('button', { name: /Product requirements/ })
    expect(within(made).getAllByRole('heading', { level: 5 }).map((e) => e.textContent)).toEqual(['Documents', 'Code', 'Results'])
    expect(within(made).getByRole('button', { name: /Product requirements/ })).toHaveTextContent('W-1 · version 2')
    expect(within(made).getByRole('button', { name: /Agent/ })).toHaveTextContent('W-1, W-2')
    expect(within(made).getByRole('button', { name: /Digest/ })).toHaveTextContent('digest.csv') // no maker recorded: the path

    fireEvent.click(within(made).getByRole('button', { name: /Product requirements/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Product requirements' })
    expect(await within(dialog).findByText('A real paragraph.')).toBeInTheDocument()
    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('a part that cannot be read says so without hiding the others', async () => {
    boot({ [LIBRARY]: () => errorEnvelope(500, 'internal', 'the library is unreadable') })
    await open(/Read Gmail/)
    expect(await screen.findByText('the library is unreadable')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'What happened' })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: /Product requirements/ })).toBeInTheDocument()
  })
})
