import { artifactUrl, fetchArtifactText, fetchProgram, mapProgram, openArtifactFile, showArtifactInFolder } from '../api/catalog'

/** The files of a run and the facts of a program it made. */
describe('mapProgram', () => {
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

  it('builds the address a file is downloaded from', () => {
    expect(artifactUrl('web', 'site/index.html', 'j2-1')).toBe('/api/artifact?name=site%2Findex.html&run=j2-1&dept=web')
  })
})
