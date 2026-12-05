import { renderHook, act, waitFor } from '@testing-library/react'
import { mapChatMessage, fetchChatHistory, fetchChatSession, sendChatMessage } from '../api/chat'
import type { ChatMessageOut, ChatSessionOut, SendResult } from '../api/chat'
import { parseChatText, parseInline } from '../screens/project/chatMarkdown'

// The served app's path (LIVE), with fetch + the SSE stream stubbed — no server is reached.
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

// The hook the app actually mounts (components/chat/LiveChat.tsx). The old parallel `useChatThread`
// had no importer outside this file and was removed; its behaviours are asserted here against the
// mounted path instead, so nothing is tested that the app does not run.
import { useLiveChat } from '../hooks/useLiveChat'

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
  id: 'cs_x',
  node_id: 'dpt_x',
  kind: 'department',
  title: 'Pulse',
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
  session_id: 'cs_x',
  role: 'user',
  who: 'user',
  kind: 'text',
  text: 'Build it',
  at: 't1',
  ...over,
})

/* ---------------- pure mappers ---------------- */

describe('mapChatMessage', () => {
  it('maps a stored message faithfully, keying the id with m-', () => {
    expect(mapChatMessage(msg({ id: 42, role: 'agent', who: 'sutra', text: 'Done', at: 't9' }))).toEqual({
      id: 'm-42',
      role: 'agent',
      who: 'sutra',
      text: 'Done',
      kind: 'text',
      at: 't9',
    })
  })
})

describe('parseChatText / parseInline', () => {
  it('reads inline code and bold, leaving the rest plain', () => {
    expect(parseInline('a `b()` then **c**')).toEqual([
      { t: 'text', v: 'a ' },
      { t: 'code', v: 'b()' },
      { t: 'text', v: ' then ' },
      { t: 'strong', v: 'c' },
    ])
  })

  it('splits paragraphs and pulls out a fenced code block verbatim', () => {
    expect(parseChatText('Hi **there**\n\n```\ncode()\nmore\n```')).toEqual([
      { type: 'para', spans: [{ t: 'text', v: 'Hi ' }, { t: 'strong', v: 'there' }] },
      { type: 'code', text: 'code()\nmore' },
    ])
  })

  it('leaves an unterminated backtick as plain text (no crash, no half-span)', () => {
    expect(parseInline('a `b')).toEqual([{ t: 'text', v: 'a `b' }])
  })
})

/* ---------------- reads + the write (stubbed fetch) ---------------- */

describe('chat api calls', () => {
  it('GETs the history page at the messages route and returns the wire shape', async () => {
    history = [msg({ id: 3, text: 'Hello' })]
    const page = await fetchChatHistory('cs 9', 0, 200)
    expect(calls[0]).toMatchObject({ method: 'GET', url: '/api/chats/cs%209/messages?after=0&limit=200' })
    expect(page.messages[0]).toMatchObject({ id: 3, text: 'Hello' })
    expect(page.next_after).toBe(3)
  })

  it('GETs the session state', async () => {
    session = sessionOut({ writable: false, status: 'archived' })
    const s = await fetchChatSession('cs_9')
    expect(calls[0]).toMatchObject({ method: 'GET', url: '/api/chats/cs_9' })
    expect(s).toMatchObject({ writable: false, status: 'archived' })
  })

  it('POSTs the owner line to the session messages route and returns the stored id (never a live call: fetch is stubbed)', async () => {
    const r = await sendChatMessage('cs_9', 'Add tests')
    expect(calls[0]).toEqual({ method: 'POST', url: '/api/chats/cs_9/messages', body: { text: 'Add tests' } })
    expect(r).toEqual({ message_id: 7, turn: 'started' })
  })
})

/* ---------------- the hook ---------------- */

describe('useLiveChat — the team send (served app)', () => {
  it('loads + maps history, sends with pending→sent, then drops the optimistic line once the store echoes it', async () => {
    history = [msg({ id: 1, text: 'Build it' })]
    const { result } = renderHook(() => useLiveChat('cs_x', []))

    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.messages.map((m) => m.id)).toEqual(['m-1'])
    expect(result.current.messages[0]).toMatchObject({ role: 'user', who: 'user', text: 'Build it', kind: 'text', at: 't1' })

    // sync act: the optimistic line lands immediately; the POST resolves a microtask later
    act(() => {
      result.current.sendToTeam('Add tests')
    })
    expect(result.current.messages.at(-1)).toMatchObject({ role: 'user', text: 'Add tests', send: 'pending' })
    expect(calls.some((c) => c.method === 'POST' && c.url === '/api/chats/cs_x/messages' && (c.body as { text: string }).text === 'Add tests')).toBe(true)

    await waitFor(() => expect(result.current.messages.at(-1)).toMatchObject({ send: 'sent' }))

    // the store now holds the owner line as id 7; its chat.message event triggers a refetch
    history = [...history, msg({ id: 7, text: 'Add tests', at: 't2' })]
    await act(async () => {
      eventHandler?.({ type: 'chat.message', data: { session_id: 'cs_x', message: history[1] } })
    })
    await waitFor(() => expect(result.current.messages.map((m) => m.id)).toEqual(['m-1', 'm-7']))
    expect(result.current.messages.every((m) => m.send === undefined)).toBe(true)
  })

  it('ignores a chat.message for another session', async () => {
    history = [msg({ id: 1 })]
    const { result } = renderHook(() => useLiveChat('cs_x', []))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    const before = calls.length
    await act(async () => {
      eventHandler?.({ type: 'chat.message', data: { session_id: 'cs_other', message: msg({ id: 9 }) } })
    })
    expect(calls.length).toBe(before) // no refetch
  })

  it('marks a failed send and resends it on retry', async () => {
    history = []
    sendAnswer = () => json(503, { error: { code: 'provider_unavailable', message: 'No provider is ready. Sign in to one in Settings.' } })
    const { result } = renderHook(() => useLiveChat('cs_x', []))
    await waitFor(() => expect(result.current.status).toBe('ready'))

    await act(async () => {
      result.current.sendToTeam('ship it')
    })
    await waitFor(() => expect(result.current.messages.at(-1)).toMatchObject({ send: 'failed', error: 'No provider is ready. Sign in to one in Settings.' }))

    const failedId = result.current.messages.at(-1)!.id
    sendAnswer = () => json(202, { message_id: 5, turn: 'queued' })
    await act(async () => {
      result.current.retrySend(failedId)
    })
    await waitFor(() => expect(result.current.messages.at(-1)).toMatchObject({ send: 'sent' }))
    expect(calls.filter((c) => c.method === 'POST' && c.url === '/api/chats/cs_x/messages')).toHaveLength(2)
  })

  it('surfaces a read-only chat (archived) by disabling send', async () => {
    session = sessionOut({ writable: false, status: 'archived' })
    const { result } = renderHook(() => useLiveChat('cs_x', []))
    await waitFor(() => expect(result.current.canSend).toBe(false))
  })

  it('with no session id: shows the handed-in thread synchronously and appends locally with no network', () => {
    const { result } = renderHook(() =>
      useLiveChat(undefined, [{ id: 'f1', role: 'agent', who: 'Asha', text: 'Hello', kind: 'text' }]),
    )
    expect(result.current.status).toBe('ready')
    expect(result.current.messages.map((m) => m.text)).toEqual(['Hello'])

    act(() => {
      result.current.sendToTeam('a local note')
    })
    expect(result.current.messages.map((m) => m.text)).toEqual(['Hello', 'a local note'])
    expect(calls.filter((c) => c.url.includes('/messages'))).toHaveLength(0)
  })
})
