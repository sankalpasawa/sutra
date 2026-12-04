/** Unseen-message dots — the React port of the old graph view's noteMessage / markSeen
 *  (sutra_app/ui/static/js/graph_view.js:287-310, 603-612, SEEN_KEY line 48; the caller that fed it,
 *  dept_ext.js:325 and home.js:2022).
 *
 *  What a dot means: a chat session has a message the owner has not seen. Two halves:
 *    - the newest message id per session. Seeded from GET /api/chats (sutra_app/orchestrator/api/chat.py:57-64
 *      -> ChatSessionOut[], models.py:205-224, field `last_message_id`), so a dot is already there when the
 *      screen opens; then kept up to date by the `chat.message` frames of GET /api/events. A line the owner
 *      wrote is not news to the owner, and neither is a question put to a function (`ask`) — both are skipped,
 *      exactly as dept_ext.js:325 did.
 *    - the owner's seen marker per session, in localStorage under `sutra:seen:<session id>` — the same key the
 *      old UI wrote, so an upgrade keeps what was already read. Opening a node's chat writes it (markSeen).
 *
 *  Reads only. No write endpoint is touched here, and nothing is invented: `/api/chats` and the SSE stream
 *  both already exist. Vite dev / tests (!LIVE) get a small synchronous mock and open no connection.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api/client'
import { LIVE } from '../api/config'
import { subscribeEvents } from '../api/events'
import type { ChatSessionOut } from '../api/chat'

/** The localStorage prefix the old UI used (graph_view.js:48) + the session id. */
export const SEEN_KEY = 'sutra:seen:'

/** The store, or null where there is none (a private window, blocked site data, a runner without one). */
function store(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    const s = window.localStorage
    return s !== null && typeof s.getItem === 'function' && typeof s.setItem === 'function' ? s : null
  } catch {
    return null
  }
}

/** The newest message id the owner has seen in a session (0 when nothing is stored or storage is blocked). */
export function seenOf(sessionId: string): number {
  try {
    const raw = store()?.getItem(SEEN_KEY + sessionId)
    const n = Number(raw)
    return Number.isFinite(n) && n > 0 ? n : 0
  } catch {
    return 0
  }
}

/** Write the seen marker, never backwards. A private window / blocked storage just means "seen until reload"
 *  — the hook keeps its own in-memory marker too, so the dot still goes. */
export function rememberSeen(sessionId: string, messageId: number): void {
  if (sessionId === '' || !Number.isFinite(messageId) || messageId <= 0) return
  try {
    store()?.setItem(SEEN_KEY + sessionId, String(Math.max(messageId, seenOf(sessionId))))
  } catch {
    /* seen until the page is closed */
  }
}

/** Pure: the sessions whose newest message id is above the owner's seen marker. */
export function unseenOf(latest: Record<string, number>, seen: (sessionId: string) => number = seenOf): Set<string> {
  const out = new Set<string>()
  Object.keys(latest).forEach((sid) => {
    if (sid !== '' && latest[sid] > seen(sid)) out.add(sid)
  })
  return out
}

/** One `chat.message` frame's payload (the orchestrator emits {session_id, message}). */
interface ChatMessageFrame {
  session_id?: unknown
  message?: { id?: unknown; who?: unknown; ask?: unknown } | null
}

/** Pure: the session id + message id a `chat.message` frame should bump, or null when it is not news to
 *  the owner (their own line, or a question put to a function). Ports dept_ext.js:323-325. */
export function noteOf(data: unknown): { sessionId: string; messageId: number } | null {
  if (data === null || typeof data !== 'object') return null
  const frame = data as ChatMessageFrame
  const sessionId = typeof frame.session_id === 'string' ? frame.session_id.trim() : ''
  const message = frame.message
  if (sessionId === '' || message === null || typeof message !== 'object') return null
  const messageId = Number(message.id)
  if (!Number.isFinite(messageId) || messageId <= 0) return null
  if (message.who === 'user') return null
  if (typeof message.ask === 'string' && message.ask.trim() !== '') return null
  return { sessionId, messageId }
}

export interface UnseenState {
  /** Session ids holding a message the owner has not seen. */
  sessions: Set<string>
  /** The node ids those sessions belong to (so an org-chart box, which carries no session, gets a dot too). */
  nodes: Set<string>
  /** Record a message that just arrived (what the `chat.message` handler calls). */
  note: (sessionId: string, messageId: number) => void
  /** The owner opened this chat: its dot goes now and stays gone. */
  markSeen: (sessionId: string) => void
  /** The owner opened this node: every session of the node is marked seen. */
  markNodeSeen: (nodeId: string) => void
}

const MOCK_SESSION = 'cs_0000000000aa'
const mockState = (): { latest: Record<string, number>; nodeOf: Record<string, string> } => ({
  latest: { [MOCK_SESSION]: 4 },
  nodeOf: { [MOCK_SESSION]: 'growth' },
})

/** The unseen-message dots for the graph views. Served app: seeds from GET /api/chats, then follows the
 *  `chat.message` stream; opening a chat clears its dot. Vite dev / tests: one mock session, no network. */
export function useUnseenMessages(): UnseenState {
  const [latest, setLatest] = useState<Record<string, number>>(() => (LIVE ? {} : mockState().latest))
  const [nodeOf, setNodeOf] = useState<Record<string, string>>(() => (LIVE ? {} : mockState().nodeOf))
  // the seen markers of this session. localStorage is the durable copy; this is what the dots read, so a
  // blocked store still clears a dot (the old UI's "seen until the page is closed").
  const [seen, setSeen] = useState<Record<string, number>>({})
  const latestRef = useRef(latest)
  latestRef.current = latest

  const note = useCallback((sessionId: string, messageId: number): void => {
    const sid = typeof sessionId === 'string' ? sessionId.trim() : ''
    if (sid === '' || !Number.isFinite(messageId) || messageId <= 0) return
    setLatest((prev) => (prev[sid] !== undefined && prev[sid] >= messageId ? prev : { ...prev, [sid]: messageId }))
  }, [])

  useEffect(() => {
    if (!LIVE) return
    let alive = true
    const load = (): void => {
      api
        .get<ChatSessionOut[]>('/api/chats')
        .then((rows) => {
          if (!alive || !Array.isArray(rows)) return
          const seededLatest: Record<string, number> = {}
          const seededNodeOf: Record<string, string> = {}
          rows.forEach((s) => {
            const sid = typeof s?.id === 'string' ? s.id : ''
            if (sid === '') return
            const last = Number(s.last_message_id)
            if (Number.isFinite(last) && last > 0) seededLatest[sid] = last
            const node = (typeof s.filed_under === 'string' && s.filed_under !== '' ? s.filed_under : s.node_id) ?? ''
            if (typeof node === 'string' && node !== '') seededNodeOf[sid] = node
          })
          // never lose a message the stream already told us about
          setLatest((prev) => {
            const merged = { ...seededLatest }
            Object.keys(prev).forEach((sid) => (merged[sid] = Math.max(prev[sid], merged[sid] ?? 0)))
            return merged
          })
          setNodeOf(seededNodeOf)
        })
        .catch(() => {
          /* no dots is the honest empty state for an adornment — never a made-up one */
        })
    }
    load()
    const unsubscribe = subscribeEvents((e) => {
      if (e.type === 'chat.message') {
        const hit = noteOf(e.data)
        if (hit) note(hit.sessionId, hit.messageId)
        return
      }
      if (e.type === 'server.resync' || e.type === 'chat.archived') load()
    }, ['chat', 'server'])
    return () => {
      alive = false
      unsubscribe()
    }
  }, [note])

  const markSeen = useCallback((sessionId: string): void => {
    const sid = typeof sessionId === 'string' ? sessionId.trim() : ''
    const last = sid === '' ? 0 : latestRef.current[sid] ?? 0
    if (last <= 0) return
    rememberSeen(sid, last)
    setSeen((prev) => (prev[sid] !== undefined && prev[sid] >= last ? prev : { ...prev, [sid]: last }))
  }, [])

  const markNodeSeen = useCallback(
    (nodeId: string): void => {
      Object.keys(nodeOf).forEach((sid) => {
        if (nodeOf[sid] === nodeId) markSeen(sid)
      })
    },
    [nodeOf, markSeen],
  )

  const sessions = useMemo(() => unseenOf(latest, (sid) => Math.max(seen[sid] ?? 0, seenOf(sid))), [latest, seen])
  const nodes = useMemo(() => {
    const out = new Set<string>()
    sessions.forEach((sid) => {
      const node = nodeOf[sid]
      if (typeof node === 'string' && node !== '') out.add(node)
    })
    return out
  }, [sessions, nodeOf])

  return { sessions, nodes, note, markSeen, markNodeSeen }
}
