import { useCallback, useEffect, useState } from 'react'
import { LIVE } from '../api/config'
import { fetchSharedStatus, mapStatus, syncSharedLibrary } from '../api/sharedLibrary'
import type { SharedStatus } from '../api/sharedLibrary'

export type SharedState =
  | { status: 'loading' }
  | { status: 'ready'; data: SharedStatus }
  | { status: 'error' }

/** A mock status so the vite-dev / test UI has the Shared library line without a backend. */
const mockStatus = (): SharedStatus =>
  mapStatus({
    schema: 'shared-library-status/1',
    connected: true,
    repo: 'github.com/acme/sutra-shared',
    last_synced: '2026-12-03T11:20:00Z',
    last_ok: '2026-12-03T11:20:00Z',
    commit: 'a1b2c3d',
    error: '',
    counts: { taken: 4, shared: 1, refused: 1 },
    items: [
      { kind: 'template', key: 'brief/intro/launch/v2', name: 'Launch brief', version: 2, author: 'mina', state: 'taken' },
      { kind: 'program', key: 'program/csv-tidy', name: 'csv-tidy', state: 'shared' },
      { kind: 'template', key: 'plan/steps/weekly/v1', name: 'Weekly plan', version: 1, author: 'raj', state: 'refused', why: 'A link was found in it.' },
    ],
  })

/** The central (Shared) library's status for a team (the library is one for the whole app, so the
 *  answer is the same for every team; `dept` is sent like on every engine route). Served app: GET
 *  /api/shared-library — loading, then ready, or error with nothing shown. `sync()` posts
 *  /api/shared-library/sync and replaces the status. Vite dev / tests: the mock, synchronously. */
export function useSharedLibrary(dept: string): SharedState & { sync: () => Promise<void>; syncing: boolean; reload: () => void } {
  const [state, setState] = useState<SharedState>(() => (LIVE ? { status: 'loading' } : { status: 'ready', data: mockStatus() }))
  const [syncing, setSyncing] = useState(false)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!LIVE) {
      setState({ status: 'ready', data: mockStatus() })
      return
    }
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
    if (!LIVE) return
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
