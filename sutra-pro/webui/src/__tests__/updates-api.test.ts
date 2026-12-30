import { ApiError } from '../api/client'
import { checkForUpdate, fetchUpdateSetting, mapCheck, mapSetting, saveUpdateSetting } from '../api/updates'

describe('mapSetting', () => {
  it('reads the auto flag, desktop/offline and the last check', () => {
    const s = mapSetting({ auto: false, chosen: true, desktop: true, offline: false, last: { at: 1700000000, state: 'available', version: '0.11.0', message: 'Sutra Pro 0.11.0 is out.' }, install: { can: false, why: 'x' }, notes_url: 'https://example.com/n' })
    expect(s).toEqual({
      auto: false,
      chosen: true,
      desktop: true,
      offline: false,
      last: { at: 1700000000, state: 'available', version: '0.11.0', message: 'Sutra Pro 0.11.0 is out.' },
      tellsOnly: true,
      notesUrl: 'https://example.com/n',
    })
  })
  it('defaults auto on when the field is missing and reads no last check', () => {
    expect(mapSetting({})).toEqual({ auto: true, chosen: false, desktop: false, offline: false, last: null, tellsOnly: false, notesUrl: '' })
  })
})

describe('mapCheck', () => {
  it('maps the snake_case answer to the owner-facing fields', () => {
    const c = mapCheck({ current: '0.10.0', latest: '0.11.0', newer: true, url: 'https://x/releases', notes_url: 'https://x/notes', how: 'Download the arm64 disk image.', said: 'Sutra Pro 0.11.0 is out.', error: null })
    expect(c).toMatchObject({ current: '0.10.0', latest: '0.11.0', newer: true, url: 'https://x/releases', notesUrl: 'https://x/notes', said: 'Sutra Pro 0.11.0 is out.', error: '' })
  })
})

describe('the update routes (fetch stubbed)', () => {
  afterEach(() => vi.unstubAllGlobals())
  function stubFetch(status: number, body: unknown) {
    const f = vi.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body })
    vi.stubGlobal('fetch', f)
    return f
  }

  it('reads GET /api/ops/update-setting', async () => {
    const f = stubFetch(200, { auto: true, chosen: true, desktop: true, offline: false, last: null })
    await fetchUpdateSetting()
    expect(f.mock.calls[0][0]).toBe('/api/ops/update-setting')
  })

  it('PUTs {auto} to /api/ops/update-setting', async () => {
    const f = stubFetch(200, { auto: false, desktop: true })
    expect((await saveUpdateSetting(false)).auto).toBe(false)
    const [url, init] = f.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/ops/update-setting')
    expect(init.method).toBe('PUT')
    expect(JSON.parse(String(init.body))).toEqual({ auto: false })
  })

  it('POSTs /api/ops/update-check and surfaces the sentence, and an offline 409 is an ApiError', async () => {
    const f = stubFetch(200, { current: '0.10.0', latest: '0.10.0', newer: false, said: 'You are up to date.' })
    const c = await checkForUpdate()
    expect(f.mock.calls[0][1].method).toBe('POST')
    expect(c.said).toBe('You are up to date.')
    stubFetch(409, { error: { code: 'offline', message: 'offline' } })
    await expect(checkForUpdate()).rejects.toBeInstanceOf(ApiError)
  })
})
