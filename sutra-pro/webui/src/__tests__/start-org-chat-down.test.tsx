/** The Start screen's org conversation when the server cannot answer it (cs_org unreadable).
 *
 *  There is no sample thread any more: the one chat component shows the server's own words as an error, draws none of the
 *  old sample lines, closes its composer (nothing can be sent to a session that was never read) and makes no request but
 *  the reads. fetch is the exact-URL harness, so no server is reached and no model quota is spent.
 */
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { StartScreen } from '../screens/StartScreen'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { startReads } from '../test/startKit'

let h: Harness
afterEach(() => h?.restore())

const SESSION = 'GET /api/chats/cs_org'
const MESSAGES = 'GET /api/chats/cs_org/messages?after=0&limit=200'

const atStart = (): void => {
  render(
    <MemoryRouter>
      <StartScreen />
    </MemoryRouter>,
  )
}

describe('Start org conversation when the server cannot answer', () => {
  it('shows the server’s error, none of the old sample thread, and a closed composer', async () => {
    h = routeFetch(
      startReads({
        [SESSION]: () => errorEnvelope(503, 'unavailable', 'The chat store is down.'),
        [MESSAGES]: () => errorEnvelope(503, 'unavailable', 'The chat store is down.'),
      }),
    )
    atStart()

    expect(await screen.findByRole('alert')).toHaveTextContent('The chat store is down.')
    expect(screen.getByRole('complementary', { name: /chat with company/i })).toBeInTheDocument()
    // the sample thread this screen used to show when it had no backend
    expect(screen.queryByText(/I'm the chat agent for the whole company/)).toBeNull()
    expect(screen.queryByText('Where did the café website land?')).toBeNull()
    // nothing can be sent to a session that was never read
    expect(screen.getByText('This chat is read-only.')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: /message company/i })).toBeNull()
    // every request the screen made is a read from the table (the output pick, the org chat, the sections, the welcome flag, the team list, the project last picked, what Decide for me answered), and none is a write
    await waitFor(() => expect([...new Set(h.calls().map((c) => `${c.method} ${c.url}`))].sort()).toEqual([SESSION, MESSAGES, 'GET /api/decided?limit=20', 'GET /api/departments', 'GET /api/engine/settings', 'GET /api/needs-you', 'GET /api/ops/welcome', 'GET /api/sections', 'GET /api/teams/last'].sort()))
    expect(h.calls().every((c) => c.method === 'GET')).toBe(true)
    expect(h.unmatched()).toEqual([])
  })

  it('keeps the brief composer and the conversation apart', () => {
    h = routeFetch(startReads())
    atStart()
    // the one-shot "what should we make" box is still its own control above the conversation
    expect(screen.getByRole('textbox', { name: /describe what to make/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Start' })).toBeInTheDocument()
  })
})
