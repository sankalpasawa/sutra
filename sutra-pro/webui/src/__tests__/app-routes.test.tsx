import { render, screen, fireEvent } from '@testing-library/react'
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
        '/api/connectors/setup?refresh=true', // Settings' Set-up-a-model group (D636)
        '/api/work?limit=50',
        '/api/work/count',
        '/api/work/tags',
        '/api/recipes',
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

describe('App routes', () => {
  it.each([
    ['/work', 'Work'],
    ['/recipes', 'Recipes'],
    ['/logs', 'Logs & diagnostics'],
    ['/settings', 'Settings & logs'],
  ])('%s shows %s', (path, heading) => {
    at(path)
    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeInTheDocument()
  })

  it('the sidebar links to Work and Recipes, and Settings links to the logs', () => {
    expect(primaryNav.map((n) => n.to)).toEqual(expect.arrayContaining(['/work', '/recipes']))
    at('/settings')
    fireEvent.click(screen.getByRole('link', { name: 'Logs & diagnostics' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Logs & diagnostics' })).toBeInTheDocument()
  })

  it('an unknown address goes to the start screen', () => {
    at('/nowhere')
    expect(screen.getByRole('heading', { name: 'What should we make next?' })).toBeInTheDocument()
  })
})
