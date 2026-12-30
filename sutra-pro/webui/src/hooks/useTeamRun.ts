import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/client'
import { subscribeEvents } from '../api/events'
import { fetchArtifacts, fetchDepartment, fetchTeamState } from '../api/teamRun'
import type { ArtifactList, ChatRow, TeamState } from '../api/teamRun'
import { fetchRunMap } from '../api/runMap'
import { fetchWorked } from '../api/runPanels'
import type { RunMap } from '../api/runMap'
import type { DepartmentWire } from '../api/orgTeams'
import { DEPT_ID_RE } from '../api/teams'

/** Refetch on any of these frames, coalesced (the frames carry no reliable team id, so any of them may be this team's). */
const REFRESH_ON: ReadonlySet<string> = new Set([
  'task.updated',
  'atom.updated',
  'node.updated',
  'chat.message',
  'agent.session',
  'needs_you.changed',
  'server.resync',
])
const TOPICS = ['task', 'atom', 'node', 'chat', 'agent', 'needs_you', 'server']
export const COALESCE_MS = 400
/** The safety poll: quick while the run is running, slow otherwise, none for a saved run. */
export const HEARTBEAT_RUNNING_MS = 2000
export const HEARTBEAT_IDLE_MS = 15000
/** How long a run that was told to go on may take to say that it does, and how long the question that was just answered may still stand in its record. */
export const COMING_MS = 45_000
const TAKEN_MS = 15_000

export type TeamRunRead =
  | { status: 'loading' }
  /** The team exists but has no run (or, with `run`, no such saved run): the engine answered 404 "no such run". */
  | { status: 'empty' }
  | { status: 'error'; error: unknown }
  | { status: 'ready'; state: TeamState; chat: ChatRow[] }

export interface UseTeamRun {
  read: TeamRunRead
  /** Read again now. What is shown stays until the answer is there. */
  reload: () => void
  /** The run was told to go on, and `coming` is true until it works again. The engine has no run to show in between, or one that has written nothing yet:
   *  with `keeps` the last state stays on the page until the new record is there. */
  expect: (keeps?: boolean) => void
  coming: boolean
}

const questionIn = (s: TeamState | null): string => (s?.paused ? JSON.stringify(s.paused) : '')

/** The run of one team, read from `GET /api/state?dept=<d>&since=<n>[&run=<r>]`. `since` is the number of chat rows already held:
 *  the first read asks for 0 and every later read only for the rows after those, which the hook adds to its own copy. A copy that
 *  no longer adds up to the run's `total` (the run started over) is dropped and read again whole. Re-read on the stream frames above
 *  and on a heartbeat, a quick one also while a task that is `open` has written nothing yet. It never shows a sample: until the first read lands the
 *  page stays on `loading`. */
export function useTeamRun(deptId: string, runId?: string, open = false): UseTeamRun {
  const [read, setRead] = useState<TeamRunRead>({ status: 'loading' })
  const [tick, setTick] = useState(0)
  const [coming, setComing] = useState(false)
  const until = useRef(0)
  const kept = useRef(false)
  const shown = useRef('')
  const last = useRef<TeamState | null>(null)
  const before = useRef<TeamState | null>(null)
  const reload = useCallback(() => setTick((t) => t + 1), [])
  const expect = useCallback((keeps = false) => {
    kept.current = keeps
    until.current = Date.now() + COMING_MS
    before.current = last.current
    setComing(true)
    setTick((t) => t + 1)
  }, [])

  useEffect(() => {
    const key = `${deptId} ${runId ?? ''}`
    if (shown.current !== key) {
      shown.current = key
      until.current = 0
      last.current = null
      setComing(false)
      setRead({ status: 'loading' })
    }
    const waits = (): boolean => Date.now() < until.current
    let alive = true
    let held: ChatRow[] = []
    let inflight = false
    let again = false
    let coalesce: ReturnType<typeof setTimeout> | null = null
    let beat: ReturnType<typeof setTimeout> | null = null
    let status = ''

    const schedule = (): void => {
      if (beat !== null) clearTimeout(beat)
      beat = null
      if (!alive || runId) return
      beat = setTimeout(load, status === 'running' || open || waits() ? HEARTBEAT_RUNNING_MS : HEARTBEAT_IDLE_MS)
    }

    async function load(): Promise<void> {
      if (inflight) {
        again = true
        return
      }
      inflight = true
      try {
        const since = held.length
        const got = await fetchTeamState(deptId, since, runId)
        if (!alive) return
        held = [...held.slice(0, since), ...got.rows]
        status = got.state.status
        if (got.state.total !== held.length && since > 0) {
          held = [] // not the run we held: read it whole
          again = true
        } else if (got.state.total > 0 || status === 'running' || !kept.current || !waits()) {
          last.current = got.state
          // the question that was just answered is no news: the engine has not taken the answer yet. Another end than the one before is
          const old = questionIn(got.state) === questionIn(before.current) && until.current - Date.now() > COMING_MS - TAKEN_MS
          const over = got.state.outcome !== '' && got.state.outcome !== before.current?.outcome
          if (status === 'running' || (got.state.paused ? !old : over)) until.current = 0
          if (!waits()) setComing(false)
          setRead({ status: 'ready', state: got.state, chat: held })
        }
      } catch (err) {
        if (!alive) return
        if (err instanceof ApiError && err.status === 404) {
          held = []
          status = ''
          if (!waits()) {
            setComing(false)
            setRead({ status: 'empty' })
          }
        } else {
          // a failed refresh keeps what is shown; only a first read turns into an error
          setRead((prev) => (prev.status === 'ready' ? prev : { status: 'error', error: err }))
        }
      } finally {
        inflight = false
      }
      if (!alive) return
      if (again) {
        again = false
        void load()
        return
      }
      schedule()
    }

    const invalidate = (): void => {
      if (coalesce !== null) return
      coalesce = setTimeout(() => {
        coalesce = null
        void load()
      }, COALESCE_MS)
    }

    void load()
    const unsubscribe = subscribeEvents((e) => {
      if (REFRESH_ON.has(e.type)) invalidate()
    }, TOPICS)

    return () => {
      alive = false
      if (coalesce !== null) clearTimeout(coalesce)
      if (beat !== null) clearTimeout(beat)
      unsubscribe()
    }
  }, [deptId, runId, open, tick])

  return { read, reload, expect, coming }
}

export type TeamDeptRead =
  | { status: 'loading' }
  /** The id is not a team id, or the server has no such team (404): "No team called ...". */
  | { status: 'missing' }
  | { status: 'error'; error: unknown }
  | { status: 'ready'; dept: DepartmentWire }

/** The team itself, read from `GET /api/departments/<d>`: its name, its chat session, its live task. An id that cannot be a team id
 *  is `missing` without a request. */
export function useTeamDept(deptId: string | undefined): { read: TeamDeptRead; reload: () => void } {
  const valid = typeof deptId === 'string' && DEPT_ID_RE.test(deptId)
  const [read, setRead] = useState<TeamDeptRead>({ status: valid ? 'loading' : 'missing' })
  const [tick, setTick] = useState(0)
  const reload = useCallback(() => setTick((t) => t + 1), [])

  useEffect(() => {
    if (!valid || !deptId) {
      setRead({ status: 'missing' })
      return
    }
    setRead((prev) => (prev.status === 'ready' && prev.dept.id === deptId ? prev : { status: 'loading' }))
    let alive = true
    fetchDepartment(deptId)
      .then((dept) => alive && setRead({ status: 'ready', dept }))
      .catch((err: unknown) => {
        if (!alive) return
        if (err instanceof ApiError && err.status === 404) setRead({ status: 'missing' })
        // a failed second read keeps the team that is shown
        else setRead((prev) => (prev.status === 'ready' ? prev : { status: 'error', error: err }))
      })
    return () => {
      alive = false
    }
  }, [deptId, valid, tick])

  return { read, reload }
}

/** Asks at the start and after every change of `key`, one at a time: what changes while an answer is on its way is asked for once more when it is here. So a slow
 *  answer is used and not thrown away, and a busy run asks no faster than the server can answer. Another subject (`of`) begins at once; `mine` says whether the
 *  answer is still about the one that is shown. */
function useOneByOne(ask: (mine: () => boolean) => Promise<void>, of: string, key: string): void {
  const flight = useRef<{ of: string; again: boolean } | null>(null)
  const how = useRef(ask)
  how.current = ask
  useEffect(() => {
    if (flight.current?.of === of) {
      flight.current.again = true
      return
    }
    const start = (): void => {
      const me = (flight.current = { of, again: false })
      const mine = (): boolean => flight.current === me
      void how.current(mine).then(() => {
        if (!mine()) return
        flight.current = null
        if (me.again) start()
      })
    }
    start()
  }, [of, key])
  useEffect(() => () => void (flight.current = null), [])
}

export interface ArtifactsRead {
  list: ArtifactList | null
  /** The last read failed (the list shown, if any, is the last good one). */
  failed: boolean
}

/** What the team made: `GET /api/artifacts?dept=[&run=]`, read when the tab opens and again whenever `key` changes (the page passes
 *  a key built from the run's message count, status and versions, so it moves exactly when the run produced something). */
export function useArtifacts(deptId: string, runId: string | undefined, key: string): ArtifactsRead {
  const run = `${deptId} ${runId ?? ''}`
  const [read, setRead] = useState<ArtifactsRead & { run: string }>({ run, list: null, failed: false })
  useOneByOne(
    (mine) =>
      fetchArtifacts(deptId, runId).then(
        (list) => {
          if (mine()) setRead({ run, list, failed: false })
        },
        () => {
          if (mine()) setRead((prev) => ({ run, list: prev.run === run ? prev.list : null, failed: true }))
        },
      ),
    run,
    key,
  )
  return read.run === run ? read : { list: null, failed: false }
}

export interface RunMapRead {
  map: RunMap | null
  /** Why there is no map, in plain words; '' while it is read or when there is one. */
  error: string
  reload: () => void
}
const NO_MAP = 'What it recorded about its workflows did not arrive. Sutra tries again by itself.'

/** The recorded map of the run (`GET /api/map`), read again whenever `key` changes. A failed read keeps the last good map of the same run. */
export function useRunMap(deptId: string, runId: string | undefined, key: string): RunMapRead {
  const run = `${deptId} ${runId ?? ''}`
  const [read, setRead] = useState<Omit<RunMapRead, 'reload'> & { run: string }>({ run, map: null, error: '' })
  const [tick, setTick] = useState(0)
  const [failed, setFailed] = useState(0)
  useOneByOne(
    async (mine) => {
      const map = await fetchRunMap(deptId, runId).catch(() => null)
      if (!mine()) return
      if (map) return setRead({ run, map, error: '' })
      setRead((prev) => (prev.run === run && prev.map ? prev : { run, map: null, error: NO_MAP }))
      setFailed((n) => n + 1)
    },
    run,
    `${key}|${tick}`,
  )
  useEffect(() => {
    if (failed === 0) return
    const again = setTimeout(() => setTick((t) => t + 1), HEARTBEAT_IDLE_MS)
    return () => clearTimeout(again)
  }, [failed])
  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { ...(read.run === run ? read : { map: null, error: '' }), reload }
}

/** How long the team worked on the run `runId` (seconds): asked again whenever `key` changes (it begins, waits for you, stops), and counted on from an answer that was given while it
 *  worked. So the last number stays until the end is counted, and the time that it waited for you is never added. `now` stands still while it does not work. Null until somebody knows. */
export function useWorked(deptId: string, runId: string, key: string, working: boolean, now: number): number | null {
  const [had, setHad] = useState<{ run: string; seconds: number; at: number; on: boolean } | null>(null)
  useEffect(() => {
    if (!runId) return
    let alive = true
    fetchWorked(deptId, runId).then(
      (seconds) => alive && setHad(seconds === null ? null : { run: runId, seconds, at: Date.now() / 1000, on: working }),
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [deptId, runId, key, working])
  return had?.run === runId ? had.seconds + (had.on ? Math.max(0, now - had.at) : 0) : null
}
