import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Sidebar } from '../components/shell/Sidebar'
import { StartScreen } from '../screens/StartScreen'
import { routeFetch, type Harness } from '../test/liveHarness'
import { startReads } from '../test/startKit'

// the served app: `fetch` is answered by exact `METHOD /path?query` keys; a URL outside the table fails the test (afterEach)
vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())

let net: Harness
beforeEach(() => {
  net = routeFetch(startReads({ 'GET /api/projects': [] }))
})
afterEach(() => {
  const stray = net.unmatched()
  net.restore()
  expect(stray).toEqual([])
})

describe('Sidebar', () => {
  it('renders brand, nav and the project groups (closed), with no sample project and no sample count', async () => {
    render(
      <MemoryRouter>
        <Sidebar />
      </MemoryRouter>,
    )
    expect(screen.getByText('Sutra Pro')).toBeInTheDocument()
    expect(screen.getByText('New project')).toBeInTheDocument()
    expect(screen.getByText('Library')).toBeInTheDocument()
    expect(screen.getByText('Vault')).toBeInTheDocument()
    // every group starts closed; the server holds no team, so nothing is drawn under it
    expect(screen.getByRole('button', { name: 'All projects' })).toHaveAttribute('aria-expanded', 'false')
    expect(await screen.findByRole('button', { name: 'People & HR' })).toBeInTheDocument()
    expect(screen.queryByText('Gmail to Slack digest agent')).not.toBeInTheDocument()
    // the attention badge reflects the live /api/needs-you count (0 when nothing waits): no dot at 0
    expect(document.querySelector('.navrow .badge-dot')).toBeNull()
    const reads = net.calls().map((c) => `${c.method} ${c.url}`)
    expect(reads).toEqual(expect.arrayContaining(['GET /api/departments', 'GET /api/needs-you', 'GET /api/sections']))
  })
})

describe('StartScreen', () => {
  it('shows the chat-first prompt and keeps Start disabled until there is text', async () => {
    render(
      <MemoryRouter>
        <StartScreen />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: 'What should we make next?' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Start/ })).toBeDisabled()
    expect(await screen.findByRole('option', { name: 'Website' })).toBeInTheDocument()
  })
})
