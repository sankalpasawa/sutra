import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ProjectScreen } from '../screens/ProjectScreen'
import { errorEnvelope, routeFetch, type Harness } from '../test/liveHarness'
import { PID, projectPageRoutes, projectSnapshot } from '../test/fixtures/project/wire'

// The served app, fetch stubbed by exact URL. There is no sample project: what is drawn is what the server answered.
vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())
// jsdom has no WebGL: the step-flow scene is stood in (its own surface is proved in step-graph-surface.test.tsx)
vi.mock('../three/StepFlowScene', () => ({ default: () => <div data-testid="step-flow-scene" /> }))

let net: Harness | undefined
afterEach(() => net?.restore())

function renderProject(id = PID): void {
  render(
    <MemoryRouter initialEntries={[`/project/${id}`]}>
      <Routes>
        <Route path="/project/:id" element={<ProjectScreen />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('ProjectScreen (served)', () => {
  it('reads its own project and draws the header and the four tabs', async () => {
    net = routeFetch(projectPageRoutes())
    renderProject()
    expect(await screen.findByRole('heading', { name: 'Launch notes site' })).toBeInTheDocument()
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['The work', 'Result', 'Files', 'How it was made'])
    // the three reads of the page, exact URLs; nothing else was asked
    const reads = net.calls().map((c) => `${c.method} ${c.url}`)
    expect(reads).toContain(`GET /api/projects/${PID}`)
    expect(reads).toContain(`GET /api/projects/${PID}/audit?after=0&limit=500`)
    expect(reads).toContain(`GET /api/projects/${PID}/messages?after=0&limit=500`)
    expect(net.unmatched()).toEqual([])
  })

  it('says "Loading the project" until the server answers, with no sample in its place', () => {
    net = routeFetch({ [`GET /api/projects/${PID}`]: () => new Promise<never>(() => {}), [`GET /api/projects/${PID}/audit?after=0&limit=500`]: [], [`GET /api/projects/${PID}/messages?after=0&limit=500`]: [] })
    renderProject()
    expect(screen.getByText('Loading the project…')).toBeInTheDocument()
    expect(screen.queryByRole('tab')).toBeNull()
  })

  it('a project that does not exist (404) says so, and shows no project', async () => {
    net = routeFetch({
      ...projectPageRoutes(),
      [`GET /api/projects/${PID}`]: errorEnvelope(404, 'not_found', 'no such project'),
    })
    renderProject()
    expect(await screen.findByRole('heading', { name: 'No such project' })).toBeInTheDocument()
    expect(screen.getByText('It may have been removed, or the link is out of date.')).toBeInTheDocument()
    expect(screen.queryByRole('tab')).toBeNull()
    expect(screen.queryByText('Launch notes site')).toBeNull()
  })

  it('a failed first read says why, with the server\'s own sentence', async () => {
    net = routeFetch({
      ...projectPageRoutes(),
      [`GET /api/projects/${PID}`]: errorEnvelope(500, 'internal', 'the store is locked'),
    })
    renderProject()
    expect(await screen.findByRole('heading', { name: 'This project could not load' })).toBeInTheDocument()
    expect(screen.getByText('the store is locked')).toBeInTheDocument()
  })

  it('shows "Live" while the project runs', async () => {
    net = routeFetch(projectPageRoutes())
    renderProject()
    await screen.findByRole('heading', { name: 'Launch notes site' })
    expect(screen.getByText('Live')).toBeInTheDocument()
  })

  it('does not show "Live" once the project is done', async () => {
    net = routeFetch(projectPageRoutes(projectSnapshot({ status: 'done' })))
    renderProject()
    await screen.findByRole('heading', { name: 'Launch notes site' })
    expect(screen.queryByText('Live')).toBeNull()
  })
})
