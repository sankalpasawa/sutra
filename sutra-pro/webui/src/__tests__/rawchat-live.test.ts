import { afterEach, describe, expect, it } from 'vitest'
import {
  PAGE_SIZE,
  PAGE_SIZES,
  countMatches,
  faceInitials,
  fmtChars,
  fmtTokens,
  fmtUsd,
  fetchAgentLive,
  fetchCall,
  fetchCalls,
  fetchDepartments,
  fetchRunList,
  mapCallFull,
  mapCallList,
  mapCallRow,
  mapDepartment,
  mapLiveTail,
  mapRunRow,
  markParts,
  metaBits,
  personOf,
} from '../api/rawchat'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'

/** One row of GET /api/calls (rawchat.row_of, sutra_app/engine/rawchat.py:38-65): metadata + previews. */
interface WireCallRow {
  id?: number | string | null
  t?: string | null
  seconds?: number | null
  fn?: string
  step?: number | string | null
  cycle?: number | string | null
  atom?: string | null
  model?: string | null
  provider?: string | null
  usd?: number | null
  tokens?: { input?: number | null; output?: number | null } | null
  chars?: { system?: number; prompt?: number; reply?: number; total?: number | null } | null
  reason?: string | null
  prompt_preview?: string
  reply_preview?: string
}

/** The whole call record (j2.call_record, engine/j2.py:4404): calls.jsonl's own line. The engine
 *  writes `system`, `prompt`, `raw` (the reply text) and often `reply` (the parsed JSON) and `reason`. */
interface WireCallFull extends WireCallRow {
  system?: string | null
  prompt?: string | null
  raw?: string | null
  reply?: unknown
  error?: string
}

// ---------------------------------------------------------------- pure mappers

/** A calls.jsonl line as the engine writes it (row_of fields plus the full text; engine/rawchat.py:38-65). */
function wireCall(over: Partial<WireCallFull> = {}): WireCallFull {
  return {
    id: 7,
    t: '10:14',
    seconds: 3,
    fn: 'identity',
    step: 2,
    cycle: 1,
    atom: 'W-1.a2',
    model: 'claude-sonnet',
    provider: 'claude',
    usd: 0.0123,
    tokens: { input: 12000, output: 900 },
    chars: { system: 40, prompt: 80, reply: 20, total: 120 },
    reason: 'the next step is clear',
    prompt_preview: 'Do the next thing',
    reply_preview: '{"ok": true}',
    system: 'You are Asha.',
    prompt: 'Do the next thing for identity',
    raw: '{"ok": true}',
    reply: { ok: true },
    ...over,
  }
}

describe('personOf + faces (raw_chat.js:22-33)', () => {
  it('names the studio person for a function, a builder for W-n, else the function', () => {
    expect(personOf('identity')).toEqual({ name: 'Asha', role: 'identity', color: '--s-asha' })
    expect(personOf('W-3')).toEqual({ name: 'Builder W-3', role: 'builder', color: '--s-dev' })
    expect(personOf('custom')).toEqual({ name: 'custom', role: '', color: '--s-muted' })
    expect(personOf('')).toEqual({ name: 'call', role: '', color: '--s-muted' })
  })
  it('takes two letters for a face, dropping the Builder prefix', () => {
    expect(faceInitials('Asha')).toBe('AS')
    expect(faceInitials('Builder W-3')).toBe('W3')
    expect(faceInitials('')).toBe('?')
  })
})

describe('numbers in words', () => {
  it('formats tokens, dollars and chars (raw_chat.js:35-44)', () => {
    expect(fmtTokens({ input: 12000, output: 900 })).toBe('12k in / 900 out')
    expect(fmtTokens({ input: null, output: 50 })).toBe('? in / 50 out')
    expect(fmtTokens(null)).toBe('')
    expect(fmtUsd(0.0123)).toBe('$0.012') // >= $0.01 shows 3 dp (raw_chat.js:42)
    expect(fmtUsd(0.0009)).toBe('$0.0009') // < $0.01 shows 4 dp
    expect(fmtUsd(1.5)).toBe('$1.500')
    expect(fmtUsd(null)).toBe('')
    expect(fmtChars(120)).toBe('120 chars')
    expect(fmtChars(2500)).toBe('2.5k chars')
    expect(fmtChars(null)).toBe('')
  })
})

describe('mapCallRow / mapCallFull', () => {
  it("maps a row's own fields and the person", () => {
    const r = mapCallRow(wireCall())
    expect(r).toMatchObject({
      id: 7,
      idText: '7',
      fn: 'identity',
      person: { name: 'Asha', role: 'identity', color: '--s-asha' },
      step: 2,
      cycle: 1,
      atom: 'W-1.a2',
      model: 'claude-sonnet',
      provider: 'claude',
      usd: 0.0123,
      tokens: { input: 12000, output: 900 },
      chars: { system: 40, prompt: 80, reply: 20, total: 120 },
      promptPreview: 'Do the next thing',
    })
  })
  it('keeps a non-numeric id as text and leaves the numeric id null', () => {
    expect(mapCallRow({ id: 'abc', fn: 'x' })).toMatchObject({ id: null, idText: 'abc' })
    expect(mapCallRow({ id: 42, fn: 'x' })).toMatchObject({ id: 42, idText: '42' })
  })
  it('reads the full text and pretty-prints the parsed reply; a string reply leaves parsed empty', () => {
    expect(mapCallFull(wireCall())).toMatchObject({
      system: 'You are Asha.',
      prompt: 'Do the next thing for identity',
      raw: '{"ok": true}',
      parsed: '{\n  "ok": true\n}',
    })
    expect(mapCallFull(wireCall({ reply: 'plain' })).parsed).toBe('')
  })
})

describe('mapCallList / mapLiveTail / mapRunRow / mapDepartment', () => {
  it('maps the list envelope and its rows', () => {
    const res = mapCallList({ total: 9, matched: 2, offset: 0, limit: 300, q: 'asha', calls: [wireCall({ id: 1 }), wireCall({ id: 2 })], run: 'j2-x', mode: 'live', live: true })
    expect([res.total, res.matched, res.q, res.run, res.mode, res.live]).toEqual([9, 2, 'asha', 'j2-x', 'live', true])
    expect(res.calls.map((c) => c.id)).toEqual([1, 2])
  })
  it('turns the agents object into a list with each person', () => {
    const tail = mapLiveTail({ at: 1796000000, run: 'j2-x', live: true, agents: { 'W-2': { call: 7, since: 10, step: 3, text: 'writing…', tool: 'write_file', tools: 2 } } })
    expect(tail.at).toBe(1796000000)
    expect(tail.agents).toHaveLength(1)
    expect(tail.agents[0]).toMatchObject({ name: 'W-2', person: { name: 'Builder W-2' }, call: '7', step: 3, text: 'writing…', tool: 'write_file', tools: 2 })
  })
  it('maps a run row, defaulting the title to the id; drops a row with no id', () => {
    expect(mapRunRow({ id: 'j2-1', title: 'Launch', status: 'running', when: '2026-12-03T10:00:00', brief: 'b' })).toEqual({
      id: 'j2-1',
      title: 'Launch',
      status: 'running',
      when: '2026-12-03T10:00:00',
      brief: 'b',
    })
    expect(mapRunRow({ id: 'j2-2' })).toMatchObject({ title: 'j2-2', status: 'stopped' })
    expect(mapRunRow({ title: 'no id' })).toBeNull()
  })
  it('maps a department to id + name; drops one with no id', () => {
    expect(mapDepartment({ id: 'growth', name: 'Growth', node_status: 'idle' })).toEqual({ id: 'growth', name: 'Growth' })
    expect(mapDepartment({ id: 'ops' })).toEqual({ id: 'ops', name: 'ops' })
    expect(mapDepartment({})).toBeNull()
  })
})

describe('search highlight + meta bits', () => {
  it('splits text into plain and matched parts, case-insensitive', () => {
    expect(markParts('The Asha and asha', 'asha')).toEqual([
      { mark: false, text: 'The ' },
      { mark: true, text: 'Asha' },
      { mark: false, text: ' and ' },
      { mark: true, text: 'asha' },
    ])
    expect(markParts('no hit', '')).toEqual([{ mark: false, text: 'no hit' }])
  })
  it('counts matches', () => {
    expect(countMatches('aXaXa', 'a')).toBe(3)
    expect(countMatches('abc', '')).toBe(0)
  })
  it('builds the meta bits: step.cycle, model, tokens, cost (raw_chat.js:52-62)', () => {
    expect(metaBits(mapCallRow(wireCall()))).toEqual(['step 2.1', 'claude-sonnet', '12k in / 900 out', '$0.012'])
  })
  it('falls back to chars when there are no tokens', () => {
    expect(metaBits(mapCallRow(wireCall({ tokens: null })))).toEqual(['step 2.1', 'claude-sonnet', '120 chars', '$0.012'])
  })
})

// ---------------------------------------------------------------- the reads, against the live harness (exact URLs)

let h: Harness | null = null
afterEach(() => {
  h?.restore()
  h = null
})

describe('the engine reads', () => {
  it('GET /api/calls carries dept, run, q, offset and limit in that order, and maps the envelope', async () => {
    h = routeFetch({
      'GET /api/calls?dept=growth&run=j2-x&q=asha&offset=30&limit=50': { total: 5, matched: 1, calls: [wireCall({ id: 3 })], run: 'j2-x', mode: 'saved', live: false },
    })
    const res = await fetchCalls({ dept: 'growth', run: 'j2-x', q: 'asha', offset: 30, limit: PAGE_SIZE })
    expect(res.calls[0].id).toBe(3)
    expect(res.matched).toBe(1)
    expect(res.live).toBe(false)
    expect(h.unmatched()).toEqual([])
  })

  it('GET /api/calls omits run and q when the current run and no search', async () => {
    h = routeFetch({ 'GET /api/calls?dept=growth': { calls: [] } })
    await fetchCalls({ dept: 'growth' })
    expect(h.calls().map((c) => c.url)).toEqual(['/api/calls?dept=growth'])
  })

  it('GET /api/call carries dept, run and id and maps the whole record', async () => {
    h = routeFetch({ 'GET /api/call?dept=growth&run=j2-x&id=7': wireCall({ id: 7 }) })
    const rec = await fetchCall('growth', 'j2-x', 7)
    expect(rec).toMatchObject({ id: 7, system: 'You are Asha.', raw: '{"ok": true}' })
  })

  it('GET /api/agent-live carries dept (and run) and lists the agents', async () => {
    h = routeFetch({
      'GET /api/agent-live?dept=growth': { at: 1, run: 'j2-x', live: true, agents: { audit: { text: 'checking' } } },
      'GET /api/agent-live?dept=growth&run=j2-x': { at: 1, run: 'j2-x', live: true, agents: {} },
    })
    const tail = await fetchAgentLive('growth', '')
    expect(tail.agents[0]).toMatchObject({ name: 'audit', person: { name: 'Nora' }, text: 'checking' })
    expect((await fetchAgentLive('growth', 'j2-x')).agents).toEqual([])
    expect(h.calls().map((c) => c.url)).toEqual(['/api/agent-live?dept=growth', '/api/agent-live?dept=growth&run=j2-x'])
  })

  it('GET /api/runlist carries dept and maps {live, runs}', async () => {
    h = routeFetch({
      'GET /api/runlist?dept=growth': { live: 'j2-1', runs: [{ id: 'j2-1', title: 'Launch', status: 'running', when: '2026-12-03T10:00:00' }, { title: 'bad' }] },
    })
    const res = await fetchRunList('growth')
    expect(res.live).toBe('j2-1')
    expect(res.runs.map((r) => r.id)).toEqual(['j2-1'])
  })

  it('GET /api/departments maps DepartmentOut[] to id + name, dropping bad rows', async () => {
    h = routeFetch({ 'GET /api/departments': [{ id: 'growth', name: 'Growth' }, { name: 'no id' }, { id: 'ops', name: 'Ops' }] })
    const depts = await fetchDepartments()
    expect(depts).toEqual([{ id: 'growth', name: 'Growth' }, { id: 'ops', name: 'Ops' }])
  })

  it('the page size is 50 and the sizes the reader may pick are 25, 50 and 100', () => {
    expect(PAGE_SIZE).toBe(50)
    expect([...PAGE_SIZES]).toEqual([25, 50, 100])
  })
})
