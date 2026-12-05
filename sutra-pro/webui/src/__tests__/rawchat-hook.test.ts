import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'

// The served app: LIVE on, every route answered by a stub following the engine's contract.
vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

import { useRawChat } from '../hooks/useRawChat'

const answerWith = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body })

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

/** A server that answers the five raw-chat reads. Records every path asked. */
function serve() {
  const asked: { path: string; params: Record<string, string> }[] = []
  const f = vi.fn(async (input: string) => {
    const url = new URL(input, 'http://127.0.0.1')
    asked.push({ path: url.pathname, params: Object.fromEntries(url.searchParams) })
    switch (url.pathname) {
      case '/api/departments':
        return answerWith([{ id: 'growth', name: 'Growth' }, { id: 'ops', name: 'Ops' }])
      case '/api/runlist':
        return answerWith({ live: 'j2-1', runs: [{ id: 'j2-1', title: 'Launch', status: 'running', when: '2026-12-03T10:00:00' }] })
      case '/api/calls':
        return answerWith({ total: 2, matched: 2, offset: 0, limit: 300, q: url.searchParams.get('q') ?? '', calls: [call(1), call(2, 'audit')], run: 'j2-1', mode: 'live', live: false })
      case '/api/call':
        return answerWith(call(Number(url.searchParams.get('id'))))
      case '/api/agent-live':
        return answerWith({ at: 1, run: 'j2-1', live: false, agents: {} })
      default:
        return answerWith({ error: { code: 'not_found', message: 'no route' } }, 404)
    }
  })
  vi.stubGlobal('fetch', f)
  return { asked }
}

describe('useRawChat (served app)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('loads teams, picks the first, then reads its runs and calls', async () => {
    const { asked } = serve()
    const { result } = renderHook(() => useRawChat())

    await waitFor(() => expect(result.current.listStatus).toBe('ready'))
    expect(result.current.dept).toBe('growth')
    expect(result.current.depts.map((d) => d.id)).toEqual(['growth', 'ops'])
    expect(result.current.runs.map((r) => r.id)).toEqual(['j2-1'])
    expect(result.current.liveRunId).toBe('j2-1')
    expect(result.current.calls.map((c) => c.id)).toEqual([1, 2])
    expect(result.current.total).toBe(2)

    // the call list went to the chosen team
    const callsAsk = asked.find((a) => a.path === '/api/calls')
    expect(callsAsk?.params.dept).toBe('growth')
  })

  it('reads one call in full when a row is picked', async () => {
    const { asked } = serve()
    const { result } = renderHook(() => useRawChat())
    await waitFor(() => expect(result.current.listStatus).toBe('ready'))

    act(() => result.current.selectCall(2))
    await waitFor(() => expect(result.current.recStatus).toBe('ready'))
    expect(result.current.rec?.id).toBe(2)
    expect(result.current.rec?.system).toBe('system 2')

    const callAsk = asked.find((a) => a.path === '/api/call')
    expect(callAsk?.params).toMatchObject({ dept: 'growth', id: '2' })
  })

  it('re-reads the calls for a chosen saved run', async () => {
    const { asked } = serve()
    const { result } = renderHook(() => useRawChat())
    await waitFor(() => expect(result.current.listStatus).toBe('ready'))

    act(() => result.current.setRun('j2-1'))
    await waitFor(() => expect(asked.some((a) => a.path === '/api/calls' && a.params.run === 'j2-1')).toBe(true))
    expect(result.current.run).toBe('j2-1')
  })
})
