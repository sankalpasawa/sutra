import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../api/client'
import { LIVE } from '../api/config'
import { fetchCatalog, mapCatalog } from '../api/catalog'
import type { Catalog } from '../api/catalog'

export type CatalogState =
  | { status: 'loading' }
  | { status: 'ready'; catalog: Catalog }
  | { status: 'missing' }
  | { status: 'error' }

const mockCatalog = (): Catalog =>
  mapCatalog({
    schema: 'library/1',
    artifacts: [
      {
        id: 'j2-demo1/landing-page',
        run: 'j2-demo1',
        type: 'landing-page',
        label: 'Landing page',
        tag: 'PAGE',
        listing: {
          folder: 'site',
          files: [
            { path: 'index.html', bytes: 4200 },
            { path: 'styles.css', bytes: 1800 },
          ],
        },
        business: 'Acme coffee subscription',
        business_type: 'B2C',
        date: '2026-11-30',
        status: 'done',
        checks: { workflows: { done: 3, of: 3 }, done_when: { passed: 2, of: 2 } },
        file: 'site/',
        files: ['index.html', 'styles.css'],
        form: 'page',
        is_program: false,
      },
      {
        id: 'j2-demo2/csv-tidy',
        run: 'j2-demo2',
        type: 'csv-tidy',
        label: 'CSV tidy tool',
        tag: 'PROGRAM',
        listing: {
          folder: 'program',
          files: [
            { path: 'main.py', bytes: 2600 },
            { path: 'test_main.py', bytes: 1400 },
            { path: 'README.md', bytes: 900 },
            { path: 'sample.csv', bytes: 300 },
          ],
        },
        business: 'Acme ops',
        business_type: 'internal',
        date: '2026-11-28',
        status: 'done',
        checks: { workflows: { done: 4, of: 4 }, data_valid: true },
        file: 'program/',
        files: ['main.py', 'test_main.py', 'README.md', 'sample.csv'],
        form: 'program',
        is_program: true,
      },
    ],
  })

/** The Library catalog of a team's finished work (GET /api/catalog). Served app: loading, then
 *  ready; a 404 is 'missing' (no such team or no catalog), anything else 'error', with nothing shown
 *  (never sample work). Vite dev / tests: the mock, synchronously. */
export function useCatalog(deptId: string | null): CatalogState & { reload: () => void } {
  const [state, setState] = useState<CatalogState>(() =>
    LIVE || !deptId ? { status: deptId ? 'loading' : 'missing' } : { status: 'ready', catalog: mockCatalog() },
  )
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!LIVE) {
      setState(deptId ? { status: 'ready', catalog: mockCatalog() } : { status: 'missing' })
      return
    }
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
