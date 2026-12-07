import { afterEach, describe, expect, it } from 'vitest'
import { fetchAuditScores, mapAuditScores, resultOf } from '../api/auditScores'
import { bootServed, errorEnvelope, routeFetch, type Harness } from '../test/liveHarness'

/* The read of what the judge and Audit scored for a run (D569, `GET /api/audit-scores`). The fetcher is matched by its EXACT method + URL; the mapper is pure
 * and keeps only what the server sent: a number that is not a score is null, a row without its key is not made, nothing is filled in. Nothing reaches a server. */

let h: Harness | null = null
let unboot: (() => void) | null = null
afterEach(() => {
  expect(h?.unmatched() ?? []).toEqual([])
  h?.restore()
  unboot?.()
  h = null
  unboot = null
})
function net(table: Parameters<typeof routeFetch>[0]): Harness {
  unboot = bootServed()
  h = routeFetch(table)
  return h
}

const BODY = {
  workflow: { score: 0.55, gate: 0.8, passed: false },
  steps: [
    { ref: 'W-4', name: 'Build item 3', score: 0.62, passed: false, verdict: 'NEEDS_REVISION', verdict_passed: false, items: [{ item: 3, verdict: 'NEEDS_REVISION', passed: false }] },
    { ref: 'W-7', name: 'Build item 6', score: null, passed: null, verdict: null, verdict_passed: null, items: [] },
  ],
  files: [
    { path: 'site/index.html', result: 'NEEDS_REVISION', passed: false, items: [1, 2, 3] },
    { path: 'hld.md', result: null, passed: null, items: [] },
  ],
}

describe('the typed rows', () => {
  it('maps every field the server sends, and only those', () => {
    expect(mapAuditScores(BODY)).toEqual({
      workflow: { score: 0.55, gate: 0.8, passed: false },
      steps: [
        { ref: 'W-4', name: 'Build item 3', score: 0.62, passed: false, verdict: 'NEEDS_REVISION', verdictPassed: false, items: [{ item: 3, verdict: 'NEEDS_REVISION', passed: false }] },
        { ref: 'W-7', name: 'Build item 6', score: null, passed: null, verdict: null, verdictPassed: null, items: [] },
      ],
      files: [
        { path: 'site/index.html', result: 'NEEDS_REVISION', passed: false, items: [1, 2, 3] },
        { path: 'hld.md', result: null, passed: null, items: [] },
      ],
    })
  })

  it('a missing body is nothing scored: null, never 0, and no row', () => {
    for (const raw of [null, undefined, 'x', [], {}, { workflow: 3, steps: 'a', files: {} }]) {
      expect(mapAuditScores(raw)).toEqual({ workflow: { score: null, gate: null, passed: null }, steps: [], files: [] })
    }
  })

  it('a value that is not a score from 0 to 1 is null, never clamped or converted', () => {
    const bad = [1.5, -0.2, '0.9', true, null, Number.NaN, [0.9], { v: 0.9 }]
    for (const score of bad) {
      const got = mapAuditScores({ workflow: { score, gate: score, passed: false }, steps: [{ ref: 'W-1', name: 'a', score, passed: null, verdict: null, items: [] }], files: [] })
      expect([got.workflow.score, got.workflow.gate, got.steps[0].score]).toEqual([null, null, null])
    }
  })

  it('a row without its key is not made; a flag that is not true or false is null; an item without a number is dropped', () => {
    const got = mapAuditScores({
      workflow: { score: 0.9, gate: 0.8, passed: 'yes' },
      steps: [
        { name: 'no ref', score: 0.9 },
        { ref: '', name: 'empty ref' },
        { ref: 'W-2', name: 'ok', score: 0.9, passed: 1, verdict: '', verdict_passed: 'no', items: [{ item: 0, verdict: 'PASS' }, { item: 2, verdict: '' }, { item: 2.5, verdict: 'PASS' }, { item: 3, verdict: 'PASS', passed: 'x' }] },
        7,
      ],
      files: [{ result: 'PASS' }, { path: '', result: 'PASS' }, { path: 'a.md', result: 'PASS', passed: 'x', items: [1, 0, 'z', 2.5, 4] }, null],
    })
    expect(got.workflow.passed).toBeNull()
    expect(got.steps).toEqual([{ ref: 'W-2', name: 'ok', score: 0.9, passed: null, verdict: null, verdictPassed: null, items: [{ item: 3, verdict: 'PASS', passed: null }] }])
    expect(got.files).toEqual([{ path: 'a.md', result: 'PASS', passed: null, items: [1, 4] }])
  })

  it('the result of a file is its own row by its exact path, and null when the run has none for it', () => {
    const scores = mapAuditScores(BODY)
    expect(resultOf(scores, 'site/index.html')).toEqual({ path: 'site/index.html', result: 'NEEDS_REVISION', passed: false, items: [1, 2, 3] })
    expect(resultOf(scores, 'hld.md')).toBeNull()
    expect(resultOf(scores, 'site/index.htm')).toBeNull()
    expect(resultOf(scores, 'missing.md')).toBeNull()
    expect(resultOf(null, 'site/index.html')).toBeNull()
  })
})

describe('GET /api/audit-scores', () => {
  it('asks the team’s run by its exact URL, with and without a run, and encodes both', async () => {
    net({
      'GET /api/audit-scores?dept=web-design': BODY,
      'GET /api/audit-scores?dept=web-design&run=j2-9': { ...BODY, workflow: { score: 0.9, gate: 0.8, passed: true } },
      'GET /api/audit-scores?dept=a%20b&run=j2-1%2F2': BODY,
    })
    expect((await fetchAuditScores('web-design')).workflow.score).toBe(0.55)
    expect((await fetchAuditScores('web-design', 'j2-9')).workflow.score).toBe(0.9)
    await fetchAuditScores('a b', 'j2-1/2')
    expect(h!.calls().map((c) => `${c.method} ${c.url}`)).toEqual([
      'GET /api/audit-scores?dept=web-design',
      'GET /api/audit-scores?dept=web-design&run=j2-9',
      'GET /api/audit-scores?dept=a%20b&run=j2-1%2F2',
    ])
  })

  it('a refusal throws with the server’s own words: it is not an empty body', async () => {
    net({ 'GET /api/audit-scores?dept=a': () => errorEnvelope(500, 'internal', 'the run folder is gone') })
    await expect(fetchAuditScores('a')).rejects.toThrow('the run folder is gone')
  })
})
