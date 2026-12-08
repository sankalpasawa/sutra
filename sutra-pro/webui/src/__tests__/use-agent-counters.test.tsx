import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { COUNTERS_REFRESH_MS, useAgentCounters } from '../hooks/useAgentCounters'
import { errorEnvelope, routeFetch, type Harness } from '../test/liveHarness'
import { COUNTS } from '../test/stripKit'

/* The one hook that reads what the function agents did (D578): at once, every 10 s while the tab is visible, nothing when it is not asked for, nothing drawn
 * for a read that failed, and the counts it has kept when a refresh fails. Every URL is matched exactly; nothing reaches a server. */

let h: Harness | null = null
afterEach(() => {
  cleanup()
  expect(h?.unmatched() ?? []).toEqual([])
  h?.restore()
  h = null
  vi.useRealTimers()
})

const URL = '/api/agent-counters?dept=pulse'
const READ = { method: 'GET', url: URL }
/** Let the pending reads answer. Only the intervals are faked in the tests that need it, so a plain timeout is still a real one (and testing-library's polling is not). */
const tick = (): Promise<void> =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 5))
  })

describe('useAgentCounters', () => {
  it('is null until the counts arrive, then the typed counts of the team’s current run', async () => {
    h = routeFetch({ [`GET ${URL}`]: COUNTS })
    const { result } = renderHook(() => useAgentCounters('pulse', undefined))
    expect(result.current).toBeNull()
    await waitFor(() => expect(result.current?.identity.charterItems).toBe(12))
    expect(result.current?.audit.sentBack).toBe(2)
    expect(h.calls()).toEqual([READ])
  })

  it('asks for a saved run with &run=', async () => {
    h = routeFetch({ [`GET ${URL}&run=j2-1`]: COUNTS })
    const { result } = renderHook(() => useAgentCounters('pulse', 'j2-1'))
    await waitFor(() => expect(result.current).not.toBeNull())
    expect(h.calls()).toEqual([{ method: 'GET', url: `${URL}&run=j2-1` }])
  })

  it('reads nothing when it is not asked for, or has no team', async () => {
    h = routeFetch({})
    const off = renderHook(() => useAgentCounters('pulse', undefined, false))
    const none = renderHook(() => useAgentCounters(undefined, undefined))
    await act(async () => {
      await Promise.resolve()
    })
    expect(off.result.current).toBeNull()
    expect(none.result.current).toBeNull()
    expect(h.calls()).toEqual([])
  })

  it('reads again every 10 s, and a refresh that fails keeps the counts it has', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    let n = 0
    h = routeFetch({
      [`GET ${URL}`]: () => {
        n += 1
        if (n === 1) return COUNTS
        if (n === 2) return { ...COUNTS, audit: { sent_back: 5 } }
        return errorEnvelope(500, 'internal', 'busy')
      },
    })
    const { result } = renderHook(() => useAgentCounters('pulse', undefined))
    await tick()
    expect(result.current?.audit.sentBack).toBe(2)
    expect(COUNTERS_REFRESH_MS).toBe(10_000)
    await act(async () => {
      vi.advanceTimersByTime(10_000)
    })
    await tick()
    expect(result.current?.audit.sentBack).toBe(5)
    await act(async () => {
      vi.advanceTimersByTime(10_000)
    })
    await tick()
    expect(n).toBe(3)
    expect(result.current?.audit.sentBack).toBe(5) // the failed third read blanked nothing
  })

  it('a read that fails with nothing read before is null, and says nothing', async () => {
    h = routeFetch({ [`GET ${URL}`]: () => errorEnvelope(500, 'internal', 'the counts are gone') })
    const { result } = renderHook(() => useAgentCounters('pulse', undefined))
    await waitFor(() => expect(h!.calls()).toEqual([READ]))
    expect(result.current).toBeNull()
  })

  it('does not read while the tab is hidden, and reads again when it is shown', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    h = routeFetch({ [`GET ${URL}`]: COUNTS })
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    renderHook(() => useAgentCounters('pulse', undefined))
    await tick()
    expect(h.calls()).toHaveLength(1)
    await act(async () => {
      vi.advanceTimersByTime(30_000)
    })
    await tick()
    expect(h.calls()).toHaveLength(1)
    hidden.mockReturnValue(false)
    await act(async () => {
      vi.advanceTimersByTime(10_000)
    })
    await tick()
    expect(h.calls()).toHaveLength(2)
    hidden.mockRestore()
  })

  it('another run is another read: the counts of the first run are gone at once, not shown for the second', async () => {
    h = routeFetch({
      [`GET ${URL}&run=r1`]: COUNTS,
      [`GET ${URL}&run=r2`]: () => new Promise<never>(() => {}), // the second run's answer has not come
    })
    const { result, rerender } = renderHook(({ run }) => useAgentCounters('pulse', run), { initialProps: { run: 'r1' } })
    await tick()
    expect(result.current?.identity.charterItems).toBe(12)
    rerender({ run: 'r2' })
    await tick()
    expect(result.current).toBeNull()
    expect(h.calls().map((c) => c.url)).toEqual([`${URL}&run=r1`, `${URL}&run=r2`])
  })

  it('the late answer of the first run is never shown for the second', async () => {
    let release: (v: Response) => void = () => {}
    h = routeFetch({
      [`GET ${URL}&run=r1`]: () => new Promise<Response>((r) => (release = r)),
      [`GET ${URL}&run=r2`]: { ...COUNTS, identity: { charter_items: 99, questions: 0, conflicts_decided: 0 } },
    })
    const { result, rerender } = renderHook(({ run }) => useAgentCounters('pulse', run), { initialProps: { run: 'r1' } })
    rerender({ run: 'r2' })
    await waitFor(() => expect(result.current?.identity.charterItems).toBe(99))
    release(new Response(JSON.stringify(COUNTS), { headers: { 'content-type': 'application/json' } }))
    await tick()
    expect(result.current?.identity.charterItems).toBe(99)
  })

  it('stops reading when it is gone', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    h = routeFetch({ [`GET ${URL}`]: COUNTS })
    const { result, unmount } = renderHook(() => useAgentCounters('pulse', undefined))
    await tick()
    expect(result.current).not.toBeNull()
    unmount()
    await act(async () => {
      vi.advanceTimersByTime(60_000)
    })
    expect(h.calls()).toHaveLength(1)
  })
})
