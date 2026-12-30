/** Raw chat's reads: the exact address of each one, and what the screen gets of the server's answer. */
import { PAGE_SIZE, Q_CHARS, countMatches, fetchAgentLive, fetchCall, fetchCalls, fetchDepartments, fetchRunList, mapCallFull, mapCallList, mapCallRow, mapDepartment, mapRunRow, markParts } from '../api/rawchat'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'

/** One line of a run's calls.jsonl, as the engine writes it, with the previews that the list adds. */
const wireCall = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 7,
  t: '10:14:05',
  seconds: 3,
  fn: 'identity',
  step: 2,
  cycle: 1,
  atom: 'W-1.a2',
  model: 'claude-sonnet-5-6',
  provider: 'claude',
  usd: 0.0123,
  tokens: { input: 12000, output: 900 },
  chars: { system: 40, prompt: 80, reply: 20, total: 120 },
  reason: 'the next step is clear',
  prompt_preview: 'Do the next thing',
  reply_preview: '{"ok": true}',
  system: 'You are the chief of staff.',
  prompt: 'Do the next thing for the team',
  raw: '{"ok": true}',
  reply: { ok: true },
  ...over,
})

let h: Harness | null = null
afterEach(() => {
  h?.restore()
  h = null
})
const serve = (table: RouteTable): Harness => (h = routeFetch(table))

describe('one call', () => {
  it('a row keeps what the list shows', () => {
    expect(mapCallRow(wireCall())).toEqual({
      key: '7',
      id: 7,
      ok: true,
      t: '10:14:05',
      seconds: 3,
      fn: 'identity',
      step: 2,
      cycle: 1,
      atom: 'W-1.a2',
      model: 'claude-sonnet-5-6',
      usd: 0.0123,
      tokens: { input: 12000, output: 900 },
      reason: 'the next step is clear',
      replyPreview: '{"ok": true}',
    })
  })
  it('what a row does not say is null, not a zero or the word null; a row without a number is no row', () => {
    expect(mapCallRow({ id: 1, fn: 'audit', usd: null })).toMatchObject({ usd: null, tokens: null, seconds: null, model: null, reason: null, replyPreview: '', t: '' })
    expect(mapCallRow({ id: 'abc', fn: 'audit' })).toBeNull()
    expect(mapCallRow(null)).toBeNull()
  })
  it('the whole record has every text as it was sent, and what the app read as JSON in order', () => {
    expect(mapCallFull(wireCall())).toMatchObject({ system: 'You are the chief of staff.', prompt: 'Do the next thing for the team', raw: '{"ok": true}', parsed: '{\n  "ok": true\n}', session: false })
    expect(mapCallFull(wireCall({ reply: 'plain' }))?.parsed).toBe('')
  })
  it('says whether it kept its Claude session', () => {
    expect(mapCallFull(wireCall({ tools: { session: 'abc', cwd: 'agents/w-1' } }))?.session).toBe(true)
    expect(mapCallFull(wireCall({ tools: { calls: [] } }))?.session).toBe(false)
  })
})

describe('the lists', () => {
  it('a page of calls keeps the figures of the whole run, and drops a row that cannot be opened', () => {
    const list = mapCallList({ total: 9, matched: 2, usd: 1.25, fns: [{ fn: 'audit', calls: 4 }], calls: [wireCall({ id: 2 }), wireCall({ id: null }), wireCall({ id: 1 })], run: 'j2-x', live: true })
    expect(list).toMatchObject({ total: 9, matched: 2, usd: 1.25, fns: [{ fn: 'audit', calls: 4 }], run: 'j2-x', live: true })
    expect(list.calls.map((c) => c.id)).toEqual([2, 1])
  })
  it('a run without a title is called by its id, one without an id is dropped', () => {
    expect(mapRunRow({ id: 'j2-1', title: 'Launch', status: 'running', when: '2026-12-03T10:00:00', brief: 'b' })).toEqual({ id: 'j2-1', title: 'Launch', status: 'running', when: '2026-12-03T10:00:00', request: 'b' })
    expect(mapRunRow({ id: 'j2-2' })).toEqual({ id: 'j2-2', title: 'j2-2', status: 'stopped', when: '', request: '' })
    expect(mapRunRow({ title: 'no id' })).toBeNull()
  })
  it('a team without a name is called by its id, one without an id is dropped', () => {
    expect(mapDepartment({ id: 'growth', name: 'Growth', node_status: 'idle' })).toEqual({ id: 'growth', name: 'Growth' })
    expect(mapDepartment({ id: 'ops' })).toEqual({ id: 'ops', name: 'ops' })
    expect(mapDepartment({})).toBeNull()
  })
})

describe('the words that are looked for', () => {
  it('splits a text into plain and found parts, whatever the case', () => {
    expect(markParts('The Menu and menu', 'menu')).toEqual([
      { mark: false, text: 'The ' },
      { mark: true, text: 'Menu' },
      { mark: false, text: ' and ' },
      { mark: true, text: 'menu' },
    ])
    expect(markParts('no hit', '')).toEqual([{ mark: false, text: 'no hit' }])
  })
  it('counts them', () => {
    expect(countMatches('aXaXa', 'a')).toBe(3)
    expect(countMatches('abc', '')).toBe(0)
  })
})

describe('the reads', () => {
  it('GET /api/calls names the team, the run, the agent, the words and the page, and asks for the newest first', async () => {
    const s = serve({ 'GET /api/calls?dept=growth&run=j2-x&fn=W-1&q=menu&offset=50&limit=50&order=new': { total: 5, matched: 1, calls: [wireCall({ id: 3 })], run: 'j2-x' } })
    expect(await fetchCalls({ dept: 'growth', run: 'j2-x', fn: 'W-1', q: 'menu', offset: 50, limit: PAGE_SIZE })).toMatchObject({ matched: 1, live: false, calls: [{ id: 3 }] })
    expect(s.unmatched()).toEqual([])
  })
  it('leaves out what is not asked for, and cuts words longer than the server takes', async () => {
    const s = serve({ 'GET /api/calls?dept=growth&order=new': {}, [`GET /api/calls?dept=growth&q=${'a'.repeat(Q_CHARS)}&order=new`]: {} })
    await fetchCalls({ dept: 'growth', run: '', fn: '', q: '' })
    await fetchCalls({ dept: 'growth', q: 'a'.repeat(Q_CHARS + 5) })
    expect(s.unmatched()).toEqual([])
  })
  it('GET /api/call: null for a call the run does not have, an error for a read that failed', async () => {
    serve({ 'GET /api/call?dept=growth&run=j2-x&id=7': wireCall(), 'GET /api/call?dept=growth&run=j2-x&id=8': () => errorEnvelope(404, 'not_found', 'no'), 'GET /api/call?dept=growth&run=j2-x&id=9': () => errorEnvelope(500, 'boom', 'no') })
    expect(await fetchCall('growth', 'j2-x', 7)).toMatchObject({ id: 7, raw: '{"ok": true}' })
    expect(await fetchCall('growth', 'j2-x', 8)).toBeNull()
    await expect(fetchCall('growth', 'j2-x', 9)).rejects.toThrow()
  })
  it('GET /api/agent-live lists who writes now', async () => {
    serve({ 'GET /api/agent-live?dept=growth&run=j2-x': { at: 1, live: true, agents: { audit: { text: 'checking', tool: 'Read' }, broken: null } }, 'GET /api/agent-live?dept=growth': { at: 1, agents: {} } })
    expect(await fetchAgentLive('growth', 'j2-x')).toEqual([{ name: 'audit', text: 'checking', tool: 'Read' }])
    expect(await fetchAgentLive('growth', '')).toEqual([])
  })
  it('GET /api/runlist and GET /api/departments leave out rows without an id', async () => {
    serve({ 'GET /api/runlist?dept=growth': { live: 'j2-1', runs: [{ id: 'j2-1', title: 'Launch' }, { title: 'bad' }] }, 'GET /api/departments': [{ id: 'growth', name: 'Growth' }, { name: 'no id' }] })
    expect((await fetchRunList('growth')).map((r) => r.id)).toEqual(['j2-1'])
    expect(await fetchDepartments()).toEqual([{ id: 'growth', name: 'Growth' }])
  })
})
