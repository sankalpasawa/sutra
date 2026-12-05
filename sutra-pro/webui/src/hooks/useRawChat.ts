import { useCallback, useEffect, useRef, useState } from 'react'
import { LIVE } from '../api/config'
import { BOOT } from '../api/config'
import { ApiError } from '../api/client'
import {
  PAGE,
  errorText,
  fetchAgentLive,
  fetchCall,
  fetchCalls,
  fetchDepartments,
  fetchRunList,
} from '../api/rawchat'
import type { CallListResult, Department, LiveAgent, RawCallFull, RunRow } from '../api/rawchat'
import {
  MOCK_LIVE_RUN,
  mockCall,
  mockCallList,
  mockDepartments,
  mockLiveTail,
  mockRuns,
} from '../data/rawchatMock'

/** How often the live list + agent tail are re-read while a run is live (raw_chat.js POLL_MS). */
const POLL_MS = 2000

type ListStatus = 'idle' | 'loading' | 'ready' | 'error'

/** `null` nothing open; a number is a saved call's id; `live:<name>` is an agent writing now. */
export type Selection = number | string | null

export interface RawChatState {
  // teams
  depts: Department[]
  deptsError: string | null
  dept: string
  // runs
  runs: RunRow[]
  liveRunId: string
  runsError: string | null
  /** '' means the team's current run */
  run: string
  // the call list
  listStatus: ListStatus
  listError: string | null
  calls: CallListResult['calls']
  total: number
  matched: number
  /** the shown run is live and its process is alive */
  live: boolean
  q: string
  canLoadMore: boolean
  loadingMore: boolean
  // the open call / live agent
  selection: Selection
  rec: RawCallFull | null
  recStatus: ListStatus
  recError: string | null
  agents: LiveAgent[]
}

export interface RawChat extends RawChatState {
  setDept: (id: string) => void
  setRun: (id: string) => void
  setQuery: (q: string) => void
  loadMore: () => void
  selectCall: (id: number) => void
  selectLive: (name: string) => void
  clearSelection: () => void
  reload: () => void
}

const firstMockDept = mockDepartments[0]?.id ?? ''

function mockState(dept: string, run: string, q: string, selection: Selection): RawChatState {
  const list = mockCallList(q)
  const rec = typeof selection === 'number' ? mockCall(selection) : null
  return {
    depts: mockDepartments,
    deptsError: null,
    dept: dept || firstMockDept,
    runs: mockRuns,
    liveRunId: MOCK_LIVE_RUN,
    runsError: null,
    run,
    listStatus: 'ready',
    listError: null,
    calls: list.calls,
    total: list.total,
    matched: list.matched,
    live: list.live,
    q,
    canLoadMore: false,
    loadingMore: false,
    selection,
    rec,
    recStatus: rec ? 'ready' : 'idle',
    recError: null,
    agents: mockLiveTail.agents,
  }
}

const INITIAL_DEPT = LIVE ? (BOOT.dept ?? '') : firstMockDept

/** The Raw AI chat debugger's data. Served app: the team picker (GET /api/departments), the run
 *  picker (GET /api/runlist), the call list (GET /api/calls, paged + searchable), one call in full
 *  (GET /api/call) and the live agent tail (GET /api/agent-live) polled while a run is live. On a
 *  failed first read each panel shows an honest empty/error state, never sample data. Vite dev /
 *  tests: the samples, synchronously. */
export function useRawChat(): RawChat {
  const [state, setState] = useState<RawChatState>(() =>
    LIVE
      ? {
          depts: [], deptsError: null, dept: INITIAL_DEPT,
          runs: [], liveRunId: '', runsError: null, run: '',
          listStatus: INITIAL_DEPT ? 'loading' : 'idle', listError: null, calls: [], total: 0, matched: 0, live: false,
          q: '', canLoadMore: false, loadingMore: false,
          selection: null, rec: null, recStatus: 'idle', recError: null, agents: [],
        }
      : mockState(INITIAL_DEPT, '', '', null),
  )

  const stateRef = useRef(state)
  useEffect(() => {
    stateRef.current = state
  }, [state])

  const mounted = useRef(true)
  const listGen = useRef(0) // bumped on every fresh (offset 0) list read
  const recGen = useRef(0) // bumped on every transcript read
  const [reloads, setReloads] = useState(0)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  // ---- the team list (once) ----------------------------------------------------------------
  useEffect(() => {
    if (!LIVE) return
    let alive = true
    fetchDepartments()
      .then((depts) => {
        if (!alive) return
        setState((prev) => {
          const dept = prev.dept && depts.some((d) => d.id === prev.dept) ? prev.dept : depts[0]?.id ?? ''
          return { ...prev, depts, deptsError: null, dept }
        })
      })
      .catch((err: unknown) => {
        if (alive) setState((prev) => ({ ...prev, deptsError: errorText(err, 'The teams') }))
      })
    return () => {
      alive = false
    }
  }, [reloads])

  // ---- the run list (per team) -------------------------------------------------------------
  useEffect(() => {
    if (!LIVE || !state.dept) return
    let alive = true
    fetchRunList(state.dept)
      .then(({ live, runs }) => {
        if (alive) setState((prev) => (prev.dept === state.dept ? { ...prev, runs, liveRunId: live, runsError: null } : prev))
      })
      .catch((err: unknown) => {
        if (alive) setState((prev) => (prev.dept === state.dept ? { ...prev, runs: [], liveRunId: '', runsError: errorText(err, 'The runs') } : prev))
      })
    return () => {
      alive = false
    }
  }, [state.dept, reloads])

  // ---- the call list (per team / run / query), with live polling ---------------------------
  useEffect(() => {
    if (!LIVE) {
      setState((prev) => ({ ...mockState(prev.dept, prev.run, prev.q, prev.selection) }))
      return
    }
    if (!state.dept) {
      setState((prev) => ({ ...prev, listStatus: 'idle', calls: [], total: 0, matched: 0, live: false }))
      return
    }
    const my = ++listGen.current
    const current = (): boolean => mounted.current && my === listGen.current
    const { dept, run, q } = state
    setState((prev) => ({ ...prev, listStatus: prev.calls.length ? prev.listStatus : 'loading', listError: null }))

    const read = (): void => {
      fetchCalls({ dept, run, q: q || undefined, offset: 0, limit: Math.max(PAGE, stateRef.current.calls.length) })
        .then((res) => {
          if (!current()) return
          setState((prev) => ({
            ...prev,
            listStatus: 'ready',
            listError: null,
            calls: res.calls,
            total: res.total,
            matched: res.matched,
            live: res.live,
            canLoadMore: res.calls.length < res.matched,
          }))
          scheduleLive(res.live)
        })
        .catch((err: unknown) => {
          if (!current()) return
          setState((prev) =>
            prev.calls.length ? { ...prev, listError: errorText(err, 'The calls') } : { ...prev, listStatus: 'error', listError: errorText(err, 'The calls') },
          )
        })
    }

    let timer: ReturnType<typeof setTimeout> | null = null
    const scheduleLive = (live: boolean): void => {
      if (!live || !current()) return
      timer = setTimeout(() => {
        if (!current()) return
        fetchAgentLive(dept, run)
          .then((tail) => {
            if (current()) setState((prev) => ({ ...prev, agents: tail.agents }))
          })
          .catch(() => {
            if (current()) setState((prev) => ({ ...prev, agents: [] }))
          })
          .finally(read) // re-read the list, then reschedule from its `live`
      }, POLL_MS)
    }

    read()
    return () => {
      if (timer) clearTimeout(timer)
    }
  }, [state.dept, state.run, state.q, reloads])

  // ---- the open transcript -----------------------------------------------------------------
  useEffect(() => {
    const sel = state.selection
    if (typeof sel !== 'number') return // live:<name> and null read from `agents`, not the server
    if (!LIVE) {
      setState((prev) => ({ ...prev, rec: mockCall(sel), recStatus: 'ready', recError: null }))
      return
    }
    const my = ++recGen.current
    const current = (): boolean => mounted.current && my === recGen.current
    const { dept, run } = state
    setState((prev) => ({ ...prev, recStatus: 'loading', recError: null }))
    fetchCall(dept, run, sel)
      .then((rec) => {
        if (current()) setState((prev) => ({ ...prev, rec, recStatus: 'ready', recError: null }))
      })
      .catch((err: unknown) => {
        if (!current()) return
        const message = err instanceof ApiError && err.status === 404 ? 'That call is not in this run.' : errorText(err, 'That call')
        setState((prev) => ({ ...prev, rec: null, recStatus: 'error', recError: message }))
      })
  }, [state.selection, state.dept, state.run])

  // ---- actions -----------------------------------------------------------------------------
  const setDept = useCallback((id: string): void => {
    setState((prev) =>
      prev.dept === id ? prev : { ...prev, dept: id, run: '', selection: null, rec: null, recStatus: 'idle', recError: null, agents: [], calls: [], canLoadMore: false },
    )
  }, [])

  const setRun = useCallback((id: string): void => {
    setState((prev) =>
      prev.run === id ? prev : { ...prev, run: id, selection: null, rec: null, recStatus: 'idle', recError: null, agents: [], calls: [], canLoadMore: false },
    )
  }, [])

  const setQuery = useCallback((q: string): void => {
    setState((prev) => (prev.q === q ? prev : { ...prev, q }))
  }, [])

  const loadMore = useCallback((): void => {
    const s = stateRef.current
    if (!LIVE || s.listStatus !== 'ready' || !s.canLoadMore || s.loadingMore) return
    const my = listGen.current
    const current = (): boolean => mounted.current && my === listGen.current
    setState((prev) => ({ ...prev, loadingMore: true }))
    fetchCalls({ dept: s.dept, run: s.run, q: s.q || undefined, offset: s.calls.length, limit: PAGE })
      .then((res) => {
        if (!current()) return
        setState((prev) => {
          const seen = new Set(prev.calls.map((c) => c.idText))
          const merged = [...prev.calls, ...res.calls.filter((c) => !seen.has(c.idText))]
          return { ...prev, calls: merged, matched: res.matched, total: res.total, canLoadMore: merged.length < res.matched, loadingMore: false }
        })
      })
      .catch((err: unknown) => {
        if (current()) setState((prev) => ({ ...prev, loadingMore: false, listError: errorText(err, 'More calls') }))
      })
  }, [])

  const selectCall = useCallback((id: number): void => {
    setState((prev) => ({ ...prev, selection: id }))
  }, [])

  const selectLive = useCallback((name: string): void => {
    setState((prev) => ({ ...prev, selection: `live:${name}`, rec: null, recStatus: 'idle', recError: null }))
  }, [])

  const clearSelection = useCallback((): void => {
    setState((prev) => ({ ...prev, selection: null, rec: null, recStatus: 'idle', recError: null }))
  }, [])

  const reload = useCallback((): void => setReloads((n) => n + 1), [])

  return { ...state, setDept, setRun, setQuery, loadMore, selectCall, selectLive, clearSelection, reload }
}
