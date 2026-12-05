/** useRawChat against the live harness: every request is an EXACT `METHOD path?query` (src/test/liveHarness.ts); nothing starts a run or a model call. */
import { createElement } from 'react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useRawChat } from '../hooks/useRawChat'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'

let h: Harness | null = null
afterEach(() => {
  h?.restore()
  h = null
})

function call(id: number, fn = 'identity') {
  return {
    id,
    t: '10:14',
    fn,
    step: 1,
    model: 'claude-sonnet',
    provider: 'claude',
    usd: 0.01,
    tokens: { input: 1000, output: 100 },
    chars: { system: 10, prompt: 20, reply: 5, total: 30 },
    prompt_preview: `prompt ${id}`,
    reply_preview: `reply ${id}`,
    system: `system ${id}`,
    prompt: `prompt ${id}`,
    raw: `reply ${id}`,
    reply: { ok: id },
  }
}

const TABLE = {
  'GET /api/departments': [{ id: 'growth', name: 'Growth' }, { id: 'ops', name: 'Ops' }],
  'GET /api/runlist?dept=growth': { live: 'j2-1', runs: [{ id: 'j2-1', title: 'Launch', status: 'running', when: '2026-12-03T10:00:00' }] },
  'GET /api/calls?dept=growth&offset=0&limit=50': { total: 2, matched: 2, offset: 0, limit: 50, q: '', calls: [call(1), call(2, 'audit')], run: 'j2-1', mode: 'live', live: false },
  'GET /api/calls?dept=growth&run=j2-1&offset=0&limit=50': { total: 2, matched: 2, offset: 0, limit: 50, q: '', calls: [call(1), call(2, 'audit')], run: 'j2-1', mode: 'live', live: false },
  'GET /api/call?dept=growth&id=2': call(2),
}

const wrap =
  (entry: string) =>
  ({ children }: { children: ReactNode }) =>
    createElement(MemoryRouter, { initialEntries: [entry] }, children)

describe('useRawChat (served app)', () => {
  it('loads teams, picks the first, then reads its runs and calls', async () => {
    h = routeFetch(TABLE)
    const { result } = renderHook(() => useRawChat(), { wrapper: wrap('/raw') })

    await waitFor(() => expect(result.current.listStatus).toBe('ready'))
    expect(result.current.dept).toBe('growth')
    expect(result.current.depts.map((d) => d.id)).toEqual(['growth', 'ops'])
    await waitFor(() => expect(result.current.runs.map((r) => r.id)).toEqual(['j2-1']))
    expect(result.current.liveRunId).toBe('j2-1')
    expect(result.current.calls.map((c) => c.id)).toEqual([1, 2])
    expect(result.current.total).toBe(2)
    expect(result.current.matched).toBe(2)

    expect(h.calls().map((c) => `${c.method} ${c.url}`).sort()).toEqual([
      'GET /api/calls?dept=growth&offset=0&limit=50',
      'GET /api/departments',
      'GET /api/runlist?dept=growth',
    ])
    expect(h.unmatched()).toEqual([])
  })

  it('reads one call in full when a row is picked', async () => {
    h = routeFetch(TABLE)
    const { result } = renderHook(() => useRawChat(), { wrapper: wrap('/raw') })
    await waitFor(() => expect(result.current.listStatus).toBe('ready'))

    act(() => result.current.selectCall(2))
    await waitFor(() => expect(result.current.recStatus).toBe('ready'))
    expect(result.current.rec?.id).toBe(2)
    expect(result.current.rec?.system).toBe('system 2')
    expect(h.calls().filter((c) => c.url.startsWith('/api/call?')).map((c) => c.url)).toEqual(['/api/call?dept=growth&id=2'])
  })

  it('re-reads the calls for a chosen saved run', async () => {
    h = routeFetch(TABLE)
    const { result } = renderHook(() => useRawChat(), { wrapper: wrap('/raw') })
    await waitFor(() => expect(result.current.listStatus).toBe('ready'))

    act(() => result.current.setRun('j2-1'))
    await waitFor(() => expect(h!.calls().some((c) => c.url === '/api/calls?dept=growth&run=j2-1&offset=0&limit=50')).toBe(true))
    expect(result.current.run).toBe('j2-1')
    expect(h.unmatched()).toEqual([])
  })

  it('the pager counts the matching calls and the first page is 50 rows', async () => {
    h = routeFetch(TABLE)
    const { result } = renderHook(() => useRawChat(), { wrapper: wrap('/raw') })
    await waitFor(() => expect(result.current.listStatus).toBe('ready'))
    expect(result.current.page).toMatchObject({ page: 1, size: 50, offset: 0, limit: 50, total: 2 })
    expect(result.current.page.sizes).toEqual([25, 50, 100])
  })
})
