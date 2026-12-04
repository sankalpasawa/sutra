import { acknowledgeWelcome, fetchWelcome, humanBytes, modelName } from '../api/welcome'

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const FACTS = {
  models: [{ name: 'claude', state: 'ready', why: '', fix: '' }],
  data: { dir: '~/.sutra-pro', db_bytes: 1048576, free_bytes: 5368709120, backup: 'sutra-pro backup' },
  egress: { scrub: true, api_key_refused: true, only_your_cli: true, auto_update: { on: true, desktop: true } },
  autonomy: { budget: 200, usd_budget: 5, send_mode: 'dry-run', asks: true },
}

describe('welcome pure helpers', () => {
  it('humanBytes reads sizes into words, unknown for a non-number', () => {
    expect(humanBytes(0)).toBe('0 B')
    expect(humanBytes(1024)).toBe('1.0 KB')
    expect(humanBytes(1048576)).toBe('1.0 MB')
    expect(humanBytes(null)).toBe('unknown')
    expect(humanBytes(-1)).toBe('unknown')
  })
  it('modelName maps the known providers', () => {
    expect(modelName('claude')).toBe('Claude')
    expect(modelName('codex')).toBe('Codex')
    expect(modelName('stub')).toBe('The built-in stub')
    expect(modelName('other')).toBe('other')
  })
})

describe('welcome network calls', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('fetchWelcome GETs /api/ops/welcome and returns {seen, facts}', async () => {
    const f = vi.fn().mockResolvedValue(json(200, { seen: false, facts: FACTS }))
    vi.stubGlobal('fetch', f)
    const got = await fetchWelcome()
    expect(f).toHaveBeenCalledWith('/api/ops/welcome', expect.objectContaining({}))
    expect(got.seen).toBe(false)
    expect(got.facts?.models[0].name).toBe('claude')
  })

  it('fetchWelcome resolves to {seen:true, facts:null} on an error (the card never breaks the page)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(500, { error: { code: 'internal', message: 'x' } })))
    expect(await fetchWelcome()).toEqual({ seen: true, facts: null })
  })

  it('acknowledgeWelcome POSTs /api/ops/welcome/seen {} and returns true', async () => {
    const f = vi.fn().mockResolvedValue(json(200, { seen: true }))
    vi.stubGlobal('fetch', f)
    const ok = await acknowledgeWelcome()
    expect(f).toHaveBeenCalledWith('/api/ops/welcome/seen', expect.objectContaining({ method: 'POST', body: '{}' }))
    expect(ok).toBe(true)
  })

  it('acknowledgeWelcome returns false on a failure (the card still closes)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    expect(await acknowledgeWelcome()).toBe(false)
  })
})
