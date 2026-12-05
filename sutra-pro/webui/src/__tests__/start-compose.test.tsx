import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { StartScreen } from '../screens/StartScreen'
import { routeFetch } from '../test/liveHarness'

/** vite dev / tests (!LIVE): a picked file is stored through the server before its chip is ready, and no sample project is offered. */
describe('StartScreen composer attachments (!LIVE)', () => {
  function renderScreen(): void {
    render(
      <MemoryRouter>
        <StartScreen />
      </MemoryRouter>,
    )
  }

  it('stores a picked file through the org chat store, shows its chip ready only once the server answered, and removes it', async () => {
    const h = routeFetch({
      'GET /api/engine/settings': { effective: { usd_budget: 20 } },
      'GET /api/chats/cs_org': { id: 'cs_org', node_id: 'root', kind: 'org', title: 'Sutra', writable: true, status: 'active', last_message_id: 0 },
      'GET /api/chats/cs_org/messages?after=0&limit=200': { messages: [], next_after: 0 },
      'POST /api/chats/cs_org/attachments': { id: 'a'.repeat(64), name: 'brief.pdf', kind: 'pdf', size: 5 },
    })
    try {
      renderScreen()
      const input = document.querySelector('input[type="file"]') as HTMLInputElement
      const file = new File(['hello'], 'brief.pdf', { type: 'application/pdf' })
      // jsdom's File has no arrayBuffer(); the app reads the bytes with it for the upload body
      Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode('hello').buffer })
      fireEvent.change(input, { target: { files: [file] } })
      const chip = screen.getByText('brief.pdf').closest('.file-chip')
      // not ready until the store has answered
      expect(chip).toHaveClass('file-chip-uploading')
      await waitFor(() => expect(chip).toHaveClass('file-chip-ready'))
      expect(h.calls().filter((c) => c.method === 'POST')).toEqual([
        { method: 'POST', url: '/api/chats/cs_org/attachments', body: { name: 'brief.pdf', content_b64: 'aGVsbG8=' } },
      ])
      expect(h.unmatched()).toEqual([])
      fireEvent.click(screen.getByRole('button', { name: 'Remove brief.pdf' }))
      expect(screen.queryByText('brief.pdf')).not.toBeInTheDocument()
    } finally {
      h.restore()
    }
  })

  it('offers no sample project: with no team read, there is no picker to open (the picker is proven live in start-compose-live)', () => {
    renderScreen()
    expect(screen.getByRole('heading', { name: 'What should we make next?' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /pick a project/i })).not.toBeInTheDocument()
  })

  it('keeps the output-type pick and the scope menu on the composer', () => {
    renderScreen()
    expect(screen.getByLabelText('What should we make?')).toBeInTheDocument() // the output select
    expect(screen.getByRole('button', { name: /all projects/i })).toBeInTheDocument()
  })
})
