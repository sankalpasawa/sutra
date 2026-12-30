import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  asPeriod,
  fetchUsage,
  mapUsage,
  money,
  purposeName,
  tokensText,
} from '../api/logs'

// ---------------------------------------------------------------- the usage report (ops/api.py:261-305)

const USAGE = {
  period: '7d',
  since: '2026-11-28T00:00:00Z',
  include_stub: false,
  totals: { calls: 120, usd: 4.82, tokens_in: 980000, tokens_out: 210000, unpriced: 34 },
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
    expect(r.totals).toEqual({ calls: 120, usd: 4.82, tokensIn: 980000, tokensOut: 210000, unpriced: 34 })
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
    expect(asPeriod('nonsense')).toBe('month')
    expect(asPeriod('7d')).toBe('7d')
  })
})

describe('words', () => {
  it('money and tokens, grouped the same on every computer', () => {
    expect([money(12.5), money(0.0031), money(0), money(null)]).toEqual(['$12.50', '$0.0031', '$0.00', 'no figure'])
    expect([tokensText(1200000), tokensText(null)]).toEqual(['1,200,000', 'none'])
  })
  it('what a call was for, and a word it does not know as it came', () => {
    expect([purposeName('agent_turn'), purposeName('odd')]).toEqual(['Agents at work', 'odd'])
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
    await fetchUsage('month', true)
    expect(Object.fromEntries(new URL(calls[0], 'http://127.0.0.1').searchParams)).toEqual({ period: 'month', include_stub: '1' })
  })
})
