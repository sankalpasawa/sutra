import { describe, expect, it } from 'vitest'
import { ApiError } from '../api/client'
import { fileRefusal, mapFileList, mapGroups, mapRunRecord, tilde } from '../api/teamResult'
import type { RunRecord } from '../api/teamResult'
import res from '../test/fixtures/teamResult.web-design.json'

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
  it('a file that the list names with both kinds of separators is one file', () => {
    const rows = ['site\\index.html', 'site/index.html', 'site\\app.js'].map((file) => ({ name: file, file, form: 'agent' }))
    expect(mapFileList({ deliverables: rows, records: [] }).deliverables.map((f) => [f.file, f.name])).toEqual([['site/index.html', 'site/index.html'], ['site/app.js', 'site/app.js']])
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
  it('a file that does not open is too large or gone, and the page says which', () => {
    expect(fileRefusal(new ApiError(404, 'x', 'too_large'))).toBe('It is larger than 2 MB, so it does not open here. You find it in the folder.')
    expect(fileRefusal(new ApiError(404, 'x'))).toBe('It is no longer in the folder of the run.')
    expect(fileRefusal(new ApiError(500, 'x'))).toBeUndefined()
  })
})
