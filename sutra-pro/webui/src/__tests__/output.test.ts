import {
  AUTO_LABEL,
  AUTO_VALUE,
  engineSettingsPath,
  fetchLastProject,
  fetchOutputSettings,
  labelOf,
  optionsFor,
  outputOf,
  pinOutput,
  saveLastProject,
  typesOf,
} from '../api/output'
import { ApiError } from '../api/client'

const TYPES = [
  { name: 'website', label: 'Website', form: 'site', pin: true },
  { name: 'report', label: 'Report', form: 'doc', pin: true },
  { name: 'internal', label: 'Internal', form: '', pin: false },
  { name: '', label: 'nameless', pin: true },
]

describe('output pure helpers (parity with output_pick.js)', () => {
  it('typesOf keeps named rows, falls label back to name, needs pin===true unchanged for form', () => {
    expect(typesOf({ output_types: TYPES })).toEqual([
      { name: 'website', label: 'Website', form: 'site', pin: true },
      { name: 'report', label: 'Report', form: 'doc', pin: true },
      { name: 'internal', label: 'Internal', form: '', pin: false },
    ])
    expect(typesOf({})).toEqual([])
    expect(typesOf(null)).toEqual([])
  })

  it('optionsFor lists auto first, then pinnable types, then the current value if the data drops it', () => {
    const types = typesOf({ output_types: TYPES })
    expect(optionsFor('auto', types)).toEqual([
      { value: AUTO_VALUE, label: AUTO_LABEL },
      { value: 'website', label: 'Website' },
      { value: 'report', label: 'Report' },
    ])
    // a value not among the pinnable set is appended so it is never lost
    expect(optionsFor('slides', types)).toEqual([
      { value: 'auto', label: AUTO_LABEL },
      { value: 'website', label: 'Website' },
      { value: 'report', label: 'Report' },
      { value: 'slides', label: 'slides' },
    ])
  })

  it('labelOf names auto, a listed type, or the raw value', () => {
    const types = typesOf({ output_types: TYPES })
    expect(labelOf('auto', types)).toBe(AUTO_LABEL)
    expect(labelOf('website', types)).toBe('Website')
    expect(labelOf('unknown', types)).toBe('unknown')
  })

  it('outputOf prefers next_run.output, then effective.output, then auto', () => {
    expect(outputOf({ next_run: { output: 'report' }, effective: { output: 'website' } })).toBe('report')
    expect(outputOf({ effective: { output: 'website' } })).toBe('website')
    expect(outputOf({})).toBe('auto')
    expect(outputOf({ next_run: {} })).toBe('auto')
  })

  it('engineSettingsPath scopes to a team only when one is given', () => {
    expect(engineSettingsPath('')).toBe('/api/engine/settings')
    expect(engineSettingsPath('inbox')).toBe('/api/engine/settings?dept=inbox')
  })
})

describe('output + teams/last network calls', () => {
  afterEach(() => vi.unstubAllGlobals())
  const json = (status: number, body: unknown): Response =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

  it('fetchOutputSettings GETs /api/engine/settings?dept and maps output+types', async () => {
    const f = vi.fn().mockResolvedValue(json(200, { output_types: TYPES, next_run: { output: 'report' } }))
    vi.stubGlobal('fetch', f)
    const got = await fetchOutputSettings('inbox')
    expect(f).toHaveBeenCalledWith('/api/engine/settings?dept=inbox', expect.objectContaining({}))
    expect(got.output).toBe('report')
    expect(got.types.map((t) => t.name)).toEqual(['website', 'report', 'internal'])
  })

  it('pinOutput POSTs /api/output?dept {type} and echoes the stored output', async () => {
    const f = vi.fn().mockResolvedValue(json(200, { output: 'website' }))
    vi.stubGlobal('fetch', f)
    const out = await pinOutput('inbox', 'website')
    expect(f).toHaveBeenCalledWith('/api/output?dept=inbox', expect.objectContaining({ method: 'POST', body: '{"type":"website"}' }))
    expect(out).toBe('website')
  })

  it('pinOutput surfaces a 409 as an ApiError (a run already exists)', async () => {
    const f = vi.fn().mockResolvedValue(json(409, { error: { code: 'busy', message: 'the team has started' } }))
    vi.stubGlobal('fetch', f)
    await expect(pinOutput('inbox', 'website')).rejects.toMatchObject({ status: 409 })
    await expect(pinOutput('inbox', 'website')).rejects.toBeInstanceOf(ApiError)
  })

  it('fetchLastProject GETs /api/teams/last and cleans the dept', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(200, { dept: 'landing' })))
    expect(await fetchLastProject()).toBe('landing')
  })

  it('saveLastProject PUTs /api/teams/last {dept}', async () => {
    const f = vi.fn().mockResolvedValue(json(200, { dept: 'landing' }))
    vi.stubGlobal('fetch', f)
    const got = await saveLastProject('landing')
    expect(f).toHaveBeenCalledWith('/api/teams/last', expect.objectContaining({ method: 'PUT', body: '{"dept":"landing"}' }))
    expect(got).toBe('landing')
  })
})
