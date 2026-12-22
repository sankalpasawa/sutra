import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import type { TeamAgent } from '../api/chat'
import type { ProjectSnapshot } from '../api/project'
import type { TaskOut } from '../api/sessionFeed'
import { StepList } from '../screens/project/StepList'
import { SEE_ALL } from '../screens/project/StepAgents'
import { routeFetch } from '../test/liveHarness'
import { NOTHING_SCORED } from '../test/fixtures/teamNeighbours'
import type { Harness, RouteTable } from '../test/liveHarness'
import { page, tailUrl, userPrompt } from '../test/sessionKit'

/* Each plan step opens (closed on first paint) onto the agents of ITS run: GET /api/tasks/{task_id} (api/tasks.py:115) gives the
 * run and the team, GET /api/teams/{dept}/agents?run={run} (api/agent_chats.py) gives the agents. Every URL is matched exactly by
 * the harness; a URL outside the table fails the test. Nothing reaches a server and nothing starts a run. */

const PID = 'prj_abc123def456'

const SNAP: ProjectSnapshot = {
  project: { id: PID, title: 'Inbox digest agent', status: 'running', paused: false, stop_reason: '' },
  nodes: [
    { id: 'nd_000000000001', project_id: PID, role: 'planner', state: 'done', task_id: 't_0' },
    { id: 'nd_000000000002', project_id: PID, role: 'worker', title: 'Read Gmail', state: 'done', attempt: 1, task_id: 't_1' },
    { id: 'nd_000000000003', project_id: PID, role: 'worker', title: 'Send it on Slack', state: 'planned', attempt: 1 },
  ],
  edges: [],
  caps: { plan: [{ ref: 'a1', dept: 'd_1' }] },
  spend: { calls: 0, usd: 0 },
  approvals: [],
  cards: [],
  system_cards: [],
  questions: [],
  request: 'Read my Gmail and send a short Slack digest.',
  last_message_seq: 0,
}

const TASK: TaskOut = {
  id: 't_1',
  dept_id: 'd_1',
  dept_name: 'Pulse',
  scope_node_id: null,
  title: 'Read Gmail',
  status: 'done',
  run_id: 'r_1',
  parent_task_id: null,
  depends_on: [],
  outcome: '',
  created_at: '2026-12-01T10:00:00Z',
  started_at: '2026-12-01T10:00:01Z',
  ended_at: null,
  usage: { calls: 0, usd: 0, tokens_in: 0, tokens_out: 0 } as TaskOut['usage'],
} as TaskOut

const agent = (over: Partial<TeamAgent>): TeamAgent => ({
  agent: 'a1',
  label: 'Reader',
  kind: 'step',
  title: 'Read Gmail',
  session_id: 'cs_reader',
  node_id: 'n_1',
  run_id: 'r_1',
  task_id: 't_1',
  state: 'done',
  live: false,
  status: 'active',
  own: null,
  effective: { provider: 'claude', model: 'sonnet', effort: 'high' },
  usage: { calls: 4, usd: 0.5, tokens_in: 1200, tokens_out: 300, by_purpose: {} },
  last_at: '2026-12-01T10:05:00Z',
  ...over,
})

const READER = agent({})
const WRITER = agent({ agent: 'a2', label: 'Writer', session_id: 'cs_writer', state: 'running', live: true })
// another run of the same team: it must never show under this step
const OTHER_RUN = agent({ agent: 'a9', label: 'Old Timer', session_id: 'cs_old', run_id: 'r_0' })

const TASK_URL = 'GET /api/tasks/t_1'
const AGENTS_URL = 'GET /api/teams/d_1/agents?run=r_1'
// what an opened step reads under its agents (project-step-story.test.tsx is about these three)
const STORY_URL = 'GET /api/state?dept=d_1&since=0&run=r_1'
const LIBRARY_URL = 'GET /api/run-templates?dept=d_1&run=r_1'
const MADE_URL = 'GET /api/artifacts?dept=d_1&run=r_1'
const SCORES_URL = 'GET /api/audit-scores?dept=d_1&run=r_1'

let h: Harness | null = null
let errors: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  // framer-motion measures a fold's `height: auto` and puts the scroll back; jsdom has no scrollTo
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  errors = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  h?.restore()
  h = null
  const said = errors.mock.calls.map((c) => c.map(String).join(' '))
  errors.mockRestore()
  vi.restoreAllMocks()
  expect(said).toEqual([])
})

function boot(extra: RouteTable = {}): void {
  h = routeFetch({
    [TASK_URL]: TASK,
    [AGENTS_URL]: [READER, WRITER, OTHER_RUN],
    [STORY_URL]: { status: 'idle', outcome: '', paused: null, chat: [], live: {} },
    [LIBRARY_URL]: { decisions: [] },
    [MADE_URL]: { deliverables: [], records: [] },
    [SCORES_URL]: NOTHING_SCORED,
    [tailUrl('cs_writer')]: page({ session_id: 'cs_writer', events: [userPrompt(1, 'write the digest')] }),
    [tailUrl('cs_reader')]: page({ session_id: 'cs_reader', events: [userPrompt(1, 'read the mail')] }),
    ...extra,
  })
  render(<StepList snapshot={SNAP} reload={() => {}} />)
}

const stepButton = (name: string): HTMLElement => screen.getByRole('button', { name: new RegExp(name) })

describe('a plan step opens onto the agents of its run', () => {
  it('starts closed and asks the server for nothing until a step is opened', () => {
    boot()
    expect(stepButton('Read Gmail')).toHaveAttribute('aria-expanded', 'false')
    expect(stepButton('Send it on Slack')).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('list', { name: 'The agents of this run' })).toBeNull()
    expect(h!.calls()).toEqual([])
  })

  it('reads exactly the task, then that run’s agents, then what the step shows under them, once opened', async () => {
    boot()
    fireEvent.click(stepButton('Read Gmail'))
    await screen.findByRole('list', { name: 'The agents of this run' })
    expect(stepButton('Read Gmail')).toHaveAttribute('aria-expanded', 'true')
    await waitFor(() => expect(h!.calls()).toHaveLength(6))
    const asked = h!.calls().map((c) => `${c.method} ${c.url}`)
    expect(asked.slice(0, 2)).toEqual([TASK_URL, AGENTS_URL])
    expect(asked.slice(2).sort()).toEqual([LIBRARY_URL, MADE_URL, SCORES_URL, STORY_URL].sort())
  })

  it('shows only the agents of that run', async () => {
    boot()
    fireEvent.click(stepButton('Read Gmail'))
    const chips = await screen.findByRole('list', { name: 'The agents of this run' })
    expect(within(chips).getByText('Reader')).toBeInTheDocument()
    expect(within(chips).getByText('Writer')).toBeInTheDocument()
    expect(within(chips).queryByText('Old Timer')).toBeNull()
  })

  it('a step that has not started says so and reads nothing', async () => {
    boot()
    fireEvent.click(stepButton('Send it on Slack'))
    expect(await screen.findByText('Not started yet.')).toBeInTheDocument()
    expect(h!.calls()).toEqual([])
    expect(h!.unmatched()).toEqual([])
  })

  it('a running agent shows the live dot and a finished one does not', async () => {
    boot()
    fireEvent.click(stepButton('Read Gmail'))
    const chips = await screen.findByRole('list', { name: 'The agents of this run' })
    const chip = (label: string): HTMLElement => within(chips).getByRole('button', { name: new RegExp(label) })
    expect(within(chip('Writer')).getByRole('img', { name: 'Running now' })).toBeInTheDocument()
    expect(within(chip('Reader')).queryByRole('img', { name: 'Running now' })).toBeNull()
  })

  it('hovering or focusing a chip shows its model and “Click to see everything it did”', async () => {
    boot()
    fireEvent.click(stepButton('Read Gmail'))
    const chips = await screen.findByRole('list', { name: 'The agents of this run' })
    expect(SEE_ALL).toBe('Click to see everything it did')
    expect(screen.queryByRole('tooltip')).toBeNull()

    const reader = within(chips).getByRole('button', { name: /Reader/ })
    fireEvent.mouseEnter(reader.closest('li') as HTMLElement)
    const hover = screen.getByRole('tooltip')
    expect(hover).toHaveTextContent('claude · sonnet · high')
    expect(hover).toHaveTextContent('Calls4')
    expect(hover).toHaveTextContent('Spend$0.50')
    expect(hover).toHaveTextContent('Click to see everything it did')
    fireEvent.mouseLeave(reader.closest('li') as HTMLElement)
    expect(screen.queryByRole('tooltip')).toBeNull()

    fireEvent.focus(within(chips).getByRole('button', { name: /Writer/ }))
    expect(screen.getByRole('tooltip')).toHaveTextContent('Click to see everything it did')
  })

  it('the hover card is a role card: name, role, what it is for, the facts the row holds, and the closing sentence', async () => {
    boot({
      [AGENTS_URL]: [agent({ agent: 'audit', label: 'Audit', kind: 'function', title: '', session_id: 'cs_audit' }), READER],
    })
    fireEvent.click(stepButton('Read Gmail'))
    const chips = await screen.findByRole('list', { name: 'The agents of this run' })

    fireEvent.mouseEnter(within(chips).getByRole('button', { name: /Audit/ }).closest('li') as HTMLElement)
    const fn = screen.getByRole('tooltip')
    expect(fn).toHaveTextContent('Checks every result') // its role, the product's own words
    expect(fn).toHaveTextContent('Reads each result in full, scores it against its done-test and the charter') // what it is for
    expect(fn).toHaveTextContent('Calls4')
    expect(fn).toHaveTextContent('Spend$0.50')
    expect(fn).toHaveTextContent('Last active')
    expect(fn).toHaveTextContent('Click to see everything it did')
    fireEvent.mouseLeave(within(chips).getByRole('button', { name: /Audit/ }).closest('li') as HTMLElement)

    // a builder is a step: its role is "Step" and what it is for is the step's own title; a fact the row lacks is left out
    fireEvent.mouseEnter(within(chips).getByRole('button', { name: /Reader/ }).closest('li') as HTMLElement)
    const st = screen.getByRole('tooltip')
    expect(st).toHaveTextContent('Step')
    expect(st).toHaveTextContent('Read Gmail')
  })

  it('a card of an agent with no recorded spend says nothing about spend', async () => {
    boot({ [AGENTS_URL]: [agent({ usage: { calls: 0, usd: null as unknown as number, tokens_in: 0, tokens_out: 0, by_purpose: {} }, last_at: null })] })
    fireEvent.click(stepButton('Read Gmail'))
    const chips = await screen.findByRole('list', { name: 'The agents of this run' })
    fireEvent.mouseEnter(within(chips).getByRole('button', { name: /Reader/ }).closest('li') as HTMLElement)
    const hover = screen.getByRole('tooltip')
    expect(hover).toHaveTextContent('Calls0')
    expect(hover).not.toHaveTextContent('Spend')
    expect(hover).not.toHaveTextContent('Last active')
  })

  it('clicking an agent opens its own session, not the first agent’s', async () => {
    boot()
    fireEvent.click(stepButton('Read Gmail'))
    const chips = await screen.findByRole('list', { name: 'The agents of this run' })
    fireEvent.click(within(chips).getByRole('button', { name: /Writer/ }))

    const dialog = await screen.findByRole('dialog', { name: 'Writer session' })
    await within(dialog).findByText('write the digest')
    const urls = h!.calls().map((c) => `${c.method} ${c.url}`)
    expect(urls).toContain(tailUrl('cs_writer'))
    expect(urls).not.toContain(tailUrl('cs_reader'))

    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})
