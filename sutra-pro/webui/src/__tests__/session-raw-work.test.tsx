/** FIX-WEB-SHELL 8: the Raw view stringified the whole event list again on every keystroke of the search box (matchTotal, and "Copy all"
 *  evaluated inline on every render) and again every second of a live poll, because the feed hands over a NEW events array even when
 *  the page was empty. An event's one-line JSON is now made once per event, and an unchanged list keeps its identity. Served path. */
import { memo } from 'react'
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { bootServed, routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { countMatches, markParts } from '../api/rawchat'
import { markedParts, matchTotal, rawLine } from '../components/session/RawView'
import { GOLDEN, GOLDEN_SID, many, page, tailUrl } from '../test/sessionKit'

// The real RawView, behind a memo that counts how often it is asked to draw: a poll that found nothing new must not ask.
const drawn = vi.hoisted(() => ({ n: 0 }))
vi.mock('../components/session/RawView', async (original) => {
  const real = await original<typeof import('../components/session/RawView')>()
  const Counted = memo((props: Parameters<typeof real.RawView>[0]) => {
    drawn.n += 1
    return <real.RawView {...props} />
  })
  return { ...real, RawView: Counted }
})

const URL_BASE = `/api/chats/${GOLDEN_SID}/transcript`
const N = 120

let h: Harness | null = null
let unboot: (() => void) | null = null
const realStringify = JSON.stringify
let perLine: Map<string, number>
let perLower: Map<string, number>

beforeEach(() => {
  perLine = new Map()
  perLower = new Map()
  drawn.n = 0
  // count the plain one-line stringifies by what they produced (the page came through fetch, so it is not the test's own objects);
  // the pretty `JSON.stringify(x, null, 2)` of an opened row has 3 arguments and is not counted
  vi.spyOn(JSON, 'stringify').mockImplementation(((value: unknown, ...rest: unknown[]) => {
    const out = (realStringify as (...a: unknown[]) => string)(value, ...rest)
    if (value !== null && typeof value === 'object' && rest.length === 0) perLine.set(out, (perLine.get(out) ?? 0) + 1)
    return out
  }) as typeof JSON.stringify)
  // and every lower-casing of a long string (a row of the raw view), by what it lower-cased
  const lower = String.prototype.toLowerCase
  vi.spyOn(String.prototype, 'toLowerCase').mockImplementation(function (this: string) {
    const out = lower.call(this)
    if (this.length > 60) perLower.set(String(this), (perLower.get(String(this)) ?? 0) + 1)
    return out
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  cleanup()
  h?.restore()
  unboot?.()
  h = null
  unboot = null
  vi.resetModules()
})

const mostOnOneEvent = (events: { raw: unknown }[]): number => Math.max(0, ...events.map((e) => perLine.get(realStringify(e.raw)) ?? 0))

describe('the Raw view does its per-event work once', () => {
  it('120 live events, three keystrokes in the search box and three empty polls: each event is stringified once, not once per keystroke or per poll', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const events = many(0, N)
    h = routeFetch({
      [tailUrl(GOLDEN_SID)]: page({ live: true, events, next_after: 10_000 }),
      [`GET ${URL_BASE}?after=10000&limit=100`]: () => page({ live: true, events: [], next_after: 10_000 }),
    })
    unboot = bootServed()
    vi.resetModules()
    const { AgentSession } = await import('../components/session/AgentSession')
    render(<AgentSession sessionId={GOLDEN_SID} mode="raw" onModeChange={() => {}} />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10)
    })
    expect(screen.getByRole('list', { name: 'Every event of the session' })).toBeInTheDocument()
    const box = screen.getByRole('searchbox', { name: 'Search the loaded events' })
    for (const typed of ['p', 'pr', 'prompt 1']) {
      fireEvent.change(box, { target: { value: typed } })
    }
    expect(screen.getByText(/matches? in the loaded events/)).toBeInTheDocument()
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000)
      })
    }
    // three empty polls really happened
    expect(h.calls().filter((c) => c.url === `${URL_BASE}?after=10000&limit=100`).length).toBeGreaterThanOrEqual(3)
    expect(mostOnOneEvent(events)).toBe(1)
    // each row was lower-cased once for the search (three keystrokes), not once per keystroke
    expect(Math.max(0, ...events.map((e) => perLower.get(realStringify(e.raw)) ?? 0))).toBe(1)
    expect(h.unmatched()).toEqual([])
  })

  it('an empty poll does not ask the Raw view to draw again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    h = routeFetch({
      [tailUrl(GOLDEN_SID)]: page({ live: true, events: many(0, 20), next_after: 10_000 }),
      [`GET ${URL_BASE}?after=10000&limit=100`]: () => page({ live: true, events: [], next_after: 10_000 }),
    })
    unboot = bootServed()
    vi.resetModules()
    const { AgentSession } = await import('../components/session/AgentSession')
    render(<AgentSession sessionId={GOLDEN_SID} mode="raw" onModeChange={() => {}} />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10)
    })
    const afterLoad = drawn.n
    expect(afterLoad).toBeGreaterThan(0)
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000)
      })
    }
    expect(h.calls().filter((c) => c.url === `${URL_BASE}?after=10000&limit=100`).length).toBeGreaterThanOrEqual(3)
    expect(drawn.n).toBe(afterLoad)
  })
})

describe('an empty poll keeps the events list as it was', () => {
  it('useStableList hands back the SAME array while its elements are the same, and a new one when one is added', async () => {
    const { useStableList } = await import('../components/session/stableList')
    const a = { id: 1 }
    const b = { id: 2 }
    const { result, rerender } = renderHook(({ list }) => useStableList(list), { initialProps: { list: [a, b] } })
    const first = result.current
    rerender({ list: [a, b] }) // a new array holding the same events: an empty poll
    expect(result.current).toBe(first)
    rerender({ list: [a, b, { id: 3 }] })
    expect(result.current).not.toBe(first)
    expect(result.current).toHaveLength(3)
    const grown = result.current
    rerender({ list: [b, grown[2]] }) // the oldest dropped (the 1500 cap): a different list
    expect(result.current).toHaveLength(2)
    expect(result.current[0]).toBe(b)
    // one dropped off the front and one added at the back: the same length, different events (the 1500 cap while following)
    const at = result.current
    rerender({ list: [grown[2], { id: 4 }] })
    expect(result.current).not.toBe(at)
    expect(result.current[0]).toBe(grown[2])
    expect(result.current[1]).toEqual({ id: 4 })
  })
})

describe('the cached search counts exactly what countMatches counts', () => {
  const events = [...GOLDEN.events, ...many(100, 20)]
  it.each(['', '  ', 'a', 'A', ' text ', 'prompt 1', 'PROMPT', 'aa', 'zzzz-not-there', '"type"', 'tool_use'])('needle %j', (needle) => {
    const expected = events.reduce((sum, ev) => sum + countMatches(JSON.stringify(ev.raw) ?? '', needle), 0)
    expect(matchTotal(events, needle)).toBe(expected)
    expect(matchTotal(events, needle)).toBe(expected) // and again, from the cache
  })

  it.each(['', 'a', 'A', ' text ', 'prompt 1', 'zzzz', 'tool_use'])('the highlighted parts for needle %j are the ones markParts makes', (needle) => {
    for (const ev of events) expect(markedParts(ev, needle)).toEqual(markParts(JSON.stringify(ev.raw) ?? '', needle))
  })

  it('rawLine of one event is one string, made once (the same event never stringifies twice)', () => {
    const ev = events[3]
    const before = [...perLine.values()].reduce((a, b) => a + b, 0)
    const a = rawLine(ev)
    const afterFirst = [...perLine.values()].reduce((x, y) => x + y, 0)
    const b = rawLine(ev)
    const afterSecond = [...perLine.values()].reduce((x, y) => x + y, 0)
    expect(a).toBe(JSON.stringify(ev.raw))
    expect(b).toBe(a)
    expect(afterSecond - afterFirst).toBe(0)
    expect(afterFirst - before).toBeLessThanOrEqual(1)
  })
})
