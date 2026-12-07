import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('../api/events', () => ({ subscribeEvents: () => vi.fn() }))
// The plan page draws its step flow as a Three.js scene; a Canvas cannot run in jsdom (no WebGL, no ResizeObserver), and this file is
// about the header and the Agent view, so the scene is stood in for by a div. Its own tests are step-graph-surface.test.tsx.
vi.mock('../three/StepFlowScene', () => ({ default: () => <div data-testid="step-flow-scene" /> }))

import type { TeamAgent } from '../api/chat'
import type { ProjectSnapshot } from '../api/project'
import type { TaskOut } from '../api/sessionFeed'
import { ProjectScreen } from '../screens/ProjectScreen'
import { routeFetch } from '../test/liveHarness'
import { NOTHING_SCORED } from '../test/fixtures/teamNeighbours'
import type { Harness, RouteTable } from '../test/liveHarness'
import { page, tailUrl, userPrompt } from '../test/sessionKit'
import { stripRoutes } from '../test/stripKit'

/* The plan page (ProjectScreen) header: "Agent view" (every message and call), "Open the team" (a React Router link to the native
 * team page, never a server page), the bell on the shared badge primitive, and the agent cards' "See everything it did".
 * The harness matches every method + URL exactly; a URL outside a table fails the test. Nothing reaches a server. */

const PID = 'prj_abc123def456'
const DEPT = 'web-design'

const SNAP: ProjectSnapshot = {
  project: { id: PID, title: 'Inbox digest agent', status: 'running', paused: false, failure_policy: 'stop_branch', decide_for_me: false, budget_usd: 20, stop_reason: '' },
  nodes: [
    { id: 'nd_000000000001', project_id: PID, role: 'planner', state: 'done', task_id: 'tsk_000000000001' },
    { id: 'nd_000000000002', project_id: PID, role: 'worker', title: 'Read Gmail', state: 'done', task_id: 'tsk_000000000002', calls: 6, usd: 0.82, minutes: 3.4 },
    { id: 'nd_000000000003', project_id: PID, role: 'worker', title: 'Build the digest', state: 'running', task_id: 'tsk_000000000003', calls: 9, usd: 1.41, minutes: 5.1 },
  ],
  edges: [],
  caps: { plan: [{ ref: 'a1', dept: DEPT }] },
  spend: { calls: 15, usd: 2.23 },
  approvals: [],
  cards: [],
  system_cards: [],
  questions: [],
  request: 'Read my Gmail and send a short Slack digest.',
  last_message_seq: 0,
}

const task = (id: string, run: string): TaskOut =>
  ({ id, dept_id: DEPT, dept_name: 'Web design', scope_node_id: null, title: id, status: 'running', run_id: run, parent_task_id: null, depends_on: [], outcome: '', created_at: '2026-12-01T10:00:00Z', started_at: null, ended_at: null, usage: {} }) as unknown as TaskOut

const AGENT: TeamAgent = {
  agent: 'a2',
  label: 'Builder',
  kind: 'step',
  title: 'Build the digest',
  session_id: 'cs_builder',
  node_id: 'n_2',
  run_id: 'run_3',
  task_id: 'tsk_000000000003',
  state: 'running',
  live: false,
  status: 'active',
  own: null,
  effective: { provider: 'claude', model: 'sonnet', effort: 'high' },
  usage: { calls: 9, usd: 1.41, tokens_in: 100, tokens_out: 50, by_purpose: {} },
  last_at: '2026-12-01T10:05:00Z',
}

const FILES = {
  files: [],
  totals: { files: 0, bytes: 0, chars: 0 },
  mode: 'whole',
  limits: { max_files: 50, max_bytes: 20971520, max_chars: 400000, instructions_chars: 4000, memory_entries: 30, entry_chars: 300, whole_chars: 50000, chat_block_chars: 1, run_block_chars: 1, attached_chars: 1 },
}
const CTX = { off: false, mode: 'whole', sig: 's', chat_stable: '', chat_context: '', run_block: '', parts: [], files_used: [], files_total: 0, memory_on: true, sizes: { chat_stable: 0, chat_context: 0, run_block: 0 } }

const NEEDS = { id: 'x', kind: 'question', title: 'A question', project_id: PID }

/** Everything the plan page reads on mount, plus what an opened panel reads. */
function table(needs: unknown[], extra: RouteTable = {}): RouteTable {
  return {
    [`GET /api/projects/${PID}`]: SNAP,
    [`GET /api/projects/${PID}/audit?after=0&limit=500`]: [],
    [`GET /api/projects/${PID}/messages?after=0&limit=500`]: [],
    ...stripRoutes(DEPT),
    [`GET /api/artifacts?dept=${DEPT}`]: { deliverables: [], records: [] }, // the Files tab's "What the team made"
    [`GET /api/audit-scores?dept=${DEPT}`]: NOTHING_SCORED, // and the result Audit wrote for each file
    [`GET /api/teams/${DEPT}/files`]: FILES,
    [`GET /api/teams/${DEPT}/instructions`]: { text: '', rev: 'r', updated_at: null, max_chars: 4000 },
    [`GET /api/teams/${DEPT}/memory`]: { enabled: true, entries: [], rev: 'r', max_entries: 30, entry_chars: 300 },
    [`GET /api/teams/${DEPT}/context`]: CTX,
    'GET /api/needs-you': needs,
    'GET /api/departments': [],
    'GET /api/sections': { version: 1, sections: [] },
    [`GET /api/chats?node_id=${DEPT}`]: [],
    ...extra,
  }
}

let h: Harness | null = null
let errors: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  errors = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  const missed = h?.unmatched() ?? []
  h?.restore()
  h = null
  expect(missed).toEqual([])
  const said = errors.mock.calls.map((c) => c.map(String).join(' '))
  errors.mockRestore()
  vi.restoreAllMocks()
  expect(said).toEqual([])
})

function boot(t: RouteTable): void {
  h = routeFetch(t)
  render(
    <MemoryRouter initialEntries={[`/p/${PID}`]}>
      <Routes>
        <Route path="/p/:id" element={<ProjectScreen />} />
        <Route path="/team/:deptId" element={<div>the team page</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

const header = (): HTMLElement => document.querySelector('header.proj-head') as HTMLElement

describe('the plan page header', () => {
  it('"Open the team" is a router link to the native team page, and nothing in the header points at a server page', async () => {
    boot(table([]))
    const link = await screen.findByRole('link', { name: 'Open the team' })
    expect(link).toHaveAttribute('href', `/team/${DEPT}`)
    for (const a of Array.from(header().querySelectorAll('a[href]'))) expect(a.getAttribute('href')).not.toMatch(/^\/d\/|\/console|\?pane=/)
    fireEvent.click(link)
    expect(await screen.findByText('the team page')).toBeInTheDocument()
  })

  it('the bell sits in the shared badge anchor: a dot with the count when 2 wait, no dot at 0', async () => {
    boot(table([NEEDS, { ...NEEDS, id: 'y' }]))
    const bell = await screen.findByRole('button', { name: 'Attention, 2 waiting' })
    const anchor = bell.querySelector('.badge-anchor') as HTMLElement
    expect(anchor).not.toBeNull()
    expect(within(anchor).getByRole('img', { name: '2 waiting' })).toHaveTextContent('2')
    expect(anchor.querySelector('.badge-dot')).toHaveTextContent('2')
    cleanup()
    h!.restore()

    boot(table([]))
    const quiet = await screen.findByRole('button', { name: 'Attention' })
    expect(quiet.querySelector('.badge-anchor')).not.toBeNull()
    expect(quiet.querySelector('.badge-dot')).toBeNull()
  })
})

describe('"Agent view"', () => {
  it('lists the plan’s steps (not the planner), reads a picked step’s task then its run’s agents, and Esc gives focus back to the button', async () => {
    boot(
      table([], {
        'GET /api/tasks/tsk_000000000003': task('tsk_000000000003', 'run_3'),
        [`GET /api/teams/${DEPT}/agents?run=run_3`]: [AGENT],
        [tailUrl('cs_builder')]: page({ session_id: 'cs_builder', events: [userPrompt(1, 'build it')] }),
      }),
    )
    const button = await screen.findByRole('button', { name: 'Agent view' })
    expect(button).toHaveAttribute('title', 'Every message and call')
    button.focus()
    fireEvent.click(button)

    const dialog = await screen.findByRole('dialog', { name: 'Agent view' })
    const steps = within(within(dialog).getByRole('navigation', { name: 'The steps of this plan' })).getAllByRole('button').filter((b) => b.hasAttribute('aria-pressed'))
    expect(steps.map((b) => within(b).getByText(/Read Gmail|Build the digest|planner/i).textContent)).toEqual(['Read Gmail', 'Build the digest'])
    // nothing is read until a step is picked
    expect(h!.calls().map((c) => c.url)).not.toContain('/api/tasks/tsk_000000000003')

    const before = h!.calls().length
    fireEvent.click(steps[1])
    fireEvent.click(await within(dialog).findByRole('button', { name: /Builder/ }))
    await within(dialog).findByText('build it')
    expect(h!.calls().slice(before).map((c) => `${c.method} ${c.url}`)).toEqual([
      'GET /api/tasks/tsk_000000000003',
      `GET /api/teams/${DEPT}/agents?run=run_3`,
      tailUrl('cs_builder'),
    ])

    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Agent view' })).toBeNull())
    expect(button).toHaveFocus()
  })

  it('an agent card’s "See everything it did" opens the panel on that card’s step', async () => {
    boot(
      table([], {
        'GET /api/tasks/tsk_000000000002': task('tsk_000000000002', 'run_2'),
        [`GET /api/teams/${DEPT}/agents?run=run_2`]: [{ ...AGENT, label: 'Reader', session_id: 'cs_reader', run_id: 'run_2', task_id: 'tsk_000000000002' }],
      }),
    )
    await screen.findByRole('button', { name: 'Agent view' })
    fireEvent.click(screen.getByRole('tab', { name: 'Files' }))
    fireEvent.click(await screen.findByRole('button', { name: /The agents of each step/ }))
    const strip = await screen.findByRole('group', { name: 'The agents on this project' })
    const card = strip.querySelector('[data-node="nd_000000000002"]') as HTMLElement
    fireEvent.click(within(card).getByRole('button', { name: 'See everything it did' }))

    const dialog = await screen.findByRole('dialog', { name: 'Agent view' })
    expect(await within(dialog).findByRole('button', { name: /Reader/ })).toBeInTheDocument()
    expect(within(dialog).getByRole('heading', { level: 3, name: 'Read Gmail' })).toBeInTheDocument()
    expect(h!.calls().map((c) => `${c.method} ${c.url}`)).toEqual(
      expect.arrayContaining(['GET /api/tasks/tsk_000000000002', `GET /api/teams/${DEPT}/agents?run=run_2`]),
    )
  })
})
