import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { AuditRow, ProjectSnapshot } from '../api/project'
import { WorkView } from '../screens/project/WorkView'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { FIVE, QUIET_STATE, stripRoutes } from '../test/stripKit'
import { PID, projectPageRoutes } from '../test/fixtures/project/wire'

/* The work view hands the project's audit rows to BOTH the five-agent strip (Audit's send-back line) and the step list (the Sent back chip), and the
 * strip is always on it, whatever the plan holds. */

vi.mock('../three/StepFlowScene', () => ({ default: () => <div data-testid="step-flow-scene" /> }))

const DEPT = 'pulse'
const SNAP = {
  project: { id: 'prj_1', title: 'Digest', status: 'running', paused: false },
  nodes: [
    { id: 'nd_p', project_id: 'prj_1', role: 'planner', state: 'done' },
    { id: 'nd_w', project_id: 'prj_1', role: 'worker', title: 'Build the digest', state: 'running', attempt: 2 },
  ],
  edges: [],
  caps: { plan: [{ ref: 'a1', dept: DEPT }] },
  spend: { calls: 0, usd: 0 },
  approvals: [],
  cards: [],
  system_cards: [],
  questions: [],
} as unknown as ProjectSnapshot
const REWORK: AuditRow = { seq: 2, at: 'x', action: 'node.rework', node_id: 'nd_w', reason: 'the reviewer asked for changes' }

let h: Harness | null = null
beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  const missed = h?.unmatched() ?? []
  h?.restore()
  h = null
  vi.restoreAllMocks()
  expect(missed).toEqual([])
})

const mount = (audit: AuditRow[], snapshot = SNAP): void => {
  h = routeFetch(stripRoutes(DEPT, FIVE, QUIET_STATE))
  render(
    <MemoryRouter>
      <WorkView projectId="prj_1" snapshot={snapshot} audit={audit} reload={() => {}} />
    </MemoryRouter>,
  )
}

describe('The work tab', () => {
  it('hands the audit rows to the strip and to the step list: the line, the Audit pill and the chip all say it was sent back', async () => {
    mount([REWORK])
    expect(await screen.findByText('Audit sent Build the digest back. It is being redone (try 2).')).toBeInTheDocument()
    expect(within(await screen.findByRole('button', { name: /Build the digest/ })).getByText('Sent back')).toBeInTheDocument()
  })

  it('with no audit rows nothing says it was sent back', async () => {
    mount([])
    await screen.findByRole('heading', { name: 'The five agents' })
    expect(screen.queryByText(/Sent back/)).toBeNull()
    expect(screen.queryByText(/sent .* back/)).toBeNull()
  })

  it('shows the five agents even while the plan has no step yet', async () => {
    mount([], { ...SNAP, nodes: [SNAP.nodes![0]] } as ProjectSnapshot)
    expect(await screen.findByRole('heading', { name: 'The five agents' })).toBeInTheDocument()
    expect(screen.getByText(/The team is planning the work/)).toBeInTheDocument()
  })
})

describe('the project page', () => {
  it('gives the work view the audit rows it read (GET /api/projects/{id}/audit)', async () => {
    const { ProjectScreen } = await import('../screens/ProjectScreen')
    const routes = projectPageRoutes()
    h = routeFetch({
      ...routes,
      [`GET /api/projects/${PID}/audit?after=0&limit=500`]: [{ seq: 1, at: 'x', action: 'node.rework', node_id: 'nd_000000000003', reason: 'the reviewer asked for changes' }],
      [`GET /api/projects/${PID}/audit?after=1&limit=500`]: [],
    })
    render(
      <MemoryRouter initialEntries={[`/project/${PID}`]}>
        <Routes>
          <Route path="/project/:id" element={<ProjectScreen />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Audit sent Build the site back. It is being redone.')).toBeInTheDocument()
  })
})
