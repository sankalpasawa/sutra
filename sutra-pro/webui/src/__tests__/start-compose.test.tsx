import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { StartScreen } from '../screens/StartScreen'
import { routeFetch, type Harness, type RouteTable } from '../test/liveHarness'
import { startReads } from '../test/startKit'

// the served app: `fetch` is answered by exact `METHOD /path?query` keys, and a URL outside the table fails the test (afterEach)
vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())

let net: Harness

/** The composer stores a picked file through the org chat store (the server answers before the chip is ready), and no sample project is offered. */
describe('StartScreen composer attachments', () => {
  async function renderScreen(extra: RouteTable = {}): Promise<void> {
    net = routeFetch(startReads(extra))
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

  it('stores a picked file through the org chat store, shows its chip ready only once the server answered, and removes it', async () => {
    await renderScreen({ 'POST /api/chats/cs_org/attachments': { id: 'a'.repeat(64), name: 'brief.pdf', kind: 'pdf', size: 5 } })
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    const file = new File(['hello'], 'brief.pdf', { type: 'application/pdf' })
    // jsdom's File has no arrayBuffer(); the app reads the bytes with it for the upload body
    Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode('hello').buffer })
    fireEvent.change(input, { target: { files: [file] } })
    const chip = screen.getByText('brief.pdf').closest('.file-chip')
    // not ready until the store has answered
    expect(chip).toHaveClass('file-chip-uploading')
    await waitFor(() => expect(chip).toHaveClass('file-chip-ready'))
    expect(net.calls().filter((c) => c.method === 'POST')).toEqual([
      { method: 'POST', url: '/api/chats/cs_org/attachments', body: { name: 'brief.pdf', content_b64: 'aGVsbG8=' } },
    ])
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
