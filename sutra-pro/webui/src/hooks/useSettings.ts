import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useOwnProjects } from './useOwnProjects'
import { fetchConnectors } from '../api/connectors'
import { fetchLimits, limitNews } from '../api/limits'
import { fetchModels } from '../api/models'
import { fetchNotes } from '../api/notes'
import { fetchAttentionPrefs } from '../api/notices'
import { fetchRecurring } from '../api/recurring'
import { fetchWorkdir } from '../api/workdir'
import type { ConnectorDetail } from '../api/connectors'
import type { LimitNews, LimitsState } from '../api/limits'
import type { ModelsData } from '../api/models'
import type { NotesData } from '../api/notes'
import type { AttentionPrefs } from '../api/notices'
import type { RecurringTask, Team } from '../api/recurring'
import type { Workdir } from '../api/workdir'
import { fetchEngineSettings } from '../api/engineSettings'
import type { EngineSettings } from '../api/engineSettings'
import { fetchUpdateSetting } from '../api/updates'
import type { UpdateSetting } from '../api/updates'

/* ------------------------------------------------------------------ one "Try again" for a page */

const failed = new Set<() => void>()

/** A read of this page that failed, as long as `on`: `again` reads it once more when any "Try again" of the page is pressed. */
export function useFailed(on: boolean, again: () => void): void {
  const ref = useRef(again)
  ref.current = again
  useEffect(() => {
    if (!on) return
    const read = (): void => ref.current()
    failed.add(read)
    return () => void failed.delete(read)
  }, [on])
}

/** Read again everything on the page that could not be read. */
export const readFailed = (): void => [...failed].forEach((again) => again())

/* ------------------------------------------------------------------ one live read */

export type Loaded<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; error: unknown }

export interface LiveData<T> {
  state: Loaded<T>
  /** Show what a write answered (what the server now holds). */
  replace: (data: T) => void
  /** Read again. A failed re-read keeps what is shown; a failed first read is the error state. */
  reload: () => Promise<void>
}

/** One settings read: loading, then the server's answer, or an error with nothing shown — never sample data. `key` names
 *  what is read (the Engine group's scope): a new key reads again. */
export function useLiveData<T>(load: () => Promise<T>, key = ''): LiveData<T> {
  const [state, setState] = useState<Loaded<T>>({ status: 'loading' })
  const loadRef = useRef(load)
  loadRef.current = load
  const alive = useRef(true)
  const turn = useRef(0) // what a write answered is newer than a read that was still out

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  useEffect(() => {
    let current = true
    setState({ status: 'loading' })
    loadRef
      .current()
      .then((data) => {
        if (current) setState({ status: 'ready', data })
      })
      .catch((error: unknown) => {
        if (current) setState({ status: 'error', error })
      })
    return () => {
      current = false
    }
  }, [key])

  const replace = useCallback((data: T) => {
    turn.current++
    setState({ status: 'ready', data })
  }, [])
  const reload = useCallback(async () => {
    const my = ++turn.current
    try {
      const data = await loadRef.current()
      if (alive.current && my === turn.current) setState({ status: 'ready', data })
    } catch (error) {
      if (alive.current) setState((prev) => (prev.status === 'ready' ? prev : { status: 'error', error }))
    }
  }, [])

  useFailed(state.status === 'error', () => void reload())
  return { state, replace, reload }
}

/* ------------------------------------------------------------------ one write */

export interface WriteNote {
  tone: 'ok' | 'error' | 'info'
  text: string
  /** which control the line belongs to, when a group has several. */
  target?: string
}

export interface Writer {
  busy: boolean
  note: WriteNote | null
  /** Run one write: busy while it runs, then `done`'s sentence, or `refused`'s for the error. Resolves true when the write
   *  went through. */
  run: <T>(op: () => Promise<T>, done: (answer: T) => string, refused: (err: unknown) => string, target?: string) => Promise<boolean>
  /** Show a line without a request (a refusal checked before sending). */
  say: (tone: WriteNote['tone'], text: string, target?: string) => void
}

export function useWriter(): Writer {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<WriteNote | null>(null)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const run = useCallback(
    async <T>(op: () => Promise<T>, done: (answer: T) => string, refused: (err: unknown) => string, target?: string): Promise<boolean> => {
      setBusy(true)
      setNote(null)
      try {
        const answer = await op()
        if (alive.current) setNote({ tone: 'ok', text: done(answer), target })
        return true
      } catch (err) {
        if (alive.current) setNote({ tone: 'error', text: refused(err), target })
        return false
      } finally {
        if (alive.current) setBusy(false)
      }
    },
    [],
  )
  const say = useCallback((tone: WriteNote['tone'], text: string, target?: string) => setNote({ tone, text, target }), [])
  return { busy, note, run, say }
}

/* ------------------------------------------------------------------ the groups' reads */

/** GET /api/connectors/policy + /api/connectors/models. */
export const useModels = (): LiveData<ModelsData> => useLiveData(fetchModels)

/** GET /api/connectors/workdir. */
export const useWorkdir = (): LiveData<Workdir> => useLiveData(fetchWorkdir)

/** GET /api/limits. */
export const useLimits = (): LiveData<LimitsState> => useLiveData(fetchLimits)

/** The limit that holds new work back, null while none does or nobody knows. It is read only when somebody `asks`. */
export function useHeld(asks: boolean): LimitNews | null {
  const { state } = useLiveData(async () => (asks ? limitNews(await fetchLimits()) : null), String(asks))
  return state.status === 'ready' && state.data?.waits ? state.data : null
}

/** GET /api/ops/attention. */
export const useAttentionPrefs = (): LiveData<AttentionPrefs> => useLiveData(fetchAttentionPrefs)

/** GET /api/recurring. */
export const useRecurring = (): LiveData<RecurringTask[]> => useLiveData(fetchRecurring)

/** The teams a standing task or a team's engine settings can belong to: id and name from the one shared team list
 *  (hooks/useTeamList.ts: GET /api/departments), so the page does not read it a second time. */
export function useTeams(): { state: Loaded<Team[]> } {
  const { status, error, teams, reload, nameOf } = useOwnProjects()
  useFailed(status === 'error', reload)
  const rows = useMemo(() => teams.map((t) => ({ id: t.id, name: nameOf(t) })), [teams, nameOf])
  return { state: status === 'ready' ? { status: 'ready', data: rows } : status === 'error' ? { status: 'error', error } : { status: 'loading' } }
}

/** GET /api/notes. */
export const useNotes = (): LiveData<NotesData> => useLiveData(fetchNotes)

/** GET /api/engine/settings[?dept=scope]; '' is every team. */
export const useEngineSettings = (scope: string): LiveData<EngineSettings> => useLiveData(() => fetchEngineSettings(scope), scope)

/** GET /api/connectors/status: the Connectors group's richer provider detail (quota windows + plan + health). */
export const useConnectors = (): LiveData<ConnectorDetail[]> => useLiveData(fetchConnectors)

/** GET /api/ops/update-setting: whether the app checks for updates by itself, and the last check. */
export const useUpdateSetting = (): LiveData<UpdateSetting> => useLiveData(fetchUpdateSetting)
