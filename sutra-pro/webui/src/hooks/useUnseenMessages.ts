/** Which chats have a message the owner has not read.
 *
 *  Two halves:
 *    - the newest message id per chat. Seeded from GET /api/chats?own=true (field `last_message_id`), so a dot is already there when the page
 *      opens; then kept up to date by the `chat.message` frames of GET /api/events. A line the owner wrote is not news to the owner, and
 *      neither is a question put to a function (`ask`).
 *    - how far the owner has read, per chat, in localStorage under `sutra:seen:<session id>` (the key of the old pages, so an upgrade keeps
 *      what was read). The chat itself writes it once its newest line was on the screen (useReadTo), wherever that chat was opened.
 */
import { useEffect, useMemo, useState } from 'react'
import { fetchChats } from '../api/chat'
import { subscribeEvents } from '../api/events'

/** The localStorage prefix the old UI used + the session id. */
export const SEEN_KEY = 'sutra:seen:'
/** The same for this page alone, for a browser that keeps nothing (a private window, blocked site data). */
const here = new Map<string, number>()

/** The newest message id the owner has seen in a chat (0 when nothing is known). */
export function seenOf(sessionId: string): number {
  let kept = 0
  try {
    kept = Number(window.localStorage.getItem(SEEN_KEY + sessionId))
  } catch {
    /* what this page knows is all there is */
  }
  return Math.max(here.get(sessionId) ?? 0, Number.isFinite(kept) ? kept : 0)
}

/** Keep how far a chat was read, never backwards. */
export function rememberSeen(sessionId: string, messageId: number): void {
  if (sessionId === '' || !Number.isFinite(messageId) || messageId <= seenOf(sessionId)) return
  here.set(sessionId, messageId)
  try {
    window.localStorage.setItem(SEEN_KEY + sessionId, String(messageId))
  } catch {
    /* read until the page is closed */
  }
}

/** The chat `sessionId` shows its lines up to `messageId`: they are read as soon as somebody can see the window. */
export function useReadTo(sessionId: string | undefined, messageId: number): void {
  useEffect(() => {
    const read = (): void => {
      if (sessionId && !document.hidden) rememberSeen(sessionId, messageId)
    }
    read()
    document.addEventListener('visibilitychange', read)
    return () => document.removeEventListener('visibilitychange', read)
  }, [sessionId, messageId])
}

/** Pure: the chats whose newest message is above what the owner has read. */
export const unseenOf = (latest: Record<string, number>, seen: (sessionId: string) => number = seenOf): Set<string> => new Set(Object.keys(latest).filter((sid) => sid !== '' && latest[sid]! > seen(sid)))

/** One `chat.message` frame's payload (the orchestrator emits {session_id, message}). */
interface ChatMessageFrame {
  session_id?: unknown
  message?: { id?: unknown; who?: unknown; ask?: unknown } | null
}

/** Pure: the session id + message id a `chat.message` frame should bump, or null when it is not news to
 *  the owner (their own line, or a question put to a function). */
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

const newer = (a: Record<string, number>, b: Record<string, number>): Record<string, number> => {
  const out = { ...a }
  for (const [sid, id] of Object.entries(b)) out[sid] = Math.max(out[sid] ?? 0, id)
  return out
}

/** The chats with a message the owner has not read. */
export function useUnseenMessages(): ReadonlySet<string> {
  const [latest, setLatest] = useState<Record<string, number>>({})
  // another window of the app may be the one where a chat is read
  const [reads, setReads] = useState(0)

  useEffect(() => {
    let alive = true
    const load = (): void => {
      fetchChats().then(
        (rows) => {
          if (!alive || !Array.isArray(rows)) return
          const read: Record<string, number> = {}
          for (const s of rows) {
            const last = Number(s.last_message_id)
            if (typeof s.id === 'string' && last > 0) read[s.id] = last
          }
          setLatest((was) => newer(was, read)) // never lose a message the stream already told us about
        },
        () => undefined, // no dots is the honest empty state for an adornment
      )
    }
    load()
    const unsubscribe = subscribeEvents((e) => {
      if (e.type === 'chat.message') {
        const hit = noteOf(e.data)
        if (hit) setLatest((was) => newer(was, { [hit.sessionId]: hit.messageId }))
      } else if (e.type === 'server.resync' || e.type === 'chat.archived') load()
    }, ['chat', 'server'])
    const elsewhere = (e: StorageEvent): void => {
      if (e.key?.startsWith(SEEN_KEY)) setReads((n) => n + 1)
    }
    window.addEventListener('storage', elsewhere)
    return () => {
      alive = false
      unsubscribe()
      window.removeEventListener('storage', elsewhere)
    }
  }, [])

  // eslint-disable-next-line react-hooks/exhaustive-deps -- `reads` stands for what is kept in the browser
  return useMemo(() => unseenOf(latest), [latest, reads])
}
