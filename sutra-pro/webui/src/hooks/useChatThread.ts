import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { LIVE } from '../api/config'
import { subscribeEvents } from '../api/events'
import { ApiError } from '../api/client'
import { fetchChatHistory, fetchChatSession, mapChatMessage, sendChatMessage } from '../api/chat'
import type { ThreadMessage } from '../api/chat'

export type ChatThreadStatus = 'loading' | 'ready' | 'error'

export interface ChatThreadView {
  status: ChatThreadStatus
  /** the thread, oldest first: the stored history plus the owner's optimistic lines
   *  not yet reflected in the store. */
  messages: ThreadMessage[]
  /** a reply is streaming right now (the session reports a live turn). */
  replying: boolean
  /** false for a read-only chat (archived, or a function/step chat): the composer is disabled. */
  canSend: boolean
  /** the first-load error, when the session or its history could not be read. */
  error?: string
  /** send the owner's line. Live: POSTs and tracks pending/sent/failed. No session: a
   *  local optimistic append only (the preserved no-session behaviour), no network. */
  send: (text: string) => void
  /** retry a line whose send failed. */
  retry: (id: string) => void
}

interface PendingLine {
  key: string
  text: string
  send: 'pending' | 'sent' | 'failed'
  serverId?: number
  error?: string
}

const errText = (err: unknown): string =>
  err instanceof ApiError || err instanceof Error ? err.message : 'Something went wrong'

/** Events that mean this chat changed and should be re-read. The stream at /api/events
 *  is an invalidation feed; the stored reply arrives as a `chat.message` for this sid. */
const CHAT_EVENTS = new Set(['chat.message', 'chat.choice', 'chat.archived'])

/** One chat session for the project column.
 *
 *  Served app with a `sid`: starts empty/loading, reads GET /api/chats/{sid}/messages and
 *  /api/chats/{sid}, then fills; refetches when a `chat.message` for this sid arrives on the
 *  SSE stream, so the agent's reply streams in. The composer POSTs the owner's line and shows
 *  honest pending/sent/failed state.
 *
 *  Vite dev / tests (!LIVE), or a view with no session id: returns `fallback` synchronously and
 *  the composer appends locally without touching the network — the behaviour the panel had
 *  before wiring, kept so nothing regresses. */
export function useChatThread(sid: string | undefined, fallback: ThreadMessage[]): ChatThreadView {
  const live = LIVE && !!sid

  const [server, setServer] = useState<ThreadMessage[]>(() => (live ? [] : fallback))
  const [pending, setPending] = useState<PendingLine[]>([])
  const [status, setStatus] = useState<ChatThreadStatus>(() => (live ? 'loading' : 'ready'))
  const [error, setError] = useState<string | undefined>(undefined)
  const [replying, setReplying] = useState(false)
  const [writable, setWritable] = useState(true)
  const keyRef = useRef(0)
  const readyRef = useRef(!live)

  // The mock view follows `fallback` when it changes (e.g. the owner opens another project).
  useEffect(() => {
    if (!live) {
      setServer(fallback)
      setPending([])
      setStatus('ready')
    }
    // fallback identity changes per render; key off its content length + first id so a real
    // thread swap resets the view but an unrelated re-render does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, fallback.length, fallback[0]?.id])

  useEffect(() => {
    if (!live || !sid) return
    let alive = true
    readyRef.current = false
    setStatus('loading')
    setError(undefined)

    const load = (): void => {
      fetchChatHistory(sid)
        .then((page) => {
          if (!alive) return
          setServer(page.messages.map(mapChatMessage))
          readyRef.current = true
          setStatus('ready')
        })
        .catch((err: unknown) => {
          if (!alive) return
          // a failed refresh keeps what is shown; only the first load becomes an error
          if (!readyRef.current) {
            setStatus('error')
            setError(errText(err))
          }
        })
      fetchChatSession(sid)
        .then((s) => {
          if (!alive) return
          setReplying(Boolean(s.live))
          setWritable(s.writable && s.status === 'active')
        })
        .catch(() => {
          /* the session read is best-effort: the composer stays usable */
        })
    }

    load()
    const unsubscribe = subscribeEvents((e) => {
      const data = e.data as { session_id?: string } | null
      if (CHAT_EVENTS.has(e.type) && data?.session_id === sid) load()
    }, ['chat'])

    return () => {
      alive = false
      unsubscribe()
    }
  }, [sid, live])

  const post = useCallback(
    (key: string, text: string) => {
      if (!sid) return
      sendChatMessage(sid, text)
        .then((res) =>
          setPending((prev) => prev.map((p) => (p.key === key ? { ...p, send: 'sent', serverId: res.message_id } : p))),
        )
        .catch((err: unknown) =>
          setPending((prev) => prev.map((p) => (p.key === key ? { ...p, send: 'failed', error: errText(err) } : p))),
        )
    },
    [sid],
  )

  const send = useCallback(
    (raw: string) => {
      const text = raw.trim()
      if (!text) return
      const key = `p-${keyRef.current++}`
      if (!live) {
        // no session to post to: a local append, exactly as before wiring (no network).
        setServer((prev) => [...prev, { id: key, role: 'user', who: 'user', text, kind: 'text' }])
        return
      }
      setPending((prev) => [...prev, { key, text, send: 'pending' }])
      post(key, text)
    },
    [live, post],
  )

  const retry = useCallback(
    (id: string) => {
      setPending((prev) => {
        const line = prev.find((p) => p.key === id)
        if (!line) return prev
        post(id, line.text)
        return prev.map((p) => (p.key === id ? { ...p, send: 'pending', error: undefined } : p))
      })
    },
    [post],
  )

  // The thread the panel renders: the stored history, then the optimistic lines whose stored
  // twin has not arrived yet (dropped once the store echoes their id back through a refetch).
  const messages = useMemo<ThreadMessage[]>(() => {
    const seen = new Set(server.map((m) => m.id))
    const extra: ThreadMessage[] = pending
      .filter((p) => !(p.serverId != null && seen.has(`m-${p.serverId}`)))
      .map((p) => ({ id: p.key, role: 'user', who: 'user', text: p.text, kind: 'text', send: p.send, error: p.error }))
    return [...server, ...extra]
  }, [server, pending])

  return { status, messages, replying, canSend: !live || writable, error, send, retry }
}
