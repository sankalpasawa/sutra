import { renderHook, act, waitFor } from '@testing-library/react'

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

import { useLiveChat } from '../hooks/useLiveChat'
import type { ChatMessageFull, ChatSessionOut } from '../api/chat'

interface Call {
  method: string
  url: string
  body: unknown
}
const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

let calls: Call[]
let history: ChatMessageFull[]
let session: ChatSessionOut
const SID = 'cs_team'
const GEN = 'gen-1'

const sessionOut = (over: Partial<ChatSessionOut> = {}): ChatSessionOut => ({ id: SID, node_id: 'dpt_x', kind: 'department', title: 'Web', writable: true, status: 'active', last_message_id: 0, ...over })

beforeEach(() => {
  calls = []
  history = []
  session = sessionOut()
  handler = null
  unsub.mockClear()
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const call = { method: init.method ?? 'GET', url, body: init.body ? JSON.parse(String(init.body)) : undefined }
    calls.push(call)
    if (call.method === 'POST' && url.includes('/direct')) return Promise.resolve(json(202, { message_id: 7, turn: 'started', generation_id: GEN, attempt_no: 1 }))
    if (call.method === 'POST' && url.includes('/messages')) return Promise.resolve(json(200, { message_id: 7, delivered: 'answer', task_id: 't1' }))
    if (call.method === 'PUT' && url.includes('/choice')) return Promise.resolve(json(200, { session_id: SID, provider: 'claude', model: 'opus', effort: 'high', source: 'own', effective: { provider: 'claude', model: 'opus', source: 'own' } }))
    if (call.method === 'GET' && url.includes('/providers')) return Promise.resolve(json(200, { providers: [], chosen: 'claude', kind: 'department', agent: null, own: null, effective: { provider: 'claude' } }))
    if (call.method === 'GET' && url.includes('/messages')) return Promise.resolve(json(200, { messages: history, next_after: history.at(-1)?.id ?? 0 }))
    if (call.method === 'GET' && /\/api\/chats\/[^/]+$/.test(url)) return Promise.resolve(json(200, session))
    return Promise.resolve(json(500, { error: { code: 'internal', message: `unexpected ${call.method} ${url}` } }))
  })
})
afterEach(() => vi.unstubAllGlobals())

const live = (seq: number, type: string, payload: Record<string, unknown> = {}, blockId?: string) => {
  const env: Record<string, unknown> = { v: 1, conversation_id: SID, generation_id: GEN, message_id: 7, attempt: 1, seq, ts: '', type, payload }
  if (blockId) env.block_id = blockId
  act(() => handler?.({ type: 'chat.live', data: env }))
}

describe('useLiveChat', () => {
  it('loads the session and history, mapping stored messages', async () => {
    history = [{ id: 1, session_id: SID, role: 'user', who: 'user', kind: 'text', text: 'Build it', at: 't1' }, { id: 2, session_id: SID, role: 'agent', who: 'Identity', kind: 'text', text: 'On it', at: 't2' }]
    const { result } = renderHook(() => useLiveChat(SID, []))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.messages.map((m) => m.id)).toEqual(['m-1', 'm-2'])
    expect(result.current.messages[1].text).toBe('On it')
    expect(calls.some((c) => c.url === `/api/chats/${SID}/messages?after=0&limit=200`)).toBe(true)
  })

  it('askModel POSTs /direct?mode=do and tracks pending -> sent', async () => {
    const { result } = renderHook(() => useLiveChat(SID, []))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    act(() => result.current.askModel('ship it'))
    const call = calls.find((c) => c.method === 'POST' && c.url.includes('/direct'))
    expect(call?.url).toBe(`/api/chats/${SID}/direct?mode=do`)
    expect((call?.body as { text: string }).text).toBe('ship it')
    expect(result.current.messages.at(-1)?.text).toBe('ship it')
    await waitFor(() => expect(result.current.messages.at(-1)?.send).toBe('sent'))
  })

  it('sendToTeam POSTs /messages (the team delivery route)', async () => {
    const { result } = renderHook(() => useLiveChat(SID, []))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    act(() => result.current.sendToTeam('status?'))
    const call = calls.find((c) => c.method === 'POST' && c.url.endsWith('/messages'))
    expect(call?.url).toBe(`/api/chats/${SID}/messages`)
    expect(call?.body).toEqual({ text: 'status?' })
  })

  it('streams a live reply in from chat.live frames, then reloads on turn.done', async () => {
    const { result } = renderHook(() => useLiveChat(SID, []))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    live(1, 'turn.accepted', { attempt_no: 1 })
    live(2, 'turn.started', { provider: 'claude', model: 'opus' })
    live(3, 'block.start', { type: 'text', kind: 'other', name: '' }, 'b1')
    live(4, 'block.delta', { delta: 'Hello', offset: 0 }, 'b1')
    expect(result.current.live?.blocks[0].text).toBe('Hello')
    expect(result.current.replying).toBe(true)
    const before = calls.filter((c) => c.url.includes('/messages')).length
    // the stored reply lands, then the terminal frame arrives
    history = [{ id: 7, session_id: SID, role: 'agent', who: 'Identity', kind: 'text', text: 'Hello', at: 't', blocks: [], ordered: true } as ChatMessageFull]
    live(5, 'block.end', { status: 'ok' }, 'b1')
    live(6, 'turn.done', { message_id_reply: 7, attempt_no: 1, stored_order: [] })
    expect(result.current.live?.state === 'done' || result.current.live === null).toBe(true)
    await waitFor(() => expect(calls.filter((c) => c.url.includes('/messages')).length).toBeGreaterThan(before))
  })

  it('choose PUTs /choice then refetches the provider pill', async () => {
    const { result } = renderHook(() => useLiveChat(SID, []))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    await act(async () => {
      await result.current.choose({ provider: 'claude', model: 'opus' })
    })
    expect(calls.some((c) => c.method === 'PUT' && c.url === `/api/chats/${SID}/choice`)).toBe(true)
    await waitFor(() => expect(result.current.providers?.chosen).toBe('claude'))
  })

  it('a function/step chat is agent-only: no team send, steer POSTs the note', async () => {
    session = sessionOut({ kind: 'function', writable: false })
    const { result } = renderHook(() => useLiveChat(SID, []))
    await waitFor(() => expect(result.current.isAgentChat).toBe(true))
    expect(result.current.canAskModel).toBe(false)
    act(() => result.current.steer('look here'))
    const call = calls.find((c) => c.url.endsWith('/steer'))
    expect(call).toEqual({ method: 'POST', url: `/api/chats/${SID}/steer`, body: { text: 'look here' } })
  })
})

describe('useLiveChat — mock mode (LIVE off path via no sid)', () => {
  it('with no sid it returns the fallback and appends locally, no network', async () => {
    const fb = [{ id: 'f1', role: 'agent' as const, who: 'Sutra', kind: 'text' as const, text: 'hi' }]
    const { result } = renderHook(() => useLiveChat(undefined, fb))
    expect(result.current.status).toBe('ready')
    expect(result.current.messages[0].text).toBe('hi')
    act(() => result.current.sendToTeam('local line'))
    expect(result.current.messages.at(-1)?.text).toBe('local line')
    expect(calls).toHaveLength(0)
  })
})
