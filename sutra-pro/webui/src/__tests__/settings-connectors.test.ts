import { ApiError } from '../api/client'
import { cancelCodexSignIn, connState, fetchConnectors, mapConnector, mapQuota, pollCodexSignIn, saveCliPath, startCodexSignIn, testConnector, testWords } from '../api/connectors'
import { limitNews, mapLimits, needsYouLimitLine } from '../api/limits'
import type { LiveProvider } from '../api/connectors'
import type { LimitsState } from '../api/limits'

const NOW = Math.floor(Date.now() / 1000)

const CLAUDE: LiveProvider = {
  name: 'claude',
  installed: true,
  version: '2.1.308',
  signed_in: true,
  method: 'subscription',
  billing: 'subscription',
  plan_label: 'Claude Max',
  account: 'you@example.com',
  detail: 'Signed in',
  health: { state: 'ok' },
  quota: {
    seen_at: NOW - 60,
    windows: [
      { key: 'five_hour', label: '5-hour', used: 0.42, resets_at: NOW + 3600 },
      { key: 'seven_day', label: 'Weekly', used: 0.9, resets_at: NOW + 3 * 86400 },
    ],
  },
  today: { calls: 128, tokens: 184000, usd: 2.14 },
}

describe('connState', () => {
  it('maps install + sign-in + health to the group word', () => {
    expect(connState({ installed: true, signedIn: true, health: 'ok' })).toBe('ready')
    expect(connState({ installed: false, signedIn: false, health: 'missing' })).toBe('not_installed')
    expect(connState({ installed: true, signedIn: false, health: 'signed_out' })).toBe('signed_out')
    expect(connState({ installed: true, signedIn: true, health: 'quota' })).toBe('quota')
    expect(connState({ installed: true, signedIn: true, health: 'cooldown' })).toBe('limited')
    expect(connState({ installed: true, signedIn: true, health: 'breaker' })).toBe('limited')
  })
})

describe('mapConnector / mapQuota', () => {
  it('keeps every real field and derives Ready, with the quota windows and plan line', () => {
    const c = mapConnector(CLAUDE)
    expect(c).toMatchObject({ name: 'claude', label: 'Claude', version: '2.1.308', signedIn: true, state: 'ready', choosable: true })
    expect(c.quota?.windows.map((w) => [w.key, w.used, w.resetsAt])).toEqual([
      ['five_hour', 0.42, NOW + 3600],
      ['seven_day', 0.9, NOW + 3 * 86400],
    ])
    expect(c.quota).toMatchObject({ planLabel: 'Claude Max', account: 'you@example.com', billing: 'subscription', seenAt: NOW - 60 })
    expect(c.today).toEqual({ calls: 128, tokens: 184000, usd: 2.14 })
  })

  it('reads an older one-window snapshot (window/used/resets_at) when there is no windows array', () => {
    const q = mapQuota({ window: '5h', used: 0.5, resets_at: NOW + 60, seen_at: NOW }, '', '', 'unknown')
    expect(q?.windows).toEqual([{ key: '5h', label: '5h', used: 0.5, resetsAt: NOW + 60 }])
  })

  it('is null when the provider sent no window, plan or account', () => {
    expect(mapQuota({ windows: [] }, '', '', 'unknown')).toBeNull()
    expect(mapQuota(null, '', '', 'unknown')).toBeNull()
  })

  it('never reads a missing figure as 0 %', () => {
    const q = mapQuota({ windows: [{ key: 'w', label: 'W', used: null, resets_at: null }] }, 'Plan', '', 'api_key')
    expect(q?.windows[0].used).toBeNull()
  })
})

describe('testWords', () => {
  it('states who answered, how fast, the model, tokens and cost', () => {
    const line = testWords({ provider: 'claude', model: 'sonnet', seconds: 1.2, tokensIn: 7, tokensOut: 3, usd: 0.0012, reply: 'ok' })
    expect(line).toBe('Claude answered in 1.2s on sonnet (10 tokens, $0.00).')
  })
})

describe('needsYouLimitLine', () => {
  const base: LimitsState = {
    spend: { limit: null, spent: 0, pct: null, level: 'none', line: '', unpricedCalls: 0, month: '', day: 4, days: 31 },
    guard: { enabled: true, hold: 80, level: 'ok', holding: false, line: '', continued: false },
  }
  it('leads with the holding window and points at Settings when runs are waiting', () => {
    const l = needsYouLimitLine({ ...base, guard: { ...base.guard, level: 'hold', holding: true, line: 'Claude 5-hour window is at 82%, resets in 40 min' } })
    expect(l).toBe('Claude 5-hour window is at 82%, resets in 40 min. New team runs wait. Let them go on in Settings, Usage and limits.')
  })
  it('shows a plain line at warn/hold, the spend line when over, and nothing when all is well', () => {
    expect(needsYouLimitLine({ ...base, guard: { ...base.guard, level: 'warn', line: 'Weekly window is at 74%' } })).toBe('Weekly window is at 74%.')
    expect(needsYouLimitLine({ ...base, spend: { ...base.spend, level: 'over', line: "This month's limit is used up" } })).toBe("This month's limit is used up")
    expect(needsYouLimitLine(base)).toBe('')
    expect(needsYouLimitLine(null)).toBe('')
  })
})

describe('the news of the limits', () => {
  const news = (spend: object, guard: object = {}) => limitNews(mapLimits({ spend: { limit: 400, ...spend }, guard: { enabled: true, level: 'ok', holding: false, ...guard } }))
  it('a month that is used up says that new work waits, also while the plan holds', () => {
    expect(news({ spent: 401.2, pct: 1.003, level: 'over' }, { level: 'hold', holding: true, line: 'x' })).toMatchObject({ waits: true, plan: false, head: 'The limit of this month is used up. New work waits.', line: '$401 of $400 are used this month. Raise the limit, or wait for the next month.' })
  })
  it('from 80 % on there is a line, and nothing waits', () => {
    expect(news({ spent: 330, pct: 0.825, level: 'warn' })).toMatchObject({ waits: false, head: '82 % of the limit of this month is used.' })
  })
  it('a plan that holds can be let go on, one that is near only says so, and all well is no news', () => {
    expect(news({ level: 'ok' }, { level: 'hold', holding: true, line: 'x' })).toMatchObject({ waits: true, plan: true })
    expect(news({ level: 'warn', pct: 0.9 }, { level: 'warn', line: 'x' })).toMatchObject({ waits: false, head: 'A limit is near.', line: 'x.' })
    expect(news({ level: 'ok' })).toBeNull()
  })
})

describe('the connector routes (fetch stubbed: no server, no model quota spent)', () => {
  afterEach(() => vi.unstubAllGlobals())
  function stubFetch(status = 200, body: unknown = {}) {
    const f = vi.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body })
    vi.stubGlobal('fetch', f)
    return f
  }
  const sent = (f: ReturnType<typeof vi.fn>, i = 0) => {
    const [url, init] = f.mock.calls[i] as [string, RequestInit & { headers: Record<string, string> }]
    return { url, method: init.method, body: init.body == null ? null : JSON.parse(String(init.body)) }
  }

  it('reads the providers from /api/connectors/status and leaves the offline stub out', async () => {
    const f = stubFetch(200, { providers: [CLAUDE, { name: 'stub', installed: true, signed_in: true, health: { state: 'ok' } }] })
    const list = await fetchConnectors()
    expect(f.mock.calls[0][0]).toBe('/api/connectors/status')
    expect(list.map((p) => p.name)).toEqual(['claude'])
  })

  it('POSTs the one-call test to /{provider}/test and maps the answer', async () => {
    const f = stubFetch(200, { ok: true, provider: 'claude', model: 'sonnet', seconds: 0.9, tokens_in: 5, tokens_out: 2, usd: 0.0, reply: 'ok' })
    const r = await testConnector('claude')
    expect(sent(f)).toEqual({ url: '/api/connectors/claude/test', method: 'POST', body: null })
    expect(r).toMatchObject({ provider: 'claude', model: 'sonnet', tokensIn: 5, tokensOut: 2, usd: 0 })
    await expect(testConnector('nope')).rejects.toThrow()
  })

  it('PUTs the CLI path (and null to forget it) to /{provider}/path', async () => {
    const f = stubFetch(200, { provider: 'codex', path: '/usr/bin/codex', installed: true, signed_in: true, detail: 'ok' })
    await saveCliPath('codex', '/usr/bin/codex')
    expect(sent(f)).toEqual({ url: '/api/connectors/codex/path', method: 'PUT', body: { path: '/usr/bin/codex' } })
    await saveCliPath('codex', '')
    expect(sent(f, 1).body).toEqual({ path: null })
  })

  it('drives the Codex device sign-in: start POST, poll GET, cancel DELETE', async () => {
    const f = stubFetch(200, { id: 'si_1', url: 'https://codex.example/activate', code: 'ABCD-1234', expires_in: 900 })
    const start = await startCodexSignIn()
    expect(sent(f)).toMatchObject({ url: '/api/connectors/codex/sign-in', method: 'POST' })
    expect(start).toEqual({ id: 'si_1', url: 'https://codex.example/activate', code: 'ABCD-1234', expiresIn: 900 })

    const g = stubFetch(200, { state: 'signed_in', reason: null })
    expect(await pollCodexSignIn('si_1')).toEqual({ state: 'signed_in', reason: '' })
    expect(g.mock.calls[0][0]).toBe('/api/connectors/codex/sign-in/si_1')

    const d = stubFetch(204, {})
    await cancelCodexSignIn('si_1')
    expect(sent(d)).toMatchObject({ url: '/api/connectors/codex/sign-in/si_1', method: 'DELETE' })
  })

  it('an unknown poll state reads as failed, and a refusal is an ApiError', async () => {
    stubFetch(200, { state: 'who_knows' })
    expect(await pollCodexSignIn('si_1')).toEqual({ state: 'failed', reason: '' })
    stubFetch(409, { error: { code: 'offline', message: 'offline' } })
    await expect(testConnector('claude')).rejects.toBeInstanceOf(ApiError)
  })
})
