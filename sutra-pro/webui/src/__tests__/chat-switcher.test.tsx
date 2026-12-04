/** The chat switcher tab strip (components/chat/ChatSwitcher.tsx).
 *
 *  It reads GET /api/chats (sutra_app/orchestrator/api/chat.py:57-64) for the strip and
 *  GET /api/needs-you (chat.py; mapped in api/attention.ts:94) for the dot that says a team is
 *  waiting on the owner, and it re-reads both when the SSE feed says something changed. The fetch is
 *  stubbed — no server is reached.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

let handler: ((e: { type: string; data: unknown }) => void) | null = null
const unsub = vi.fn()
vi.mock('../api/events', () => ({
  subscribeEvents: (fn: (e: { type: string; data: unknown }) => void) => {
    handler = fn
    return unsub
  },
}))

import { ChatSwitcher } from '../components/chat/ChatSwitcher'
import type { ChatSessionOut } from '../api/chat'

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const sess = (id: string, over: Partial<ChatSessionOut> = {}): ChatSessionOut => ({
  id,
  node_id: `nd_${id}`,
  kind: 'department',
  title: id,
  writable: true,
  status: 'active',
  last_message_id: 0,
  ...over,
})

let urls: string[]
let sessions: ChatSessionOut[]
let needsYou: Array<{ message_id: number; session_id: string; kind: string }>

beforeEach(() => {
  urls = []
  handler = null
  unsub.mockClear()
  sessions = [
    sess('cs_org', { kind: 'org', title: 'Sutra', node_id: 'org' }),
    sess('cs_web', { title: 'Web' }),
    sess('cs_atlas', { title: 'Atlas' }),
    sess('cs_gone', { title: 'Retired', status: 'archived' }),
  ]
  needsYou = [{ message_id: 9, session_id: 'cs_atlas', kind: 'question' }]
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    urls.push(`${init.method ?? 'GET'} ${url}`)
    if (url === '/api/chats') return Promise.resolve(json(200, sessions))
    if (url === '/api/needs-you') return Promise.resolve(json(200, needsYou))
    return Promise.resolve(json(500, { error: { code: 'internal', message: `unexpected ${url}` } }))
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('ChatSwitcher', () => {
  it('reads /api/chats + /api/needs-you and lists the active chats, org first and the rest by title', async () => {
    render(<ChatSwitcher activeSid="cs_web" onOpen={vi.fn()} />)
    await waitFor(() => expect(screen.getAllByRole('tab')).toHaveLength(3))

    expect(urls).toContain('GET /api/chats')
    expect(urls).toContain('GET /api/needs-you')
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Company', 'Atlas', 'Web'])
    // the archived chat is not a tab
    expect(screen.queryByText('Retired')).toBeNull()
    // the strip is a tablist, and the chat being read is the selected tab
    expect(screen.getByRole('tab', { name: /Web/ }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('tab', { name: /Atlas/ }).getAttribute('aria-selected')).toBe('false')
  })

  it('shows the waiting dot on exactly the chat /api/needs-you names', async () => {
    render(<ChatSwitcher activeSid="cs_web" onOpen={vi.fn()} />)
    const atlas = await screen.findByRole('tab', { name: /Atlas/ })
    await waitFor(() => expect(atlas.querySelector('[aria-label="waiting for you"]')).not.toBeNull())
    expect(screen.getByRole('tab', { name: /Web/ }).querySelector('[aria-label="waiting for you"]')).toBeNull()
    expect(screen.getByRole('tab', { name: 'Company' }).querySelector('[aria-label="waiting for you"]')).toBeNull()
  })

  it('opens the chat whose tab is clicked', async () => {
    const onOpen = vi.fn()
    render(<ChatSwitcher activeSid="cs_web" onOpen={onOpen} />)
    fireEvent.click(await screen.findByRole('tab', { name: /Atlas/ }))
    expect(onOpen).toHaveBeenCalledWith('cs_atlas')
  })

  it('re-reads both lists when the feed says the waiting list changed', async () => {
    render(<ChatSwitcher activeSid="cs_web" onOpen={vi.fn()} />)
    await waitFor(() => expect(screen.getAllByRole('tab')).toHaveLength(3))
    const before = urls.filter((u) => u === 'GET /api/needs-you').length

    needsYou = [{ message_id: 11, session_id: 'cs_web', kind: 'approval' }]
    await waitFor(() => expect(handler).not.toBeNull())
    handler?.({ type: 'needs_you.changed', data: {} })

    await waitFor(() => expect(urls.filter((u) => u === 'GET /api/needs-you').length).toBeGreaterThan(before))
    await waitFor(() => expect(screen.getByRole('tab', { name: /Web/ }).querySelector('[aria-label="waiting for you"]')).not.toBeNull())
    expect(screen.getByRole('tab', { name: /Atlas/ }).querySelector('[aria-label="waiting for you"]')).toBeNull()
  })

  it('draws no strip when there is only one chat to switch between', async () => {
    sessions = [sess('cs_org', { kind: 'org', title: 'Sutra' })]
    const { container } = render(<ChatSwitcher activeSid="cs_org" onOpen={vi.fn()} />)
    await waitFor(() => expect(urls).toContain('GET /api/chats'))
    expect(container.querySelector('.lc-switch')).toBeNull()
  })

  it('shows nothing (and no stale strip) when the read fails', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(json(503, { error: { code: 'unavailable', message: 'no' } })))
    const { container } = render(<ChatSwitcher activeSid="cs_org" onOpen={vi.fn()} />)
    await waitFor(() => expect(container.querySelector('.lc-switch')).toBeNull())
  })

  it('unsubscribes from the feed when it goes away', async () => {
    const { unmount } = render(<ChatSwitcher activeSid="cs_web" onOpen={vi.fn()} />)
    await waitFor(() => expect(screen.getAllByRole('tab')).toHaveLength(3))
    unmount()
    expect(unsub).toHaveBeenCalled()
  })
})
