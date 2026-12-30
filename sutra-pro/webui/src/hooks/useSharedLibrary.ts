import { useCallback, useEffect, useState } from 'react'
import { fetchSharedStatus, syncSharedLibrary } from '../api/sharedLibrary'
import type { SharedStatus } from '../api/sharedLibrary'

export type SharedState =
  | { status: 'loading' }
  | { status: 'ready'; data: SharedStatus }
  | { status: 'error' }

/** The library that everyone who uses Sutra shares, as this computer knows it: GET /api/shared-library. It is one for the whole app, so any team
 *  may ask (`dept`); nothing is read before there is one. `sync()` posts /api/shared-library/sync and puts its answer in place of the status;
 *  `failed` says that the last look had no answer, and the status is then the one of before. */
export function useSharedLibrary(dept: string): SharedState & { sync: () => Promise<void>; syncing: boolean; failed: boolean; reload: () => void } {
  const [state, setState] = useState<SharedState>({ status: 'loading' })
  const [syncing, setSyncing] = useState(false)
  const [failed, setFailed] = useState(false)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!dept) return
    let alive = true
    setState((prev) => (prev.status === 'ready' ? prev : { status: 'loading' }))
    fetchSharedStatus(dept)
      .then((data) => {
        if (alive) setState({ status: 'ready', data })
      })
      .catch(() => {
        if (alive) setState((prev) => (prev.status === 'ready' ? prev : { status: 'error' }))
      })
    return () => {
      alive = false
    }
  }, [dept, tick])

  const sync = useCallback(async () => {
    setSyncing(true)
    try {
      const data = await syncSharedLibrary(dept)
      setState({ status: 'ready', data })
      setFailed(false)
    } catch {
      setFailed(true)
    } finally {
      setSyncing(false)
    }
  }, [dept])

  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { ...state, sync, syncing, failed, reload }
}
