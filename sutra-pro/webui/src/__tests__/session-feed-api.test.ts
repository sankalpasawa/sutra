import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import {
  fetchTask,
  fetchTranscript,
  reasonCopy,
  resolveSessionTarget,
  transcriptDownloadHref,
} from '../api/sessionFeed'

/** A fetch that answers only the exact `GET <path+query>` strings in the table and THROWS on any other URL
 *  (a substring match once let a bug through). Every call it saw is in `seen`, in order. */
function routeFetch(table: Record<string, { status?: number; body: unknown }>) {
  const seen: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      seen.push(`${method} ${input}`)
      const hit = table[`${method} ${input}`]
      if (!hit) throw new Error(`unmatched request: ${method} ${input}`)
      return new Response(JSON.stringify(hit.body), { status: hit.status ?? 200, headers: { 'Content-Type': 'application/json' } })
    }),
  )
  return seen
}

const PAGE = { session_id: 'cs_abc', source: 'claude', reason: '', events: [], next_after: 0, prev_before: null }

afterEach(() => vi.unstubAllGlobals())

describe('fetchTranscript: exact URLs', () => {
  it('asks for the newest 100 events when there is no cursor', async () => {
    const seen = routeFetch({ 'GET /api/chats/cs_abc/transcript?limit=100': { body: PAGE } })
    await fetchTranscript('cs_abc')
    expect(seen).toEqual(['GET /api/chats/cs_abc/transcript?limit=100'])
  })

  it('tails with after, pages back with before, drills with call', async () => {
    const seen = routeFetch({
      'GET /api/chats/cs_abc/transcript?after=2000&limit=100': { body: PAGE },
      'GET /api/chats/cs_abc/transcript?after=0&limit=100': { body: PAGE },
      'GET /api/chats/cs_abc/transcript?before=1234&limit=100': { body: PAGE },
      'GET /api/chats/cs_abc/transcript?call=12&limit=100': { body: PAGE },
    })
    await fetchTranscript('cs_abc', { after: 2000 })
    await fetchTranscript('cs_abc', { after: 0 })
    await fetchTranscript('cs_abc', { before: 1234 })
    await fetchTranscript('cs_abc', { call: 12, limit: 100 })
    expect(seen).toEqual([
      'GET /api/chats/cs_abc/transcript?after=2000&limit=100',
      'GET /api/chats/cs_abc/transcript?after=0&limit=100',
      'GET /api/chats/cs_abc/transcript?before=1234&limit=100',
      'GET /api/chats/cs_abc/transcript?call=12&limit=100',
    ])
  })

  it('sends the limit asked for, kept inside the 1..200 the route takes', async () => {
    const seen = routeFetch({
      'GET /api/chats/cs_abc/transcript?limit=25': { body: PAGE },
      'GET /api/chats/cs_abc/transcript?limit=200': { body: PAGE },
      'GET /api/chats/cs_abc/transcript?limit=1': { body: PAGE },
    })
    await fetchTranscript('cs_abc', { limit: 25 })
    await fetchTranscript('cs_abc', { limit: 5000 })
    await fetchTranscript('cs_abc', { limit: 0 })
    expect(seen).toEqual([
      'GET /api/chats/cs_abc/transcript?limit=25',
      'GET /api/chats/cs_abc/transcript?limit=200',
      'GET /api/chats/cs_abc/transcript?limit=1',
    ])
  })

  it('puts the search last, encoded, trimmed and cut to 200 characters; a blank search is left out', async () => {
    const seen = routeFetch({
      'GET /api/chats/cs_abc/transcript?limit=100&q=foo%20bar': { body: PAGE },
      'GET /api/chats/cs_abc/transcript?after=2000&limit=100&q=a%26b%3Dc': { body: PAGE },
      [`GET /api/chats/cs_abc/transcript?limit=100&q=${'x'.repeat(200)}`]: { body: PAGE },
      'GET /api/chats/cs_abc/transcript?limit=100': { body: PAGE },
    })
    await fetchTranscript('cs_abc', { q: '  foo bar ' })
    await fetchTranscript('cs_abc', { after: 2000, q: 'a&b=c' })
    await fetchTranscript('cs_abc', { q: 'x'.repeat(250) })
    await fetchTranscript('cs_abc', { q: '   ' })
    expect(seen).toEqual([
      'GET /api/chats/cs_abc/transcript?limit=100&q=foo%20bar',
      'GET /api/chats/cs_abc/transcript?after=2000&limit=100&q=a%26b%3Dc',
      `GET /api/chats/cs_abc/transcript?limit=100&q=${'x'.repeat(200)}`,
      'GET /api/chats/cs_abc/transcript?limit=100',
    ])
  })

  it('refuses after and before together, before any request', async () => {
    const seen = routeFetch({})
    const err = await fetchTranscript('cs_abc', { after: 1, before: 2 }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ status: 422, code: 'validation' })
    // 0 counts as given: after=0 with before is still both
    await expect(fetchTranscript('cs_abc', { after: 0, before: 5 })).rejects.toBeInstanceOf(ApiError)
    expect(seen).toEqual([])
  })

  it('refuses a cursor that is not a whole number of bytes, and an id the server could never answer, without a request', async () => {
    const seen = routeFetch({})
    await expect(fetchTranscript('cs_abc', { after: -1 })).rejects.toMatchObject({ status: 422 })
    await expect(fetchTranscript('cs_abc', { before: 1.5 })).rejects.toMatchObject({ status: 422 })
    await expect(fetchTranscript('cs/../x')).rejects.toMatchObject({ status: 404, code: 'not_found' })
    expect(seen).toEqual([])
  })

  it('surfaces a 404 as an ApiError carrying the status and the server code', async () => {
    routeFetch({
      'GET /api/chats/cs_gone/transcript?limit=100': { status: 404, body: { error: { code: 'not_found', message: 'that chat was not found' } } },
    })
    const err = await fetchTranscript('cs_gone').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ status: 404, code: 'not_found', message: 'that chat was not found' })
  })
})

describe('transcriptDownloadHref', () => {
  it('is the plain jsonl link of the session', () => {
    expect(transcriptDownloadHref('cs_abc')).toBe('/api/chats/cs_abc/transcript?format=jsonl')
  })
})

describe('fetchTask', () => {
  it('reads GET /api/tasks/{id}', async () => {
    const task = { id: 't_1', run_id: 'r_1', dept_id: 'd_1' }
    const seen = routeFetch({ 'GET /api/tasks/t_1': { body: task } })
    await expect(fetchTask('t_1')).resolves.toEqual(task)
    expect(seen).toEqual(['GET /api/tasks/t_1'])
  })
})

describe('resolveSessionTarget', () => {
  it('takes a session id as it is, with no request, and prefers it to a node or team', async () => {
    const seen = routeFetch({})
    await expect(resolveSessionTarget({ sessionId: 'cs_1', nodeId: 'n_1', deptId: 'd_1' })).resolves.toEqual({ kind: 'session', sid: 'cs_1' })
    expect(seen).toEqual([])
  })

  it('reads a node through GET /api/graph/nodes/{id} and takes session.id', async () => {
    const seen = routeFetch({
      'GET /api/graph/nodes/n_1': { body: { node: { id: 'n_1', chat_session_id: 'cs_stale' }, session: { id: 'cs_node' } } },
    })
    await expect(resolveSessionTarget({ nodeId: 'n_1' })).resolves.toEqual({ kind: 'session', sid: 'cs_node' })
    expect(seen).toEqual(['GET /api/graph/nodes/n_1'])
  })

  it('says "no chat yet" for a node whose session is null, even when the node row names one', async () => {
    routeFetch({ 'GET /api/graph/nodes/n_2': { body: { node: { id: 'n_2', chat_session_id: 'cs_stale' }, session: null } } })
    await expect(resolveSessionTarget({ nodeId: 'n_2' })).resolves.toEqual({ kind: 'none', reason: 'This node has no chat yet.' })
  })

  it('finds an agent in GET /api/teams/{dept}/agents by its name, not its label', async () => {
    const rows = [
      { agent: 'W-2', label: 'W-3', session_id: 'cs_w2' },
      { agent: 'W-3', label: 'Builder', session_id: 'cs_w3' },
    ]
    const seen = routeFetch({ 'GET /api/teams/d_1/agents': { body: rows }, 'GET /api/teams/d_1/agents?run=r_1': { body: rows } })
    await expect(resolveSessionTarget({ deptId: 'd_1', agent: 'W-3' })).resolves.toEqual({ kind: 'session', sid: 'cs_w3', agent: rows[1] })
    await expect(resolveSessionTarget({ deptId: 'd_1', agent: 'W-3', runId: 'r_1' })).resolves.toMatchObject({ kind: 'session', sid: 'cs_w3' })
    expect(seen).toEqual(['GET /api/teams/d_1/agents', 'GET /api/teams/d_1/agents?run=r_1'])
  })

  it('says "has not started yet" when the team has no such agent', async () => {
    routeFetch({ 'GET /api/teams/d_1/agents': { body: [{ agent: 'W-2', label: 'x', session_id: 'cs_w2' }] } })
    await expect(resolveSessionTarget({ deptId: 'd_1', agent: 'W-9' })).resolves.toEqual({ kind: 'none', reason: 'That agent has not started yet.' })
  })

  it('takes the active department chat of a team (GET /api/chats?node_id=), not the first session', async () => {
    const seen = routeFetch({
      'GET /api/chats?node_id=d_1': {
        body: [
          { id: 'cs_fn', kind: 'function', status: 'active' },
          { id: 'cs_old', kind: 'department', status: 'archived' },
          { id: 'cs_team', kind: 'department', status: 'active' },
        ],
      },
    })
    await expect(resolveSessionTarget({ deptId: 'd_1' })).resolves.toEqual({ kind: 'session', sid: 'cs_team' })
    expect(seen).toEqual(['GET /api/chats?node_id=d_1'])
  })

  it('says the team has no chat when only other kinds exist', async () => {
    routeFetch({ 'GET /api/chats?node_id=d_1': { body: [{ id: 'cs_fn', kind: 'function', status: 'active' }] } })
    await expect(resolveSessionTarget({ deptId: 'd_1' })).resolves.toEqual({ kind: 'none', reason: 'This team has no chat yet.' })
  })

  it('answers "none" with no request for an empty target, and refuses a node id the server could never answer', async () => {
    const seen = routeFetch({})
    await expect(resolveSessionTarget({})).resolves.toMatchObject({ kind: 'none' })
    await expect(resolveSessionTarget({ nodeId: '../x' })).rejects.toMatchObject({ status: 404 })
    expect(seen).toEqual([])
  })
})

describe('reasonCopy', () => {
  it('words the server codes and "offline", and lets a sentence through', () => {
    expect(reasonCopy('no_turn_yet')).toBe('This chat has not started a Claude session yet.')
    expect(reasonCopy('file_missing')).toBe('The session file could not be found on this computer.')
    expect(reasonCopy('offline')).toBe('The session appears when the app is running.')
    expect(reasonCopy('That agent has not started yet.')).toBe('That agent has not started yet.')
  })
})
