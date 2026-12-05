import { renderHook, waitFor } from '@testing-library/react'
import {
  artifactUrl,
  fetchArtifactText,
  fetchCatalog,
  fetchProgram,
  fileName,
  groupFiles,
  mapCatalog,
  mapProgram,
  openArtifactFile,
  plainPath,
  showArtifactInFolder,
  viewUrl,
  viewerFor,
} from '../api/catalog'
import type { ArtifactFile, ProgramFacts } from '../api/catalog'
import { useCatalog } from '../hooks/useCatalog'

/** GET /api/catalog `artifacts`, shaped like views.run_artifacts + views.artifact_extra. */
const CATALOG = {
  schema: 'library/1',
  artifacts: [
    {
      id: 'j2-1/page',
      run: 'j2-1',
      type: 'page',
      label: 'Landing page',
      tag: 'PAGE',
      listing: { folder: 'site', files: [{ path: 'index.html', bytes: 4200 }, { path: 'app.js', bytes: 900 }] },
      business: 'Acme',
      business_type: 'B2C',
      date: '2026-11-30',
      status: 'done',
      checks: { workflows: { done: 3, of: 3 }, done_when: { passed: 2, of: 2 }, data_valid: true },
      file: 'site/',
      files: ['index.html', 'app.js'],
      form: 'page',
      is_program: false,
    },
    {
      id: 'j2-2/tool',
      run: 'j2-2',
      type: 'tool',
      label: 'CSV tool',
      data_file: 'tool.json',
      listing: { folder: 'program', files: [{ path: 'main.py' }, { path: 'test_main.py' }, { path: 'README.md' }, { path: 'data.csv' }] },
      business: 'Ops',
      date: '2026-11-28',
      status: 'done',
      checks: {},
      file: 'program/',
      files: ['main.py', 'test_main.py', 'README.md', 'data.csv'],
      form: 'program',
      is_program: true,
    },
    { not: 'an artifact' },
  ],
}

describe('mapCatalog', () => {
  const cat = mapCatalog(CATALOG)

  it('maps every artifact and drops a row without a run/type', () => {
    expect(cat.artifacts).toHaveLength(2)
    expect(cat.artifacts[0]).toMatchObject({ id: 'j2-1/page', run: 'j2-1', type: 'page', label: 'Landing page', folder: 'site/', file: '', isProgram: false })
    expect(cat.artifacts[1]).toMatchObject({ isProgram: true, dataFile: 'tool.json' })
  })

  it('reads the folder files and the checks as rows', () => {
    expect(cat.artifacts[0].files).toEqual([{ path: 'index.html', bytes: 4200 }, { path: 'app.js', bytes: 900 }])
    expect(cat.artifacts[0].checks).toEqual([
      { label: 'Workflows done', value: '3 of 3' },
      { label: 'Done-when passed', value: '2 of 2' },
      { label: 'Data valid', value: 'yes' },
    ])
  })

  it('is empty for an answer that is not a catalog', () => {
    expect(mapCatalog(null).artifacts).toEqual([])
  })
})

describe('plainPath / fileName / viewerFor', () => {
  it('accepts a plain path inside the run and refuses an escape', () => {
    expect(plainPath('a/b.py')).toBe(true)
    expect(plainPath('/etc/passwd')).toBe(false)
    expect(plainPath('a/../b')).toBe(false)
    expect(plainPath('a\\b')).toBe(false)
  })

  it("names a file as '<folder>/<path>', or '' when either is not plain", () => {
    expect(fileName('site/', 'index.html')).toBe('site/index.html')
    expect(fileName('site', '../secret')).toBe('')
  })

  it('picks the viewer from the extension (result_view.js parity)', () => {
    expect(viewerFor('a.md')).toBe('markdown')
    expect(viewerFor('a.markdown')).toBe('markdown')
    expect(viewerFor('site/index.html')).toBe('frame')
    expect(viewerFor('a.htm')).toBe('frame')
    expect(viewerFor('a.png')).toBe('image')
    expect(viewerFor('a.svg')).toBe('image')
    expect(viewerFor('a.constructor')).toBe('download')
    expect(viewerFor('a.log')).toBe('text')
    expect(viewerFor('a.py')).toBe('code')
    expect(viewerFor('a.csv')).toBe('table')
    expect(viewerFor('a.json')).toBe('json')
    expect(viewerFor('a.bin')).toBe('download')
  })
})

describe('groupFiles / mapProgram', () => {
  const program: ProgramFacts = {
    entry: ['main.py'],
    command: 'python main.py',
    folder: '.',
    given: [],
    realRun: { status: 'passed', time: null },
    tests: [{ file: 'test_main.py', pass: true, time: null, evidence: '3 passed' }],
  }
  const files: ArtifactFile[] = [
    { path: 'main.py', bytes: 10 },
    { path: 'test_main.py', bytes: 20 },
    { path: 'util.py', bytes: 30 },
    { path: 'README.md', bytes: 40 },
    { path: 'data.csv', bytes: 50 },
    { path: 'logo.bin', bytes: 60 },
  ]

  it('groups by the run record and extension, scripts ordered entry → test → code', () => {
    const g = groupFiles(files, program)
    expect(g.scripts.map((s) => [s.path, s.role])).toEqual([
      ['main.py', 'entry'],
      ['test_main.py', 'test'],
      ['util.py', 'code'],
    ])
    expect(g.documents.map((f) => f.path)).toEqual(['README.md'])
    expect(g.data.map((f) => f.path)).toEqual(['data.csv'])
    expect(g.other.map((f) => f.path)).toEqual(['logo.bin'])
    expect(g.scripts.find((s) => s.role === 'test')?.test?.evidence).toBe('3 passed')
  })

  it('without the run record a file is grouped by its extension alone', () => {
    const g = groupFiles(files, null)
    expect(g.scripts.map((s) => s.path)).toEqual(['main.py', 'test_main.py', 'util.py'])
    expect(g.scripts.every((s) => s.role === 'code')).toBe(true)
  })

  it('reads the program facts, dropping a missing real_run', () => {
    expect(mapProgram({ run: 'j2-2', type: 'tool', program: { entry: ['main.py'], command: ['python', 'main.py'], real_run: null, tests: [] } })).toMatchObject({
      entry: ['main.py'],
      command: 'python main.py',
      realRun: null,
    })
    expect(mapProgram({ program: null })).toBeNull()
  })
})

describe('the routes (fetch stubbed)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('reads the catalog with the team on the query', async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => CATALOG })
    vi.stubGlobal('fetch', f)
    const cat = await fetchCatalog('web')
    expect(f.mock.calls[0][0]).toBe('/api/catalog?dept=web')
    expect(cat.artifacts).toHaveLength(2)
  })

  it('reads one file as text from /api/artifact with name + run + team', async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => 'hello' })
    vi.stubGlobal('fetch', f)
    const t = await fetchArtifactText('web', 'site/index.html', 'j2-1')
    expect(t).toBe('hello')
    expect(f.mock.calls[0][0]).toBe('/api/artifact?name=site%2Findex.html&run=j2-1&dept=web')
  })

  it('reads a program’s facts from /api/artifact/program', async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ run: 'j2-2', type: 'tool', program: { entry: ['main.py'], tests: [] } }) })
    vi.stubGlobal('fetch', f)
    await fetchProgram('web', 'j2-2', 'tool')
    expect(f.mock.calls[0][0]).toBe('/api/artifact/program?run=j2-2&type=tool&dept=web')
  })

  it('opens a file / shows it in a folder, keeping the server’s refusal words on a 409', async () => {
    const ok = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ ok: true }) })
    vi.stubGlobal('fetch', ok)
    expect(await openArtifactFile('web', 'program/main.py', 'j2-2')).toEqual({ ok: true, error: '' })
    const [url, init] = ok.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/artifact/open?dept=web')
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body))).toEqual({ name: 'program/main.py', run: 'j2-2' })

    const refused = vi.fn().mockResolvedValue({ ok: false, status: 409, json: async () => ({ ok: false, error: 'This is not a file that can be opened from here.' }) })
    vi.stubGlobal('fetch', refused)
    expect(await showArtifactInFolder('web', 'program/main.py', 'j2-2')).toEqual({ ok: false, error: 'This is not a file that can be opened from here.' })
  })

  it('builds the download and sandboxed-view URLs', () => {
    expect(artifactUrl('web', 'site/index.html', 'j2-1')).toBe('/api/artifact?name=site%2Findex.html&run=j2-1&dept=web')
    expect(viewUrl('web', 'site/index.html', 'j2-1')).toBe('/view?name=site%2Findex.html&run=j2-1&dept=web')
  })
})

describe('useCatalog in the served app', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('loads, then shows the real catalog; 404 is "missing", never a sample', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => CATALOG }))
    const { result } = renderHook(() => useCatalog('web'))
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('ready'))
    if (result.current.status === 'ready') expect(result.current.catalog.artifacts).toHaveLength(2)

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404, json: async () => ({ error: 'no such run' }) }))
    const missing = renderHook(() => useCatalog('nope'))
    await waitFor(() => expect(missing.result.current.status).toBe('missing'))
  })
})
