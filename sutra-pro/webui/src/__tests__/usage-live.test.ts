import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  asPeriod,
  fetchConnectors,
  fetchUsage,
  healthTone,
  healthWord,
  mapConnectors,
  mapUsage,
  money,
  nextReset,
  pctText,
  providerLabel,
  purposeName,
  quotaTone,
  quotaWord,
  sumTokens,
  tokensText,
  untilText,
  usdNote,
} from '../api/logs'

// ---------------------------------------------------------------- the usage report (ops/api.py:261-305)

const USAGE = {
  period: '7d',
  since: '2026-11-28T00:00:00Z',
  include_stub: false,
  totals: { calls: 120, usd: 4.82, tokens_in: 980000, tokens_out: 210000 },
  providers: [
    { key: 'claude', calls: 86, usd: 4.82, tokens_in: 820000, tokens_out: 170000, usd_basis: ['rate_card'], billing: ['subscription'], notional: true },
    { key: 'codex', calls: 34, usd: null, tokens_in: 160000, tokens_out: 40000, usd_basis: [], billing: ['subscription'], notional: false },
  ],
  days: [{ key: '2026-12-03', calls: 50, usd: 2.1, tokens_in: 400000, tokens_out: 90000 }],
  teams: [{ key: 'growth', name: 'Growth', calls: 90, usd: 3.1, tokens_in: 700000, tokens_out: 150000 }],
  functions: [{ dept: 'growth', name: 'Growth', fn: 'adaptation', calls: 60, usd: 2.1, tokens_in: 480000, tokens_out: 92000 }],
  purposes: [{ key: 'agent_turn', calls: 72, usd: 3.4, tokens_in: 820000, tokens_out: 170000 }],
  atoms: [
    { atom_id: 'j2-x:W-1.a2', dept: 'growth', fn: 'adaptation', node_id: 'growth.adaptation', calls: 9, usd: 0.84, tokens_in: 190000, tokens_out: 42000, team_href: '/d/growth/?tab=workflows', node_href: 'https://evil.example/x' },
  ],
}

describe('mapUsage', () => {
  it('maps the report, keeping a null dollar sum as null', () => {
    const r = mapUsage(USAGE)
    expect(r.period).toBe('7d')
    expect(r.totals).toEqual({ calls: 120, usd: 4.82, tokensIn: 980000, tokensOut: 210000 })
    expect(r.providers[1]).toMatchObject({ key: 'codex', usd: null, notional: false })
    expect(r.providers[0]).toMatchObject({ notional: true, usdBasis: ['rate_card'], billing: ['subscription'] })
    expect(r.teams[0]).toMatchObject({ key: 'growth', name: 'Growth', usd: 3.1 })
    expect(r.functions[0]).toMatchObject({ dept: 'growth', fn: 'adaptation' })
    expect(r.purposes[0]).toMatchObject({ key: 'agent_turn' })
  })
  it("maps an atom's ids and carries none of the server's old-console hrefs", () => {
    const a = mapUsage(USAGE).atoms[0]
    expect(a).toMatchObject({ atomId: 'j2-x:W-1.a2', dept: 'growth', fn: 'adaptation', nodeId: 'growth.adaptation' })
    expect(Object.keys(a).filter((k) => /href/i.test(k))).toEqual([])
  })
  it('clamps an odd period to the default', () => {
    expect(asPeriod('nonsense')).toBe('7d')
    expect(asPeriod('30d')).toBe('30d')
  })
})

// ---------------------------------------------------------------- connectors status (connectors/router.py:154-173)

const STATUS = {
  mode: 'auto',
  policy: { version: 3, source: 'default', error: null },
  providers: [
    {
      name: 'claude',
      installed: true,
      signed_in: true,
      billing: 'subscription',
      plan_label: 'Claude Max',
      detail: 'ok',
      health: { state: 'ok', until: null, reason: null },
      quota: { status: 'ok', window: 'five_hour', used: 0.42, resets_at: 2000, source: 'rollout', windows: [{ key: 'five_hour', label: '5-hour', used: 0.42, resets_at: 2000 }] },
      today: { calls: 86, tokens: 990000, usd: 4.82 },
    },
    {
      name: 'codex',
      installed: true,
      signed_in: true,
      billing: 'subscription',
      plan_label: null,
      detail: 'cooling',
      health: { state: 'cooldown', until: 1500, reason: 'rate limited' },
      quota: { status: 'warning', window: '120_min', used: 0.86, resets_at: 1500, source: 'rate_limit_event', windows: [{ key: '120_min', label: '2-hour', used: 0.86, resets_at: 1500 }] },
      today: { calls: 37, tokens: 500000, usd: null },
    },
  ],
}

describe('mapConnectors', () => {
  it('maps each provider: install, sign-in, health, quota (fraction used), today', () => {
    const s = mapConnectors(STATUS)
    expect(s.mode).toBe('auto')
    expect(s.providers[0]).toMatchObject({
      name: 'claude',
      installed: true,
      signedIn: true,
      planLabel: 'Claude Max',
      health: { state: 'ok', reason: null },
      today: { calls: 86, tokens: 990000, usd: 4.82 },
    })
    expect(s.providers[0].quota).toMatchObject({ status: 'ok', used: 0.42, resetsAt: 2000 })
    expect(s.providers[0].quota?.windows[0]).toEqual({ key: 'five_hour', label: '5-hour', used: 0.42, resetsAt: 2000 })
    expect(s.providers[1].quota).toMatchObject({ status: 'warning', used: 0.86 })
    expect(s.providers[1].today.usd).toBeNull()
  })
  it('treats a missing installed as installed, an odd quota status as unknown', () => {
    const s = mapConnectors({ providers: [{ name: 'x', health: { state: 'ok' }, quota: { status: 'weird' } }] })
    expect(s.providers[0].installed).toBe(true)
    expect(s.providers[0].quota?.status).toBe('unknown')
    expect(s.providers[0].signedIn).toBeNull()
  })
})

describe('words', () => {
  it('money, tokens, percent, sumTokens', () => {
    expect([money(12.5), money(0.0031), money(0), money(null)]).toEqual(['$12.50', '$0.0031', '$0.00', 'no figure'])
    expect([tokensText(1200000), tokensText(null)]).toEqual(['1,200,000', 'none'])
    expect([pctText(0.42), pctText(null)]).toEqual(['42%', ''])
    expect([sumTokens(10, 20), sumTokens(null, null), sumTokens(5, null)]).toEqual([30, null, 5])
  })
  it('provider + purpose names, usd note', () => {
    expect([providerLabel('claude'), providerLabel('mystery')]).toEqual(['Claude', 'mystery'])
    expect([purposeName('agent_turn'), purposeName('odd')]).toEqual(['Agents at work', 'odd'])
    const [claude, codex] = mapUsage(USAGE).providers
    expect(usdNote(claude)).toBe('notional, subscription')
    expect(usdNote(codex)).toBe('')
    expect(usdNote(null)).toBe('no calls in this period')
  })
  it('health + quota words and tones', () => {
    const [claude, codex] = mapConnectors(STATUS).providers
    expect([healthWord(claude), healthTone(claude)]).toEqual(['Ready', 'ok'])
    expect([healthWord(codex), healthTone(codex)]).toEqual(['Cooling down', 'warn'])
    expect([quotaWord(claude.quota), quotaTone(claude.quota)]).toEqual(['Quota fine', 'ok'])
    expect([quotaWord(codex.quota), quotaTone(codex.quota)]).toEqual(['Quota running low', 'warn'])
    expect(quotaWord(null)).toBe('No quota signal yet')
  })
  it('the next quota reset is the soonest still ahead', () => {
    const s = mapConnectors(STATUS)
    const now = 1000 * 1000 // 1000s in ms, so both resets (1500, 2000) are ahead
    expect(nextReset(s, now)).toEqual({ at: 1500, provider: 'codex' })
    expect(nextReset(s, 3000 * 1000)).toBeNull()
  })
  it('untilText in words', () => {
    const now = 1_000_000
    expect(untilText(null, now)).toBe('')
    expect(untilText(now / 1000 - 10, now)).toBe('now')
    expect(untilText(now / 1000 + 1800, now)).toBe('in 30 min')
  })
})

// ---------------------------------------------------------------- the reads, against a fetch stub

const answerWith = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body })

describe('the ops reads', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('GET /api/ops/usage carries period and include_stub, and maps the report', async () => {
    const calls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      calls.push(input)
      return answerWith(USAGE)
    }))
    const r = await fetchUsage('7d', false)
    const url = new URL(calls[0], 'http://127.0.0.1')
    expect(url.pathname).toBe('/api/ops/usage')
    expect(Object.fromEntries(url.searchParams)).toEqual({ period: '7d', include_stub: '0' })
    expect(r.totals.calls).toBe(120)

    calls.length = 0
    await fetchUsage('30d', true)
    expect(Object.fromEntries(new URL(calls[0], 'http://127.0.0.1').searchParams)).toEqual({ period: '30d', include_stub: '1' })
  })

  it('GET /api/connectors/status maps the providers', async () => {
    const calls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      calls.push(input)
      return answerWith(STATUS)
    }))
    const s = await fetchConnectors()
    expect(new URL(calls[0], 'http://127.0.0.1').pathname).toBe('/api/connectors/status')
    expect(s.providers.map((p) => p.name)).toEqual(['claude', 'codex'])
  })
})
