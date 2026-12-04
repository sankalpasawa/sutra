import { renderHook, act, waitFor } from '@testing-library/react'
import type { ChatMessageOut, ChatSessionOut, SendResult } from '../api/chat'
import { ORG_SESSION_ID, fetchOrgHistory, fetchOrgSession, sendOrgMessage } from '../api/orgChat'

// The served app's path (LIVE), with fetch + the SSE stream stubbed — no server is reached,
// so the write is exercised without spending model quota (RULE 7).
vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

// A controllable event stream: the hook registers a handler; the test fires events into it.
let eventHandler: ((e: { type: string; data: unknown }) => void) | null = null
const unsub = vi.fn()
vi.mock('../api/events', () => ({
  subscribeEvents: (fn: (e: { type: string; data: unknown }) => void) => {
    eventHandler = fn
    return unsub
  },
}))

import { useOrgChat } from '../hooks/useOrgChat'

interface Call {
  method: string
  url: string
  body: unknown
}
const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

let calls: Call[] = []
let history: ChatMessageOut[] = []
let session: ChatSessionOut
let sendAnswer: () => Response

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

beforeEach(() => {
  calls = []
  history = []
  session = sessionOut()
  sendAnswer = () => json(202, { message_id: 7, turn: 'started' } satisfies SendResult)
  eventHandler = null
  unsub.mockClear()
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const call = { method: init.method ?? 'GET', url, body: init.body ? JSON.parse(String(init.body)) : undefined }
    calls.push(call)
    if (call.method === 'POST' && url.includes('/messages')) return Promise.resolve(sendAnswer())
    if (call.method === 'GET' && url.includes('/messages'))
      return Promise.resolve(json(200, { messages: history, next_after: history.at(-1)?.id ?? 0 }))
    if (call.method === 'GET' && /\/api\/chats\/[^/]+$/.test(url)) return Promise.resolve(json(200, session))
    return Promise.resolve(json(500, { error: { code: 'internal', message: 'unexpected call in the test' } }))
  })
})
afterEach(() => vi.unstubAllGlobals())

const msg = (over: Partial<ChatMessageOut>): ChatMessageOut => ({
  id: 1,
  session_id: ORG_SESSION_ID,
  role: 'user',
  who: 'user',
  kind: 'text',
  text: 'Build it',
  at: 't1',
  ...over,
})

/* ---------------- the org-scoped api wrappers (stubbed fetch) ---------------- */

describe('orgChat api', () => {
  it('pins the session id to the backend constant', () => {
    expect(ORG_SESSION_ID).toBe('cs_org')
  })

  it('GETs the org history at the cs_org messages route and returns the wire shape', async () => {
    history = [msg({ id: 3, role: 'agent', who: 'Sutra', text: 'Hello' })]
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

  it('POSTs the owner line to the cs_org messages route and returns the stored id (fetch is stubbed — never live)', async () => {
    const r = await sendOrgMessage('Make a café site')
    expect(calls[0]).toEqual({ method: 'POST', url: '/api/chats/cs_org/messages', body: { text: 'Make a café site' } })
    expect(r).toEqual({ message_id: 7, turn: 'started' })
  })
})

/* ---------------- the hook (served app) ---------------- */

describe('useOrgChat (served app)', () => {
  it('loads + maps the cs_org history and surfaces the phase', async () => {
    history = [msg({ id: 1, role: 'agent', who: 'Sutra', text: 'Hi' })]
    session = sessionOut({ phase: 'working' })
    const { result } = renderHook(() => useOrgChat())

    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.messages).toEqual([
      { id: 'm-1', role: 'agent', who: 'Sutra', text: 'Hi', kind: 'text', at: 't1' },
    ])
    await waitFor(() => expect(result.current.phase).toBe('working'))
    // the two mount reads are the history and the session, both scoped to cs_org
    expect(calls.map((c) => c.url).sort()).toEqual(
      ['/api/chats/cs_org', '/api/chats/cs_org/messages?after=0&limit=200'].sort(),
    )
  })

  it('sends with pending→sent, then drops the optimistic line once the store echoes it', async () => {
    history = [msg({ id: 1, role: 'agent', who: 'Sutra', text: 'Hi' })]
    const { result } = renderHook(() => useOrgChat())
    await waitFor(() => expect(result.current.status).toBe('ready'))

    act(() => {
      result.current.send('ship the café site')
    })
    expect(result.current.messages.at(-1)).toMatchObject({ role: 'user', text: 'ship the café site', send: 'pending' })
    expect(
      calls.some(
        (c) => c.method === 'POST' && c.url === '/api/chats/cs_org/messages' && (c.body as { text: string }).text === 'ship the café site',
      ),
    ).toBe(true)

    await waitFor(() => expect(result.current.messages.at(-1)).toMatchObject({ send: 'sent' }))

    // the store now holds the owner line as id 7; its chat.message event triggers a refetch
    history = [...history, msg({ id: 7, text: 'ship the café site', at: 't2' })]
    await act(async () => {
      eventHandler?.({ type: 'chat.message', data: { session_id: 'cs_org', message: history[1] } })
    })
    await waitFor(() => expect(result.current.messages.map((m) => m.id)).toEqual(['m-1', 'm-7']))
    expect(result.current.messages.every((m) => m.send === undefined)).toBe(true)
  })

  it('ignores a chat.message for another session', async () => {
    history = [msg({ id: 1 })]
    const { result } = renderHook(() => useOrgChat())
    await waitFor(() => expect(result.current.status).toBe('ready'))
    const before = calls.length
    await act(async () => {
      eventHandler?.({ type: 'chat.message', data: { session_id: 'cs_dept_web', message: msg({ id: 9 }) } })
    })
    expect(calls.length).toBe(before) // no refetch
  })

  it('marks a failed send and resends it on retry', async () => {
    sendAnswer = () => json(503, { error: { code: 'provider_unavailable', message: 'No provider is ready. Sign in to one in Settings.' } })
    const { result } = renderHook(() => useOrgChat())
    await waitFor(() => expect(result.current.status).toBe('ready'))

    await act(async () => {
      result.current.send('plan it')
    })
    await waitFor(() =>
      expect(result.current.messages.at(-1)).toMatchObject({ send: 'failed', error: 'No provider is ready. Sign in to one in Settings.' }),
    )

    const failedId = result.current.messages.at(-1)!.id
    sendAnswer = () => json(202, { message_id: 5, turn: 'queued' })
    await act(async () => {
      result.current.retry(failedId)
    })
    await waitFor(() => expect(result.current.messages.at(-1)).toMatchObject({ send: 'sent' }))
    expect(calls.filter((c) => c.method === 'POST' && c.url === '/api/chats/cs_org/messages')).toHaveLength(2)
  })

  it('surfaces an archived org session by disabling send', async () => {
    session = sessionOut({ writable: false, status: 'archived' })
    const { result } = renderHook(() => useOrgChat())
    await waitFor(() => expect(result.current.canSend).toBe(false))
  })
})
