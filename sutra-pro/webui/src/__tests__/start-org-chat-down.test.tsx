/** The Start screen's org conversation when the server cannot answer it (cs_org unreadable).
 *
 *  There is no sample thread any more: the one chat component shows the server's own words as an error, draws none of the
 *  old sample lines, closes its composer (nothing can be sent to a session that was never read) and makes no request but
 *  the reads. fetch is the exact-URL harness, so no server is reached and no model quota is spent.
 */
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { StartScreen } from '../screens/StartScreen'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'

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
    h = routeFetch({
      'GET /api/engine/settings': { effective: { usd_budget: 20 } },
      [SESSION]: () => errorEnvelope(503, 'unavailable', 'The chat store is down.'),
      [MESSAGES]: () => errorEnvelope(503, 'unavailable', 'The chat store is down.'),
    })
    atStart()

    expect(await screen.findByRole('alert')).toHaveTextContent('The chat store is down.')
    expect(screen.getByRole('complementary', { name: /chat with company/i })).toBeInTheDocument()
    // the sample thread this screen used to show when it had no backend
    expect(screen.queryByText(/I'm the chat agent for the whole company/)).toBeNull()
    expect(screen.queryByText('Where did the café website land?')).toBeNull()
    // nothing can be sent to a session that was never read
    expect(screen.getByText('This chat is read-only.')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: /message company/i })).toBeNull()
    expect(h.calls().map((c) => `${c.method} ${c.url}`).sort()).toEqual([SESSION, MESSAGES, 'GET /api/engine/settings'].sort())
    expect(h.unmatched()).toEqual([])
  })

  it('keeps the brief composer and the conversation apart', () => {
    h = routeFetch({
      'GET /api/engine/settings': { effective: { usd_budget: 20 } },
      [SESSION]: { id: 'cs_org', node_id: 'root', kind: 'org', title: 'Sutra', writable: true, status: 'active', last_message_id: 0 },
      [MESSAGES]: { messages: [], next_after: 0 },
    })
    atStart()
    // the one-shot "what should we make" box is still its own control above the conversation
    expect(screen.getByRole('textbox', { name: /describe what to make/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Start' })).toBeInTheDocument()
  })
})
