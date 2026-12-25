import { useCallback, useEffect, useRef, useState } from 'react'
import type { TeamAgent } from '../api/chat'
import {
  MAX_QUERY_CHARS,
  PAGE_LIMIT,
  fetchTranscript,
  resolveSessionTarget,
} from '../api/sessionFeed'
import type {
  SessionTarget,
  TranscriptAgent,
  TranscriptEvent,
  TranscriptLiveCall,
  TranscriptMessage,
  TranscriptMeta,
  TranscriptPage,
  TranscriptResume,
} from '../api/sessionFeed'

/** How often a live session is read for newer events. */
export const POLL_MS = 1000
/** How often an engine agent is looked at between two of its calls, while its run goes on (D891): a step's retry is a new call. */
export const IDLE_POLL_MS = 3000
/** How often an agent target (no pinned run) is looked up again: the agent may have started a new session. */
export const RERESOLVE_MS = 10_000
/** D537: a live tail is a bounded ring of the newest events. Past it the oldest (following) or the newest (paging back) are dropped. */
export const RING_EVENTS = 500
/** An engine agent's rows can all lie before the newest page: the server reads only the last 4 MB of `calls.jsonl` (cursor.TAIL_BYTES), and an
 *  early step of a long run made its calls near the top. An empty newest page that says there is more (`prev_before`) is followed back this
 *  many pages at most (about 32 MB), never further. */
export const EMPTY_WALK_PAGES = 8

export type SessionFeedStatus = 'resolving' | 'loading' | 'ready' | 'empty' | 'error'

export interface SessionFeed {
  status: SessionFeedStatus
  /** The chat session being shown (and the team's agent row, when the target named an agent). */
  resolved: { sid: string; agent?: TeamAgent } | null
  /** Oldest first. */
  events: TranscriptEvent[]
  meta: TranscriptMeta | null
  live: boolean
  liveCall: TranscriptLiveCall | null
  /** What an engine agent was told and what it said, oldest first (D892). The same list until a new message comes. */
  messages: TranscriptMessage[]
  resume: TranscriptResume | null
  source: 'claude' | 'engine' | 'none'
  /** Why there is nothing to show: a server code (`no_turn_yet`…) or a sentence. `reasonCopy` words it. */
  reason: string
  /** The agent the server says this session belongs to. */
  agent: TranscriptAgent | null
  /** Withheld records by type, summed over the pages loaded. */
  skipped: Record<string, number>
  /** The server's words when the last read failed (status is 'error' only while nothing has loaded). */
  error: string | null
  hasEarlier: boolean
  loadingEarlier: boolean
  /** How many older events the ring cut off the front while following (0 = nothing was cut). Loading earlier events brings them back. */
  droppedOldest: number
  /** The list is an older window (paging back past the cap dropped the newest end); following is off. */
  windowed: boolean
  loadEarlier: () => void
  /** Read newer events now (or retry a failed load). */
  refresh: () => void
  /** Drop the list and read the tail again; following resumes. */
  jumpToLatest: () => void
  /** The applied whole-session search ('' = none). */
  q: string
  setQuery: (q: string) => void
}

/** What one loaded session holds. Mutated by the loader that owns it, then copied to React state. */
interface Feed {
  sid: string
  q: string
  loaded: boolean
  error: string | null
  events: TranscriptEvent[]
  meta: TranscriptMeta | null
  live: boolean
  liveCall: TranscriptLiveCall | null
  messages: TranscriptMessage[]
  resume: TranscriptResume | null
  source: 'claude' | 'engine' | 'none'
  reason: string
  agent: TranscriptAgent | null
  skipped: Record<string, number>
  prevBefore: number | null
  droppedOldest: number
  windowed: boolean
  loadingEarlier: boolean
  /** a call was seen in flight: when it ends its row is not written yet, and the agent has still made a call */
  sawCall: boolean
}

type Resolution =
  | { kind: 'pending' }
  | { kind: 'session'; sid: string; agent?: TeamAgent }
  | { kind: 'none'; reason: string }
  | { kind: 'error'; message: string }

const PENDING: Resolution = { kind: 'pending' }
const NO_MESSAGES: TranscriptMessage[] = []

interface Active {
  loadEarlier: () => void
  refresh: () => void
}

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e))

function freshFeed(sid: string, q: string): Feed {
  return {
    sid, q, loaded: false, error: null, events: [], meta: null, live: false, liveCall: null, messages: [], resume: null,
    source: 'none', reason: '', agent: null, skipped: {}, prevBefore: null, droppedOldest: 0, windowed: false, loadingEarlier: false, sawCall: false,
  }
}

/** One Claude session as a live list of events: resolve the target, read the newest page, follow it while the
 *  session is live, page earlier events on request, keep at most RING_EVENTS in memory. It never invents events.
 *  Following is polling (no SSE type, no EventSource): `after=<next_after>` every second while `live` and the page
 *  is visible, one last read when `live` turns false. */
export function useSessionFeed(target: SessionTarget, opts: { refreshKey?: string | number } = {}): SessionFeed {
  const { sessionId, nodeId, deptId, agent, runId } = target
  const [res, setRes] = useState<Resolution>(PENDING)
  const [feed, setFeed] = useState<Feed | null>(null)
  const [q, setQ] = useState('')
  const [retry, setRetry] = useState(0)
  const [reload, setReload] = useState(0)
  const activeRef = useRef<Active | null>(null)

  // ---- 1. find the session ------------------------------------------------------------------------
  useEffect(() => {
    let dead = false
    let timer: ReturnType<typeof setTimeout> | undefined
    // only an agent without a pinned run can move to a new session
    const follows = !sessionId && !nodeId && Boolean(deptId) && Boolean(agent) && !runId
    setRes(PENDING)

    const look = async (first: boolean): Promise<void> => {
      let next: Resolution | null = null
      try {
        next = await resolveSessionTarget({ sessionId, nodeId, deptId, agent, runId })
      } catch (e) {
        if (first) next = { kind: 'error', message: errorText(e) }
      }
      if (dead) return
      if (next) {
        const found = next
        // a later look never replaces a session with "none" or an error: the view keeps what it has
        setRes((prev) => (first || found.kind === 'session' ? found : prev))
      }
      if (follows) timer = setTimeout(tick, RERESOLVE_MS)
    }
    const tick = (): void => {
      if (dead) return
      if (document.hidden) {
        timer = setTimeout(tick, RERESOLVE_MS)
        return
      }
      void look(false)
    }
    void look(true)
    return () => {
      dead = true
      clearTimeout(timer)
    }
  }, [sessionId, nodeId, deptId, agent, runId, retry])

  // ---- 2. read it: the tail, then newer events while live ------------------------------------------
  const sid = res.kind === 'session' ? res.sid : null
  useEffect(() => {
    if (!sid) return
    let dead = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let fetching = false
    let again = false
    let finalPending = false
    let runLive = false
    let loadingEarlier = false
    let cursor: number | null = null
    const f = freshFeed(sid, q)
    const commit = (): void => setFeed({ ...f })

    const take = (page: TranscriptPage): void => {
      f.source = page.source
      f.reason = page.reason
      f.live = page.live
      runLive = page.run_live === true
      f.liveCall = page.live_call
      if (page.live_call) f.sawCall = true
      const newest = f.messages.length > 0 ? f.messages[f.messages.length - 1].id : 0
      const said = (page.messages ?? []).filter((m) => m.id > newest) // the chat only grows
      if (said.length > 0) f.messages = f.messages.concat(said)
      f.resume = page.resume
      f.agent = page.agent
      if (page.meta) f.meta = page.meta
    }
    const addSkipped = (more: Record<string, number>): void => {
      const sum = { ...f.skipped }
      for (const [type, n] of Object.entries(more)) sum[type] = (sum[type] ?? 0) + n
      f.skipped = sum
    }
    const useAsTail = (page: TranscriptPage): void => {
      take(page)
      f.events = page.events
      f.prevBefore = page.prev_before
      f.skipped = { ...page.skipped }
      f.droppedOldest = 0
      f.windowed = false
      cursor = page.next_after
    }

    const schedule = (ms: number): void => {
      clearTimeout(timer)
      timer = setTimeout(tick, ms)
    }
    const tick = (): void => {
      timer = undefined
      if (dead) return
      if (document.hidden) {
        schedule(POLL_MS)
        return
      }
      void forward()
    }
    /** What happens next: read again at once (more is waiting), after a second (live, or the one last read), after three (between two calls
     *  of a run that goes on), or stop. */
    const settle = (more: boolean): void => {
      if (dead) return
      if (more) schedule(0)
      else if (f.live) schedule(POLL_MS)
      else if (finalPending) {
        finalPending = false
        schedule(POLL_MS)
      } else if (runLive) schedule(IDLE_POLL_MS)
    }

    const loadTail = async (): Promise<void> => {
      fetching = true
      try {
        const page = await fetchTranscript(sid, { limit: PAGE_LIMIT, q })
        if (dead) return
        useAsTail(page)
        // the newest page is empty but the server says there is more before it: walk back until a page has events (or there is no more).
        // `cursor` stays the newest page's `next_after`, so following a live session still reads forward from the end of the file
        for (let hops = 0; f.events.length === 0 && f.prevBefore !== null && hops < EMPTY_WALK_PAGES; hops++) {
          const earlier = await fetchTranscript(sid, { before: f.prevBefore, limit: PAGE_LIMIT, q })
          if (dead) return
          f.events = earlier.events
          f.prevBefore = earlier.prev_before
          addSkipped(earlier.skipped)
        }
        f.loaded = true
        f.error = null
        commit()
        settle(false)
      } catch (e) {
        if (dead) return
        f.error = errorText(e)
        commit()
      } finally {
        fetching = false
      }
      if (!dead && again) {
        again = false
        void forward()
      }
    }

    const forward = async (): Promise<void> => {
      if (dead) return
      if (fetching) {
        again = true
        return
      }
      if (cursor === null) return loadTail()
      fetching = true
      let more = false
      try {
        const wasLive = f.live
        const page = await fetchTranscript(sid, { after: cursor, limit: PAGE_LIMIT, q })
        if (dead || f.windowed) return
        if (page.reset) {
          useAsTail(page)
        } else {
          take(page)
          addSkipped(page.skipped)
          let events = f.events.concat(page.events)
          if (events.length > RING_EVENTS) {
            f.droppedOldest += events.length - RING_EVENTS
            events = events.slice(events.length - RING_EVENTS)
            f.prevBefore = events[0].off // the dropped ones are earlier events now
          }
          f.events = events
          cursor = page.next_after
          more = page.events.length >= PAGE_LIMIT
        }
        if (wasLive && !page.live) finalPending = true
        f.error = null
        commit()
      } catch (e) {
        if (dead) return
        f.error = errorText(e)
        commit()
      } finally {
        fetching = false
      }
      if (dead) return
      if (again) {
        again = false
        return forward()
      }
      settle(more)
    }

    const loadEarlier = async (): Promise<void> => {
      if (dead || loadingEarlier || !f.loaded || f.prevBefore === null) return
      loadingEarlier = true
      f.loadingEarlier = true
      commit()
      try {
        const page = await fetchTranscript(sid, { before: f.prevBefore, limit: PAGE_LIMIT, q })
        if (dead) return
        let events = page.events.concat(f.events)
        // the events the ring cut off the front are the ones this page brings back
        f.droppedOldest = Math.max(0, f.droppedOldest - page.events.length)
        if (events.length > RING_EVENTS) {
          events = events.slice(0, RING_EVENTS) // the newest end goes: this is an older window now
          f.windowed = true
          clearTimeout(timer)
        }
        f.events = events
        f.prevBefore = page.prev_before
        addSkipped(page.skipped)
        f.error = null
      } catch (e) {
        if (dead) return
        f.error = errorText(e)
      } finally {
        loadingEarlier = false
        f.loadingEarlier = false
        if (!dead) commit()
      }
    }

    activeRef.current = {
      loadEarlier: () => void loadEarlier(),
      refresh: () => {
        clearTimeout(timer)
        if (f.windowed) setReload((n) => n + 1)
        else void forward()
      },
    }
    commit()
    void loadTail()
    return () => {
      dead = true
      clearTimeout(timer)
      activeRef.current = null
    }
  }, [sid, q, reload])

  // ---- the controls ---------------------------------------------------------------------------------
  const refresh = useCallback((): void => {
    if (activeRef.current) activeRef.current.refresh()
    else setRetry((n) => n + 1) // nothing is loaded: look for the session again
  }, [])
  const loadEarlier = useCallback((): void => activeRef.current?.loadEarlier(), [])
  const jumpToLatest = useCallback((): void => setReload((n) => n + 1), [])
  const setQuery = useCallback((next: string): void => setQ(next.trim().slice(0, MAX_QUERY_CHARS)), [])

  // a host bumps `refreshKey` to read now
  const refreshRef = useRef(refresh)
  refreshRef.current = refresh
  const seenKey = useRef(opts.refreshKey)
  useEffect(() => {
    if (seenKey.current === opts.refreshKey) return
    seenKey.current = opts.refreshKey
    refreshRef.current()
  }, [opts.refreshKey])

  // ---- the view ---------------------------------------------------------------------------------------
  const cur = feed && feed.sid === sid && feed.q === q ? feed : null
  let status: SessionFeedStatus
  let reason = ''
  if (res.kind === 'pending') status = 'resolving'
  else if (res.kind === 'error') status = 'error'
  else if (res.kind === 'none') {
    status = 'empty'
    reason = res.reason
  } else if (!cur || !cur.loaded) status = cur?.error ? 'error' : 'loading'
  // a call in flight with no row yet is not "empty": an engine call's row is written when it ENDS (j2 `_log_call`), so a working step has
  // none until then, nor for a moment after; the conversation draws its Running row from `liveCall`
  else if (cur.events.length === 0 && !q && !cur.sawCall) {
    status = 'empty'
    // the server's reason when it gave one; an engine agent with no row (after the walk back) has not made a call, it has no "Claude session" to start
    reason = cur.reason || (cur.source === 'engine' ? 'no_agent_calls' : 'no_turn_yet')
  } else status = 'ready'

  return {
    status,
    resolved: res.kind === 'session' ? { sid: res.sid, agent: res.agent } : null,
    events: cur?.events ?? [],
    meta: cur?.meta ?? null,
    live: cur?.live ?? false,
    liveCall: cur?.liveCall ?? null,
    messages: cur?.messages ?? NO_MESSAGES,
    resume: cur?.resume ?? null,
    source: cur?.source ?? 'none',
    reason,
    agent: cur?.agent ?? null,
    skipped: cur?.skipped ?? {},
    error: res.kind === 'error' ? res.message : (cur?.error ?? null),
    hasEarlier: cur?.prevBefore != null,
    droppedOldest: cur?.droppedOldest ?? 0,
    loadingEarlier: cur?.loadingEarlier ?? false,
    windowed: cur?.windowed ?? false,
    loadEarlier,
    refresh,
    jumpToLatest,
    q,
    setQuery,
  }
}
