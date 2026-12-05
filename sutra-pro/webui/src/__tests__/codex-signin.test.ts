import { act, renderHook } from '@testing-library/react'

// The hook makes real calls only in the served app (LIVE); force it on for this test.
vi.mock('../api/config', async (orig) => ({ ...(await orig<typeof import('../api/config')>()), LIVE: true }))

import { POLL_MS, useCodexSignIn } from '../hooks/useCodexSignIn'

/** A fetch stub that answers by URL + method: POST starts the sign-in, GET polls, DELETE cancels. */
function stubByRoute(pollState: string) {
  const calls: Array<{ url: string; method: string }> = []
  const f = vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    calls.push({ url, method })
    let body: unknown = {}
    if (url === '/api/connectors/codex/sign-in' && method === 'POST') body = { id: 'si_1', url: 'https://codex.example/activate', code: 'ABCD-1234', expires_in: 900 }
    else if (url.startsWith('/api/connectors/codex/sign-in/') && method === 'GET') body = { state: pollState, reason: pollState === 'failed' ? 'codex login ended' : null }
    return { ok: true, status: method === 'DELETE' ? 204 : 200, json: async () => body }
  })
  vi.stubGlobal('fetch', f)
  return { f, calls }
}

describe('useCodexSignIn', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('starts the sign-in (POST), shows the link + code, polls (GET) and reaches signed_in', async () => {
    vi.useFakeTimers()
    const { calls } = stubByRoute('signed_in')
    const onSignedIn = vi.fn()
    const { result } = renderHook(() => useCodexSignIn(onSignedIn))

    await act(async () => {
      result.current.begin()
      await vi.advanceTimersByTimeAsync(0) // resolve the POST (not the poll interval)
    })
    expect(result.current.phase).toBe('pending')
    expect(result.current.start).toEqual({ id: 'si_1', url: 'https://codex.example/activate', code: 'ABCD-1234', expiresIn: 900 })
    expect(calls[0]).toEqual({ url: '/api/connectors/codex/sign-in', method: 'POST' })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS)
    })
    expect(result.current.phase).toBe('signed_in')
    expect(result.current.start).toBeNull()
    expect(onSignedIn).toHaveBeenCalledTimes(1)
    expect(calls.some((c) => c.url === '/api/connectors/codex/sign-in/si_1' && c.method === 'GET')).toBe(true)
  })

  it('a failed poll ends the flow with the reason and stops polling', async () => {
    vi.useFakeTimers()
    stubByRoute('failed')
    const { result } = renderHook(() => useCodexSignIn())
    await act(async () => {
      result.current.begin()
      await vi.advanceTimersByTimeAsync(0)
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS)
    })
    expect(result.current.phase).toBe('failed')
    expect(result.current.note).toMatch(/codex login ended/)
  })

  it('cancel DELETEs the pending sign-in and returns to idle', async () => {
    vi.useFakeTimers()
    const { calls } = stubByRoute('pending')
    const { result } = renderHook(() => useCodexSignIn())
    await act(async () => {
      result.current.begin()
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(result.current.phase).toBe('pending')
    await act(async () => {
      result.current.cancel()
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(result.current.phase).toBe('idle')
    expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/connectors/codex/sign-in/si_1')).toBe(true)
  })
})
