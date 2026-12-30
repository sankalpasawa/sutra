import { renderHook, act, waitFor } from '@testing-library/react'

let handler: ((e: { type: string; data: unknown }) => void) | null = null
const unsub = vi.fn()
vi.mock('../api/events', () => ({
  subscribeEvents: (fn: (e: { type: string; data: unknown }) => void) => {
    handler = fn
    return unsub
  },
}))

import { useLiveChat } from '../hooks/useLiveChat'
import { changeUnsent } from '../lib/unsent'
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
let refuse = false // every write is refused
let over = false // the team has ended its work
let closed = false // the session cannot be read
const SID = 'cs_team'
const GEN = 'gen-1'

const posts = (): Call[] => calls.filter((c) => c.method === 'POST')
const sessionOut = (over: Partial<ChatSessionOut> = {}): ChatSessionOut => ({ id: SID, node_id: 'dpt_x', kind: 'department', title: 'Web', writable: true, status: 'active', last_message_id: 0, ...over })

beforeEach(() => {
  calls = []
  history = []
  session = sessionOut()
  refuse = closed = over = false
  handler = null
  unsub.mockClear()
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const call = { method: init.method ?? 'GET', url, body: init.body ? JSON.parse(String(init.body)) : undefined }
    calls.push(call)
    if (call.method === 'POST' && refuse) return Promise.resolve(json(500, { error: { code: 'internal', message: 'The disk is full.' } }))
    if (call.method === 'POST' && url.endsWith('/steer')) return Promise.resolve(json(200, { message_id: 7, session_id: SID, applies: 'next_call' }))
    if (call.method === 'POST' && url.includes('/direct')) return Promise.resolve(json(202, { message_id: 7, turn: 'started', generation_id: GEN, attempt_no: 1 }))
    if (call.method === 'POST' && over && (call.body as { aside?: boolean }).aside) return Promise.resolve(json(409, { error: { code: 'not_working', message: 'The team has finished, so this did not go to it.' } }))
    if (call.method === 'POST' && url.includes('/messages')) return Promise.resolve(json(200, { message_id: 7, delivered: 'answer', task_id: 't1' }))
    if (call.method === 'PUT' && url.includes('/choice')) return Promise.resolve(json(200, { session_id: SID, provider: 'claude', model: 'opus', effort: 'high', source: 'own', effective: { provider: 'claude', model: 'opus', source: 'own' } }))
    if (call.method === 'GET' && url.includes('/providers')) return Promise.resolve(json(200, { providers: [], chosen: 'claude', kind: 'department', agent: null, own: null, effective: { provider: 'claude' } }))
    if (call.method === 'GET' && url.includes('/messages')) return Promise.resolve(json(200, { messages: history, next_after: history.at(-1)?.id ?? 0 }))
    if (call.method === 'GET' && /\/api\/chats\/[^/]+$/.test(url)) return Promise.resolve(closed ? json(500, {}) : json(200, session))
    return Promise.resolve(json(500, { error: { code: 'internal', message: `unexpected ${call.method} ${url}` } }))
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  changeUnsent(SID, () => [])
})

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

  it('a step that has ended is there once, with how it ended; a question knows that it is answered', async () => {
    const step = (id: number, atom_id: string, outcome: string): ChatMessageFull => ({ id, session_id: SID, role: 'agent', who: 'Identity', kind: 'card', text: '', at: 't', card: { type: 'atom', atom_id, outcome, goal: `goal of ${atom_id}` } }) as ChatMessageFull
    history = [step(1, 'a', 'opened'), step(2, 'a', 'verify_failed'), step(3, 'a', 'closed'), step(4, 'b', 'opened'), { id: 5, session_id: SID, role: 'agent', who: 'Identity', kind: 'question', text: 'Blue?', at: 't', answered_by: 9 } as ChatMessageFull]
    const { result } = renderHook(() => useLiveChat(SID, []))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.messages.map((m) => [m.id, m.answered])).toEqual([['m-2', false], ['m-3', false], ['m-4', false], ['m-5', true]])
  })

  it('words for a team at work say so; when it has finished they stay, and go only where they are sent next', async () => {
    over = true
    const { result } = renderHook(() => useLiveChat(SID, []))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    const url = `/api/chats/${SID}/messages`, files = [{ id: 'at1', name: 'prices.csv' }]
    act(() => result.current.say('leave the colour', files, 'aside'))
    expect(posts()).toEqual([{ method: 'POST', url, body: { text: 'leave the colour', files, aside: true } }])
    await waitFor(() => expect(result.current.messages.at(-1)).toMatchObject({ text: 'leave the colour', send: 'failed', over: true, error: 'The team has finished, so this did not go to it.' }))
    act(() => result.current.retrySend(result.current.messages.at(-1)!.id)) // "Try again" stays the same line
    expect(posts().at(-1)?.body).toEqual({ text: 'leave the colour', files, aside: true })
    await waitFor(() => expect(result.current.messages.at(-1)).toMatchObject({ send: 'failed', over: true }))
    act(() => result.current.retrySend(result.current.messages.at(-1)!.id, 'team'))
    expect(posts().at(-1)?.body).toEqual({ text: 'leave the colour', files, start: true })
    await waitFor(() => expect(result.current.messages.at(-1)).toMatchObject({ send: 'sent' }))
    expect(result.current.messages.at(-1)?.over).toBeFalsy()
    expect(posts()).toHaveLength(3)
  })

  it('the words go to the team, with their files', async () => {
    const { result } = renderHook(() => useLiveChat(SID, []))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    act(() => result.current.say(' make it blue ', [{ id: 'at1', name: 'prices.csv' }]))
    expect(posts()).toEqual([{ method: 'POST', url: `/api/chats/${SID}/messages`, body: { text: 'make it blue', files: [{ id: 'at1', name: 'prices.csv' }], start: true } }])
    expect(result.current.messages.at(-1)).toMatchObject({ text: 'make it blue', send: 'pending' })
    await waitFor(() => expect(result.current.messages.at(-1)?.send).toBe('sent'))
  })

  it('or to the model of the chat, which answers itself; when it is only asked it is told to change nothing', async () => {
    const { result } = renderHook(() => useLiveChat(SID, []))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    act(() => result.current.say('how far is it?', [], 'ask'))
    expect(posts()).toEqual([{ method: 'POST', url: `/api/chats/${SID}/direct`, body: { text: 'how far is it?', mode: 'ask', client_id: expect.any(String) as string } }])
    act(() => result.current.say('make it blue', [{ id: 'at1', name: 'prices.csv' }], 'chat'))
    expect(posts().at(-1)).toEqual({ method: 'POST', url: `/api/chats/${SID}/direct`, body: { text: 'make it blue', client_id: expect.any(String) as string, attachments: ['at1'], names: ['prices.csv'] } })
    await waitFor(() => expect(result.current.messages.at(-1)?.send).toBe('sent'))
  })

  it('a question that is sent once more is the same question for the server, and the next one is another', async () => {
    refuse = true
    const { result } = renderHook(() => useLiveChat(SID, []))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    act(() => result.current.say('how far is it?', [], 'ask'))
    await waitFor(() => expect(result.current.messages.at(-1)?.send).toBe('failed'))
    refuse = false
    act(() => result.current.retrySend(result.current.messages.at(-1)!.id))
    act(() => result.current.say('how far is it?', [], 'ask'))
    const [first, again, next] = posts().map((c) => (c.body as { client_id: string }).client_id)
    expect(again).toBe(first)
    expect(next).not.toBe(first)
  })

  it('says it when Stop or another try did not arrive, and is quiet again with the next press', async () => {
    const { result } = renderHook(() => useLiveChat(SID, []))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    refuse = true
    await act(async () => result.current.stop())
    expect(result.current.trouble).toBe('Stop did not arrive, so the answer goes on. Press it again.')
    await act(async () => result.current.retryTurn(7))
    expect(result.current.trouble).toBe('It was not asked again. Try once more.')
    refuse = false
    await act(async () => result.current.stop())
    expect(result.current.trouble).toBe('')
    expect(posts().map((c) => c.url)).toEqual(['stop', 'retry', 'stop'].map((what) => `/api/chats/${SID}/direct/${what}`))
  })

  it('reads the chat again after the line to the server was away: what was said since then is there', async () => {
    const { result } = renderHook(() => useLiveChat(SID, []))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    history = [{ id: 1, session_id: SID, role: 'agent', who: 'Identity', kind: 'text', text: 'It is done.', at: 't1' }]
    act(() => handler?.({ type: 'server.resync', data: {} }))
    await waitFor(() => expect(result.current.messages.map((m) => m.text)).toEqual(['It is done.']))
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

  it('a line that did not arrive is still there when the chat is opened again, goes out once more with its files, or is taken out', async () => {
    refuse = true
    const first = renderHook(() => useLiveChat(SID, []))
    await waitFor(() => expect(first.result.current.status).toBe('ready'))
    act(() => first.result.current.say('read this', [{ id: 'at1', name: 'prices.csv' }]))
    act(() => first.result.current.say('and this', [], 'ask'))
    first.unmount() // the owner looks at another page before the answer comes
    await act(async () => {})
    const { result } = renderHook(() => useLiveChat(SID, []))
    await waitFor(() => expect(result.current.messages.map((m) => [m.text, m.send, m.error])).toEqual([['read this', 'failed', 'The disk is full.'], ['and this', 'failed', 'The disk is full.']]))
    refuse = false
    act(() => result.current.dropSend(result.current.messages[1].id))
    act(() => result.current.retrySend(result.current.messages[0].id))
    await waitFor(() => expect(result.current.messages.map((m) => [m.text, m.send])).toEqual([['read this', 'sent']]))
    expect(posts().at(-1)?.body).toMatchObject({ text: 'read this', files: [{ id: 'at1', name: 'prices.csv' }] })
  })

  it('says when the chat cannot be read, and reads it again when asked', async () => {
    closed = true
    const { result } = renderHook(() => useLiveChat(SID, []))
    await waitFor(() => expect(result.current.error).toBe('Sutra Pro could not do that (fault 500). Try again.'))
    expect(result.current.session).toBeUndefined()
    closed = false
    act(() => result.current.reload())
    await waitFor(() => expect(result.current.canSend).toBe(true))
    expect(result.current.error).toBeUndefined()
  })

  it('in the chat of an agent the words are a note, and one that did not arrive stays, with its next try', async () => {
    session = sessionOut({ kind: 'function', writable: false })
    refuse = true
    const { result } = renderHook(() => useLiveChat(SID, []))
    await waitFor(() => expect(result.current.isAgentChat).toBe(true))
    expect(result.current.canAskModel).toBe(false)
    act(() => result.current.say('look here'))
    await waitFor(() => expect(result.current.messages.at(-1)).toMatchObject({ text: 'look here', send: 'failed', error: 'The disk is full.' }))
    refuse = false
    act(() => result.current.retrySend(result.current.messages.at(-1)!.id))
    await waitFor(() => expect(result.current.messages.at(-1)?.send).toBe('sent'))
    const note = { method: 'POST', url: `/api/chats/${SID}/steer`, body: { text: 'look here' } }
    expect(posts()).toEqual([note, note])
  })
})
