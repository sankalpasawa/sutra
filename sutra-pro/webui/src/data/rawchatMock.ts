/** Sample data for the Raw AI chat debugger in vite dev and tests ONLY (LIVE is false). The
 *  served app never reads this file: it shows the real calls, or an honest empty/error state.
 *  Every value is wire-shaped (as the engine's routes answer) and goes through the same mappers
 *  (api/rawchat.ts) as the live reads. */
import {
  mapCallFull,
  mapCallList,
  mapDepartment,
  mapLiveTail,
  mapRunRow,
} from '../api/rawchat'
import type {
  CallListResult,
  Department,
  LiveTail,
  RawCallFull,
  RunRow,
  WireCallFull,
  WireCallRow,
} from '../api/rawchat'

export const mockDepartments: Department[] = [
  { id: 'growth', name: 'Growth' },
  { id: 'shop', name: 'Online Shop' },
]
  .map(mapDepartment)
  .filter((d): d is Department => d !== null)

export const mockRuns: RunRow[] = [
  { id: 'j2-20261203-101500', title: 'Launch landing page', status: 'running', when: '2026-12-03T10:15:00', brief: 'A one-page site for the new plan with the three tiers and prices.' },
  { id: 'j2-20261201-090300', title: 'Pricing refresh', status: 'done', when: '2026-12-01T09:03:00', brief: 'Update the pricing page to the new tiers.' },
  { id: 'j2-20261128-142000', title: 'First draft', status: 'stopped', when: '2026-11-28T14:20:00', brief: 'Draft the homepage copy.' },
]
  .map(mapRunRow)
  .filter((r): r is RunRow => r !== null)

export const MOCK_LIVE_RUN = mockRuns[0].id

let seq = 1
function call(fn: string, over: Partial<WireCallFull> = {}): WireCallFull {
  const id = seq++
  const system = over.system ?? 'You are a careful agent of the Sutra studio. Follow the charter and the brief.'
  const prompt = over.prompt ?? `Here is the current state of the work.\n\nDo the next thing for ${fn}.`
  const raw = over.raw ?? `{"decision": "proceed", "note": "${fn} step done"}`
  return {
    id,
    t: `10:${String(10 + id).padStart(2, '0')}`,
    seconds: 3 + (id % 5),
    fn,
    step: 1 + (id % 7),
    cycle: id % 2,
    atom: over.atom ?? null,
    model: id % 2 ? 'claude-sonnet' : 'claude-opus',
    provider: 'claude',
    usd: Number((0.002 * id).toFixed(4)),
    tokens: { input: 1200 + id * 30, output: 300 + id * 12 },
    chars: { system: system.length, prompt: prompt.length, reply: raw.length, total: system.length + prompt.length },
    reason: over.reason ?? `${fn}: the next step is clear`,
    prompt_preview: prompt.slice(0, 160),
    reply_preview: raw.slice(0, 160),
    system,
    prompt,
    raw,
    reply: over.reply ?? { decision: 'proceed', note: `${fn} step done` },
  }
}

const CALLS: WireCallFull[] = [
  call('identity', { reason: 'the brief needs a charter', prompt: 'Turn this brief into a charter with at least three "done when" criteria.' }),
  call('adaptation', { reason: 'plan the workflows', atom: 'W-1.a1' }),
  call('W-1', { reason: 'build the landing page', atom: 'W-1.a2', prompt: 'Write site/index.html with the three plans and their prices.' }),
  call('audit', { reason: 'check the page against the charter', atom: 'W-1.a3' }),
  call('priority', { reason: 'register the work order before any build' }),
  call('W-2', { reason: 'build the pricing table', atom: 'W-2.a1' }),
]

/** The list rows carry only metadata + previews (the engine strips the full text in row_of). */
function listRow(c: WireCallFull): WireCallRow {
  const { system: _s, prompt: _p, raw: _r, reply: _rep, error: _e, ...row } = c
  return row
}

export function mockCallList(q = ''): CallListResult {
  const needle = q.trim().toLowerCase()
  const matched = needle
    ? CALLS.filter((c) =>
        [c.fn, c.model, c.atom, c.system, c.prompt, c.raw].some(
          (v) => typeof v === 'string' && v.toLowerCase().includes(needle),
        ),
      )
    : CALLS
  return mapCallList({
    total: CALLS.length,
    matched: matched.length,
    offset: 0,
    limit: 300,
    q: needle,
    calls: matched.map(listRow),
    run: MOCK_LIVE_RUN,
    mode: 'live',
    live: true,
  })
}

export function mockCall(id: number): RawCallFull | null {
  const found = CALLS.find((c) => c.id === id)
  return found ? mapCallFull(found) : null
}

export const mockLiveTail: LiveTail = mapLiveTail({
  at: 1796000000,
  run: MOCK_LIVE_RUN,
  live: true,
  agents: {
    'W-2': { call: 7, since: 1795999988, step: 3, text: 'Writing the pricing table rows…\n\n<table>\n  <tr><th>Plan</th><th>Price</th></tr>', tool: 'write_file', tools: 2 },
    audit: { call: 8, since: 1795999995, step: 3, text: 'Checking every tap target is at least 44px…', tool: '', tools: 0 },
  },
})
