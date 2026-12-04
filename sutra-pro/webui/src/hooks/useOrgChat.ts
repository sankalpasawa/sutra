import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { LIVE } from '../api/config'
import { subscribeEvents } from '../api/events'
import { ApiError } from '../api/client'
import { mapChatMessage } from '../api/chat'
import type { ThreadMessage } from '../api/chat'
import { ORG_SESSION_ID, fetchOrgHistory, fetchOrgSession, orgChatFallback, sendOrgMessage } from '../api/orgChat'
import type { OrgChatPhase } from '../api/orgChat'

/** This hook mirrors webui/src/hooks/useChatThread.ts (and the mock-vs-live shape of
 *  useProjectDetail.ts) for the ONE persistent org conversation (cs_org). It is a
 *  separate hook, not a parameterisation of useChatThread, so the org thread can carry
 *  the org-only progress `phase` from a single session read without a second fetch and
 *  without changing the project-chat hook. */

export type OrgChatStatus = 'loading' | 'ready' | 'error'

export interface OrgChatView {
  status: OrgChatStatus
  /** the thread, oldest first: the stored history plus the owner's optimistic lines not
   *  yet echoed back by the store. */
  messages: ThreadMessage[]
  /** a reply is streaming right now (the session reports a live turn). */
  replying: boolean
  /** the org conversation's progress phase, or null when the agent has not reported one. */
  phase: OrgChatPhase | null
  /** false for an archived/read-only org session: the composer is disabled. */
  canSend: boolean
  /** the first-load error, when the session history could not be read. */
  error?: string
  /** send the owner's line. Live: POSTs and tracks pending/sent/failed. Mock (!LIVE): a
   *  local optimistic append only, no network. */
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

/** Events that mean the org chat changed and should be re-read. The stream at /api/events is
 *  an invalidation feed; the stored reply arrives as a `chat.message` for cs_org. */
const CHAT_EVENTS = new Set(['chat.message', 'chat.choice', 'chat.archived'])

/** The persistent org conversation for Home.
 *
 *  Served app (LIVE): starts empty/loading, reads GET /api/chats/cs_org/messages and
 *  /api/chats/cs_org, then fills; refetches when a `chat.message` (or choice/archived) for
 *  cs_org arrives on the SSE stream, so the agent's reply streams in. The composer POSTs the
 *  owner's line with honest pending/sent/failed state.
 *
 *  Vite dev / tests (!LIVE): returns the org mock synchronously and the composer appends
 *  locally without touching the network — so the UI works with no backend and no quota spend. */
export function useOrgChat(): OrgChatView {
  const live = LIVE

  const [server, setServer] = useState<ThreadMessage[]>(() => (live ? [] : orgChatFallback()))
  const [pending, setPending] = useState<PendingLine[]>([])
  const [status, setStatus] = useState<OrgChatStatus>(() => (live ? 'loading' : 'ready'))
  const [error, setError] = useState<string | undefined>(undefined)
  const [replying, setReplying] = useState(false)
  const [phase, setPhase] = useState<OrgChatPhase | null>(null)
  const [writable, setWritable] = useState(true)
  const keyRef = useRef(0)
  const readyRef = useRef(!live)

  useEffect(() => {
    if (!live) return
    let alive = true
    readyRef.current = false
    setStatus('loading')
    setError(undefined)

    const load = (): void => {
      fetchOrgHistory()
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
      fetchOrgSession()
        .then((s) => {
          if (!alive) return
          setReplying(Boolean(s.live))
          setPhase(s.phase ?? null)
          setWritable(s.writable && s.status === 'active')
        })
        .catch(() => {
          /* the session read is best-effort: the composer stays usable */
        })
    }

    load()
    const unsubscribe = subscribeEvents((e) => {
      const data = e.data as { session_id?: string } | null
      if (CHAT_EVENTS.has(e.type) && data?.session_id === ORG_SESSION_ID) load()
    }, ['chat'])

    return () => {
      alive = false
      unsubscribe()
    }
  }, [live])

  const post = useCallback((key: string, text: string) => {
    sendOrgMessage(text)
      .then((res) =>
        setPending((prev) => prev.map((p) => (p.key === key ? { ...p, send: 'sent', serverId: res.message_id } : p))),
      )
      .catch((err: unknown) =>
        setPending((prev) => prev.map((p) => (p.key === key ? { ...p, send: 'failed', error: errText(err) } : p))),
      )
  }, [])

  const send = useCallback(
    (raw: string) => {
      const text = raw.trim()
      if (!text) return
      const key = `p-${keyRef.current++}`
      if (!live) {
        // no backend to post to: a local append, no network (the mock path).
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

  return { status, messages, replying, phase, canSend: !live || writable, error, send, retry }
}
