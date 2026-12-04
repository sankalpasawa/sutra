import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'

vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

import { useConnectors, useUsage } from '../hooks/useLogs'

const answerWith = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body })

const usageBody = (period: string, stub: boolean) => ({
  period,
  include_stub: stub,
  totals: { calls: stub ? 132 : 120, usd: 4.82, tokens_in: 1, tokens_out: 1 },
  providers: [{ key: 'claude', calls: 1, usd: 4.82, tokens_in: 1, tokens_out: 1, usd_basis: ['rate_card'], billing: ['subscription'], notional: true }],
  days: [],
  teams: [],
  functions: [],
  purposes: [],
  atoms: [],
})

function serveUsage() {
  const asked: Record<string, string>[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = new URL(input, 'http://127.0.0.1')
    const params = Object.fromEntries(url.searchParams)
    asked.push(params)
    return answerWith(usageBody(params.period, params.include_stub === '1'))
  }))
  return { asked }
}

describe('useUsage (served app)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('loads the default 7-day report, then re-reads on a period change and a stub toggle', async () => {
    const { asked } = serveUsage()
    const { result } = renderHook(() => useUsage())

    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.period).toBe('7d')
    expect(asked[0]).toEqual({ period: '7d', include_stub: '0' })
    expect(result.current.report?.totals.calls).toBe(120)

    act(() => result.current.setPeriod('30d'))
    await waitFor(() => expect(asked.some((a) => a.period === '30d')).toBe(true))

    act(() => result.current.setIncludeStub(true))
    await waitFor(() => expect(result.current.report?.totals.calls).toBe(132))
    expect(asked.at(-1)).toEqual({ period: '30d', include_stub: '1' })
  })

  it('is an error state on a failed first read, never sample numbers', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => answerWith({ error: { code: 'internal', message: 'boom' } }, 500)))
    const { result } = renderHook(() => useUsage())
    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(result.current.report).toBeNull()
  })
})

describe('useConnectors (served app)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('reads GET /api/connectors/status and maps the providers', async () => {
    const calls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      calls.push(new URL(input, 'http://127.0.0.1').pathname)
      return answerWith({ mode: 'auto', providers: [{ name: 'claude', installed: true, signed_in: true, health: { state: 'ok' }, today: { calls: 1, tokens: 2, usd: 3 } }] })
    }))
    const { result } = renderHook(() => useConnectors())
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(calls[0]).toBe('/api/connectors/status')
    expect(result.current.data?.providers[0].name).toBe('claude')
  })
})
