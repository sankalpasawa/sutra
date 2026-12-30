import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import App from '../App'
import { primaryNav } from '../components/shell/nav'
import { routeFetch, type Harness } from '../test/liveHarness'
import { startReads } from '../test/startKit'
import { tableFor } from '../test/liveFixtures'

// Every screen reachable from the shell renders its own heading. The shell (sidebar, welcome card) reads the real endpoints, answered here
// by exact URL; a read outside the table fails the test (afterEach), so no screen quietly asks for something this file did not expect.
let net: Harness
beforeEach(() => {
  net = routeFetch(
    startReads({
      'GET /api/projects': [],
      // what Work, Recipes, Logs and Settings read on their own (the recorded live shapes)
      ...tableFor([
        '/api/connectors/setup?refresh=true', // Settings' Set-up-a-model group (D685)
        '/api/heads-up',
        '/api/work?limit=25',
        '/api/work/count',
        '/api/work/tags',
        '/api/recipes',
        '/api/recipes?archived=1',
        '/api/recipes/rcp_00112233aabb',
        '/api/ops/info',
        '/api/ops/doctor',
        '/api/atoms/log?after=0&limit=500',
        '/api/connectors/status',
        '/api/connectors/policy',
        '/api/connectors/models',
        '/api/connectors/workdir',
        '/api/limits',
        '/api/ops/attention',
        '/api/recurring',
        '/api/notes',
        '/api/appearance',
        '/api/ops/update-setting',
        '/api/usage?include_stub=0&newest=true&limit=50',
        '/api/health',
        '/api/config',
      ]),
    }),
  )
})
afterEach(() => {
  const stray = net.unmatched()
  net.restore()
  expect(stray).toEqual([])
})
function at(path: string): void {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

/** What the open page calls itself: the name of its region, or its heading. */
const names = (): (string | null)[] => {
  const main = within(screen.getByRole('main'))
  return [...main.queryAllByRole('region').map((r) => r.getAttribute('aria-label')), ...main.queryAllByRole('heading', { level: 1 }).map((h) => h.textContent)]
}

describe('App routes', () => {
  it.each([
    ['/', 'Start'],
    ['/new', 'New project'],
    ['/work', 'Work'],
    ['/recipes', 'Recipes'],
    ['/logs', 'Work log'],
    ['/settings', 'Models'],
  ])('%s shows %s', async (path, name) => {
    at(path)
    await waitFor(() => expect(names()).toContain(name))
  })

  it('the sidebar leads to every page of its list, and to the settings and logs', async () => {
    at('/')
    const side = within(screen.getByRole('navigation', { name: 'Projects and sections' }))
    for (const { label, to } of primaryNav) expect(side.getByRole('link', { name: label })).toHaveAttribute('href', to)
    fireEvent.click(side.getByRole('link', { name: 'Settings and logs' }))
    await waitFor(() => expect(names()).toContain('Models'))
  })

  it('an unknown address goes to Start', async () => {
    at('/nowhere')
    await waitFor(() => expect(names()).toContain('Start'))
  })
})
