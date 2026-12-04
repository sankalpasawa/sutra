import { ApiError } from '../api/client'
import { chooseModel, effortsOf, fetchChatProviders, mapOption, mapPill } from '../api/chatModel'
import type { LivePill } from '../api/chatModel'

const PILL: LivePill = {
  name: 'claude',
  ready: true,
  why_not: '',
  model: 'sonnet',
  chat_model: 'opus',
  chat_effort: 'high',
  can_pick: true,
  chosen: true,
  model_options: [
    { slug: 'opus', label: 'Opus', note: 'most capable', group: 'main', efforts: ['low', 'high', 'max'] },
    { slug: 'sonnet', label: 'Sonnet', note: '', group: 'main', efforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
    { slug: 'opus-4-8', label: 'Opus 4.8', note: 'pinned', group: 'more', efforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
  ],
}

describe('mapPill / mapOption', () => {
  it('prefers the chat model over the policy model and keeps the options with their groups', () => {
    const p = mapPill(PILL)
    expect(p).toMatchObject({ name: 'claude', label: 'Claude', ready: true, model: 'opus', effort: 'high', canPick: true })
    expect(p.options.map((o) => [o.slug, o.group])).toEqual([
      ['opus', 'main'],
      ['sonnet', 'main'],
      ['opus-4-8', 'more'],
    ])
  })
  it('falls back to the policy model when the chat has none, and reads can_pick false', () => {
    expect(mapPill({ name: 'codex', ready: true, model: 'gpt', chat_model: null, can_pick: false }).model).toBe('gpt')
    expect(mapPill({ name: 'codex', ready: true, can_pick: false }).canPick).toBe(false)
  })
  it('gives a model with no efforts all five, and drops an option with no slug', () => {
    expect(mapOption({ slug: 'x', efforts: [] })?.efforts).toEqual(['low', 'medium', 'high', 'xhigh', 'max'])
    expect(mapOption({ label: 'no slug' })).toBeNull()
  })
})

describe('effortsOf', () => {
  it('returns a model’s own efforts, else all five', () => {
    const p = mapPill(PILL)
    expect(effortsOf(p.options, 'opus')).toEqual(['low', 'high', 'max'])
    expect(effortsOf(p.options, 'unknown')).toEqual(['low', 'medium', 'high', 'xhigh', 'max'])
  })
})

describe('the chat-model routes (fetch stubbed)', () => {
  afterEach(() => vi.unstubAllGlobals())
  function stubFetch(status: number, body: unknown) {
    const f = vi.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body })
    vi.stubGlobal('fetch', f)
    return f
  }

  it('reads GET /api/chats/{sid}/providers', async () => {
    const f = stubFetch(200, { providers: [PILL] })
    const pills = await fetchChatProviders('cs_1')
    expect(f.mock.calls[0][0]).toBe('/api/chats/cs_1/providers')
    expect(pills[0].model).toBe('opus')
  })

  it('PUTs a model change with only {provider, model} (the effort is not re-sent)', async () => {
    const f = stubFetch(200, { provider: 'claude', model: 'sonnet', effort: 'high', source: 'own' })
    const r = await chooseModel('cs_1', 'claude', { model: 'sonnet' })
    const [url, init] = f.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/chats/cs_1/choice')
    expect(init.method).toBe('PUT')
    expect(JSON.parse(String(init.body))).toEqual({ provider: 'claude', model: 'sonnet' })
    expect(r).toEqual({ provider: 'claude', model: 'sonnet', effort: 'high', source: 'own' })
  })

  it('PUTs an effort change with only {provider, effort}', async () => {
    const f = stubFetch(200, { provider: 'claude', model: 'opus', effort: 'max', source: 'own' })
    await chooseModel('cs_1', 'claude', { effort: 'max' })
    expect(JSON.parse(String(f.mock.calls[0][1].body))).toEqual({ provider: 'claude', effort: 'max' })
  })

  it('a 422 from an unsupported model is an ApiError', async () => {
    stubFetch(422, { error: { code: 'validation', message: 'no' } })
    await expect(chooseModel('cs_1', 'claude', { model: 'ghost' })).rejects.toBeInstanceOf(ApiError)
  })
})
