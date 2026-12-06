/** FEAT-DOCS, the data layer: what the document viewers say is a pure function of rows the engine wrote (receipts.jsonl, /api/record, the Documents
 *  group of /api/artifacts/groups, summary.json). Every URL is asserted whole; a part the run did not record maps to nothing. */
import { afterEach, describe, expect, it } from 'vitest'
import { fetchDocRecord, fetchReceipts, fetchRunSummary, fixesOf, mapDocRecord, mapReceipts, mapSummary, testsHeadline, testsLine, testsOf, workflowOf } from '../api/teamDocs'
import { mapDocRows, mapFileList } from '../api/teamResult'
import { routeFetch, type Harness } from '../test/liveHarness'

let h: Harness | null = null
afterEach(() => {
  h?.restore()
  h = null
})

const line = (o: Record<string, unknown>): string =>
  JSON.stringify({ atom: 'W-6.a1', check: 'the tests pass', type: 'test-passed', target: 'test_agent.py', expect: true, actual: true, pass: true, evidence: '', attempt: 1, ...o })

const PYTEST = 'python3 -m pytest test_agent.py exited 0 on a copy, without a sandbox (14 passed in 0.31s)'

describe('mapReceipts', () => {
  it('keeps the check lines in order and skips a line that is not JSON, not a check (no pass), or an expected-output row', () => {
    const text = [
      line({ pass: true, evidence: PYTEST }),
      'not json at all',
      JSON.stringify({ atom: 'W-6.a1', expected: 'it works', met: true }),
      JSON.stringify({ type: 'real_run', workflow: 'W-6' }),
      line({ atom: 'W-7.a1', check: 'has a heading', type: 'heading-present', target: ['Problem'], pass: false, attempt: 2 }),
      '',
    ].join('\n')
    const r = mapReceipts(text)
    expect(r.map((x) => [x.atom, x.type, x.pass, x.attempt, x.target])).toEqual([
      ['W-6.a1', 'test-passed', true, 1, 'test_agent.py'],
      ['W-7.a1', 'heading-present', false, 2, 'Problem'],
    ])
  })

  it('a check that could not run is pass null; a pass that is not a boolean is not a check', () => {
    expect(mapReceipts(line({ pass: null })).map((x) => x.pass)).toEqual([null])
    expect(mapReceipts(line({ pass: 'yes' }))).toEqual([])
  })

  it('names the workflow of an atom', () => {
    expect(workflowOf('W-6.a1')).toBe('W-6')
  })
})

describe('testsOf', () => {
  it('counts the tests of the runs that passed ("14 passed") and says all passed', () => {
    const t = testsOf(mapReceipts(line({ evidence: PYTEST })))!
    expect(t.checks).toHaveLength(1)
    expect([t.ok, t.bad, t.notRun, t.passed, t.failed]).toEqual([1, 0, 0, 14, null])
    expect(testsLine(t)).toBe('14 passed')
    expect(testsHeadline(t)).toBe('14 tests, all passed')
    expect(t.checks[0].where).toBe('copy')
  })

  it('takes the last attempt of a test run, not the first', () => {
    const t = testsOf(mapReceipts([line({ pass: false, attempt: 1, evidence: 'x exited 1 in the sandbox (2 failed, 12 passed)' }), line({ pass: true, attempt: 2, evidence: PYTEST })].join('\n')))!
    expect(t.checks).toHaveLength(1)
    expect([t.ok, t.bad]).toEqual([1, 0])
    expect(t.checks[0].where).toBe('copy')
  })

  it('a failed run says how many failed, and a run that printed no count says "N of M runs failed"', () => {
    const failed = testsOf(mapReceipts(line({ pass: false, evidence: 'x exited 1 in the sandbox (2 failed, 12 passed in 1s)' })))!
    expect(testsLine(failed)).toBe('2 failed, 12 passed')
    expect(testsHeadline(failed)).toBe('2 of 14 tests failed')
    const silent = testsOf(mapReceipts([line({ pass: false, evidence: 'x exited 1 (FAILED)' }), line({ atom: 'W-8.a1', target: 'b.py', evidence: 'x exited 0 (OK)' })].join('\n')))!
    expect(testsLine(silent)).toBe('1 of 2 runs failed')
    expect(testsHeadline(silent)).toBe('1 of 2 test runs failed')
  })

  it('a run that could not run is not a pass: "could not run"', () => {
    const t = testsOf(mapReceipts(line({ pass: null, evidence: 'the test was not rerun: no environment' })))!
    expect([t.ok, t.bad, t.notRun]).toEqual([0, 0, 1])
    expect(testsLine(t)).toBe('could not run')
    expect(testsHeadline(t)).toBe('The tests could not run')
  })

  it('is null when the run recorded no test run, and a filter by workflow keeps only that workflow', () => {
    expect(testsOf(mapReceipts(line({ type: 'heading-present' })))).toBeNull()
    const two = mapReceipts([line({ evidence: PYTEST }), line({ atom: 'W-9.a1', target: 'other.py', evidence: 'x exited 0 on a copy (3 passed)' })].join('\n'))
    expect(testsOf(two, ['W-9'])!.checks.map((c) => c.atom)).toEqual(['W-9.a1'])
    expect(testsOf(two, ['W-1'])).toBeNull()
    expect(testsOf(two)!.passed).toBe(17)
  })
})

describe('fixesOf', () => {
  const rs = mapReceipts(
    [
      line({ atom: 'W-7.a1', type: 'grep-count', check: 'sorting handles forwarded replies', target: 'x', pass: false, attempt: 1 }),
      line({ atom: 'W-7.a1', type: 'grep-count', check: 'sorting handles forwarded replies', target: 'x', pass: true, attempt: 2 }),
      line({ atom: 'W-6.a1', type: 'grep-count', check: 'still failing', target: 'y', pass: false, attempt: 1 }),
      line({ atom: 'W-6.a1', type: 'grep-count', check: 'still failing', target: 'y', pass: false, attempt: 2 }),
      line({ atom: 'W-6.a1', type: 'grep-count', check: 'never failed', target: 'z', pass: true, attempt: 1 }),
    ].join('\n'),
  )
  it('is a check that failed and then passed, with how many times it failed; a check that still fails, or never failed, is not a fix', () => {
    expect(fixesOf(rs)).toEqual([{ workflow: 'W-7', check: 'sorting handles forwarded replies', failures: 1 }])
  })
  it('keeps to the given workflows', () => {
    expect(fixesOf(rs, ['W-6'])).toEqual([])
    expect(fixesOf(rs, ['W-7'])).toHaveLength(1)
  })
})

describe('mapDocRecord', () => {
  it('reads the fixed count and the version beside what the drawer reads', () => {
    const r = mapDocRecord({ goal: 'g', method: [{ sec: 's1', name: 'Problem', person: 'mira', st: 'done' }], output: { file: 'prd.md', version: 8 }, check: { parts_done: 1, parts: 1, items_met: 5, items: 5, fixed: 2 } })
    expect([r.version, r.fixed, r.itemsMet, r.items, r.file]).toEqual([8, 2, 5, 5, 'prd.md'])
    expect(r.method.map((p) => p.person)).toEqual(['mira'])
  })
  it('a record with no version has none (never 0)', () => {
    expect(mapDocRecord({ output: { file: 'prd.md', version: null } }).version).toBeNull()
  })
})

describe('mapDocRows', () => {
  const body = {
    groups: [
      { id: 'plan', rows: [{ id: 'charter', name: 'Charter' }] },
      {
        id: 'documents',
        rows: [
          {
            id: 'prd',
            name: 'PRD',
            file: 'site/prd-v8.md',
            doc_file: 'prd.md',
            made_in: ['W-3'],
            docs: [
              { label: 'v7', file: 'site/prd-v7.md' },
              { label: 'v8', file: 'site/prd-v8.md' },
              { label: 'current', file: 'prd.md' },
            ],
            files: [],
          },
          { id: 'agent', name: 'Agent', file: 'out/agent.py', doc_file: null, made_in: ['W-6'], docs: [], files: [{ name: 'agent.py', file: 'out/agent.py', made_by: [{ id: 'W-6', name: 'Gmail reader' }] }] },
        ],
      },
    ],
  }
  it('takes the Documents group only: copies are the numbered ones, a folder row has no document file, and the files name their workflows', () => {
    const rows = mapDocRows(body)
    expect(rows.map((r) => [r.id, r.tag, r.docFile, r.latestIsCurrent])).toEqual([
      ['prd', 'PRD', 'prd.md', true],
      ['agent', 'Agent', '', false],
    ])
    expect(rows[0].copies).toEqual([
      { label: 'v7', file: 'site/prd-v7.md' },
      { label: 'v8', file: 'site/prd-v8.md' },
    ])
    expect(rows[0].madeIn).toEqual(['W-3'])
    expect(rows[1].files).toEqual([{ file: 'out/agent.py', name: 'agent.py', madeBy: [{ id: 'W-6', name: 'Gmail reader' }] }])
  })
  it('a payload with no documents group has no rows', () => {
    expect(mapDocRows({ groups: [] })).toEqual([])
    expect(mapDocRows(null)).toEqual([])
  })
})

describe('mapFileList keeps what the viewer bar needs', () => {
  it('the version, the time and the workflows of a row', () => {
    const l = mapFileList({ deliverables: [{ name: 'PRD', file: 'prd.md', form: 'document', type: 'prd', version: 8, time: '2026-11-30T19:01:00', workflows: ['W-3'] }], records: [] })
    expect(l.deliverables[0]).toMatchObject({ file: 'prd.md', version: 8, time: '2026-11-30T19:01:00', workflows: ['W-3'] })
  })
})

describe('mapSummary', () => {
  const raw = {
    run: 'r1',
    status: 'done',
    outcome: 'Done: the PRD, HLD and LLD are written.',
    brief: 'Build an agent',
    verification: { passed: 9, failed: 1, escalated: 0, could_not_run: 2, checks_run: 12 },
    necessary_conditions: { met: 4, total: 5, warnings: 1, list: [] },
    audits: [
      { cycle: 1, version: 1, all_pass: false, verdicts: [{}, {}] },
      { cycle: 2, version: 2, all_pass: true, verdicts: [{}, {}, {}] },
    ],
    site_versions: 3,
  }
  it('reads the closing sentence and the counts, and nothing else', () => {
    expect(mapSummary(raw)).toEqual({
      outcome: 'Done: the PRD, HLD and LLD are written.',
      status: 'done',
      brief: 'Build an agent',
      checks: { run: 12, passed: 9, failed: 1, couldNotRun: 2 },
      conditions: { met: 4, total: 5, warnings: 1 },
      audits: [
        { cycle: 1, version: 1, allPass: false, items: 2 },
        { cycle: 2, version: 2, allPass: true, items: 3 },
      ],
      versions: 3,
    })
  })
  it('a file that is not a summary (no run, no outcome) is null; a summary with no tallies has none', () => {
    expect(mapSummary({ outcome: 'x' })).toBeNull()
    expect(mapSummary(null)).toBeNull()
    const bare = mapSummary({ run: 'r', outcome: '' })!
    expect([bare.checks, bare.conditions, bare.audits]).toEqual([null, null, []])
  })
})

describe('the reads, by their exact URLs', () => {
  it('GET /api/record?dept=&art= (with the run when given), and a 404 is null', async () => {
    h = routeFetch({
      'GET /api/record?dept=web-design&art=Product%20requirements': { output: { file: 'prd.md', version: 8 }, check: { items: 5, items_met: 5 } },
      'GET /api/record?dept=web-design&art=Product%20requirements&run=r2': () => new Response('{"error":"no such part"}', { status: 404, headers: { 'Content-Type': 'application/json' } }),
    })
    expect((await fetchDocRecord('web-design', 'Product requirements'))!.version).toBe(8)
    expect(await fetchDocRecord('web-design', 'Product requirements', 'r2')).toBeNull()
    expect(h.unmatched()).toEqual([])
  })

  it('GET /api/artifact?name=receipts.jsonl&dept= and a refusal is null (nothing is known, so nothing is said)', async () => {
    h = routeFetch({
      'GET /api/artifact?name=receipts.jsonl&dept=web-design': () => new Response(line({ evidence: PYTEST }), { status: 200 }),
      'GET /api/artifact?name=receipts.jsonl&dept=web-design&run=r2': () => new Response('too big', { status: 413 }),
    })
    expect(await fetchReceipts('web-design')).toHaveLength(1)
    expect(await fetchReceipts('web-design', 'r2')).toBeNull()
    expect(h.unmatched()).toEqual([])
  })

  it('GET /api/artifact?name=summary.json&dept= and a run that has not ended is null', async () => {
    h = routeFetch({
      'GET /api/artifact?name=summary.json&dept=web-design': () => new Response(JSON.stringify({ run: 'r1', outcome: 'Done: ok', status: 'done' }), { status: 200 }),
      'GET /api/artifact?name=summary.json&dept=web-design&run=r2': () => new Response('', { status: 404 }),
    })
    expect((await fetchRunSummary('web-design'))!.outcome).toBe('Done: ok')
    expect(await fetchRunSummary('web-design', 'r2')).toBeNull()
    expect(h.unmatched()).toEqual([])
  })
})
