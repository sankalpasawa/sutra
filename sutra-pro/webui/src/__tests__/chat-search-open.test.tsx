/** In-chat search -> the hit -> the message.
 *
 *  The defect this pins: ChatSearch hands `onOpen` BOTH the session and the matched message id
 *  (GET /api/chats/search, sutra_app/orchestrator/api/chat_v2.py:127-134), LiveChat passes both on,
 *  ChatPage writes them as `/chat/<sid>?m=<id>` (components/chat/hitlink.ts), and LiveChat lands on
 *  that message: it scrolls to it and marks it. Drop the id anywhere along that path and these tests
 *  fail. The fetch is stubbed — no server is reached, no model quota is spent (RULE 3).
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import type { ReactElement } from 'react'

const unsub = vi.fn()
vi.mock('../api/events', () => ({
  subscribeEvents: () => unsub,
}))

import { ChatPage } from '../components/chat/ChatPage'
import { chatHitHref, focusMessageIdFrom } from '../components/chat/hitlink'
import type { ChatMessageFull, ChatSearchRow, ChatSessionOut } from '../api/chat'

interface Call {
  method: string
  url: string
}

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const sessionOut = (id: string, over: Partial<ChatSessionOut> = {}): ChatSessionOut => ({
  id,
  node_id: `dpt_${id.slice(-1)}`,
  kind: 'department',
  title: id === 'cs_a' ? 'Pulse' : 'Atlas',
  writable: true,
  status: 'active',
  last_message_id: 0,
  ...over,
})

const stored = (id: number, text: string, sid: string): ChatMessageFull => ({
  id,
  session_id: sid,
  role: 'agent',
  who: 'Identity',
  kind: 'text',
  text,
  at: `t${id}`,
})

let calls: Call[]
let results: ChatSearchRow[]
const history: Record<string, ChatMessageFull[]> = {}

const HIT: ChatSearchRow = { session_id: 'cs_b', message_id: 42, title: 'Atlas', snippet: 'the shipping plan', at: 't42' }

function Where(): ReactElement {
  const loc = useLocation()
  return <i data-testid="where">{`${loc.pathname}${loc.search}`}</i>
}

beforeEach(() => {
  calls = []
  results = [HIT]
  history.cs_a = [stored(1, 'first line of Pulse', 'cs_a')]
  // cs_b is long enough that the newest line is NOT the match: landing on 42 has to be deliberate.
  history.cs_b = [stored(40, 'older', 'cs_b'), stored(42, 'the shipping plan', 'cs_b'), stored(44, 'newest line', 'cs_b')]
  // jsdom lays nothing out: every message stands 10px per id down the chat
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
    return Number((this.dataset.mid ?? 'm-0').slice(2)) * 10
  })
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    calls.push({ method, url })
    if (method === 'GET' && url.startsWith('/api/chats/search')) return Promise.resolve(json(200, { results }))
    if (method === 'GET' && url === '/api/needs-you') return Promise.resolve(json(200, []))
    if (method === 'GET' && url.startsWith('/api/chats?')) return Promise.resolve(json(200, [sessionOut('cs_a'), sessionOut('cs_b')]))
    if (method === 'GET' && url === '/api/chats?own=true') return Promise.resolve(json(200, [sessionOut('cs_a'), sessionOut('cs_b')]))
    const page = /^\/api\/chats\/([^/?]+)\/messages/.exec(url)
    if (method === 'GET' && page) {
      const rows = history[decodeURIComponent(page[1])] ?? []
      return Promise.resolve(json(200, { messages: rows, next_after: rows.at(-1)?.id ?? 0 }))
    }
    const one = /^\/api\/chats\/([^/?]+)$/.exec(url)
    if (method === 'GET' && one) return Promise.resolve(json(200, sessionOut(decodeURIComponent(one[1]))))
    return Promise.resolve(json(500, { error: { code: 'internal', message: `unexpected ${method} ${url}` } }))
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** The menu under the name of the chat, then its search. */
const openSearch = (): void => {
  fireEvent.click(screen.getByRole('button', { expanded: false }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Look something up in this chat' }))
}
const scrolledTo = (box: HTMLElement): number => (box.querySelector('.ch-scroll') as HTMLElement).scrollTop
const marked = (box: HTMLElement): Array<string | null> => [...box.querySelectorAll('[data-mid][aria-current="true"]')].map((n) => n.getAttribute('data-mid'))

const mount = (entry: string): ReturnType<typeof render> =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Where />
      <Routes>
        <Route path="/chat/:sid" element={<ChatPage />} />
      </Routes>
    </MemoryRouter>,
  )

/* ---------------- the pure link ---------------- */

describe('hitlink', () => {
  it('writes the matched message id into the route and reads it back', () => {
    expect(chatHitHref('cs_b', 42)).toBe('/chat/cs_b?m=42')
    expect(focusMessageIdFrom(new URLSearchParams('m=42'))).toBe(42)
    expect(focusMessageIdFrom('?m=42')).toBe(42)
  })

  it('leaves the id out when there is none, and refuses a link that does not name a stored id', () => {
    expect(chatHitHref('cs_b')).toBe('/chat/cs_b')
    expect(chatHitHref('cs_b', 0)).toBe('/chat/cs_b')
    expect(chatHitHref('cs b/x', 42)).toBe('/chat/cs%20b%2Fx?m=42')
    expect(focusMessageIdFrom('')).toBeUndefined()
    expect(focusMessageIdFrom('?m=abc')).toBeUndefined()
    expect(focusMessageIdFrom('?m=-3')).toBeUndefined()
    expect(focusMessageIdFrom('?m=1.5')).toBeUndefined()
  })
})

/* ---------------- search -> hit -> message, end to end ---------------- */

describe('in-chat search opens the matched message', () => {
  it('GETs /api/chats/search for this chat, then opening a hit routes to /chat/<sid>?m=<id> and lands on that message', async () => {
    const { container } = mount('/chat/cs_a')
    await screen.findByText('first line of Pulse')

    // open the search panel and ask
    openSearch()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Look something up' }), { target: { value: 'shipping' } })

    // the real read: method + exact path, query and the scope this session resolves to
    const search = await waitFor(() => {
      const found = calls.find((c) => c.url.startsWith('/api/chats/search'))
      expect(found).toBeTruthy()
      return found as Call
    })
    expect(search).toEqual({ method: 'GET', url: '/api/chats/search?q=shipping&scope=node%3Adpt_a&include=archived' })

    // the hit carries the message id the server matched
    const hit = await screen.findByText('the shipping plan')
    const button = hit.closest('button') as HTMLButtonElement
    expect(button.dataset.sid).toBe('cs_b')
    expect(button.dataset.mid).toBe('42')

    fireEvent.click(button)

    // the route kept the message id…
    expect(screen.getByTestId('where').textContent).toBe('/chat/cs_b?m=42')

    // …and the chat landed on that message: it alone is marked, and the chat is scrolled to it, not to the newest line
    await waitFor(() => expect(marked(container)).toEqual(['m-42']))
    expect(scrolledTo(container)).toBe(420)
  })

  it('marks nothing when the route names no message (a plain /chat/<sid>)', async () => {
    const { container } = mount('/chat/cs_b')
    await screen.findByText('newest line')
    expect(marked(container)).toEqual([])
  })

  it('a link straight to /chat/<sid>?m=<id> lands on that message without going through search', async () => {
    const { container } = mount('/chat/cs_b?m=40')
    await screen.findByText('older')
    await waitFor(() => expect(marked(container)).toEqual(['m-40']))
    expect(scrolledTo(container)).toBe(400)
  })

  it('a hit inside the chat already open still re-routes with its message id', async () => {
    results = [{ session_id: 'cs_a', message_id: 1, title: 'Pulse', snippet: 'first line of Pulse', at: 't1' }]
    const { container } = mount('/chat/cs_a')
    await screen.findByText('first line of Pulse')
    openSearch()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Look something up' }), { target: { value: 'first' } })
    const row = await waitFor(() => {
      const found = container.querySelector('.ch-hits button[data-mid="1"]')
      expect(found).toBeTruthy()
      return found as HTMLButtonElement
    })
    fireEvent.click(row)
    expect(screen.getByTestId('where').textContent).toBe('/chat/cs_a?m=1')
    await waitFor(() => expect(marked(container)).toEqual(['m-1']))
  })
})
