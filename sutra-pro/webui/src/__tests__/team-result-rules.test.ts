import { describe, expect, it } from 'vitest'
import { mapGroups, mapRunRecord, tilde } from '../api/teamResult'
import type { FileList, MainResult, RunRecord } from '../api/teamResult'
import res from '../test/fixtures/teamResult.web-design.json'
import { changeLine, fileKind, parseTable, pickMain, resultKind, when } from '../screens/team/result'

const row = (file: string, type = 't') => ({ name: file, file, form: 'doc', type })
const files = (...f: string[]): FileList => ({ deliverables: f.map((x) => row(x, x)), records: [] })
const main = (path: string, o: Partial<MainResult> = {}): MainResult => ({ path, size: 10, copied: true, text: true, lines: 1, ...o })

describe('which file is the main result (no record)', () => {
  it('the output type\'s own file, else the only file, else the list, else nothing', () => {
    expect(pickMain(files('a.md', 'b.md'), 'b.md')).toEqual({ kind: 'file', row: row('b.md', 'b.md') })
    expect(pickMain(files('a.md'), '')).toEqual({ kind: 'file', row: row('a.md', 'a.md') })
    expect(pickMain(files('a.md', 'b.md'), 'zzz')).toEqual({ kind: 'list' })
    expect(pickMain(files(), 'x')).toEqual({ kind: 'none' })
  })
  it('two rows of the output type are not one main file', () => {
    const two: FileList = { deliverables: [row('a.md', 'x'), row('b.md', 'x')], records: [] }
    expect(pickMain(two, 'x')).toEqual({ kind: 'list' })
  })
})

describe('the viewer of a file, from the file itself', () => {
  it('file kinds by extension', () => {
    expect(['a.md', 'x/i.HTML', 'p.png', 'n.txt', 's.py', 'd.csv', 'd.tsv', 'j.json', 'z.zip', 'noext'].map(fileKind)).toEqual([
      'markdown', 'frame', 'image', 'text', 'code', 'table', 'table', 'json', 'download', 'download',
    ])
  })
  it('only a built page is a frame; every picture extension is an image, an svg included', () => {
    expect(['a.html', 'a.htm'].map(fileKind)).toEqual(['frame', 'frame'])
    expect(['a.png', 'a.jpg', 'a.JPEG', 'a.gif', 'a.webp', 'logo.svg'].map(fileKind)).toEqual(['image', 'image', 'image', 'image', 'image', 'image'])
  })
  it('result kinds: a page or a drawing over the render cap is text, an uncopied file has none', () => {
    expect(resultKind(main('r.md'))).toBe('doc')
    expect(resultKind(main('i.html'))).toBe('page')
    expect(resultKind(main('i.html', { size: 2_000_000 }))).toBe('text')
    expect(resultKind(main('d.svg'))).toBe('image')
    expect(resultKind(main('p.png', { text: false }))).toBe('picture')
    expect(resultKind(main('b.zip', { text: false }))).toBe('none')
    expect(resultKind(main('r.md', { copied: false }))).toBe('none')
    expect(resultKind(main('x.log'))).toBe('log')
    expect(resultKind(null)).toBe('none')
  })
})

describe('tables', () => {
  it('quoted fields keep the separator, newlines and doubled quotes', () => {
    expect(parseTable('a,b\n"x,1","he said ""hi""\nthere"\n', ',')).toEqual({ head: ['a', 'b'], rows: [['x,1', 'he said "hi"\nthere']] })
  })
  it('an unterminated quote is not a table', () => {
    expect(parseTable('a,b\n"oops,1\n', ',')).toBeNull()
  })
})

describe('the record of a real run', () => {
  it('maps the engine\'s own groups: runs with a record, oldest first, an id that disagrees with its link is never asked for', () => {
    const g = mapGroups(res.groups)
    expect(g.runs.map((r) => r.id)).toEqual(['rr-build-1', 'rr-build-2'])
    expect(g.main).toBe('report')
    const late = { id: 'rr-b-2', run_output: 'run_output/rr-b-2.json', t: '2026-11-28T00:00:00Z' }
    const early = { id: 'rr-b-1', run_output: 'run_output/rr-b-1.json', t: '2026-11-27T00:00:00Z' }
    expect(mapGroups({ groups: [{ rows: [{ real_runs: [late, early] }] }] }).runs.map((r) => r.id)).toEqual(['rr-b-1', 'rr-b-2'])
    const bad = { groups: [{ rows: [{ real_runs: [{ id: 'rr-x-1', run_output: 'run_output/rr-y-1.json' }, { id: '../x', run_output: 'run_output/../x.json' }] }] }] }
    expect(mapGroups(bad).runs).toEqual([])
  })
  it('only a run-output/1 record is a record', () => {
    expect(mapRunRecord({ schema: 'other' })).toBeNull()
    const rec = mapRunRecord(res.record) as RunRecord
    expect(rec.main?.path).toBe('report.md')
    expect(rec.folderShown).toBe('~/Sutra/out')
  })
  it('writes the home folder as ~ in the summary, and leaves a longer name that only starts the same way', () => {
    expect(tilde('/h/ann', '~', 'in /h/ann/x and /h/ann2/y')).toBe('in ~/x and /h/ann2/y')
    expect(tilde('/work/Sutra/out', '~/Sutra/out', 'at /work/Sutra/out/r.md')).toBe('at ~/Sutra/out/r.md')
    expect(mapRunRecord(res.record)?.summary?.text).toBe('The report is written to ~/Sutra/out/report.md.')
  })
  it('the words about a run: when, and what changed', () => {
    expect(when('2026-11-27T05:20:00Z')).toBe('27 Nov 2026, 05:20')
    expect(when('soon')).toBe('')
    const rec = mapRunRecord(res.record) as RunRecord
    expect(changeLine(rec)).toBe('1 file created, nothing else changed')
    expect(changeLine({ ...rec, created: [], changed: [], deleted: [] })).toBe('nothing in the folder changed')
    expect(changeLine({ ...rec, changed: ['a', 'b'] })).toBe('1 file created, 2 files changed')
    expect(changeLine({ ...rec, created: [], deleted: ['gone'] })).toBe('1 file deleted, nothing else changed')
  })
})
