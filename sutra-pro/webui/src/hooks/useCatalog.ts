import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../api/client'
import { fetchCatalog } from '../api/catalog'
import type { Catalog } from '../api/catalog'

export type CatalogState =
  | { status: 'loading' }
  | { status: 'ready'; catalog: Catalog }
  | { status: 'missing' }
  | { status: 'error' }

/** The Library catalog of a team's finished work (GET /api/catalog). Served app: loading, then
 *  ready; a 404 is 'missing' (no such team or no catalog), anything else 'error', with nothing shown
 *  (never sample work). */
export function useCatalog(deptId: string | null): CatalogState & { reload: () => void } {
  const [state, setState] = useState<CatalogState>(() => ({ status: deptId ? 'loading' : 'missing' }))
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!deptId) {
      setState({ status: 'missing' })
      return
    }
    let alive = true
    setState({ status: 'loading' })
    fetchCatalog(deptId)
      .then((catalog) => {
        if (alive) setState({ status: 'ready', catalog })
      })
      .catch((err: unknown) => {
        if (!alive) return
        setState(err instanceof ApiError && err.status === 404 ? { status: 'missing' } : { status: 'error' })
      })
    return () => {
      alive = false
    }
  }, [deptId, tick])

  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { ...state, reload }
}
