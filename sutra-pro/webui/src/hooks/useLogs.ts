import { useCallback, useEffect, useRef, useState } from 'react'
import { LIVE } from '../api/config'
import { subscribeEvents } from '../api/events'
import {
  errorText,
  fetchConnectors,
  fetchDiagnostics,
  fetchDoctor,
  fetchOpsInfo,
  fetchUsage,
  loadAtomLog,
  loadNewerAtomLog,
  loadOlderAtomLog,
  mergeRows,
  saveBlob,
} from '../api/logs'
import type { AtomLogEntry, ConnectorsStatus, DoctorReport, OpsInfo, UsagePeriod, UsageReport } from '../api/logs'
import { mockAtomLog, mockDoctor, mockOpsInfo } from '../data/logsMock'
import { mockConnectors, mockUsage } from '../data/usageMock'

// ---------------------------------------------------------------- the Atom log

export interface AtomLogState {
  status: 'loading' | 'ready' | 'error'
  /** loaded rows, seq order */
  rows: AtomLogEntry[]
  /** rows in the whole log (or this node's), when known */
  total: number | null
  canLoadOlder: boolean
  loadingOlder: boolean
  /** older rows of a node that were not kept (more than LOG_KEEP) */
  dropped: number
  /** the last failed read; a failed refresh or "load older" keeps the rows that are shown */
  error: string | null
}

export interface AtomLog extends AtomLogState {
  loadOlder: () => void
  reload: () => void
}

const LOADING: AtomLogState = { status: 'loading', rows: [], total: null, canLoadOlder: false, loadingOlder: false, dropped: 0, error: null }

/** Events that may add log rows; a burst is read once, this long after its first event. */
const NEWER_DELAY_MS = 1000

function mockLog(nodeId: string): AtomLogState {
  const rows = nodeId ? mockAtomLog.filter((r) => r.nodeId === nodeId) : mockAtomLog
  return { status: 'ready', rows, total: rows.length, canLoadOlder: false, loadingOlder: false, dropped: 0, error: null }
}

/** The Atom log, newest window first. Served app: GET /api/atoms/log (the window from
 *  /api/ops/info's last seq; a node filter reads that node's rows on the server), kept live by
 *  `atom.updated`; on a failed first read it is an error, never sample rows. Vite dev / tests:
 *  the sample rows, synchronously. */
export function useAtomLog(nodeId: string): AtomLog {
  const [state, setState] = useState<AtomLogState>(() => (LIVE ? LOADING : mockLog(nodeId)))
  const [reloads, setReloads] = useState(0)
  const stateRef = useRef(state)
  const gen = useRef(0) // bumped by every full load: an answer for an older one is dropped
  const after = useRef(0) // the loaded rows are the ones above this seq
  const mounted = useRef(true)

  useEffect(() => {
    stateRef.current = state
  }, [state])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    if (!LIVE) {
      setState(mockLog(nodeId))
      return
    }
    const my = ++gen.current
    const current = (): boolean => mounted.current && my === gen.current
    setState(LOADING)
    loadAtomLog(nodeId)
      .then((w) => {
        if (!current()) return
        after.current = w.after
        setState({ status: 'ready', rows: w.rows, total: w.total, canLoadOlder: w.canLoadOlder, loadingOlder: false, dropped: w.dropped, error: null })
      })
      .catch((err: unknown) => {
        if (current()) setState({ ...LOADING, status: 'error', error: errorText(err, 'The Atom log') })
      })

    let timer: ReturnType<typeof setTimeout> | null = null
    let busy = false
    const readNewer = (): void => {
      const s = stateRef.current
      if (busy || s.status !== 'ready') return
      busy = true
      const from = s.rows.length ? s.rows[s.rows.length - 1].seq : after.current
      loadNewerAtomLog(from, nodeId)
        .then((fresh) => {
          if (!current()) return
          setState((prev) => {
            const added = fresh.filter((r) => !prev.rows.some((p) => p.seq === r.seq)).length
            if (!added) return prev.error ? { ...prev, error: null } : prev
            return { ...prev, rows: mergeRows(prev.rows, fresh), total: prev.total === null ? null : prev.total + added, error: null }
          })
        })
        .catch((err: unknown) => {
          if (current()) setState((prev) => ({ ...prev, error: errorText(err, 'New log rows') }))
        })
        .finally(() => {
          busy = false
        })
    }
    const unsubscribe = subscribeEvents((e) => {
      if (e.type === 'atom.updated') {
        if (!timer) {
          timer = setTimeout(() => {
            timer = null
            readNewer()
          }, NEWER_DELAY_MS)
        }
      } else if (e.type === 'server.resync') {
        setReloads((n) => n + 1)
      }
    }, ['atom'])
    return () => {
      if (timer) clearTimeout(timer)
      unsubscribe()
    }
  }, [nodeId, reloads])

  const loadOlder = useCallback((): void => {
    const s = stateRef.current
    if (!LIVE || s.status !== 'ready' || !s.canLoadOlder || s.loadingOlder) return
    const my = gen.current
    const current = (): boolean => mounted.current && my === gen.current
    setState((prev) => ({ ...prev, loadingOlder: true }))
    loadOlderAtomLog(after.current)
      .then((w) => {
        if (!current()) return
        after.current = w.after
        setState((prev) => ({ ...prev, rows: mergeRows(w.rows, prev.rows), canLoadOlder: w.canLoadOlder, loadingOlder: false, error: null }))
      })
      .catch((err: unknown) => {
        if (current()) setState((prev) => ({ ...prev, loadingOlder: false, error: errorText(err, 'Older rows') }))
      })
  }, [])

  const reload = useCallback((): void => setReloads((n) => n + 1), [])

  return { ...state, loadOlder, reload }
}

// ---------------------------------------------------------------- health

export interface HealthState {
  info: OpsInfo | null
  infoError: string | null
  doctor: DoctorReport | null
  doctorError: string | null
  /** the doctor is running */
  checking: boolean
}

export interface Health extends HealthState {
  /** run every check now (skips the server's 30 s cache) and read the facts again */
  recheck: () => void
}

const MOCK_HEALTH: HealthState = { info: mockOpsInfo, infoError: null, doctor: mockDoctor, doctorError: null, checking: false }

/** The doctor's checks and the app's facts. Served app: GET /api/ops/doctor and /api/ops/info,
 *  each with its own error (a failed read never shows sample checks). Vite dev / tests: the
 *  samples, synchronously. */
export function useHealth(): Health {
  const [state, setState] = useState<HealthState>(() =>
    LIVE ? { info: null, infoError: null, doctor: null, doctorError: null, checking: true } : MOCK_HEALTH,
  )
  const mounted = useRef(true)
  const asked = useRef(0) // the newest doctor read: an older answer that lands later is dropped

  const load = useCallback((refresh: boolean): void => {
    if (!LIVE) {
      setState(MOCK_HEALTH)
      return
    }
    const my = ++asked.current
    setState((prev) => ({ ...prev, checking: true }))
    fetchOpsInfo()
      .then((info) => {
        if (mounted.current) setState((prev) => ({ ...prev, info, infoError: null }))
      })
      .catch((err: unknown) => {
        if (mounted.current) setState((prev) => ({ ...prev, infoError: errorText(err, 'The app facts') }))
      })
    fetchDoctor(refresh)
      .then((doctor) => {
        if (mounted.current && my === asked.current) setState((prev) => ({ ...prev, doctor, doctorError: null, checking: false }))
      })
      .catch((err: unknown) => {
        if (mounted.current && my === asked.current)
          setState((prev) => ({ ...prev, doctorError: errorText(err, 'The health checks'), checking: false }))
      })
  }, [])

  useEffect(() => {
    mounted.current = true
    if (LIVE) load(false)
    return () => {
      mounted.current = false
    }
  }, [load])

  const recheck = useCallback((): void => load(true), [load])
  return { ...state, recheck }
}

// ---------------------------------------------------------------- the diagnostics download

export type DiagnosticsState =
  | { status: 'idle' }
  | { status: 'preparing' }
  | { status: 'saved'; fileName: string }
  | { status: 'error'; message: string }
  /** vite dev / tests: there is no server to build the zip */
  | { status: 'preview' }

/** The diagnostics zip as a real browser download: GET /api/ops/diagnostics with the token
 *  header, then the browser saves it under the server's file name. */
export function useDiagnostics(): { state: DiagnosticsState; download: () => void } {
  const [state, setState] = useState<DiagnosticsState>({ status: 'idle' })
  const busy = useRef(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const download = useCallback((): void => {
    if (!LIVE) {
      setState({ status: 'preview' })
      return
    }
    if (busy.current) return
    busy.current = true
    setState({ status: 'preparing' })
    fetchDiagnostics()
      .then(({ blob, fileName }) => {
        saveBlob(blob, fileName)
        if (mounted.current) setState({ status: 'saved', fileName })
      })
      .catch((err: unknown) => {
        const words = err instanceof TypeError ? 'the Sutra Pro server did not answer' : err instanceof Error ? err.message : ''
        if (mounted.current) setState({ status: 'error', message: words || 'the app did not answer' })
      })
      .finally(() => {
        busy.current = false
      })
  }, [])

  return { state, download }
}

// ---------------------------------------------------------------- usage & cost

export interface UsageState {
  status: 'loading' | 'ready' | 'error'
  report: UsageReport | null
  /** a failed refresh keeps the report shown and sets this; a failed first read is the error state */
  error: string | null
}

export interface Usage extends UsageState {
  period: UsagePeriod
  includeStub: boolean
  setPeriod: (p: UsagePeriod) => void
  setIncludeStub: (v: boolean) => void
  reload: () => void
}

/** A burst of usage events is read once, this long after the first (console_view USAGE_COALESCE_MS). */
const USAGE_COALESCE_MS = 1000

/** Usage over a period. Served app: GET /api/ops/usage?period=&include_stub=, refreshed on
 *  `usage.recorded` (coalesced); a failed first read is an error, never sample numbers. Vite dev /
 *  tests: the sample report, synchronously. */
export function useUsage(initialPeriod: UsagePeriod = '7d'): Usage {
  const [period, setPeriodState] = useState<UsagePeriod>(initialPeriod)
  const [includeStub, setIncludeStubState] = useState(false)
  const [reloads, setReloads] = useState(0)
  const [state, setState] = useState<UsageState>(() =>
    LIVE ? { status: 'loading', report: null, error: null } : { status: 'ready', report: mockUsage(initialPeriod, false), error: null },
  )
  const asked = useRef(0)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    if (!LIVE) {
      setState({ status: 'ready', report: mockUsage(period, includeStub), error: null })
      return
    }
    const my = ++asked.current
    const current = (): boolean => mounted.current && my === asked.current
    setState((prev) => (prev.report ? prev : { status: 'loading', report: null, error: null }))
    const read = (): void => {
      fetchUsage(period, includeStub)
        .then((report) => {
          if (current()) setState({ status: 'ready', report, error: null })
        })
        .catch((err: unknown) => {
          if (!current()) return
          setState((prev) =>
            prev.report ? { ...prev, error: errorText(err, 'Usage') } : { status: 'error', report: null, error: errorText(err, 'Usage') },
          )
        })
    }
    read()

    let timer: ReturnType<typeof setTimeout> | null = null
    const unsubscribe = subscribeEvents((e) => {
      if (e.type === 'usage.recorded') {
        if (!timer) {
          timer = setTimeout(() => {
            timer = null
            read()
          }, USAGE_COALESCE_MS)
        }
      } else if (e.type === 'server.resync') {
        read()
      }
    }, ['usage'])
    return () => {
      if (timer) clearTimeout(timer)
      unsubscribe()
    }
  }, [period, includeStub, reloads])

  const setPeriod = useCallback((p: UsagePeriod): void => setPeriodState(p), [])
  const setIncludeStub = useCallback((v: boolean): void => setIncludeStubState(v), [])
  const reload = useCallback((): void => setReloads((n) => n + 1), [])

  return { ...state, period, includeStub, setPeriod, setIncludeStub, reload }
}

// ---------------------------------------------------------------- connectors health

export interface ConnectorsState {
  status: 'loading' | 'ready' | 'error'
  data: ConnectorsStatus | null
  error: string | null
}
export interface Connectors extends ConnectorsState {
  reload: () => void
}

/** How often the connectors panel re-reads while mounted (the status route is cached server-side). */
const CONNECTORS_POLL_MS = 30000

/** Each provider's sign-in, health and quota. Served app: GET /api/connectors/status, re-read on a
 *  usage event and on a slow poll; a failed first read is an error, never a sample provider. Vite
 *  dev / tests: the sample status, synchronously. */
export function useConnectors(): Connectors {
  const [reloads, setReloads] = useState(0)
  const [state, setState] = useState<ConnectorsState>(() =>
    LIVE ? { status: 'loading', data: null, error: null } : { status: 'ready', data: mockConnectors, error: null },
  )
  const asked = useRef(0)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    if (!LIVE) {
      setState({ status: 'ready', data: mockConnectors, error: null })
      return
    }
    const my = ++asked.current
    const current = (): boolean => mounted.current && my === asked.current
    setState((prev) => (prev.data ? prev : { status: 'loading', data: null, error: null }))
    const read = (): void => {
      fetchConnectors()
        .then((data) => {
          if (current()) setState({ status: 'ready', data, error: null })
        })
        .catch((err: unknown) => {
          if (!current()) return
          setState((prev) =>
            prev.data ? { ...prev, error: errorText(err, 'The connectors') } : { status: 'error', data: null, error: errorText(err, 'The connectors') },
          )
        })
    }
    read()
    const poll = setInterval(read, CONNECTORS_POLL_MS)
    const unsubscribe = subscribeEvents((e) => {
      if (e.type === 'usage.recorded' || e.type === 'server.resync') read()
    }, ['usage'])
    return () => {
      clearInterval(poll)
      unsubscribe()
    }
  }, [reloads])

  const reload = useCallback((): void => setReloads((n) => n + 1), [])
  return { ...state, reload }
}
