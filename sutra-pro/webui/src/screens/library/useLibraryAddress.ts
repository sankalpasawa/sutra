import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { OriginFilter } from '../../api/libraryItems'
import { addressOf, libraryParams, originFilterOf, queryOf } from './libraryParams'
import type { LibraryTab } from './libraryParams'

export interface LibraryAddressState {
  params: URLSearchParams
  /** The settled search text in the address ('' when none). */
  q: string
  origin: OriginFilter
  /** Change the search or the origin: the page is dropped (a new list starts at page 1); the tab, the team and the size stay. */
  change: (next: { q?: string; origin?: OriginFilter }, replace: boolean) => void
  /** Open another tab: its search, origin, page and size are cleared; the team stays. */
  openTab: (tab: LibraryTab, replace?: boolean) => void
  /** Pick a team (Catalog, Rules): the search and the page are cleared. */
  pickTeam: (team: string) => void
}

/** The Library's address, read and written in one place (`?tab=&team=&q=&origin=&page=&size=`, see libraryParams.ts). */
export function useLibraryAddress(): LibraryAddressState {
  const [params, setParams] = useSearchParams()
  const change = useCallback(
    (next: { q?: string; origin?: OriginFilter }, replace: boolean): void => {
      const now = addressOf(params)
      setParams(
        libraryParams({ ...now, ...('q' in next ? { q: next.q || undefined } : {}), ...('origin' in next ? { origin: next.origin } : {}) }),
        { replace },
      )
    },
    [params, setParams],
  )
  const openTab = useCallback(
    (tab: LibraryTab, replace = false): void => setParams(libraryParams({ tab, team: params.get('team') ?? undefined }), { replace }),
    [params, setParams],
  )
  const pickTeam = useCallback(
    (team: string): void => setParams(libraryParams({ tab: addressOf(params).tab, team }), { replace: false }),
    [params, setParams],
  )
  return { params, q: queryOf(params), origin: originFilterOf(params), change, openTab, pickTeam }
}
