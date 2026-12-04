import {
  archiveChat,
  unarchiveChat,
  canArchive,
  choiceForSelect,
  fetchChats,
  fetchProviders,
  fetchTeamAgents,
  fileToContentB64,
  postDirect,
  postSteer,
  putChoice,
  retryDirect,
  searchChats,
  searchScopeOf,
  stopDirect,
  uploadAttachment,
} from '../api/chat'
import type { ProviderPill } from '../api/chat'

interface Call {
  method: string
  url: string
  body: unknown
}
const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

let calls: Call[]
let next: Response
beforeEach(() => {
  calls = []
  next = json(200, {})
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    calls.push({ method: init.method ?? 'GET', url, body: init.body ? JSON.parse(String(init.body)) : undefined })
    return Promise.resolve(next.clone())
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('chat system api — exact wire shapes', () => {
  it('searchChats GETs the scoped search and returns results (chat_v2.py:127-134)', async () => {
    next = json(200, { results: [{ session_id: 'cs_a', message_id: 3, title: 'Web', snippet: 'hi', at: 't', archived: false }] })
    const rows = await searchChats('café  ', 'dept:dpt_x', true)
    expect(calls[0].method).toBe('GET')
    expect(calls[0].url).toBe('/api/chats/search?q=caf%C3%A9&scope=dept%3Adpt_x&include=archived')
    expect(rows).toHaveLength(1)
    expect(rows[0].session_id).toBe('cs_a')
  })

  it('searchChats returns [] without a call for a blank query', async () => {
    const rows = await searchChats('   ')
    expect(rows).toEqual([])
    expect(calls).toHaveLength(0)
  })

  it('archive / unarchive POST the mark (chat_v2.py:141-159)', async () => {
    next = json(200, { session_id: 'cs_a', archived: true })
    await archiveChat('cs_a')
    next = json(200, { session_id: 'cs_a', archived: false })
    await unarchiveChat('cs_a')
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(['POST /api/chats/cs_a/archive', 'POST /api/chats/cs_a/unarchive'])
  })

  it('putChoice PUTs the provider/model/effort and returns the effective triple (chat_v2.py:186-224)', async () => {
    next = json(200, { session_id: 'cs_a', provider: 'claude', model: 'opus', effort: 'high', source: 'own', effective: { provider: 'claude', model: 'opus', effort: 'high', source: 'own' } })
    const out = await putChoice('cs_a', { provider: 'claude', model: 'opus' })
    expect(calls[0]).toEqual({ method: 'PUT', url: '/api/chats/cs_a/choice', body: { provider: 'claude', model: 'opus' } })
    expect(out.effective.source).toBe('own')
  })

  it('uploadAttachment POSTs {name, content_b64} -> AttachmentRef (chat_v2.py:226-238)', async () => {
    next = json(200, { id: 'a'.repeat(64), name: 'notes.txt', kind: 'text', size: 12 })
    const ref = await uploadAttachment('cs_a', 'notes.txt', 'Zm9v')
    expect(calls[0]).toEqual({ method: 'POST', url: '/api/chats/cs_a/attachments', body: { name: 'notes.txt', content_b64: 'Zm9v' } })
    expect(ref.kind).toBe('text')
  })

  it('postDirect POSTs /direct with the mode query and the body (chat_v2.py:240-287)', async () => {
    next = json(202, { message_id: 9, turn: 'started', generation_id: 'g1', attempt_no: 1 })
    const res = await postDirect('cs_a', { text: 'ship it', attachments: ['x'], names: ['f.txt'], client_id: 'abcd1234' }, 'ask')
    expect(calls[0].method).toBe('POST')
    expect(calls[0].url).toBe('/api/chats/cs_a/direct?mode=ask')
    expect(calls[0].body).toEqual({ text: 'ship it', attachments: ['x'], names: ['f.txt'], client_id: 'abcd1234' })
    expect(res.generation_id).toBe('g1')
  })

  it('stopDirect / retryDirect POST the live-turn controls (chat_v2.py:290-325)', async () => {
    next = json(200, { session_id: 'cs_a', stopped: true, state: 'stopping' })
    await stopDirect('cs_a')
    next = json(202, { message_id: 9, turn: 'started', generation_id: 'g2', attempt_no: 2 })
    await retryDirect('cs_a', 9, 'cid99999')
    expect(calls[0]).toEqual({ method: 'POST', url: '/api/chats/cs_a/direct/stop', body: undefined })
    expect(calls[1]).toEqual({ method: 'POST', url: '/api/chats/cs_a/direct/retry', body: { message_id: 9, client_id: 'cid99999' } })
  })

  it('postSteer POSTs the note (agent_chats.py:67-96)', async () => {
    next = json(200, { message_id: 4, session_id: 'cs_fn', applies: 'next_call' })
    const out = await postSteer('cs_fn', 'look at the logs')
    expect(calls[0]).toEqual({ method: 'POST', url: '/api/chats/cs_fn/steer', body: { text: 'look at the logs' } })
    expect(out.applies).toBe('next_call')
  })

  it('fetchTeamAgents GETs the team agents, with the run query (agent_chats.py:59-65)', async () => {
    next = json(200, [])
    await fetchTeamAgents('dpt_x', 'run_7')
    await fetchTeamAgents('dpt_x')
    expect(calls[0].url).toBe('/api/teams/dpt_x/agents?run=run_7')
    expect(calls[1].url).toBe('/api/teams/dpt_x/agents')
  })

  it('fetchChats / fetchProviders GET their routes (chat.py:57-64, chat_v2.py:161-184)', async () => {
    next = json(200, [])
    await fetchChats()
    next = json(200, { providers: [], chosen: null, kind: 'org', agent: null, own: null, effective: {} })
    await fetchProviders('cs_org')
    expect(calls[0].url).toBe('/api/chats')
    expect(calls[1].url).toBe('/api/chats/cs_org/providers')
  })
})

describe('pure helpers', () => {
  const pill = (over: Partial<ProviderPill> = {}): ProviderPill => ({
    name: 'claude',
    ready: true,
    model: 'opus',
    chat_model: 'opus',
    can_pick: true,
    model_options: [
      { slug: 'opus', label: 'Opus', efforts: ['low', 'high'] },
      { slug: 'sonnet', label: 'Sonnet', group: 'more' },
    ],
    ...over,
  })

  it('choiceForSelect only sends a value the provider offers', () => {
    expect(choiceForSelect([pill()], 'model', 'claude', 'sonnet')).toEqual({ provider: 'claude', model: 'sonnet' })
    expect(choiceForSelect([pill()], 'model', 'claude', 'ghost')).toBeNull()
    expect(choiceForSelect([pill()], 'effort', 'claude', 'high')).toEqual({ provider: 'claude', effort: 'high' })
    expect(choiceForSelect([pill()], 'effort', 'claude', 'max')).toBeNull() // opus only offers low/high
    expect(choiceForSelect([pill({ ready: false })], 'model', 'claude', 'sonnet')).toBeNull()
  })

  it('searchScopeOf scopes a team to its dept, a node chat to its node, else all', () => {
    expect(searchScopeOf({ kind: 'department', node_id: 'dpt_x' }, 'dpt_x')).toBe('dept:dpt_x')
    expect(searchScopeOf({ kind: 'function', node_id: 'fn_a' })).toBe('node:fn_a')
    expect(searchScopeOf({ kind: 'org', node_id: 'org' })).toBe('all')
  })

  it('canArchive refuses the org chat, legacy imports and filed chats', () => {
    expect(canArchive({ kind: 'department', filed_under: null })).toBe(true)
    expect(canArchive({ kind: 'org', filed_under: null })).toBe(false)
    expect(canArchive({ kind: 'legacy', filed_under: null })).toBe(false)
    expect(canArchive({ kind: 'department', filed_under: 'dpt_y' })).toBe(false)
  })

  it('fileToContentB64 strips the data: URL prefix', async () => {
    const blob = new Blob(['foo'], { type: 'text/plain' })
    const b64 = await fileToContentB64(blob)
    expect(b64).toBe('Zm9v')
  })
})
