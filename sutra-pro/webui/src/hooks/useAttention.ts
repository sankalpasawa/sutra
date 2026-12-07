import { useCallback, useEffect, useRef, useState } from 'react'
import { subscribeEvents } from '../api/events'
import { fetchHeadsUp, fetchNeedsYou } from '../api/attention'
import type { HeadsUpRow, NeedsYouItem } from '../api/attention'

/** What the Attention front door shows: what waits for the owner (needs-you) and
 *  what happened to the teams lately (heads-up). */
export interface AttentionData {
  needs: NeedsYouItem[]
  heads: HeadsUpRow[]
}

export type AttentionState =
  | { status: 'loading' }
  | { status: 'ready'; data: AttentionData }
  | { status: 'error'; message: string }

export interface UseAttention {
  state: AttentionState
  /** Re-read both feeds (after an answer, or on a needs_you.changed event). */
  reload: () => void
  /** ms since the last successful read, ticking every 30s — added to each card's waited/since so
   *  the elapsed labels advance between reads (heads_up_view.js waitedSeconds).  */
  elapsedMs: number
}

/** The SSE event types that mean the front door changed and should re-read (config.ts EVENT_TYPES).
 *  The stream at /api/events is an invalidation feed; any of these can add or settle a card. */
const ATTENTION_EVENTS = new Set([
  'needs_you.changed',
  'task.updated',
  'chat.message',
  'chat.choice',
  'chat.archived',
  'chart.approval',
  'project.updated',
  'node.updated',
])
/** Server-side topic filter (the part before the dot). */
const ATTENTION_TOPICS = ['needs_you', 'task', 'chat', 'chart', 'project', 'node']

/** The Attention front door's data: it reads GET /api/needs-you (+ /api/heads-up, best-effort) and
 *  shows an empty / error state on failure — never a sample card. The Attention screen reads all of it and the Start page's questions tray only
 *  the needs-you half (`heads: false`); the sidebar / project-header count stays on useNeedsYouCount, untouched. */
export function useAttention(opts: { heads?: boolean } = {}): UseAttention {
  /** false: only what waits on the owner is read (GET /api/needs-you); `heads` stays empty. The Start page's questions tray asks for no more. */
  const withHeads = opts.heads !== false
  const [state, setState] = useState<AttentionState>({ status: 'loading' })
  const [nonce, setNonce] = useState(0)
  const [elapsedMs, setElapsedMs] = useState(0)
  const loadedAtRef = useRef(0)
  const reload = useCallback(() => setNonce((n) => n + 1), [])

  useEffect(() => {
    let alive = true
    // a reload keeps what is shown; only a first load shows the skeleton
    setState((prev) => (prev.status === 'ready' ? prev : { status: 'loading' }))
    Promise.all([fetchNeedsYou(), withHeads ? fetchHeadsUp().catch((): HeadsUpRow[] => []) : Promise.resolve<HeadsUpRow[]>([])])
      .then(([needs, heads]) => {
        if (!alive) return
        loadedAtRef.current = Date.now()
        setElapsedMs(0)
        setState({ status: 'ready', data: { needs, heads } })
      })
      .catch((err: unknown) => {
        if (!alive) return
        setState((prev) =>
          prev.status === 'ready'
            ? prev
            : { status: 'error', message: err instanceof Error ? err.message : 'Could not load what needs you' },
        )
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce])

  // Live refresh: the stream at /api/events invalidates; a relevant frame re-reads both feeds, so a
  // card appears/settles without a manual reload.
  useEffect(() => {
    return subscribeEvents((e) => {
      if (ATTENTION_EVENTS.has(e.type)) reload()
    }, ATTENTION_TOPICS)
  }, [reload])

  // Tick the elapsed time every 30s so the waited/since labels advance between reads.
  useEffect(() => {
    const id = setInterval(() => {
      if (loadedAtRef.current > 0) setElapsedMs(Date.now() - loadedAtRef.current)
    }, 30000)
    return () => clearInterval(id)
  }, [])

  return { state, reload, elapsedMs }
}
