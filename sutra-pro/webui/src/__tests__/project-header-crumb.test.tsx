/** HEAD-CRUMB on the project page: above the title the crumb names the section and the team the plan runs in ("Clients / Pulse"); it
 *  never repeats the title (the page used to print the title twice). The served page is stubbed with the live harness. */
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PID, DEPT, projectPageRoutes, projectSnapshot } from '../test/fixtures/project/wire'
import { routeFetch, type Harness } from '../test/liveHarness'

// jsdom has no WebGL: the step-flow scene is stood in (its own surface is proved in step-graph-surface.test.tsx)
vi.mock('../three/StepFlowScene', () => ({ default: () => <div data-testid="step-flow-scene" /> }))

let net: Harness | undefined
afterEach(() => {
  cleanup()
  expect(net?.unmatched() ?? []).toEqual([])
  net?.restore()
  vi.resetModules()
})

async function mount(routes: Record<string, unknown>): Promise<void> {
  net = routeFetch(routes as never)
  vi.resetModules()
  const { ProjectScreen } = await import('../screens/ProjectScreen')
  render(
    <MemoryRouter initialEntries={[`/project/${PID}`]}>
      <Routes>
        <Route path="/project/:id" element={<ProjectScreen />} />
      </Routes>
    </MemoryRouter>,
  )
  await screen.findByRole('heading', { level: 1, name: 'Launch notes site' })
}
const crumb = (): Element | null => document.querySelector('.ph-crumb')

describe('the crumb above the project title', () => {
  it('is "Clients / Pulse" for a team filed in a section, and the title is printed once', async () => {
    await mount({ ...projectPageRoutes(), 'GET /api/sections': { version: 1, sections: [{ id: 'sec_ab12cd', name: 'Clients', teams: [DEPT], collapsed: false }] } })
    await waitFor(() => expect(crumb()).toHaveTextContent(/^Clients \/ Pulse$/))
    expect(screen.getAllByText('Launch notes site')).toHaveLength(1)
  })

  it('is "All projects / Pulse" for a team in no section', async () => {
    await mount(projectPageRoutes())
    await waitFor(() => expect(crumb()).toHaveTextContent(/^All projects \/ Pulse$/))
  })

  it('leaves out the team when it is named like the title', async () => {
    await mount({ ...projectPageRoutes(), 'GET /api/departments': [{ id: DEPT, name: 'Launch notes site', node_status: 'idle' }] })
    await waitFor(() => expect(crumb()).toHaveTextContent(/^All projects$/))
  })

  it('has no crumb for a plan with no team to name', async () => {
    const snap = projectSnapshot()
    await mount({ ...projectPageRoutes({ ...snap, caps: { plan: [], conflict_edges: [] } }), 'GET /api/departments': [] })
    expect(await screen.findByText('Live')).toBeInTheDocument()
    expect(crumb()).toBeNull()
  })

  it('reads the team list and the sections by their exact URLs', async () => {
    await mount(projectPageRoutes())
    await waitFor(() => expect(crumb()).not.toBeNull())
    const reads = net!.calls().map((c) => `${c.method} ${c.url}`)
    expect(reads).toContain('GET /api/departments')
    expect(reads).toContain('GET /api/sections')
  })
})
