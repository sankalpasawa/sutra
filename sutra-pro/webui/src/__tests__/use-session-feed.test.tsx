import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'

import { whatHappened } from '../api/client'
import { EMPTY_WALK_PAGES, RING_EVENTS, useSessionFeed } from '../hooks/useSessionFeed'
import { reasonCopy } from '../api/sessionFeed'
import type { SessionTarget, TranscriptEvent } from '../api/sessionFeed'

const T = (sid = 'cs_abc') => `/api/chats/${sid}/transcript`

/** An event; `i` is its place in the file (10 bytes a line). */
const ev = (i: number): TranscriptEvent => ({ off: i * 10, end: i * 10 + 10, kind: 'assistant', ts: null, raw: { n: i }, cut: false })
const evs = (from: number, to: number): TranscriptEvent[] => Array.from({ length: to - from }, (_, k) => ev(from + k))
const offs = (list: TranscriptEvent[]): number[] => list.map((e) => e.off)

function page(over: Record<string, unknown> = {}) {
  return {
    session_id: 'cs_abc', source: 'claude', reason: '', agent: null, live: false, provider_session_id: null, resume: null,
    events: [], next_after: 0, prev_before: null, size: 0, reset: false, skipped: {}, meta: null, live_call: null, truncated: false,
    ...over,
  }
}

interface Reply {
  status?: number
  body: unknown
  /** the server answers only once this resolves (a slow read) */
  gate?: Promise<void>
}

/** A server that answers each exact URL from its own queue, in order. A URL with no reply left is a failure the
 *  test sees twice: the call is in `calls`, and the request throws. Every call the hook made is in `calls`. */
function serve(script: Record<string, Reply[]>) {
  const calls: string[] = []
  const queues = new Map(Object.entries(script).map(([url, replies]) => [url, [...replies]]))
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      calls.push(input)
      if ((init?.method ?? 'GET') !== 'GET') throw new Error(`not a read: ${init?.method} ${input}`)
      const next = queues.get(input)?.shift()
      if (!next) throw new Error(`unmatched request: ${input}`)
      await next.gate
      const status = next.status ?? 200
      return { ok: status < 400, status, json: async () => next.body }
    }),
  )
  return calls
}
const ok = (body: unknown): Reply => ({ body })

const tick = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
}

function mount(target: SessionTarget = { sessionId: 'cs_abc' }, refreshKey?: string | number) {
  return renderHook((p: { target: SessionTarget; key?: string | number }) => useSessionFeed(p.target, { refreshKey: p.key }), {
    initialProps: { target, key: refreshKey },
  })
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  setHidden(false)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('useSessionFeed: reading and following', () => {
  it('reads the tail first and makes no second call when the session is not live', async () => {
    const calls = serve({ [`${T()}?limit=100`]: [ok(page({ events: evs(0, 3), next_after: 30 }))] })
    const { result } = mount()
    expect(result.current.status).toBe('resolving')
    await tick()
    expect(result.current.status).toBe('ready')
    expect(offs(result.current.events)).toEqual([0, 10, 20])
    await tick(10_000)
    expect(calls).toEqual([`${T()}?limit=100`])
  })

  it('while live, reads after=<next_after> every second and the next read uses the new cursor', async () => {
    const calls = serve({
      [`${T()}?limit=100`]: [ok(page({ live: true, events: evs(0, 2), next_after: 2000 }))],
      [`${T()}?after=2000&limit=100`]: [ok(page({ live: true, events: evs(200, 202), next_after: 3000 }))],
      [`${T()}?after=3000&limit=100`]: [ok(page({ live: true, events: evs(300, 301), next_after: 3500 }))],
    })
    const { result } = mount()
    await tick()
    expect(calls).toEqual([`${T()}?limit=100`])
    await tick(999)
    expect(calls).toHaveLength(1)
    await tick(1)
    expect(calls).toEqual([`${T()}?limit=100`, `${T()}?after=2000&limit=100`])
    await tick(1000)
    expect(calls).toEqual([`${T()}?limit=100`, `${T()}?after=2000&limit=100`, `${T()}?after=3000&limit=100`])
    expect(offs(result.current.events)).toEqual([0, 10, 2000, 2010, 3000])
    expect(result.current.live).toBe(true)
  })

  it('reads once more after live turns false, then stops', async () => {
    const calls = serve({
      [`${T()}?limit=100`]: [ok(page({ live: true, events: evs(0, 1), next_after: 2000 }))],
      [`${T()}?after=2000&limit=100`]: [ok(page({ live: false, events: evs(200, 201), next_after: 3000 }))],
      [`${T()}?after=3000&limit=100`]: [ok(page({ live: false, events: evs(300, 301), next_after: 3010 }))],
    })
    const { result } = mount()
    await tick()
    await tick(1000)
    expect(result.current.live).toBe(false)
    await tick(1000)
    expect(calls).toEqual([`${T()}?limit=100`, `${T()}?after=2000&limit=100`, `${T()}?after=3000&limit=100`])
    expect(offs(result.current.events)).toEqual([0, 2000, 3000])
    await tick(10_000)
    expect(calls).toHaveLength(3)
  })

  it('does not read while the page is hidden, and reads again when it is shown', async () => {
    const calls = serve({
      [`${T()}?limit=100`]: [ok(page({ live: true, events: evs(0, 1), next_after: 2000 }))],
      [`${T()}?after=2000&limit=100`]: [ok(page({ live: true, events: [], next_after: 2000 }))],
    })
    mount()
    await tick()
    setHidden(true)
    await tick(5000)
    expect(calls).toEqual([`${T()}?limit=100`])
    setHidden(false)
    await tick(1000)
    expect(calls).toEqual([`${T()}?limit=100`, `${T()}?after=2000&limit=100`])
  })

  it('reads again at once when a full page came back (more is waiting)', async () => {
    const calls = serve({
      [`${T()}?limit=100`]: [ok(page({ live: true, events: evs(0, 1), next_after: 10 }))],
      [`${T()}?after=10&limit=100`]: [ok(page({ live: true, events: evs(1, 101), next_after: 1010 }))],
      [`${T()}?after=1010&limit=100`]: [ok(page({ live: true, events: [], next_after: 1010 }))],
    })
    const { result } = mount()
    await tick()
    await tick(1000)
    await tick(10) // far less than the 1,000 ms of a poll: the next read does not wait for it
    expect(calls).toEqual([`${T()}?limit=100`, `${T()}?after=10&limit=100`, `${T()}?after=1010&limit=100`])
    expect(result.current.events).toHaveLength(101)
  })

  it('discards the list when the server says reset, and uses the page it sent', async () => {
    serve({
      [`${T()}?limit=100`]: [ok(page({ live: true, events: evs(0, 3), next_after: 9000 }))],
      [`${T()}?after=9000&limit=100`]: [ok(page({ live: true, reset: true, events: evs(50, 52), next_after: 520, prev_before: 500 }))],
    })
    const { result } = mount()
    await tick()
    expect(offs(result.current.events)).toEqual([0, 10, 20])
    await tick(1000)
    expect(offs(result.current.events)).toEqual([500, 510])
    expect(result.current.hasEarlier).toBe(true)
  })

  /** A live session of `total` events, 100 to a page: the tail page, then one `after=` page each, then an empty one. Offsets are `i * 10`. */
  function liveFeed(total: number, extra: Record<string, Reply[]> = {}): Record<string, Reply[]> {
    const script: Record<string, Reply[]> = { [`${T()}?limit=100`]: [ok(page({ live: true, events: evs(0, 100), next_after: 1000, prev_before: null }))] }
    for (let from = 100; from < total; from += 100) {
      script[`${T()}?after=${from * 10}&limit=100`] = [ok(page({ live: true, events: evs(from, from + 100), next_after: (from + 100) * 10 }))]
    }
    script[`${T()}?after=${total * 10}&limit=100`] = [ok(page({ live: true, events: [], next_after: total * 10 }))]
    return { ...script, ...extra }
  }

  it('is a ring of the newest 500: a live feed of 1,200 events keeps events 700-1199 and counts the 700 that left', async () => {
    expect(RING_EVENTS).toBe(500)
    const calls = serve(liveFeed(1200))
    const { result } = mount()
    await tick()
    expect(result.current.droppedOldest).toBe(0)
    await tick(1000)
    await tick(1000)
    // the tail page, then eleven full pages read back to back, then the empty one that says there is nothing more
    expect(calls).toHaveLength(13)
    expect(calls[calls.length - 1]).toBe(`${T()}?after=12000&limit=100`)
    expect(result.current.events).toHaveLength(RING_EVENTS)
    expect(result.current.events[0].off).toBe(7000)
    expect(result.current.events[RING_EVENTS - 1].off).toBe(11990)
    expect(result.current.droppedOldest).toBe(700)
    expect(result.current.hasEarlier).toBe(true)
    expect(result.current.windowed).toBe(false)
    expect(result.current.live).toBe(true)
  })

  it('a feed that stays inside the ring cuts nothing and says 0 dropped', async () => {
    serve(liveFeed(500))
    const { result } = mount()
    await tick()
    await tick(1000)
    await tick(1000)
    expect(result.current.events).toHaveLength(500)
    expect(result.current.events[0].off).toBe(0)
    expect(result.current.droppedOldest).toBe(0)
    expect(result.current.hasEarlier).toBe(false)
  })

  it('pages back from the first event kept, and what it brings back leaves the dropped count', async () => {
    const calls = serve(liveFeed(1200, { [`${T()}?before=7000&limit=100`]: [ok(page({ live: true, events: evs(600, 700), prev_before: 6000 }))] }))
    const { result } = mount()
    await tick()
    await tick(2000)
    expect(result.current.droppedOldest).toBe(700)
    await act(async () => result.current.loadEarlier())
    await tick()
    expect(calls[calls.length - 1]).toBe(`${T()}?before=7000&limit=100`)
    // 500 kept + 100 back = 600: the ring holds 500, so the newest end goes and this is an older window now
    expect(result.current.events).toHaveLength(RING_EVENTS)
    expect(result.current.events[0].off).toBe(6000)
    expect(result.current.windowed).toBe(true)
    expect(result.current.droppedOldest).toBe(600)
  })

  it('a reset page starts the ring over: nothing is counted as dropped', async () => {
    serve(
      liveFeed(1200, {
        [`${T()}?after=12000&limit=100`]: [ok(page({ live: true, reset: true, events: evs(1250, 1252), next_after: 12520, prev_before: 12500 }))],
      }),
    )
    const { result } = mount()
    await tick()
    await tick(2000)
    expect(result.current.droppedOldest).toBe(0)
    expect(offs(result.current.events)).toEqual([12500, 12510])
  })
})

describe('useSessionFeed: long histories', () => {
  it('pages earlier events with before=<prev_before> and puts them in front, in order', async () => {
    const calls = serve({
      [`${T()}?limit=100`]: [ok(page({ events: evs(100, 103), next_after: 1030, prev_before: 1000 }))],
      [`${T()}?before=1000&limit=100`]: [ok(page({ events: evs(90, 93), prev_before: 900 }))],
    })
    const { result } = mount()
    await tick()
    expect(result.current.hasEarlier).toBe(true)
    await act(async () => result.current.loadEarlier())
    await tick()
    expect(calls).toEqual([`${T()}?limit=100`, `${T()}?before=1000&limit=100`])
    expect(offs(result.current.events)).toEqual([900, 910, 920, 1000, 1010, 1020])
    expect(result.current.loadingEarlier).toBe(false)
  })

  it('stops offering earlier events at the start of the file', async () => {
    serve({ [`${T()}?limit=100`]: [ok(page({ events: evs(0, 2), next_after: 20, prev_before: null }))] })
    const { result } = mount()
    await tick()
    expect(result.current.hasEarlier).toBe(false)
  })

  /** A tail of events 500-599 and the pages before it, so that each page back adds 100. */
  function backScript(extra: Record<string, Reply[]> = {}): Record<string, Reply[]> {
    const script: Record<string, Reply[]> = { [`${T()}?limit=100`]: [ok(page({ live: true, events: evs(500, 600), next_after: 6000, prev_before: 5000 }))], ...extra }
    for (let p = 1; p <= 5; p++) {
      script[`${T()}?before=${(6 - p) * 1000}&limit=100`] = [ok(page({ live: true, events: evs((5 - p) * 100, (6 - p) * 100), prev_before: (5 - p) * 1000 || null }))]
    }
    return script
  }
  const pageBack = async (result: { current: { loadEarlier: () => void } }, times: number): Promise<void> => {
    for (let p = 1; p <= times; p++) {
      await act(async () => result.current.loadEarlier())
      await tick()
    }
  }

  it('four pages back make 500 events and no window; the fifth would make 600, so the newest end goes: windowed, and following stops', async () => {
    const calls = serve(backScript())
    const { result } = mount()
    await tick()
    await pageBack(result, 4)
    expect(result.current.events).toHaveLength(500)
    expect(result.current.windowed).toBe(false)
    await pageBack(result, 1)
    expect(calls).toHaveLength(6)
    expect(result.current.events).toHaveLength(RING_EVENTS)
    expect(result.current.windowed).toBe(true)
    // the oldest page is in, the newest page (the tail) is out
    expect(result.current.events[0].off).toBe(0)
    expect(result.current.events[RING_EVENTS - 1].off).toBe(4990)
    // following stopped: a live session, a window that is not the end of the file
    await tick(5000)
    expect(calls).toHaveLength(6)
  })

  it('drops a newer page that arrives after paging back made the list an older window', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const calls = serve({
      [`${T()}?limit=100`]: [ok(page({ live: true, events: evs(100, 550), next_after: 5500, prev_before: 1000 }))],
      [`${T()}?after=5500&limit=100`]: [{ gate, body: page({ live: true, events: evs(550, 551), next_after: 5510 }) }],
      [`${T()}?before=1000&limit=100`]: [ok(page({ live: true, events: evs(0, 100), prev_before: null }))],
    })
    const { result } = mount()
    await tick()
    await tick(1000) // the read for newer events is now waiting on the server
    await act(async () => result.current.loadEarlier())
    await tick()
    expect(result.current.windowed).toBe(true)
    release()
    await tick(5000)
    expect(result.current.events).toHaveLength(RING_EVENTS)
    expect(result.current.events[RING_EVENTS - 1].off).toBe(4990)
    expect(calls).toEqual([`${T()}?limit=100`, `${T()}?after=5500&limit=100`, `${T()}?before=1000&limit=100`])
  })

  it('jumpToLatest reloads the tail and clears windowed', async () => {
    const script = backScript()
    script[`${T()}?limit=100`] = [
      ok(page({ events: evs(500, 600), next_after: 6000, prev_before: 5000 })),
      ok(page({ events: evs(700, 701), next_after: 7010, prev_before: 7000 })),
    ]
    serve(script)
    const { result } = mount()
    await tick()
    await pageBack(result, 5)
    expect(result.current.windowed).toBe(true)
    act(() => result.current.jumpToLatest())
    await tick()
    expect(result.current.windowed).toBe(false)
    expect(offs(result.current.events)).toEqual([7000])
    expect(result.current.droppedOldest).toBe(0)
  })

  it('adds up the withheld records of every page it loaded', async () => {
    serve({
      [`${T()}?limit=100`]: [ok(page({ events: evs(10, 11), next_after: 110, prev_before: 100, skipped: { 'api-request-blob': 2 } }))],
      [`${T()}?before=100&limit=100`]: [ok(page({ events: evs(0, 1), prev_before: null, skipped: { 'api-request-blob': 3, 'atis-latch': 1 } }))],
    })
    const { result } = mount()
    await tick()
    expect(result.current.skipped).toEqual({ 'api-request-blob': 2 })
    await act(async () => result.current.loadEarlier())
    await tick()
    expect(result.current.skipped).toEqual({ 'api-request-blob': 5, 'atis-latch': 1 })
  })
})

describe('useSessionFeed: refresh, search, errors', () => {
  it('reads now, from the current cursor, when refreshKey changes', async () => {
    const calls = serve({
      [`${T()}?limit=100`]: [ok(page({ events: evs(0, 1), next_after: 2000 }))],
      [`${T()}?after=2000&limit=100`]: [ok(page({ events: evs(200, 201), next_after: 2010 }))],
    })
    const { result, rerender } = mount({ sessionId: 'cs_abc' }, 1)
    await tick()
    expect(calls).toHaveLength(1)
    rerender({ target: { sessionId: 'cs_abc' }, key: 2 })
    await tick()
    expect(calls).toEqual([`${T()}?limit=100`, `${T()}?after=2000&limit=100`])
    expect(offs(result.current.events)).toEqual([0, 2000])
  })

  it('runs a whole-session search as q= and shows only what it found', async () => {
    const calls = serve({
      [`${T()}?limit=100`]: [ok(page({ events: evs(0, 3), next_after: 30 })), ok(page({ events: evs(0, 3), next_after: 30 }))],
      [`${T()}?limit=100&q=foo%20bar`]: [ok(page({ events: evs(1, 2), next_after: 30 }))],
    })
    const { result } = mount()
    await tick()
    act(() => result.current.setQuery('  foo bar '))
    await tick()
    expect(result.current.q).toBe('foo bar')
    expect(calls).toEqual([`${T()}?limit=100`, `${T()}?limit=100&q=foo%20bar`])
    expect(offs(result.current.events)).toEqual([10])
    expect(result.current.status).toBe('ready')
    act(() => result.current.setQuery(''))
    await tick()
    expect(calls[2]).toBe(`${T()}?limit=100`)
    expect(result.current.events).toHaveLength(3)
  })

  it('shows the server words when the first read fails, and Try again reads the tail again', async () => {
    const calls = serve({
      [`${T()}?limit=100`]: [
        { status: 500, body: { error: { code: 'internal', message: 'the session file could not be read' } } },
        ok(page({ events: evs(0, 1), next_after: 10 })),
      ],
    })
    const { result } = mount()
    await tick()
    expect(result.current.status).toBe('error')
    expect(result.current.error).toMatchObject({ message: 'the session file could not be read' })
    act(() => result.current.refresh())
    await tick()
    expect(calls).toEqual([`${T()}?limit=100`, `${T()}?limit=100`])
    expect(result.current.status).toBe('ready')
    expect(result.current.error).toBeNull()
  })

  it('keeps the list and reports the error when a later read fails, and keeps following', async () => {
    const calls = serve({
      [`${T()}?limit=100`]: [ok(page({ live: true, events: evs(0, 1), next_after: 10 }))],
      [`${T()}?after=10&limit=100`]: [
        { status: 500, body: { error: { code: 'internal', message: 'busy' } } },
        ok(page({ live: true, events: evs(1, 2), next_after: 20 })),
      ],
    })
    const { result } = mount()
    await tick()
    await tick(1000)
    expect(result.current.status).toBe('ready')
    expect(result.current.error).toMatchObject({ message: 'busy' })
    expect(result.current.events).toHaveLength(1)
    await tick(1000)
    expect(calls).toHaveLength(3)
    expect(result.current.error).toBeNull()
    expect(result.current.events).toHaveLength(2)
  })

  it('says why there is nothing to show when the session has no events', async () => {
    serve({ [`${T()}?limit=100`]: [ok(page({ source: 'none', reason: 'no_turn_yet' }))] })
    const { result } = mount()
    await tick()
    expect(result.current.status).toBe('empty')
    expect(result.current.reason).toBe('no_turn_yet')
    expect(result.current.source).toBe('none')
  })

  it('carries the resume facts, the meta and the live engine call of the page', async () => {
    const meta = { model: 'm', version: '2.1', cwd: '/w', started_at: 'a', last_at: 'b', usd: null }
    serve({
      [`${T()}?limit=100`]: [
        ok(page({ source: 'engine', live: true, events: evs(0, 1), next_after: 10, meta, resume: { cwd: '/w', session_id: 'u-1' }, live_call: { call: 12, since: 1, step: 3, text: 'hi', tool: 't', tools: 2 } })),
      ],
    })
    const { result } = mount()
    await tick()
    expect(result.current.meta).toEqual(meta)
    expect(result.current.resume).toEqual({ cwd: '/w', session_id: 'u-1' })
    expect(result.current.liveCall?.call).toBe(12)
    expect(result.current.source).toBe('engine')
  })
})

describe('useSessionFeed: an engine agent whose newest page holds none of its rows', () => {
  const engine = (over: Record<string, unknown> = {}) => page({ source: 'engine', ...over })

  it('walks back while the page is empty and the server says there is more, and keeps following from the end', async () => {
    // the shape of a real case: W-3's one row lies at 6% of an 11.8 MB calls.jsonl, the newest page reads the last 4 MB
    const calls = serve({
      [`${T()}?limit=100`]: [ok(engine({ next_after: 1000, prev_before: 800 }))],
      [`${T()}?before=800&limit=100`]: [ok(engine({ prev_before: 400 }))],
      [`${T()}?before=400&limit=100`]: [ok(engine({ events: evs(6, 7), prev_before: 0 }))],
    })
    const { result } = mount()
    await tick()
    expect(calls).toEqual([`${T()}?limit=100`, `${T()}?before=800&limit=100`, `${T()}?before=400&limit=100`])
    expect(result.current.status).toBe('ready')
    expect(offs(result.current.events)).toEqual([60])
    // "Load earlier" still reaches the rest of the file
    expect(result.current.hasEarlier).toBe(true)
  })

  it(`stops after ${EMPTY_WALK_PAGES} pages, and an agent with no row says it has not run (not "no Claude session")`, async () => {
    const script: Record<string, Reply[]> = { [`${T()}?limit=100`]: [ok(engine({ next_after: 99_999, prev_before: 9000 }))] }
    for (let k = 0; k < EMPTY_WALK_PAGES; k++) script[`${T()}?before=${9000 - k * 1000}&limit=100`] = [ok(engine({ prev_before: 8000 - k * 1000 }))]
    const calls = serve(script)
    const { result } = mount()
    await tick()
    expect(calls).toHaveLength(1 + EMPTY_WALK_PAGES)
    expect(result.current.status).toBe('empty')
    expect(result.current.reason).toBe('no_agent_calls')
    expect(reasonCopy(result.current.reason)).toBe('This agent has not run yet.')
  })

  it('a call in flight with no row yet is shown as running, not as empty', async () => {
    serve({ [`${T()}?limit=100`]: [ok(engine({ live: true, next_after: 50, live_call: { call: 7, since: 1, step: 2, text: 'Writing the schedule script', tool: '', tools: 0 } }))] })
    const { result } = mount()
    await tick()
    expect(result.current.status).toBe('ready')
    expect(result.current.events).toEqual([])
    expect(result.current.liveCall?.text).toBe('Writing the schedule script')
  })
})

describe('useSessionFeed: lifecycle', () => {
  it('reads nothing after it is unmounted', async () => {
    const calls = serve({
      [`${T()}?limit=100`]: [ok(page({ live: true, events: evs(0, 1), next_after: 10 }))],
      [`${T()}?after=10&limit=100`]: [ok(page({ live: true, events: [], next_after: 10 }))],
    })
    const { unmount } = mount()
    await tick()
    unmount()
    await tick(10_000)
    expect(calls).toEqual([`${T()}?limit=100`])
  })
})

describe('useSessionFeed: finding the session', () => {
  const row = (session_id: string) => ({ agent: 'W-3', label: 'W-3', session_id })

  it('looks an agent up again every 10 seconds when no run is pinned, and follows it to a new session', async () => {
    const calls = serve({
      '/api/teams/d_1/agents': [ok([row('cs_old')]), ok([row('cs_new')])],
      [`${T('cs_old')}?limit=100`]: [ok(page({ session_id: 'cs_old', events: evs(0, 1), next_after: 10 }))],
      [`${T('cs_new')}?limit=100`]: [ok(page({ session_id: 'cs_new', events: evs(5, 6), next_after: 60 }))],
    })
    const { result } = mount({ deptId: 'd_1', agent: 'W-3' })
    await tick()
    expect(calls).toEqual(['/api/teams/d_1/agents', `${T('cs_old')}?limit=100`])
    expect(result.current.resolved?.sid).toBe('cs_old')
    await tick(9999)
    expect(calls).toHaveLength(2)
    await tick(1)
    expect(calls).toEqual(['/api/teams/d_1/agents', `${T('cs_old')}?limit=100`, '/api/teams/d_1/agents', `${T('cs_new')}?limit=100`])
    expect(result.current.resolved?.sid).toBe('cs_new')
    expect(offs(result.current.events)).toEqual([50])
  })

  it('looks an agent up once when the run is pinned', async () => {
    const calls = serve({
      '/api/teams/d_1/agents?run=r_1': [ok([row('cs_old')])],
      [`${T('cs_old')}?limit=100`]: [ok(page({ session_id: 'cs_old', events: evs(0, 1), next_after: 10 }))],
    })
    mount({ deptId: 'd_1', agent: 'W-3', runId: 'r_1' })
    await tick()
    await tick(60_000)
    expect(calls).toEqual(['/api/teams/d_1/agents?run=r_1', `${T('cs_old')}?limit=100`])
  })

  it('says the agent has not started yet, and finds it once it has', async () => {
    const calls = serve({
      '/api/teams/d_1/agents': [ok([]), ok([row('cs_w3')])],
      [`${T('cs_w3')}?limit=100`]: [ok(page({ session_id: 'cs_w3', events: evs(0, 1), next_after: 10 }))],
    })
    const { result } = mount({ deptId: 'd_1', agent: 'W-3' })
    await tick()
    expect(result.current.status).toBe('empty')
    expect(result.current.reason).toBe('That agent has not started yet.')
    await tick(10_000)
    expect(result.current.status).toBe('ready')
    expect(calls).toEqual(['/api/teams/d_1/agents', '/api/teams/d_1/agents', `${T('cs_w3')}?limit=100`])
  })

  it('keeps showing the session it has when a later look finds the agent gone', async () => {
    const calls = serve({
      '/api/teams/d_1/agents': [ok([row('cs_old')]), ok([])],
      [`${T('cs_old')}?limit=100`]: [ok(page({ session_id: 'cs_old', events: evs(0, 1), next_after: 10 }))],
    })
    const { result } = mount({ deptId: 'd_1', agent: 'W-3' })
    await tick()
    await tick(10_000)
    expect(calls).toEqual(['/api/teams/d_1/agents', `${T('cs_old')}?limit=100`, '/api/teams/d_1/agents'])
    expect(result.current.status).toBe('ready')
    expect(result.current.resolved?.sid).toBe('cs_old')
  })

  it('says a node has no chat yet without reading any transcript', async () => {
    const calls = serve({ '/api/graph/nodes/n_1': [ok({ node: { id: 'n_1' }, session: null })] })
    const { result } = mount({ nodeId: 'n_1' })
    await tick()
    expect(result.current.status).toBe('empty')
    expect(result.current.reason).toBe('This node has no chat yet.')
    expect(calls).toEqual(['/api/graph/nodes/n_1'])
  })

  it('shows the server words when the target cannot be resolved, and Try again looks again', async () => {
    const calls = serve({
      '/api/graph/nodes/n_1': [
        { status: 404, body: { error: { code: 'not_found', message: 'that node was not found' } } },
        ok({ node: { id: 'n_1' }, session: { id: 'cs_abc' } }),
      ],
      [`${T()}?limit=100`]: [ok(page({ events: evs(0, 1), next_after: 10 }))],
    })
    const { result } = mount({ nodeId: 'n_1' })
    await tick()
    expect(result.current.status).toBe('error')
    expect(whatHappened(result.current.error).text).toBe('that node was not found')
    act(() => result.current.refresh())
    await tick()
    expect(result.current.status).toBe('ready')
    expect(calls).toEqual(['/api/graph/nodes/n_1', '/api/graph/nodes/n_1', `${T()}?limit=100`])
  })
})
