import { useCallback, useEffect, useRef, useState } from 'react'
import { LIVE } from '../api/config'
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
   *  the elapsed labels advance between reads (heads_up_view.js waitedSeconds). 0 in the mock. */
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

/** The dev / test mock (RULE 1): returned SYNCHRONOUSLY when !LIVE, so the screen
 *  renders with no backend and a test can assert right after render. In the served
 *  app this is never used — the live path reads the real endpoints and, on failure,
 *  shows the error / empty state, never this sample. */
const MOCK: AttentionData = {
  needs: [
    {
      messageId: 42,
      sessionId: 'cs_dept_inbox',
      kind: 'question',
      deptId: 'inbox',
      deptName: 'Inbox digest',
      text: 'The digest reads cleanly, but two threads looked urgent. Keep working on it, or take it as it is?',
      options: ['Keep working', 'Take it as it is'],
      askedAt: '2026-12-04T09:00:00Z',
      waitingS: 240,
      stale: false,
      changeId: null,
      adds: [],
    },
    {
      // D423: a run at its dollar budget. Its continue option carries the suggested raise as the
      // engine's "[adds $Z]" tail (j2.py:2658), which is what the card's dollar box reads.
      messageId: 48,
      sessionId: 'cs_dept_sorting',
      kind: 'question',
      deptId: 'sorting',
      deptName: 'Sorting',
      text:
        'This run has used $18 of $20 (API price). Add $10? So far: $20 approved.\n' +
        '   Option 1: Raise budget by $10 and keep going. Or type your own amount [adds $10]\n' +
        '   Option 2: Stop here',
      options: ['Raise budget by $10 and keep going. Or type your own amount [adds $10]', 'Stop here'],
      askedAt: '2026-12-04T08:55:00Z',
      waitingS: 600,
      stale: false,
      changeId: null,
      adds: [],
    },
    {
      messageId: 51,
      sessionId: 'cs_dept_landing',
      kind: 'question',
      deptId: 'landing',
      deptName: 'Landing page',
      text: 'What headline should the hero use?',
      options: [],
      askedAt: '2026-12-04T08:40:00Z',
      waitingS: 1500,
      stale: false,
      changeId: null,
      adds: [],
    },
    {
      messageId: 60,
      sessionId: 'cs_org',
      kind: 'approval',
      deptId: null,
      deptName: '',
      text: 'Add a new team, Pulse, to your org?',
      options: ['Approve', 'Not now'],
      askedAt: '2026-12-03T09:00:00Z',
      waitingS: 90000,
      stale: true,
      changeId: 'chg-1042',
      adds: [],
    },
  ],
  heads: [
    {
      kind: 'problem',
      tone: 'err',
      taskId: 'tsk_0a1b2c3d4e5f',
      deptId: 'sorting',
      deptName: 'Sorting',
      title: 'Sort the inbox by sender',
      status: 'crashed',
      text: 'Sorting ran into a problem on "Sort the inbox by sender"',
      outcome: 'the test failed twice in a row',
      at: '2026-12-04T07:30:00Z',
      sinceS: 7200,
      retry: true,
      projectId: null,
    },
    {
      kind: 'quiet',
      tone: 'warn',
      taskId: 'tsk_1a2b3c4d5e6f',
      deptId: 'research',
      deptName: 'Research',
      title: 'Find a Slack webhook',
      status: 'running',
      text: 'Research has gone quiet on "Find a Slack webhook": no sign of work for 15m',
      outcome: '',
      at: '2026-12-04T08:50:00Z',
      sinceS: 900,
      retry: false,
      projectId: null,
    },
    {
      kind: 'finished',
      tone: 'ok',
      taskId: 'tsk_2a3b4c5d6e7f',
      deptId: 'digest',
      deptName: 'Inbox digest',
      title: 'Build the digest',
      status: 'done',
      text: 'Inbox digest finished "Build the digest"',
      outcome: '',
      at: '2026-12-04T06:10:00Z',
      sinceS: 12600,
      retry: false,
      projectId: 'prj_9f8e7d6c5b4a',
    },
  ],
}

/** The Attention front door's data. Follows useProjectDetail / useLibrary: in the
 *  served app (LIVE) it reads GET /api/needs-you (+ /api/heads-up, best-effort) and
 *  shows an empty / error state on failure — NEVER the mock. In vite dev / tests it
 *  returns the mock synchronously. Only AttentionScreen reads this; the sidebar /
 *  ribbon / project-header count stays on useNeedsYouCount, untouched. */
export function useAttention(): UseAttention {
  const [state, setState] = useState<AttentionState>(() =>
    LIVE ? { status: 'loading' } : { status: 'ready', data: MOCK },
  )
  const [nonce, setNonce] = useState(0)
  const [elapsedMs, setElapsedMs] = useState(0)
  const loadedAtRef = useRef(0)
  const reload = useCallback(() => setNonce((n) => n + 1), [])

  useEffect(() => {
    if (!LIVE) {
      setState({ status: 'ready', data: MOCK })
      return
    }
    let alive = true
    // a reload keeps what is shown; only a first load shows the skeleton
    setState((prev) => (prev.status === 'ready' ? prev : { status: 'loading' }))
    Promise.all([fetchNeedsYou(), fetchHeadsUp().catch((): HeadsUpRow[] => [])])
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
  // card appears/settles without a manual reload. A no-op in the mock (subscribeEvents returns early).
  useEffect(() => {
    if (!LIVE) return
    return subscribeEvents((e) => {
      if (ATTENTION_EVENTS.has(e.type)) reload()
    }, ATTENTION_TOPICS)
  }, [reload])

  // Tick the elapsed time every 30s so the waited/since labels advance between reads.
  useEffect(() => {
    if (!LIVE) return
    const id = setInterval(() => {
      if (loadedAtRef.current > 0) setElapsedMs(Date.now() - loadedAtRef.current)
    }, 30000)
    return () => clearInterval(id)
  }, [])

  return { state, reload, elapsedMs }
}
