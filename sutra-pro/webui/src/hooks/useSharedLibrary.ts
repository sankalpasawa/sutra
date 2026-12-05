import { useCallback, useEffect, useState } from 'react'
import { fetchSharedStatus, syncSharedLibrary } from '../api/sharedLibrary'
import type { SharedStatus } from '../api/sharedLibrary'

export type SharedState =
  | { status: 'loading' }
  | { status: 'ready'; data: SharedStatus }
  | { status: 'error' }

/** The central (Shared) library's status for a team (the library is one for the whole app, so the
 *  answer is the same for every team; `dept` is sent like on every engine route). Served app: GET
 *  /api/shared-library — loading, then ready, or error with nothing shown. `sync()` posts
 *  /api/shared-library/sync and replaces the status. */
export function useSharedLibrary(dept: string): SharedState & { sync: () => Promise<void>; syncing: boolean; reload: () => void } {
  const [state, setState] = useState<SharedState>({ status: 'loading' })
  const [syncing, setSyncing] = useState(false)
  const [tick, setTick] = useState(0)

  useEffect(() => {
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
    } catch {
      // keep the current line; the status itself carries the server's words when it can
      setState((prev) => prev)
    } finally {
      setSyncing(false)
    }
  }, [dept])

  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { ...state, sync, syncing, reload }
}
