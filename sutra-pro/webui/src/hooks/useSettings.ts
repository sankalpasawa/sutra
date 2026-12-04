import { useCallback, useEffect, useRef, useState } from 'react'
import { LIVE } from '../api/config'
import { getAppInfo, getProviders, getUsage } from '../data/source'
import { mockAppInfo, mockProviders, mockUsage } from '../data/mock'
import type { AppInfo, ProviderStatus, Usage } from '../api/types'
import {
  fetchAttentionPrefs,
  fetchConnectors,
  fetchLimits,
  fetchModels,
  fetchNotes,
  fetchRecurring,
  fetchTeams,
  fetchWorkdir,
  groupModels,
  mapAttentionPrefs,
  mapConnector,
  mapLimits,
  mapNotes,
  mapRecurring,
  mapTeams,
  mapWorkdir,
} from '../api/settings'
import type { AttentionPrefs, ConnectorDetail, LimitsState, ModelsData, NotesData, RecurringTask, Team, Workdir } from '../api/settings'
import { fetchEngineSettings } from '../api/engineSettings'
import type { EngineSettings } from '../api/engineSettings'
import { fetchAppearance, mapAppearanceObject } from '../api/appearance'
import type { Appearance } from '../api/appearance'
import { fetchUpdateSetting, mapSetting } from '../api/updates'
import type { UpdateSetting } from '../api/updates'
import {
  mockAppearance,
  mockAttention,
  mockConnectors,
  mockEngineSettings,
  mockLimits,
  mockModels,
  mockNotes,
  mockPolicy,
  mockRecurring,
  mockTeams,
  mockUpdateSetting,
  mockWorkdir,
} from '../data/settingsMock'

/* ------------------------------------------------------------------ one live read */

export type Loaded<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error' }

export interface LiveData<T> {
  state: Loaded<T>
  /** Show what a write answered (what the server now holds). */
  replace: (data: T) => void
  /** Read again. A failed re-read keeps what is shown; a failed first read is the error state. */
  reload: () => Promise<void>
}

/** One settings read. In the served app (LIVE): loading, then the server's answer, or an error with nothing shown —
 *  never sample data. In vite dev / tests: the mock, synchronously. `key` names what is read (the Engine group's
 *  scope): a new key reads again. */
export function useLiveData<T>(load: () => Promise<T>, mock: () => T, key = ''): LiveData<T> {
  const [state, setState] = useState<Loaded<T>>(() => (LIVE ? { status: 'loading' } : { status: 'ready', data: mock() }))
  const loadRef = useRef(load)
  loadRef.current = load
  const mockRef = useRef(mock)
  mockRef.current = mock
  const firstKey = useRef(key)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  useEffect(() => {
    if (!LIVE) {
      if (key !== firstKey.current) setState({ status: 'ready', data: mockRef.current() })
      return
    }
    let current = true
    setState({ status: 'loading' })
    loadRef
      .current()
      .then((data) => {
        if (current) setState({ status: 'ready', data })
      })
      .catch(() => {
        if (current) setState({ status: 'error' })
      })
    return () => {
      current = false
    }
  }, [key])

  const replace = useCallback((data: T) => setState({ status: 'ready', data }), [])
  const reload = useCallback(async () => {
    if (!LIVE) return
    try {
      const data = await loadRef.current()
      if (alive.current) setState({ status: 'ready', data })
    } catch {
      if (alive.current) setState((prev) => (prev.status === 'ready' ? prev : { status: 'error' }))
    }
  }, [])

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
  /** Run one write: busy while it runs, then `done`'s sentence, or `refused`'s for the error. Outside the served app
   *  nothing is sent and the line says so. Resolves true when the write went through. */
  run: <T>(op: () => Promise<T>, done: (answer: T) => string, refused: (err: unknown) => string, target?: string) => Promise<boolean>
  /** Show a line without a request (a refusal checked before sending). */
  say: (tone: WriteNote['tone'], text: string, target?: string) => void
}

export const PREVIEW_ONLY = 'Nothing was saved: this preview runs without the Sutra Pro server.'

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
      if (!LIVE) {
        setNote({ tone: 'info', text: PREVIEW_ONLY, target })
        return false
      }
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
export const useModels = (): LiveData<ModelsData> =>
  useLiveData(fetchModels, () => ({ policy: JSON.parse(JSON.stringify(mockPolicy)), models: groupModels(mockModels) }))

/** GET /api/connectors/workdir. */
export const useWorkdir = (): LiveData<Workdir> => useLiveData(fetchWorkdir, () => mapWorkdir(mockWorkdir))

/** GET /api/limits. */
export const useLimits = (): LiveData<LimitsState> => useLiveData(fetchLimits, () => mapLimits(mockLimits))

/** GET /api/ops/attention. */
export const useAttentionPrefs = (): LiveData<AttentionPrefs> => useLiveData(fetchAttentionPrefs, () => mapAttentionPrefs(mockAttention))

/** GET /api/recurring. */
export const useRecurring = (): LiveData<RecurringTask[]> => useLiveData(fetchRecurring, () => mapRecurring(mockRecurring))

/** GET /api/departments: the teams a standing task or a team's engine settings can belong to. */
export const useTeams = (): LiveData<Team[]> => useLiveData(fetchTeams, () => mapTeams(mockTeams))

/** GET /api/notes. */
export const useNotes = (): LiveData<NotesData> => useLiveData(fetchNotes, () => mapNotes(mockNotes))

/** GET /api/engine/settings[?dept=scope]; '' is every team. */
export const useEngineSettings = (scope: string): LiveData<EngineSettings> =>
  useLiveData(
    () => fetchEngineSettings(scope),
    () => mockEngineSettings(scope),
    scope,
  )

/** GET /api/connectors/status: the Connectors group's richer provider detail (quota windows + plan + health). */
export const useConnectors = (): LiveData<ConnectorDetail[]> => useLiveData(fetchConnectors, () => mockConnectors.map(mapConnector))

/** GET /api/appearance: the team avatar style (classic | illustrated). */
export const useAppearance = (): LiveData<Appearance> =>
  useLiveData(async () => ({ avatars: await fetchAppearance() }), () => mapAppearanceObject(mockAppearance))

/** GET /api/ops/update-setting: whether the app checks for updates by itself, and the last check. */
export const useUpdateSetting = (): LiveData<UpdateSetting> => useLiveData(fetchUpdateSetting, () => mapSetting(mockUpdateSetting))

/* ------------------------------------------------------------------ connectors, usage, about */

export interface SettingsData {
  /** null while loading, or when the read failed (`failed` says which). */
  providers: ProviderStatus[] | null
  usage: Usage | null
  appInfo: AppInfo | null
  failed: { providers: boolean; usage: boolean; appInfo: boolean }
}

const settled = <T>(s: Loaded<T>): T | null => (s.status === 'ready' ? s.data : null)

/** Settings & logs data: providers (install + sign-in + today), usage totals and rows, and the app's own
 *  version/data location — the real /api/connectors/status, /api/usage, /api/health + /api/config in the served app,
 *  the mock (synchronously) in vite dev / tests. A failed read is said, never filled in. */
export function useSettings(): SettingsData {
  const providers = useLiveData(getProviders, () => mockProviders)
  const usage = useLiveData(getUsage, () => mockUsage)
  const appInfo = useLiveData(getAppInfo, () => mockAppInfo)
  return {
    providers: settled(providers.state),
    usage: settled(usage.state),
    appInfo: settled(appInfo.state),
    failed: {
      providers: providers.state.status === 'error',
      usage: usage.state.status === 'error',
      appInfo: appInfo.state.status === 'error',
    },
  }
}
