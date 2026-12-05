import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { StartScreen } from '../screens/StartScreen'
import { routeFetch, type Harness } from '../test/liveHarness'
import { startReads } from '../test/startKit'

// the served app: `fetch` is answered by exact `METHOD /path?query` keys, and a URL outside the table fails the test (afterEach)
vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())

let net: Harness

/** The composer attaches files with no network write, and no sample project is offered. */
describe('StartScreen composer attachments', () => {
  async function renderScreen(): Promise<void> {
    net = routeFetch(startReads())
    render(
      <MemoryRouter>
        <StartScreen />
      </MemoryRouter>,
    )
    // the output pick has read its types: the composer is complete
    await screen.findByRole('option', { name: 'Website' })
  }

  afterEach(() => {
    const stray = net.unmatched()
    net.restore()
    expect(stray).toEqual([])
  })

  it('attaches a picked file as a chip (ready, nothing written) and removes it', async () => {
    await renderScreen()
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    const file = new File(['hello'], 'brief.pdf', { type: 'application/pdf' })
    fireEvent.change(input, { target: { files: [file] } })
    expect(screen.getByText('brief.pdf')).toBeInTheDocument()
    expect(net.calls().filter((c) => c.method !== 'GET')).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Remove brief.pdf' }))
    expect(screen.queryByText('brief.pdf')).not.toBeInTheDocument()
  })

  it('offers no sample project: with no team read, there is no picker to open (the picker is proven live in start-compose-live)', async () => {
    await renderScreen()
    expect(screen.getByRole('heading', { name: 'What should we make next?' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /pick a project/i })).not.toBeInTheDocument()
    expect(net.calls().map((c) => `${c.method} ${c.url}`)).toContain('GET /api/departments')
  })

  it('keeps the output-type pick and the scope menu on the composer', async () => {
    await renderScreen()
    expect(screen.getByLabelText('What should we make?')).toBeInTheDocument() // the output select
    expect(screen.getByRole('button', { name: /all projects/i })).toBeInTheDocument()
  })
})
