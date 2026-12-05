/** The history loader reads to the END of a chat. `?after=0` is the OLDEST page, so a chat of 450 messages used to show only the
 *  first 200; now fetchChatTail pages with `after=<next_after>` until a page is short, keeps the newest 300, and <LiveChat> draws
 *  the newest 100 behind one "Show earlier messages" button. Every URL is stubbed by exact match. */
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'

vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())

import { fetchChatTail } from '../api/chat'
import { LiveChat } from '../components/chat/LiveChat'
import type { ChatMessageFull } from '../api/chat'
import { sessionWire, wire } from '../test/fixtures/chatWire'

let h: Harness
afterEach(() => {
  h?.restore()
  expect(h?.unmatched() ?? []).toEqual([])
})

const all = (n: number): ChatMessageFull[] => Array.from({ length: n }, (_, i) => wire({ id: i + 1, text: `line ${i + 1}` }))
const page = (from: number, to: number): { messages: ChatMessageFull[]; next_after: number } => ({ messages: all(to).slice(from, to), next_after: to })

/** 450 messages as the server pages them: ids 1-200, 201-400, 401-450. */
const pages = (): RouteTable => ({
  'GET /api/chats/cs_org/messages?after=0&limit=200': page(0, 200),
  'GET /api/chats/cs_org/messages?after=200&limit=200': page(200, 400),
  'GET /api/chats/cs_org/messages?after=400&limit=200': page(400, 450),
})

describe('fetchChatTail', () => {
  it('reads after=0, then after=<next_after> until a page is short, and keeps the newest 300', async () => {
    h = routeFetch(pages())
    const got = await fetchChatTail('cs_org')
    expect(h.calls().map((c) => `${c.method} ${c.url}`)).toEqual([
      'GET /api/chats/cs_org/messages?after=0&limit=200',
      'GET /api/chats/cs_org/messages?after=200&limit=200',
      'GET /api/chats/cs_org/messages?after=400&limit=200',
    ])
    expect(got.messages).toHaveLength(300)
    expect(got.messages[0].id).toBe(151)
    expect(got.messages.at(-1)?.id).toBe(450)
    expect(got.next_after).toBe(450)
  })

  it('a short first page is one request', async () => {
    h = routeFetch({ 'GET /api/chats/cs_org/messages?after=0&limit=200': page(0, 12) })
    const got = await fetchChatTail('cs_org')
    expect(h.calls()).toHaveLength(1)
    expect(got.messages).toHaveLength(12)
  })

  it('stops after 20 pages even when every page is full', async () => {
    const full = (after: number): { messages: ChatMessageFull[]; next_after: number } => ({ messages: all(200).map((m, i) => ({ ...m, id: after + i + 1 })), next_after: after + 200 })
    const t: RouteTable = {}
    for (let i = 0; i < 25; i += 1) t[`GET /api/chats/cs_org/messages?after=${i * 200}&limit=200`] = full(i * 200)
    h = routeFetch(t)
    await fetchChatTail('cs_org')
    expect(h.calls()).toHaveLength(20)
  })

  it('a page that does not advance next_after ends the read (no loop)', async () => {
    h = routeFetch({ 'GET /api/chats/cs_org/messages?after=0&limit=200': { messages: all(200), next_after: 0 } })
    await fetchChatTail('cs_org')
    expect(h.calls()).toHaveLength(1)
  })
})

describe('<LiveChat> over a 450-message chat', () => {
  it('shows the NEWEST messages, and "Show earlier messages" reveals older ones', async () => {
    h = routeFetch({ 'GET /api/chats/cs_org': sessionWire(), ...pages() })
    const { container } = render(
      <MemoryRouter>
        <LiveChat sid="cs_org" variant="org" />
      </MemoryRouter>,
    )
    expect(await screen.findByText('line 450')).toBeInTheDocument()
    expect(container.querySelectorAll('[data-mid]')).toHaveLength(100)
    expect(screen.queryByText('line 350')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Show earlier messages' }))
    expect(screen.getByText('line 350')).toBeInTheDocument()
    expect(container.querySelectorAll('[data-mid]')).toHaveLength(200)

    fireEvent.click(screen.getByRole('button', { name: 'Show earlier messages' }))
    expect(screen.getByText('line 151')).toBeInTheDocument()
    expect(screen.queryByText('line 150')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Show earlier messages' })).toBeNull()
  })

  it('a short chat has no button', async () => {
    h = routeFetch({ 'GET /api/chats/cs_org': sessionWire(), 'GET /api/chats/cs_org/messages?after=0&limit=200': page(0, 5) })
    render(
      <MemoryRouter>
        <LiveChat sid="cs_org" variant="org" />
      </MemoryRouter>,
    )
    await screen.findByText('line 5')
    expect(screen.queryByRole('button', { name: 'Show earlier messages' })).toBeNull()
  })
})
