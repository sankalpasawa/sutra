/** FEAT-DOCS: what the viewer bar and header say, derived (pure) from the file's row, its Documents row, its record and the run's receipts. */
import { describe, expect, it } from 'vitest'
import { chipOf, copiesOf, docMeta, makersOf, metaLine, wroteLine } from '../screens/team/docMeta'
import { mapDocRecord, mapReceipts } from '../api/teamDocs'
import type { DocRow, RunFile } from '../api/teamResult'

const rec = (o: Record<string, unknown>): string =>
  JSON.stringify({ atom: 'W-3.a1', check: 'has a Problem heading', type: 'heading-present', target: 'Problem', pass: true, evidence: '', attempt: 1, ...o })

const DOC: DocRow = {
  id: 'prd',
  tag: 'PRD',
  docFile: 'prd.md',
  latestIsCurrent: true,
  copies: [
    { label: 'v7', file: 'site/prd-v7.md' },
    { label: 'v8', file: 'site/prd-v8.md' },
  ],
  madeIn: ['W-3'],
  files: [],
}
const ROW: RunFile = { name: 'Product requirements', file: 'prd.md', form: 'document', type: 'prd', version: 8, time: '2026-11-30T19:01:00', workflows: ['W-3'] }

describe('copiesOf: the version switch is drawn only when the run kept earlier versions', () => {
  it('lists the kept copies newest first, the newest being the current document', () => {
    expect(copiesOf(DOC).map((c) => [c.text, c.file, c.current])).toEqual([
      ['v8 (current)', 'prd.md', true],
      ['v7', 'site/prd-v7.md', false],
    ])
  })
  it('adds the current document when no kept copy is it', () => {
    expect(copiesOf({ ...DOC, latestIsCurrent: false }).map((c) => [c.text, c.file])).toEqual([
      ['Current', 'prd.md'],
      ['v8', 'site/prd-v8.md'],
      ['v7', 'site/prd-v7.md'],
    ])
  })
  it('one kept copy that is the current document is no history; no copies, no document row, a folder row: nothing', () => {
    expect(copiesOf({ ...DOC, copies: [{ label: 'v8', file: 'site/prd-v8.md' }] })).toEqual([])
    expect(copiesOf({ ...DOC, copies: [] })).toEqual([])
    expect(copiesOf(null)).toEqual([])
    expect(copiesOf({ ...DOC, docFile: '' })).toEqual([])
  })
  it('orders by the number, not the text (v10 is after v9)', () => {
    const many = copiesOf({ ...DOC, latestIsCurrent: true, copies: ['v9', 'v10', 'v2'].map((l) => ({ label: l, file: `site/prd-${l}.md` })) })
    expect(many.map((c) => c.label)).toEqual(['v10', 'v9', 'v2'])
  })
})

describe('the words', () => {
  it('wroteLine: one, two, three people', () => {
    expect(wroteLine([])).toBe('')
    expect(wroteLine(['mira'])).toBe('Mira wrote it')
    expect(wroteLine(['mira', 'kabir'])).toBe('Mira and Kabir wrote it')
    expect(wroteLine(['mira', 'kabir', 'dev'])).toBe('Mira, Kabir and Dev wrote it')
  })
  it('metaLine joins what is there and leaves out what is not', () => {
    expect(metaLine({ version: 8, time: '30 Nov 2026, 19:01', wrote: ['mira'], checked: 'nora' })).toBe('Version 8 · 30 Nov 2026, 19:01 · Mira wrote it, Nora checked it')
    expect(metaLine({ version: null, time: '', wrote: [], checked: null })).toBe('')
    expect(metaLine({ version: null, time: '', wrote: ['dev'], checked: null })).toBe('Dev wrote it')
    expect(metaLine({ version: 8, time: '', wrote: [], checked: 'nora' }, 7)).toBe('Version 7 · Nora checked it')
  })
})

describe('makersOf', () => {
  it('is the file row\'s workflows, else the Documents row\'s, else the workflows whose checks named a folder file', () => {
    expect(makersOf(ROW, DOC)).toEqual([{ id: 'W-3', name: '' }])
    expect(makersOf({ ...ROW, workflows: [] }, DOC)).toEqual([{ id: 'W-3', name: '' }])
    const folder: DocRow = { ...DOC, docFile: '', madeIn: ['W-6', 'W-7'], files: [{ file: 'out/agent.py', name: 'agent.py', madeBy: [{ id: 'W-6', name: 'Gmail reader' }] }] }
    expect(makersOf({ ...ROW, file: 'out/agent.py', workflows: [] }, folder)).toEqual([{ id: 'W-6', name: 'Gmail reader' }])
    expect(makersOf(null, null)).toEqual([])
  })
})

describe('chipOf: the final attempt of each check the file\'s workflows ran', () => {
  it('passed when they all passed, with the count', () => {
    const rs = mapReceipts([rec({}), rec({ check: 'has Users', target: 'Users' })].join('\n'))
    expect(chipOf(rs, ['W-3'])).toEqual({ tone: 'ok', label: 'Passed · all 2 checks' })
  })
  it('flagged when one still fails, and a check that failed and was then fixed counts as passed', () => {
    const fixed = mapReceipts([rec({ pass: false }), rec({ attempt: 2 })].join('\n'))
    expect(chipOf(fixed, ['W-3'])?.tone).toBe('ok')
    const bad = mapReceipts([rec({ pass: false }), rec({ check: 'b', pass: true })].join('\n'))
    expect(chipOf(bad, ['W-3'])).toEqual({ tone: 'bad', label: 'Flagged · 1 of 2 checks failed' })
  })
  it('counts only the file\'s own workflows', () => {
    const rs = mapReceipts([rec({ atom: 'W-4.a1', pass: false }), rec({})].join('\n'))
    expect(chipOf(rs, ['W-3'])?.tone).toBe('ok')
  })
  it('not checked when its workflows have no receipt; nothing at all when the file names no workflow or the receipts are unread', () => {
    expect(chipOf(mapReceipts(rec({ atom: 'W-9.a1' })), ['W-3'])).toEqual({ tone: 'none', label: 'Not checked' })
    expect(chipOf([], [])).toBeNull()
    expect(chipOf(null, ['W-3'])).toBeNull()
  })
  it('a check that could not run is not a pass', () => {
    expect(chipOf(mapReceipts(rec({ pass: null })), ['W-3'])?.tone).toBe('none')
  })
})

describe('docMeta', () => {
  const record = mapDocRecord({
    method: [
      { sec: 'a', name: 'Problem', person: 'mira', st: 'done' },
      { sec: 'b', name: 'Users', person: 'mira', st: 'done' },
      { sec: 'c', name: 'Never', person: 'kabir', st: 'done' },
    ],
    output: { file: 'prd.md', version: 8 },
    check: { parts_done: 3, parts: 3, items_met: 5, items: 5, fixed: 0 },
  })
  it('puts the row, the record and the receipts together', () => {
    const m = docMeta(ROW, DOC, record, mapReceipts(rec({})))
    expect([m.version, m.time, m.wrote, m.checked, m.chip?.tone, m.steps]).toEqual([8, '30 Nov 2026, 19:01', ['mira', 'kabir'], 'nora', 'ok', [{ id: 'W-3', name: '' }]])
    expect(m.copies).toHaveLength(2)
    expect(m.tests).toBeNull()
  })
  it('has nothing to say about a file the run recorded nothing for', () => {
    const m = docMeta(null, null, null, null)
    expect([m.version, m.time, m.wrote, m.checked, m.chip, m.steps, m.tests, m.fixes, m.copies]).toEqual([null, '', [], null, null, [], null, [], []])
  })
  it('nobody checked it when the audit judged no item', () => {
    expect(docMeta(ROW, DOC, { ...record, items: 0 }, [])?.checked).toBeNull()
  })

  const tests = mapReceipts(
    [
      rec({ atom: 'W-10.a1', type: 'test-passed', check: 'the tests pass', target: 'test_agent.py', evidence: 'py exited 0 on a copy, without a sandbox (14 passed in 0.3s)' }),
      rec({ atom: 'W-6.a1', type: 'grep-count', check: 'sorting handles forwarded', target: 'x', pass: false }),
      rec({ atom: 'W-6.a1', type: 'grep-count', check: 'sorting handles forwarded', target: 'x', attempt: 2 }),
    ].join('\n'),
  )
  const CODE: RunFile = { name: 'agent.py', file: 'out/agent.py', form: 'code', type: 'agent', workflows: ['W-6'] }
  it('code is tested as the folder it is in: the whole run\'s test runs speak for it, and its own fixes are listed', () => {
    const m = docMeta(CODE, null, null, tests)
    expect(m.tests?.passed).toBe(14)
    expect(m.fixes.map((f) => f.check)).toEqual(['sorting handles forwarded'])
  })
  it('a document is not: only its own makers\' tests count (none here, so no strip)', () => {
    expect(docMeta({ ...CODE, file: 'out/notes.md' }, null, null, tests).tests).toBeNull()
  })
})
