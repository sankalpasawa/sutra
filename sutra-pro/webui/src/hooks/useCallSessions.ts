import { useEffect, useMemo, useRef, useState } from 'react'
import { fetchTranscript } from '../api/sessionFeed'
import type { TranscriptEvent, TranscriptLiveCall } from '../api/sessionFeed'
import { POLL_MS, RING_EVENTS } from './useSessionFeed'

/** How many Claude sessions of one agent are read at most: the newest ones. An older call shows what its own row says. */
export const CALL_SESSIONS_MAX = 5
const PAGE = 200

export interface CallSession {
  /** Oldest first, at most RING_EVENTS (the newest). */
  events: TranscriptEvent[]
  /** The session has records before `events`. */
  more: boolean
}

/** The call that runs now, or the one that just ended and has no row yet. */
export interface RunningCall {
  call: number
  session: string | null
  live: boolean
}

export interface CallSessions {
  /** By Claude session id. A session that is not here has not been read (or could not be). */
  sessions: ReadonlyMap<string, CallSession>
  running: RunningCall | null
}

interface Want {
  session: string
  call: number
  live: boolean
}

interface Held extends CallSession {
  cursor: number | null
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/** The Claude session a `calls.jsonl` row kept ('' when it kept none), and the row's call id. */
export function keptBy(raw: unknown): { session: string; call: number } | null {
  if (!isObj(raw) || typeof raw.id !== 'number') return null
  const tools = isObj(raw.tools) ? raw.tools : {}
  return { session: typeof tools.session === 'string' ? tools.session : '', call: raw.id }
}

/** The Claude sessions behind an engine agent's calls (D879): each is read once through `?call=N`, and the running call's is followed every
 *  second. A retry continues the session of the try before it, so sessions are kept by their own id, not by call. */
export function useCallSessions(sid: string | null, rows: TranscriptEvent[], liveCall: TranscriptLiveCall | null, enabled: boolean): CallSessions {
  const store = useRef<{ sid: string | null; held: Map<string, Held> }>({ sid: null, held: new Map() })
  const [sessions, setSessions] = useState<ReadonlyMap<string, CallSession>>(() => new Map())

  // a call's row is written a moment after the call ends: until then it is still the last thing in the terminal
  const last = useRef<{ sid: string | null; call: number; session: string | null } | null>(null)
  if (liveCall) last.current = { sid, call: liveCall.call, session: liveCall.session ?? null }
  else if (last.current && (last.current.sid !== sid || rows.some((r) => keptBy(r.raw)?.call === last.current?.call))) last.current = null
  const liveId = liveCall ? liveCall.call : null
  const lastId = last.current ? last.current.call : null
  const lastSession = last.current ? last.current.session : null
  const running = useMemo<RunningCall | null>(
    () => (lastId === null || (liveId === null && lastSession === null) ? null : { call: lastId, session: lastSession, live: liveId !== null }),
    [lastId, lastSession, liveId],
  )

  const wants = useMemo<Want[]>(() => {
    if (!enabled) return []
    const bySession = new Map<string, Want>()
    const add = (w: Want): void => {
      bySession.delete(w.session) // the newest call that names a session is the one to ask, and gives it its place
      bySession.set(w.session, w)
    }
    for (const r of rows) {
      const k = keptBy(r.raw)
      if (k && k.session !== '') add({ ...k, live: false })
    }
    if (running && running.session) add({ session: running.session, call: running.call, live: running.live })
    return [...bySession.values()].slice(-CALL_SESSIONS_MAX)
  }, [enabled, rows, running])
  const key = JSON.stringify(wants)

  useEffect(() => {
    if (store.current.sid !== sid) {
      store.current = { sid, held: new Map() }
      setSessions(new Map())
    }
    if (!sid) return
    const held = store.current.held
    const list = JSON.parse(key) as Want[]
    let dead = false
    const timers = new Set<ReturnType<typeof setTimeout>>()
    const later = (w: Want): void => {
      const t = setTimeout(() => {
        timers.delete(t)
        if (dead) return
        if (document.hidden) later(w)
        else void read(w)
      }, POLL_MS)
      timers.add(t)
    }

    const read = async (w: Want): Promise<void> => {
      try {
        for (let more = true; more; ) {
          const was = held.get(w.session)
          const cursor = was?.cursor ?? null
          const page = await fetchTranscript(sid, cursor === null ? { call: w.call, limit: PAGE } : { call: w.call, after: cursor, limit: PAGE })
          if (dead) return
          more = false
          if (page.source !== 'claude') break // no file yet (it is written a moment after the call starts), or none any more
          const fresh = cursor === null || page.reset
          const all = fresh ? page.events : (was?.events ?? []).concat(page.events)
          const events = all.length > RING_EVENTS ? all.slice(all.length - RING_EVENTS) : all
          held.set(w.session, { events, cursor: page.next_after, more: (fresh ? page.prev_before !== null : was?.more === true) || events.length < all.length })
          if (fresh || page.events.length > 0) setSessions(new Map(held))
          more = !fresh && page.events.length >= PAGE
        }
      } catch {
        // between a call's end and its row the server does not know the call; what was read stays, and a running call is asked again
      }
      if (!dead && w.live) later(w)
    }
    // a session held already is only asked for what is newer: a call that just ended wrote its last records after its last poll
    for (const w of list) void read(w)
    return () => {
      dead = true
      for (const t of timers) clearTimeout(t)
    }
  }, [sid, key])

  return useMemo(() => ({ sessions, running }), [sessions, running])
}
