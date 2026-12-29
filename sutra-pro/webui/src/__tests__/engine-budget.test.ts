import { budgetPresets, fetchUsdBudget, fmtUsd, parseBudget } from '../api/engineSettings'

describe('fmtUsd', () => {
  it('shows whole dollars with no decimals, otherwise exactly two', () => {
    expect(fmtUsd(20)).toBe('$20')
    expect(fmtUsd(12.5)).toBe('$12.50')
    expect(fmtUsd(1250)).toBe('$1,250')
  })
})

describe('parseBudget', () => {
  it('reads $1 to $10,000 with at most two decimals, else null', () => {
    expect(parseBudget('$12.50')).toBe(12.5)
    expect(parseBudget('12')).toBe(12)
    expect(parseBudget('1,0')).toBe(10)
    expect(parseBudget('0')).toBeNull()
    expect(parseBudget('10001')).toBeNull()
    expect(parseBudget('1.234')).toBeNull()
    expect(parseBudget('abc')).toBeNull()
    expect(parseBudget('')).toBeNull()
  })
})

describe('budgetPresets', () => {
  it('is the usual budget, three and six times of it, never over the most', () => {
    expect(budgetPresets(20)).toEqual([20, 60, 120])
    expect(budgetPresets(7.55)).toEqual([7.55, 22.65, 45.3])
    expect(budgetPresets(4000)).toEqual([4000, 10_000])
  })
})

describe('fetchUsdBudget (fetch stubbed)', () => {
  afterEach(() => vi.unstubAllGlobals())
  function stubFetch(body: unknown) {
    const f = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => body })
    vi.stubGlobal('fetch', f)
    return f
  }

  it('reads effective.usd_budget of the scope from GET /api/engine/settings', async () => {
    const f = stubFetch({ defaults: {}, global: {}, effective: { usd_budget: 30 }, editable: [], locked: [] })
    expect(await fetchUsdBudget('')).toBe(30)
    expect(f.mock.calls[0][0]).toBe('/api/engine/settings')
    stubFetch({ defaults: {}, global: {}, effective: { usd_budget: 50 }, editable: [], locked: [] })
    expect(await fetchUsdBudget('pulse')).toBe(50)
  })

  it('falls back to the engine default (20) when the field is missing', async () => {
    stubFetch({ defaults: {}, global: {}, effective: {}, editable: [], locked: [] })
    expect(await fetchUsdBudget('')).toBe(20)
  })

  it('passes the team scope as ?dept=', async () => {
    const f = stubFetch({ defaults: {}, global: {}, effective: { usd_budget: 20 }, editable: [], locked: [] })
    await fetchUsdBudget('pulse')
    expect(f.mock.calls[0][0]).toBe('/api/engine/settings?dept=pulse')
  })
})
