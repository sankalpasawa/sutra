/** The line under the name field of an approval that would start a project ("Name it…", D427).
 *
 *  It is the one place the owner is told the name is a suggestion: the New project box no longer prints a lead of its
 *  own (nothing opens it with a name), so the wording the old box used (create_project.js:114) lives here.
 *  Served path (LIVE) with fetch stubbed; nothing is posted.
 */
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { AttentionScreen } from '../screens/AttentionScreen'

vi.mock('../api/config', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/config')>()), LIVE: true }))

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const NAMED_APPROVAL = {
  message_id: 60,
  session_id: 'cs_org',
  kind: 'approval',
  text: 'Add a new team, Pulse, to your org?',
  options: ['Approve', 'Not now'],
  change_id: 'chg-1042',
  adds: [{ ref: 'n-pulse', name: 'Pulse' }],
  asked_at: '2026-12-03T09:00:00Z',
  waiting_s: 300,
  stale: false,
}

afterEach(() => vi.unstubAllGlobals())

describe('the suggested-name hint on "Name it…"', () => {
  // mutation: restore the old wording ("Sutra suggests this name. Change it if you like — it is the project that gets made.") -> the exact text differs
  it('says, in the old box’s words, that the name is a suggestion', async () => {
    vi.stubGlobal('fetch', (url: string) => {
      if (url === '/api/needs-you') return Promise.resolve(json(200, [NAMED_APPROVAL]))
      if (url === '/api/heads-up') return Promise.resolve(json(200, []))
      if (url === '/api/ops/attention') return Promise.resolve(json(200, { quiet_hours: null, nudges_per_hour: 0 }))
      return Promise.resolve(json(500, { error: { code: 'internal', message: 'unexpected call' } }))
    })
    render(
      <MemoryRouter>
        <AttentionScreen />
      </MemoryRouter>,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Name it…' }))
    expect(screen.getByText('Sutra suggests this name for the new project. Change it if you like.')).toBeInTheDocument()
  })
})
