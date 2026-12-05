/** AgentOrgScreen against the real endpoints (fetch stubbed, LIVE on):
 *   - Overview/Detail really refetch GET /api/graph?level=chart|full
 *   - This-team/All-teams really refetch GET /api/graph?...&dept=<team>
 *   - the live chip and the honest error banner
 *   - the unseen-message dots: seeded from GET /api/chats, bumped by a `chat.message` frame of
 *     GET /api/events, cleared when the owner opens the node
 *   - the find box renders the chat hits of GET /api/find and a hit opens that chat
 *   - a drift note's "Say" posts the words to the org chat (POST /api/chats/cs_org/messages)
 *
 *  RULE 7: the one write (the org-chat POST) is exercised against this stub only — never a live server.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AgentOrgScreen } from '../screens/AgentOrgScreen'

vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

/* ---------------- the wire the stub serves ---------------- */

const GRAPH = {
  version: 1,
  chart_version: 1,
  nodes: [
    { id: 'root', kind: 'root', label: 'Sutra Pro', status: 'idle', chat_session_id: 'cs_org' },
    { id: 'growth', kind: 'department', label: 'Growth', status: 'running', dept_id: 'growth', chat_session_id: 'cs_0000000000aa' },
    { id: 'ops', kind: 'department', label: 'Operations', status: 'idle', dept_id: 'ops', chat_session_id: 'cs_0000000000bb' },
  ],
  edges: [
    { src: 'root', dst: 'growth', kind: 'contains' },
    { src: 'root', dst: 'ops', kind: 'contains' },
  ],
}
const CHART = [
  { id: 'root', kind: 'root', name: 'Sutra Pro', parent_id: null, position: 0 },
  { id: 'growth', kind: 'department', name: 'Growth', parent_id: 'root', position: 0, purpose: 'Reach the people who need it' },
  { id: 'brand', kind: 'division', name: 'Brand', parent_id: 'growth', position: 0 },
]
const SAY = 'Close the Brand division'
const NOTES = {
  notes: [{ kind: 'quiet', nodes: [{ id: 'brand', label: 'Brand' }], words: 'Brand has had no work for a while.', say: SAY }],
  total: 1,
}
const FIND = {
  teams: [{ team_id: 'growth', team_name: 'Growth', node_id: 'growth', kind: 'department', address: 'Growth', matched_on: ['name'], snippet: '' }],
  counts: { department: 1 },
  truncated: false,
  messages: [{ session_id: 'cs_0000000000aa', message_id: 3, title: 'Growth chat', snippet: 'the landing copy', at: '2026-12-03T09:00:00Z', archived: true }],
}
/** GET /api/chats (chat.py:57-64): one session per node, with the newest message id. */
const sessions = (lastMessageId: number) => [
  { id: 'cs_0000000000aa', node_id: 'growth', kind: 'department', title: 'Growth chat', writable: true, status: 'active', last_message_id: lastMessageId },
  { id: 'cs_0000000000bb', node_id: 'ops', kind: 'department', title: 'Ops chat', writable: true, status: 'active', last_message_id: 0 },
]

/* ---------------- a fake SSE stream, so a chat.message frame can be delivered ---------------- */

type Listener = (e: Event) => void
class FakeEventSource {
  static all: FakeEventSource[] = []
  listeners = new Map<string, Listener[]>()
  constructor(public url: string) {
    FakeEventSource.all.push(this)
  }
  addEventListener(type: string, fn: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn])
  }
  removeEventListener(type: string, fn: Listener): void {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((f) => f !== fn))
  }
  close(): void {}
  static emit(type: string, data: unknown): void {
    FakeEventSource.all.forEach((es) => {
      ;(es.listeners.get(type) ?? []).forEach((fn) => fn({ data: JSON.stringify(data), lastEventId: '1' } as unknown as Event))
    })
  }
}

/* ---------------- the stub ---------------- */

interface Call {
  method: string
  url: string
  body?: unknown
}
let calls: Call[] = []
const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function serve(opts: { graphStatus?: number; chats?: unknown; postStatus?: number } = {}): void {
  calls = []
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    const body = init.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ method, url: String(url), body })
    const path = String(url).split('?')[0]
    if (method === 'POST' && path === '/api/chats/cs_org/messages') {
      return Promise.resolve(
        (opts.postStatus ?? 202) >= 300
          ? json(opts.postStatus as number, { error: { code: 'rules', message: 'The chat is busy' } })
          : json(202, { message_id: 42, turn: 'started' }),
      )
    }
    if (path === '/api/graph') return Promise.resolve(json(opts.graphStatus ?? 200, opts.graphStatus === 500 ? { error: { code: 'internal', message: 'down' } } : GRAPH))
    if (path === '/api/chart') return Promise.resolve(json(200, { version: 1, nodes: CHART }))
    if (path === '/api/chart/notes') return Promise.resolve(json(200, NOTES))
    if (path === '/api/chart/changes') return Promise.resolve(json(200, []))
    if (path === '/api/chats') return Promise.resolve(json(200, opts.chats ?? sessions(7)))
    if (path === '/api/find') return Promise.resolve(json(200, FIND))
    if (path === '/api/projects') return Promise.resolve(json(200, []))
    if (path === '/api/departments') return Promise.resolve(json(200, []))
    if (path === '/api/needs-you') return Promise.resolve(json(200, []))
    return Promise.resolve(json(404, { error: { code: 'not_found', message: path } }))
  })
}

function mount(): { container: HTMLElement } {
  const { container } = render(
    <MemoryRouter initialEntries={['/agent-org']}>
      <Routes>
        <Route path="/agent-org" element={<AgentOrgScreen />} />
        <Route path="/chat/:sid" element={<ChatStub />} />
      </Routes>
    </MemoryRouter>,
  )
  return { container }
}
function ChatStub(): JSX.Element {
  return <h1>chat page</h1>
}
const chatOpened = (): HTMLElement | null => screen.queryByRole('heading', { name: 'chat page' })
const urlsFor = (path: string): string[] => calls.filter((c) => c.url.split('?')[0] === path).map((c) => c.url)

/** This runner has no working localStorage, so the hook's own in-memory seen marker is what the dot reads
 *  (its durable copy is unit-tested in unseen-messages.test.ts with a stubbed store). */
const forget = (): void => {
  try {
    window.localStorage.clear()
  } catch {
    /* no store in this runner */
  }
}

beforeEach(() => {
  FakeEventSource.all = []
  vi.stubGlobal('EventSource', FakeEventSource)
  forget()
})
afterEach(() => {
  vi.unstubAllGlobals()
  forget()
})

/* ---------------- Overview / Detail and This-team / All-teams ---------------- */

describe('AgentOrgScreen — the toggles refetch the real graph', () => {
  it('Overview reads ?level=chart and Detail reads ?level=full', async () => {
    serve()
    mount()
    await waitFor(() => expect(urlsFor('/api/graph')).toContain('/api/graph?level=chart'))
    fireEvent.click(screen.getByRole('button', { name: 'Detail' }))
    await waitFor(() => expect(urlsFor('/api/graph')).toContain('/api/graph?level=full'))
    fireEvent.click(screen.getByRole('button', { name: 'Overview' }))
    await waitFor(() => expect(urlsFor('/api/graph').filter((u) => u === '/api/graph?level=chart').length).toBeGreaterThan(1))
  })

  it('This team reads ?dept=<the selected team>, All teams drops it', async () => {
    serve()
    mount()
    await waitFor(() => expect(screen.getByRole('button', { name: /^Growth, team, running now\./ })).toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'This team' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /^Growth, team, running now\./ }))
    fireEvent.click(screen.getByRole('button', { name: 'This team' }))
    await waitFor(() => expect(urlsFor('/api/graph')).toContain('/api/graph?level=chart&dept=growth'))
    fireEvent.click(screen.getByRole('button', { name: 'All teams' }))
    await waitFor(() => expect(urlsFor('/api/graph').filter((u) => u === '/api/graph?level=chart').length).toBeGreaterThan(1))
  })
})

/* ---------------- the live chip + the honest error state ---------------- */

describe('AgentOrgScreen — live chip and failure', () => {
  it('reads live once the graph is in', async () => {
    serve()
    const { container } = mount()
    await waitFor(() => expect((container.querySelector('.wglive') as HTMLElement).textContent).toBe('● live'))
  })

  it('a failed read shows offline and the honest banner — never a sample org', async () => {
    serve({ graphStatus: 500 })
    const { container } = mount()
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Could not load your org from Sutra Pro right now.'))
    expect((container.querySelector('.wglive') as HTMLElement).textContent).toBe('○ offline')
    expect(container.querySelectorAll('g.wgnode')).toHaveLength(0)
  })
})

/* ---------------- (a) the unseen-message dots ---------------- */

describe('AgentOrgScreen — unseen-message dots', () => {
  it('seeds the dot from GET /api/chats and clears it when the owner opens the node', async () => {
    serve()
    const { container } = mount()
    await waitFor(() => expect(container.querySelector('g.wgnode[data-id="growth"] circle.wgunread')).not.toBeNull())
    // the other team's chat has nothing new
    expect(container.querySelector('g.wgnode[data-id="ops"] circle.wgunread')).toBeNull()
    expect(urlsFor('/api/chats')).toEqual(['/api/chats'])

    fireEvent.click(screen.getByRole('button', { name: /^Growth, team, running now\./ }))
    await waitFor(() => expect(container.querySelector('g.wgnode[data-id="growth"] circle.wgunread')).toBeNull())
  })

  it('a chat.message frame puts the dot on that node; the owner’s own line does not', async () => {
    serve({ chats: sessions(0) })
    const { container } = mount()
    await waitFor(() => expect(container.querySelector('g.wgnode[data-id="ops"]')).not.toBeNull())
    expect(container.querySelector('circle.wgunread')).toBeNull()

    FakeEventSource.emit('chat.message', { session_id: 'cs_0000000000bb', message: { id: 9, who: 'ops', ask: '' } })
    await waitFor(() => expect(container.querySelector('g.wgnode[data-id="ops"] circle.wgunread')).not.toBeNull())

    FakeEventSource.emit('chat.message', { session_id: 'cs_0000000000aa', message: { id: 10, who: 'user', ask: '' } })
    await waitFor(() => expect(container.querySelectorAll('circle.wgunread')).toHaveLength(1))
    expect(container.querySelector('g.wgnode[data-id="growth"] circle.wgunread')).toBeNull()
  })
})

/* ---------------- (b) find: the chat hits ---------------- */

describe('AgentOrgScreen — find renders the chat hits too', () => {
  it('reads GET /api/find?q= and shows the message hits; a hit opens that chat', async () => {
    serve()
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Org chart' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Find a team' }), { target: { value: 'landing' } })
    await waitFor(() => expect(urlsFor('/api/find')).toContain('/api/find?q=landing'), { timeout: 2000 })
    await waitFor(() => expect(screen.getByRole('list', { name: 'Found chats' })).toBeInTheDocument())
    expect(screen.getByRole('list', { name: 'Found teams' })).toBeInTheDocument()
    const hit = screen.getByRole('button', { name: 'Growth chat' })
    expect(screen.getByText('the landing copy · older chat')).toBeInTheDocument()

    expect(chatOpened()).toBeNull()
    fireEvent.click(hit)
    await waitFor(() => expect(chatOpened()).not.toBeNull())
  })
})

/* ---------------- (c) a drift note's suggestion, said for real ---------------- */

describe('AgentOrgScreen — "Say" hands the suggestion to the org chat', () => {
  it('POSTs the words to /api/chats/cs_org/messages and goes to the org chat', async () => {
    serve()
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Org chart' }))
    await waitFor(() => expect(screen.getByRole('button', { name: `“${SAY}”` })).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: `“${SAY}”` }))

    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
    const post = calls.find((c) => c.method === 'POST') as Call
    expect(post.url).toBe('/api/chats/cs_org/messages')
    expect(post.body).toEqual({ text: SAY })
    await waitFor(() => expect(chatOpened()).not.toBeNull())
  })

  it('says so and stays put when the send is refused', async () => {
    serve({ postStatus: 409 })
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Org chart' }))
    await waitFor(() => expect(screen.getByRole('button', { name: `“${SAY}”` })).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: `“${SAY}”` }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('It was not said: The chat is busy'))
    expect(chatOpened()).toBeNull()
  })
})
