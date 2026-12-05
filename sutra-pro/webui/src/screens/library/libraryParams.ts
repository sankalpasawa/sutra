/** The Library's address: `?tab=templates|skills|catalog|rules[&team=][&q=][&origin=builtin|agent][&page=][&size=]`.
 *  Pure helpers; the page and the size belong to `usePagedList` (mode 'url'), which keeps the keys here in front of its own. */
import type { OriginFilter } from '../../api/libraryItems'

export type LibraryTab = 'templates' | 'skills' | 'catalog' | 'rules'

export const LIBRARY_TABS: ReadonlyArray<{ key: LibraryTab; label: string }> = [
  { key: 'templates', label: 'Templates' },
  { key: 'skills', label: 'Skills' },
  { key: 'catalog', label: 'Catalog' },
  { key: 'rules', label: 'Rules' },
]

/** The search text is sent after this many ms of silence. */
export const SEARCH_DELAY_MS = 300
export const SEARCH_MAX = 300

export const isLibraryTab = (v: string | null): v is LibraryTab => LIBRARY_TABS.some((t) => t.key === v)

/** The open tab; an absent value is Templates, an unknown one is Templates too (the screen then replaces the address). */
export const tabOf = (params: URLSearchParams): LibraryTab => {
  const v = params.get('tab')
  return isLibraryTab(v) ? v : 'templates'
}

export const originFilterOf = (params: URLSearchParams): OriginFilter => {
  const v = params.get('origin')
  return v === 'builtin' || v === 'agent' ? v : 'all'
}

export const queryOf = (params: URLSearchParams): string => (params.get('q') ?? '').trim().slice(0, SEARCH_MAX)

export interface LibraryAddress {
  tab: LibraryTab
  team?: string
  q?: string
  origin?: OriginFilter
  size?: string | null
}

/** The address params in their one order (`tab, team, q, origin, size`); empty values are left out and `page` is never carried:
 *  a change of tab, filter or search starts at page 1. */
export function libraryParams(a: LibraryAddress): URLSearchParams {
  const p = new URLSearchParams()
  p.set('tab', a.tab)
  if (a.team) p.set('team', a.team)
  if (a.q) p.set('q', a.q)
  if (a.origin && a.origin !== 'all') p.set('origin', a.origin)
  if (a.size) p.set('size', a.size)
  return p
}

/** What the address says now, as a `LibraryAddress` (the starting point of every change). */
export function addressOf(params: URLSearchParams): LibraryAddress {
  return {
    tab: tabOf(params),
    team: params.get('team') ?? undefined,
    q: queryOf(params) || undefined,
    origin: originFilterOf(params),
    size: params.get('size'),
  }
}
