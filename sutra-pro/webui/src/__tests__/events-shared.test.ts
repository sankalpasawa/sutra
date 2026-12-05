import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EVENT_TYPES } from '../api/config'
import { resetSharedStream, subscribeEvents, type SutraEvent } from '../api/events'

/** subscribeEvents shares ONE EventSource per document (api/events.ts). A browser allows six HTTP/1.1 connections per host and an open
 *  stream pins one for the life of the page, so a stream per hook starved ordinary GETs and the screen looked hung. These tests drive
 *  the real module against a fake EventSource that records every construction, listener and close; nothing opens a connection. */

class FakeEventSource {
  static all: FakeEventSource[] = []
  readonly url: string
  closed = false
  readonly listeners = new Map<string, Set<(e: Event) => void>>()
  constructor(url: string | URL) {
    this.url = String(url)
    FakeEventSource.all.push(this)
  }
  addEventListener(type: string, fn: (e: Event) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set())
    this.listeners.get(type)!.add(fn)
  }
  removeEventListener(type: string, fn: (e: Event) => void): void {
    this.listeners.get(type)?.delete(fn)
  }
  close(): void {
    this.closed = true
  }
  /** Push one frame the way the browser does: `data` is the wire string, `lastEventId` the SSE id. */
  frame(type: string, data: string, lastEventId = ''): void {
    const message = new MessageEvent(type, { data, lastEventId })
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn(message)
  }
  json(type: string, data: unknown, lastEventId = ''): void {
    this.frame(type, JSON.stringify(data), lastEventId)
  }
}

const GRACE = 1000
const last = (): FakeEventSource => FakeEventSource.all[FakeEventSource.all.length - 1]
const types = (got: SutraEvent[]): string[] => got.map((e) => e.type)

beforeEach(() => {
  FakeEventSource.all = []
  vi.stubGlobal('EventSource', FakeEventSource)
})
afterEach(() => {
  resetSharedStream()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('one connection, many subscribers', () => {
  it('opens exactly ONE EventSource on /api/events (no query string) however many subscribe', () => {
    for (let i = 0; i < 15; i++) subscribeEvents(() => {}, i % 2 ? ['chat', 'project'] : undefined)
    expect(FakeEventSource.all.map((s) => s.url)).toEqual(['/api/events'])
  })

  it('registers one listener per known event type on it, once (not once per subscriber)', () => {
    subscribeEvents(() => {})
    subscribeEvents(() => {}, ['chat'])
    const es = last()
    expect(es.listeners.size).toBe(EVENT_TYPES.length)
    expect([...es.listeners.values()].every((set) => set.size === 1)).toBe(true)
    expect(es.listeners.has('chat.message')).toBe(true)
    expect(es.listeners.has('server.resync')).toBe(true)
  })

  it('gives each subscriber each frame once, in order', () => {
    const a: SutraEvent[] = []
    const b: SutraEvent[] = []
    subscribeEvents((e) => a.push(e))
    subscribeEvents((e) => b.push(e))
    last().json('chat.message', { n: 1 })
    last().json('task.updated', { n: 2 })
    expect(a).toEqual([
      { type: 'chat.message', data: { n: 1 }, seq: undefined },
      { type: 'task.updated', data: { n: 2 }, seq: undefined },
    ])
    expect(b).toEqual(a)
  })
})

describe('topic filtering (the server rule: sutra_app/orchestrator/events.py topic_matches)', () => {
  it('a chat-only subscriber gets chat frames and server frames, nothing else', () => {
    const got: SutraEvent[] = []
    subscribeEvents((e) => got.push(e), ['chat'])
    for (const t of ['graph.updated', 'chat.message', 'task.updated', 'server.resync', 'chat.partial', 'project.updated']) last().json(t, {})
    expect(types(got)).toEqual(['chat.message', 'server.resync', 'chat.partial'])
  })

  it('two subscribers with different topics each get only theirs, on the one stream', () => {
    const chat: SutraEvent[] = []
    const graph: SutraEvent[] = []
    subscribeEvents((e) => chat.push(e), ['chat'])
    subscribeEvents((e) => graph.push(e), ['graph', 'node'])
    for (const t of ['chat.message', 'graph.updated', 'node.updated', 'server.hello']) last().json(t, {})
    expect(types(chat)).toEqual(['chat.message', 'server.hello'])
    expect(types(graph)).toEqual(['graph.updated', 'node.updated', 'server.hello'])
  })

  it('no topics, and an empty list, mean every topic', () => {
    const all: SutraEvent[] = []
    const empty: SutraEvent[] = []
    subscribeEvents((e) => all.push(e))
    subscribeEvents((e) => empty.push(e), [])
    for (const t of ['graph.updated', 'chat.message', 'usage.recorded']) last().json(t, {})
    expect(types(all)).toEqual(['graph.updated', 'chat.message', 'usage.recorded'])
    expect(types(empty)).toEqual(types(all))
  })
})

describe('unsubscribe and the grace period', () => {
  it('an unsubscribed handler gets nothing more; the others still do', () => {
    const a: SutraEvent[] = []
    const b: SutraEvent[] = []
    const offA = subscribeEvents((e) => a.push(e))
    subscribeEvents((e) => b.push(e))
    last().json('chat.message', { n: 1 })
    offA()
    last().json('chat.message', { n: 2 })
    expect(a).toHaveLength(1)
    expect(b).toHaveLength(2)
  })

  it('calling the same unsubscribe twice changes nothing for the others', () => {
    vi.useFakeTimers()
    const offA = subscribeEvents(() => {})
    subscribeEvents(() => {})
    offA()
    offA()
    vi.advanceTimersByTime(10 * GRACE)
    expect(last().closed).toBe(false)
  })

  it('closes the connection GRACE ms after the LAST subscriber left: not at 999 ms, closed at 1000 ms', () => {
    vi.useFakeTimers()
    const off = subscribeEvents(() => {})
    const es = last()
    off()
    vi.advanceTimersByTime(GRACE - 1)
    expect(es.closed).toBe(false)
    vi.advanceTimersByTime(1)
    expect(es.closed).toBe(true)
  })

  it('stays open for good while one subscriber is left', () => {
    vi.useFakeTimers()
    const offA = subscribeEvents(() => {})
    const offB = subscribeEvents(() => {})
    const es = last()
    offA()
    vi.advanceTimersByTime(5 * GRACE)
    expect(es.closed).toBe(false)
    offB()
    vi.advanceTimersByTime(GRACE)
    expect(es.closed).toBe(true)
  })

  it('removes its listeners when it closes', () => {
    vi.useFakeTimers()
    const off = subscribeEvents(() => {})
    const es = last()
    off()
    vi.advanceTimersByTime(GRACE)
    expect([...es.listeners.values()].every((set) => set.size === 0)).toBe(true)
  })

  it('resubscribing within the grace reuses the SAME EventSource, and the pending close is cancelled', () => {
    vi.useFakeTimers()
    const got: SutraEvent[] = []
    const off = subscribeEvents(() => {})
    const es = last()
    off()
    vi.advanceTimersByTime(GRACE - 1)
    subscribeEvents((e) => got.push(e))
    vi.advanceTimersByTime(10 * GRACE)
    expect(FakeEventSource.all).toEqual([es])
    expect(es.closed).toBe(false)
    es.json('chat.message', {})
    expect(got).toHaveLength(1)
  })

  it('after it closed, the next subscriber opens a fresh connection', () => {
    vi.useFakeTimers()
    const off = subscribeEvents(() => {})
    const first = last()
    off()
    vi.advanceTimersByTime(GRACE)
    const got: SutraEvent[] = []
    subscribeEvents((e) => got.push(e))
    expect(FakeEventSource.all.map((s) => s.url)).toEqual(['/api/events', '/api/events'])
    expect(last()).not.toBe(first)
    first.json('chat.message', {})
    expect(got).toEqual([])
    last().json('chat.message', {})
    expect(got).toHaveLength(1)
  })
})

describe('delivery semantics', () => {
  it('a handler that throws does not starve the next one, and the failure is reported once', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const after: SutraEvent[] = []
    subscribeEvents(() => {
      throw new Error('boom')
    })
    subscribeEvents((e) => after.push(e))
    last().json('chat.message', { n: 1 })
    expect(after).toEqual([{ type: 'chat.message', data: { n: 1 }, seq: undefined }])
    expect(error).toHaveBeenCalledTimes(1)
    expect(String(error.mock.calls[0][0])).toContain('chat.message')
    expect(error.mock.calls[0][1]).toEqual(new Error('boom'))
  })

  it('a handler that unsubscribes itself, or the one after it, in the middle of a frame breaks nothing', () => {
    const order: string[] = []
    let offB: () => void = () => {}
    const offA = subscribeEvents(() => {
      order.push('a')
      offA()
      offB()
    })
    offB = subscribeEvents(() => order.push('b'))
    subscribeEvents(() => order.push('c'))
    last().json('chat.message', {})
    expect(order).toEqual(['a', 'c'])
    last().json('chat.message', {})
    expect(order).toEqual(['a', 'c', 'c'])
  })

  it('a subscriber added while a frame is being delivered does not receive that frame, only the next', () => {
    const late: SutraEvent[] = []
    let added = false
    subscribeEvents(() => {
      if (!added) {
        added = true
        subscribeEvents((e) => late.push(e))
      }
    })
    last().json('chat.message', { n: 1 })
    expect(late).toEqual([])
    last().json('chat.message', { n: 2 })
    expect(late).toEqual([{ type: 'chat.message', data: { n: 2 }, seq: undefined }])
  })

  it('seq is the frame id as a number, and undefined when the frame has none', () => {
    const got: SutraEvent[] = []
    subscribeEvents((e) => got.push(e))
    last().json('chat.message', {}, '42')
    last().json('chat.message', {})
    expect(got.map((e) => e.seq)).toEqual([42, undefined])
  })

  it('data is the parsed JSON; a body that is not JSON arrives as the raw string; an empty body as null', () => {
    const got: SutraEvent[] = []
    subscribeEvents((e) => got.push(e))
    last().frame('chat.message', '{"id":7,"ok":true}')
    last().frame('chat.message', 'not json {')
    last().frame('server.hello', '')
    expect(got.map((e) => e.data)).toEqual([{ id: 7, ok: true }, 'not json {', null])
  })

  it('a handler cannot change what the next one is given', () => {
    const second: SutraEvent[] = []
    subscribeEvents((e) => {
      ;(e.data as { n: number }).n = 99
    })
    subscribeEvents((e) => second.push(e))
    last().json('chat.message', { n: 1 })
    expect(second[0].data).toEqual({ n: 1 })
  })

  it('listens for the known event types only (a frame of any other type never reaches a subscriber, as before)', () => {
    subscribeEvents(() => {})
    expect([...last().listeners.keys()].sort()).toEqual([...EVENT_TYPES].sort())
  })
})

describe('where there is no EventSource', () => {
  it('returns a no-op unsubscribe and opens nothing', () => {
    vi.unstubAllGlobals()
    vi.stubGlobal('EventSource', undefined)
    const off = subscribeEvents(() => {})
    expect(typeof off).toBe('function')
    expect(() => off()).not.toThrow()
    expect(FakeEventSource.all).toEqual([])
  })

  it('a constructor that throws gives a no-op, and a later subscriber can still connect', () => {
    class Broken {
      constructor() {
        throw new Error('blocked')
      }
    }
    vi.stubGlobal('EventSource', Broken)
    const off = subscribeEvents(() => {})
    expect(() => off()).not.toThrow()
    vi.stubGlobal('EventSource', FakeEventSource)
    const got: SutraEvent[] = []
    subscribeEvents((e) => got.push(e))
    last().json('chat.message', {})
    expect(got).toHaveLength(1)
  })
})
