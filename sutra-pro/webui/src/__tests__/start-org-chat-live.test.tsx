/** The org conversation on Start (cs_org), on the app's ONE chat component.
 *
 *  It used to be a second live-chat stack (screens/start/OrgChat.tsx + hooks/useOrgChat.ts) beside
 *  components/chat/LiveChat.tsx. Both are gone; Start mounts <LiveChat variant="org" sid="cs_org">.
 *  These tests fail if that mount is dropped or loses what the old Home org chat had:
 *    - the reads are the cs_org ones (GET /api/chats/cs_org, …/messages — chat.py:66-78);
 *    - the agent's progress phase is shown (ChatSessionOut.phase, models.py:218; home.js #sprog);
 *    - the composer opens on "Tell the team", so a line goes to POST /api/chats/cs_org/messages
 *      (agent.py:78-93) — the staged path that plans a brief into projects — not to /direct;
 *    - an archived org session is read-only.
 *  fetch is stubbed, so no server is reached and no model quota is spent (RULE 4).
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

const unsub = vi.fn()
vi.mock('../api/events', () => ({
  subscribeEvents: () => unsub,
}))

import { StartScreen } from '../screens/StartScreen'
import { ORG_SESSION_ID, fetchOrgHistory, fetchOrgSession, sendOrgMessage } from '../api/orgChat'
import type { ChatMessageOut, ChatSessionOut } from '../api/chat'

interface Call {
  method: string
  url: string
  body: unknown
}
const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

let calls: Call[]
let history: ChatMessageOut[]
let session: ChatSessionOut

const sessionOut = (over: Partial<ChatSessionOut> = {}): ChatSessionOut => ({
  id: ORG_SESSION_ID,
  node_id: 'root',
  kind: 'org',
  title: 'Sutra',
  writable: true,
  status: 'active',
  last_message_id: 0,
  ...over,
})

const msg = (over: Partial<ChatMessageOut> = {}): ChatMessageOut => ({
  id: 1,
  session_id: ORG_SESSION_ID,
  role: 'agent',
  who: 'Sutra',
  kind: 'text',
  text: 'It is with the Web team.',
  at: 't1',
  ...over,
})

beforeEach(() => {
  calls = []
  history = []
  session = sessionOut()
  // the composer remembers a mode per chat in localStorage; this runner's window.localStorage has
  // none of the Storage methods (see chat-draft.test.tsx), so every test starts from the default.
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    calls.push({ method, url, body: init.body ? JSON.parse(String(init.body)) : undefined })
    if (method === 'POST' && url.includes('/messages')) return Promise.resolve(json(202, { message_id: 7, turn: 'started' }))
    if (method === 'GET' && url.includes('/messages'))
      return Promise.resolve(json(200, { messages: history, next_after: history.at(-1)?.id ?? 0 }))
    if (method === 'GET' && /\/api\/chats\/[^/?]+$/.test(url)) return Promise.resolve(json(200, session))
    if (url === '/api/departments' && method === 'GET') return Promise.resolve(json(200, []))
    if (url.startsWith('/api/engine/settings')) return Promise.resolve(json(200, { output_types: [] }))
    return Promise.resolve(json(200, {}))
  })
})
afterEach(() => vi.unstubAllGlobals())

const atStart = (): void => {
  render(
    <MemoryRouter>
      <StartScreen />
    </MemoryRouter>,
  )
}

/* ---------------- the org-scoped api wrappers (kept from the retired stack's tests) ---------------- */

describe('orgChat api', () => {
  it('pins the session id to the backend constant', () => {
    expect(ORG_SESSION_ID).toBe('cs_org')
  })

  it('GETs the org history at the cs_org messages route and returns the wire shape', async () => {
    history = [msg({ id: 3, text: 'Hello' })]
    const page = await fetchOrgHistory()
    expect(calls[0]).toMatchObject({ method: 'GET', url: '/api/chats/cs_org/messages?after=0&limit=200' })
    expect(page.messages[0]).toMatchObject({ id: 3, text: 'Hello' })
    expect(page.next_after).toBe(3)
  })

  it('GETs the org session state, phase included', async () => {
    session = sessionOut({ phase: 'planning' })
    const s = await fetchOrgSession()
    expect(calls[0]).toMatchObject({ method: 'GET', url: '/api/chats/cs_org' })
    expect(s).toMatchObject({ kind: 'org', phase: 'planning' })
  })

  it('POSTs the owner line to the cs_org messages route (fetch is stubbed — never live)', async () => {
    const r = await sendOrgMessage('Make a café site')
    expect(calls[0]).toEqual({ method: 'POST', url: '/api/chats/cs_org/messages', body: { text: 'Make a café site' } })
    expect(r).toEqual({ message_id: 7, turn: 'started' })
  })
})

/* ---------------- the one chat component, mounted by Start ---------------- */

describe('Start mounts the shared chat on cs_org', () => {
  it('reads the cs_org session and history and shows the stored thread', async () => {
    history = [msg({ id: 1, text: 'It is with the Web team.' })]
    atStart()

    expect(await screen.findByText('It is with the Web team.')).toBeInTheDocument()
    const chat = calls.filter((c) => c.url.startsWith('/api/chats/'))
    expect(chat.map((c) => c.url).sort()).toEqual(['/api/chats/cs_org', '/api/chats/cs_org/messages?after=0&limit=200'])
    // the shared component's frame, not a second org-only panel
    expect(screen.getByRole('complementary', { name: /chat with company/i })).toBeInTheDocument()
  })

  it('shows the chat agent’s progress phase', async () => {
    session = sessionOut({ phase: 'planning' })
    atStart()
    expect(await screen.findByTitle(/what the chat agent is doing now/i)).toHaveTextContent('Planning')
  })

  it('sends the owner line to POST /api/chats/cs_org/messages, not to the model directly', async () => {
    atStart()
    const box = await screen.findByRole('textbox', { name: /message company/i })
    // the org chat opens on the staged path, as the old Home composer did
    expect(screen.getByRole('button', { name: 'Tell the team' })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.change(box, { target: { value: 'ship the café site' } })
    fireEvent.submit(box.closest('form')!)

    await waitFor(() => {
      const post = calls.find((c) => c.method === 'POST' && c.url.startsWith('/api/chats/'))
      expect(post?.url).toBe('/api/chats/cs_org/messages')
      expect(post?.body).toEqual({ text: 'ship the café site' })
    })
    expect(calls.some((c) => c.url.includes('/direct'))).toBe(false)
    expect(screen.getByText('ship the café site')).toBeInTheDocument()
  })

  it('makes an archived org conversation read-only', async () => {
    session = sessionOut({ writable: false, status: 'archived' })
    atStart()
    expect(await screen.findByText(/this chat is read-only/i)).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: /message company/i })).not.toBeInTheDocument()
  })
})
