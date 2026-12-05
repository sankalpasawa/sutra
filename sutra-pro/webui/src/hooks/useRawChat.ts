import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { BOOT } from '../api/config'
import { ApiError } from '../api/client'
import {
  PAGE_SIZE,
  PAGE_SIZES,
  errorText,
  fetchAgentLive,
  fetchCall,
  fetchCalls,
  fetchDepartments,
  fetchRunList,
} from '../api/rawchat'
import type { CallListResult, Department, LiveAgent, RawCallFull, RunRow } from '../api/rawchat'
import { usePagedList } from './usePagedList'
import type { PagedList } from './usePagedList'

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
  // the call list: ONE page of it
  listStatus: ListStatus
  listError: string | null
  /** a page turn (or a new search) is being read; the rows shown are still the old ones */
  listBusy: boolean
  calls: CallListResult['calls']
  total: number
  matched: number
  /** the shown run is live and its process is alive */
  live: boolean
  q: string
  // the open call / live agent
  selection: Selection
  rec: RawCallFull | null
  recStatus: ListStatus
  recError: string | null
  agents: LiveAgent[]
}

export interface RawChat extends RawChatState {
  /** The call list's pager: `matched` rows, 25/50/100 a page, kept in the component (not in the address). */
  page: PagedList
  setDept: (id: string) => void
  setRun: (id: string) => void
  setQuery: (q: string) => void
  selectCall: (id: number) => void
  selectLive: (name: string) => void
  clearSelection: () => void
  reload: () => void
}

const NO_SELECTION = { selection: null, rec: null, recStatus: 'idle', recError: null } as const

/** The Raw AI chat debugger's data: the team picker (GET /api/departments), the run picker (GET /api/runlist), ONE page of
 *  the call list (GET /api/calls, offset + limit + search), one call in full (GET /api/call) and the live agent tail
 *  (GET /api/agent-live) polled while a run is live. `?team=<dept>&run=<run>` in the address picks the team and run (the
 *  old `/d/<team>/raw?run=` page redirects there). A failed read shows an honest empty/error state, never sample data. */
export function useRawChat(): RawChat {
  const [params] = useSearchParams()
  const teamParam = params.get('team') ?? ''
  const runParam = params.get('run') ?? ''

  const [state, setState] = useState<RawChatState>(() => {
    const dept = teamParam || (BOOT.dept ?? '')
    return {
      depts: [], deptsError: null, dept,
      runs: [], liveRunId: '', runsError: null, run: runParam,
      listStatus: dept ? 'loading' : 'idle', listError: null, listBusy: false, calls: [], total: 0, matched: 0, live: false,
      q: '', ...NO_SELECTION, agents: [],
    }
  })

  const page = usePagedList({
    total: state.listStatus === 'ready' ? state.matched : null,
    defaultSize: PAGE_SIZE,
    sizes: PAGE_SIZES,
    mode: 'state',
  })
  const pageRef = useRef(page)
  pageRef.current = page

  const stateRef = useRef(state)
  useEffect(() => {
    stateRef.current = state
  }, [state])

  const mounted = useRef(true)
  const listGen = useRef(0) // bumped on every list read the inputs ask for
  const recGen = useRef(0) // bumped on every transcript read and every clear
  const [reloads, setReloads] = useState(0)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  // ---- the team list (once) ----------------------------------------------------------------
  useEffect(() => {
    let alive = true
    fetchDepartments()
      .then((depts) => {
        if (!alive) return
        setState((prev) => {
          const dept = prev.dept && depts.some((d) => d.id === prev.dept) ? prev.dept : depts[0]?.id ?? ''
          return { ...prev, depts, deptsError: null, dept, run: dept === prev.dept ? prev.run : '' }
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
    if (!state.dept) return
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

  // ---- one page of the call list (per team / run / query / page), with live polling --------
  const { offset, limit } = page
  useEffect(() => {
    if (!state.dept) {
      setState((prev) => ({ ...prev, listStatus: 'idle', calls: [], total: 0, matched: 0, live: false }))
      return
    }
    const my = ++listGen.current
    const current = (): boolean => mounted.current && my === listGen.current
    const { dept, run, q } = state
    setState((prev) => ({
      ...prev,
      listStatus: prev.calls.length ? prev.listStatus : 'loading',
      listBusy: prev.calls.length > 0,
      listError: null,
    }))

    const read = (): void => {
      fetchCalls({ dept, run, q: q || undefined, offset, limit })
        .then((res) => {
          if (!current()) return
          setState((prev) => {
            // a picked call stays picked only while it is one of the rows on this page
            const gone = typeof prev.selection === 'number' && !res.calls.some((c) => c.id === prev.selection)
            return {
              ...prev,
              ...(gone ? NO_SELECTION : {}),
              listStatus: 'ready',
              listError: null,
              listBusy: false,
              calls: res.calls,
              total: res.total,
              matched: res.matched,
              live: res.live,
            }
          })
          scheduleLive(res.live)
        })
        .catch((err: unknown) => {
          if (!current()) return
          setState((prev) =>
            prev.calls.length
              ? { ...prev, listBusy: false, listError: errorText(err, 'The calls') }
              : { ...prev, listBusy: false, listStatus: 'error', listError: errorText(err, 'The calls') },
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
          .finally(read) // re-read this page of the list, then reschedule from its `live`
      }, POLL_MS)
    }

    read()
    return () => {
      if (timer) clearTimeout(timer)
    }
  }, [state.dept, state.run, state.q, offset, limit, reloads])

  // ---- the open transcript -----------------------------------------------------------------
  useEffect(() => {
    const sel = state.selection
    if (typeof sel !== 'number') {
      recGen.current += 1 // nothing (or a live agent) is open: a call still being read must not land
      return // live:<name> and null read from `agents`, not the server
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
  // A different team, run or search lists different rows: back to page 1 in the same batch, so no request is made for
  // an offset that belongs to the old rows.
  const setDept = useCallback((id: string): void => {
    if (stateRef.current.dept === id) return
    pageRef.current.setPage(1)
    setState((prev) => (prev.dept === id ? prev : { ...prev, dept: id, run: '', ...NO_SELECTION, agents: [], calls: [] }))
  }, [])

  const setRun = useCallback((id: string): void => {
    if (stateRef.current.run === id) return
    pageRef.current.setPage(1)
    setState((prev) => (prev.run === id ? prev : { ...prev, run: id, ...NO_SELECTION, agents: [], calls: [] }))
  }, [])

  const setQuery = useCallback((q: string): void => {
    if (stateRef.current.q === q) return
    pageRef.current.setPage(1)
    setState((prev) => (prev.q === q ? prev : { ...prev, q }))
  }, [])

  // The address changes while the screen is open (a link to `/raw?team=…&run=…`): follow it. A bare `/raw` changes nothing.
  const seen = useRef({ team: teamParam, run: runParam })
  useEffect(() => {
    if (seen.current.team === teamParam && seen.current.run === runParam) return
    seen.current = { team: teamParam, run: runParam }
    if (!teamParam && !runParam) return
    pageRef.current.setPage(1)
    setState((prev) => {
      const dept = teamParam || prev.dept
      if (dept === prev.dept && runParam === prev.run) return prev
      return { ...prev, dept, run: runParam, ...NO_SELECTION, agents: [], calls: [] }
    })
  }, [teamParam, runParam])

  const selectCall = useCallback((id: number): void => {
    setState((prev) => ({ ...prev, selection: id }))
  }, [])

  const selectLive = useCallback((name: string): void => {
    setState((prev) => ({ ...prev, selection: `live:${name}`, rec: null, recStatus: 'idle', recError: null }))
  }, [])

  const clearSelection = useCallback((): void => {
    setState((prev) => ({ ...prev, ...NO_SELECTION }))
  }, [])

  const reload = useCallback((): void => setReloads((n) => n + 1), [])

  return { ...state, page, setDept, setRun, setQuery, selectCall, selectLive, clearSelection, reload }
}
