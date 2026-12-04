import { fetchAppearance, mapAppearance, saveAppearance } from '../api/appearance'

describe('mapAppearance', () => {
  it('reads classic | illustrated, and anything else as classic (the server default)', () => {
    expect(mapAppearance({ version: 1, avatars: 'illustrated' })).toEqual({ avatars: 'illustrated' })
    expect(mapAppearance({ avatars: 'classic' })).toEqual({ avatars: 'classic' })
    expect(mapAppearance({ avatars: 'rainbow' })).toEqual({ avatars: 'classic' })
    expect(mapAppearance({})).toEqual({ avatars: 'classic' })
  })
})

describe('the appearance routes (fetch stubbed)', () => {
  afterEach(() => vi.unstubAllGlobals())
  function stubFetch(body: unknown) {
    const f = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => body })
    vi.stubGlobal('fetch', f)
    return f
  }

  it('reads GET /api/appearance', async () => {
    const f = stubFetch({ version: 2, avatars: 'illustrated' })
    expect(await fetchAppearance()).toEqual({ avatars: 'illustrated' })
    expect(f.mock.calls[0][0]).toBe('/api/appearance')
    expect(f.mock.calls[0][1].method ?? 'GET').toBe('GET')
  })

  it('PUTs {avatars} to /api/appearance', async () => {
    const f = stubFetch({ version: 3, avatars: 'illustrated' })
    expect(await saveAppearance('illustrated')).toEqual({ avatars: 'illustrated' })
    const [url, init] = f.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/appearance')
    expect(init.method).toBe('PUT')
    expect(JSON.parse(String(init.body))).toEqual({ avatars: 'illustrated' })
  })
})
