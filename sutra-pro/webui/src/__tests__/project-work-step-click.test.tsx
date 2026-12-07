import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { ReactElement } from 'react'

vi.mock('../api/events', () => ({ subscribeEvents: () => vi.fn() }))

const stage = vi.hoisted(() => ({ reduced: false }))
vi.mock('framer-motion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('framer-motion')>()),
  useReducedMotion: () => stage.reduced,
}))

// jsdom has no WebGL: the Three.js scene is stood in for by one button per step that does exactly what the real scene's mesh does on a
// click (calls `onSelectStep(box.id)`), and says whether it was handed the prop at all. The scene's own click wiring is in
// step-graph-surface.test.tsx.
vi.mock('../three/StepFlowScene', () => ({
  default: ({
    horizontal,
    onSelectStep,
  }: {
    horizontal: { boxes: { id: string; name: string }[] }
    onSelectStep?: (id: string) => void
  }): ReactElement => (
    <div data-testid="step-flow-scene" data-select={typeof onSelectStep}>
      {horizontal.boxes.map((b) => (
        <button key={b.id} type="button" data-scene-step={b.id} onClick={() => onSelectStep?.(b.id)}>
          {`scene ${b.name}`}
        </button>
      ))}
    </div>
  ),
}))

import type { ProjectSnapshot } from '../api/project'
import type { TaskOut } from '../api/sessionFeed'
import { ProjectScreen } from '../screens/ProjectScreen'
import { routeFetch } from '../test/liveHarness'
import { stripRoutes } from '../test/stripKit'
import type { Harness, RouteTable } from '../test/liveHarness'

/* The project page, tab "The work": a click on a step of the flow opens the Agent view on that step, the panel an agent card's "See
 * everything it did" opens (project-agent-view.test.tsx). Through the flat SVG (reduced motion, no WebGL) and through the scene.
 * The harness matches every method + URL exactly; a URL outside a table fails the test. Nothing reaches a server. */

const PID = 'prj_abc123def456'
const DEPT = 'web-design'
const READ = 'nd_000000000002'
const BUILD = 'nd_000000000003'

const SNAP: ProjectSnapshot = {
  project: { id: PID, title: 'Inbox digest agent', status: 'running', paused: false, failure_policy: 'stop_branch', decide_for_me: false, budget_usd: 20, stop_reason: '' },
  nodes: [
    { id: 'nd_000000000001', project_id: PID, role: 'planner', state: 'done', task_id: 'tsk_000000000001' },
    { id: READ, project_id: PID, role: 'worker', title: 'Read Gmail', state: 'done', task_id: 'tsk_000000000002', depends_on: [], calls: 6, usd: 0.82, minutes: 3.4 },
    { id: BUILD, project_id: PID, role: 'worker', title: 'Build the digest', state: 'running', task_id: 'tsk_000000000003', depends_on: [READ], calls: 9, usd: 1.41, minutes: 5.1 },
  ],
  edges: [{ from: READ, to: BUILD, kind: 'depends_on' }],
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

const FILES = {
  files: [],
  totals: { files: 0, bytes: 0, chars: 0 },
  mode: 'whole',
  limits: { max_files: 50, max_bytes: 20971520, max_chars: 400000, instructions_chars: 4000, memory_entries: 30, entry_chars: 300, whole_chars: 50000, chat_block_chars: 1, run_block_chars: 1, attached_chars: 1 },
}
const CTX = { off: false, mode: 'whole', sig: 's', chat_stable: '', chat_context: '', run_block: '', parts: [], files_used: [], files_total: 0, memory_on: true, sizes: { chat_stable: 0, chat_context: 0, run_block: 0 } }

/** Everything the plan page reads on mount, plus what an opened panel reads for each of the two steps. */
const TABLE: RouteTable = {
  ...stripRoutes(DEPT),
  [`GET /api/projects/${PID}`]: SNAP,
  [`GET /api/projects/${PID}/audit?after=0&limit=500`]: [],
  [`GET /api/projects/${PID}/messages?after=0&limit=500`]: [],
  [`GET /api/teams/${DEPT}/files`]: FILES,
  [`GET /api/teams/${DEPT}/instructions`]: { text: '', rev: 'r', updated_at: null, max_chars: 4000 },
  [`GET /api/teams/${DEPT}/memory`]: { enabled: true, entries: [], rev: 'r', max_entries: 30, entry_chars: 300 },
  [`GET /api/teams/${DEPT}/context`]: CTX,
  'GET /api/needs-you': [],
  'GET /api/departments': [],
  'GET /api/sections': { version: 1, sections: [] },
  [`GET /api/chats?node_id=${DEPT}`]: [],
  [`GET /api/artifacts?dept=${DEPT}`]: { deliverables: [], records: [] }, // the Page tab: this plan's team made no page
  'GET /api/tasks/tsk_000000000002': task('tsk_000000000002', 'run_2'),
  'GET /api/tasks/tsk_000000000003': task('tsk_000000000003', 'run_3'),
  [`GET /api/teams/${DEPT}/agents?run=run_2`]: [],
  [`GET /api/teams/${DEPT}/agents?run=run_3`]: [],
}

let h: Harness | null = null
let errors: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  stage.reduced = false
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

function boot(): void {
  h = routeFetch(TABLE)
  render(
    <MemoryRouter initialEntries={[`/p/${PID}`]}>
      <Routes>
        <Route path="/p/:id" element={<ProjectScreen />} />
      </Routes>
    </MemoryRouter>,
  )
}

const asked = (): string[] => h!.calls().map((c) => `${c.method} ${c.url}`)

describe('a step of the flow on the plan page', () => {
  it('through the flat drawing: pressing a step opens the Agent view on THAT step, and reads that step’s task', async () => {
    stage.reduced = true
    boot()
    expect(await screen.findByRole('img', { name: '2 steps and the order they run in' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Agent view' })).toBeNull()

    // the second step, so a panel that opened on the first (or on none) is told apart from one that opened on the one pressed
    const buttons = screen.getAllByRole('button', { name: /^Build the digest, / })
    fireEvent.click(buttons[0])

    const dialog = await screen.findByRole('dialog', { name: 'Agent view' })
    expect(within(dialog).getByRole('heading', { level: 3, name: 'Build the digest' })).toBeInTheDocument()
    expect(within(dialog).queryByRole('heading', { level: 3, name: 'Read Gmail' })).toBeNull()
    expect(within(dialog).getByRole('button', { name: /Build the digest/, pressed: true })).toBeInTheDocument()
    await waitFor(() => expect(asked()).toContain(`GET /api/teams/${DEPT}/agents?run=run_3`))
    expect(asked()).toContain('GET /api/tasks/tsk_000000000003')
    expect(asked()).not.toContain('GET /api/tasks/tsk_000000000002')

    // Esc closes it
    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Agent view' })).toBeNull())
  })

  it('through the flat drawing, by keyboard: Enter on a step opens it as a click does', async () => {
    stage.reduced = true
    boot()
    await screen.findByRole('img', { name: '2 steps and the order they run in' })
    fireEvent.keyDown(screen.getAllByRole('button', { name: /^Read Gmail, / })[0], { key: 'Enter' })
    const dialog = await screen.findByRole('dialog', { name: 'Agent view' })
    expect(within(dialog).getByRole('heading', { level: 3, name: 'Read Gmail' })).toBeInTheDocument()
  })

  it('through the scene: it is handed `onSelectStep`, and a step it reports opens the panel on that exact id', async () => {
    boot()
    const scene = await screen.findByTestId('step-flow-scene')
    expect(scene).toHaveAttribute('data-select', 'function')
    expect(screen.queryByRole('dialog', { name: 'Agent view' })).toBeNull()

    fireEvent.click(scene.querySelector(`[data-scene-step="${BUILD}"]`) as HTMLElement)
    const dialog = await screen.findByRole('dialog', { name: 'Agent view' })
    expect(within(dialog).getByRole('heading', { level: 3, name: 'Build the digest' })).toBeInTheDocument()
    await waitFor(() => expect(asked()).toContain(`GET /api/teams/${DEPT}/agents?run=run_3`))
  })
})
