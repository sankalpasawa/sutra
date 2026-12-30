/** The Library's address: `?tab=templates|skills|artifacts[&team=][&q=][&origin=builtin|agent][&standing=][&kind=][&entry=<name>@<version>[&family=]][&read=1][&page=][&size=]`.
 *  An entry opens beside the list: a template or a skill by its name and version, a result by its run. `read=1` shows a skill's text. `team` and `kind` choose results.
 *  `?tab=catalog` is the Artifacts tab's old name (D879): it is still read, and the screen rewrites the address.
 *  Pure helpers; the page and the size belong to `usePagedList` (mode 'url'), which keeps the keys here in front of its own. */
import type { OriginFilter, SkillStatus } from '../../api/libraryItems'

export type LibraryTab = 'templates' | 'skills' | 'artifacts'

export const LIBRARY_TABS: ReadonlyArray<{ key: LibraryTab; label: string }> = [
  { key: 'templates', label: 'Templates' },
  { key: 'skills', label: 'Skills' },
  { key: 'artifacts', label: 'Results' },
]

/** The search text is sent after this many ms of silence. */
export const SEARCH_DELAY_MS = 300
export const SEARCH_MAX = 300

export const isLibraryTab = (v: string | null): v is LibraryTab => LIBRARY_TABS.some((t) => t.key === v)

/** The Artifacts tab's name before D879. An address that still says it opens Artifacts. */
export const OLD_ARTIFACTS_TAB = 'catalog'

/** The open tab; an absent value is Templates, an unknown one is Templates too (the screen then replaces the address). */
export const tabOf = (params: URLSearchParams): LibraryTab => {
  const v = params.get('tab')
  return isLibraryTab(v) ? v : v === OLD_ARTIFACTS_TAB ? 'artifacts' : 'templates'
}

export const originFilterOf = (params: URLSearchParams): OriginFilter => {
  const v = params.get('origin')
  return v === 'builtin' || v === 'agent' ? v : 'all'
}

export const standingOf = (params: URLSearchParams): SkillStatus | '' => {
  const v = params.get('standing')
  return v === 'proven' || v === 'provisional' || v === 'dropped' ? v : ''
}

export const queryOf = (params: URLSearchParams): string => (params.get('q') ?? '').trim().slice(0, SEARCH_MAX)

/** A template or a skill the address names to show and select: its name and, when the address says it, its version (`prd-problem@2`: the engine's own
 *  `name@N`, as a step's story writes the library entries it used). */
export interface LibraryEntry {
  name: string
  version: number | null
}

/** The address's `entry` for a name and a version ('2', 2, or none): `prd-problem@2`, or the bare name when the version is not a whole number. */
export function libraryEntry(name: string, version?: string | number | null): string {
  return /^\d+$/.test(String(version ?? '')) ? `${name}@${version}` : name
}

/** The entry the address names, or null when it names none. A trailing `@<digits>` is the version; any other `@` stays in the name. */
export function entryOf(params: URLSearchParams): LibraryEntry | null {
  const raw = (params.get('entry') ?? '').trim().slice(0, SEARCH_MAX)
  if (!raw) return null
  const m = /^(.+)@(\d+)$/.exec(raw)
  return m ? { name: m[1], version: Number(m[2]) } : { name: raw, version: null }
}

export interface LibraryAddress {
  tab: LibraryTab
  team?: string
  q?: string
  origin?: OriginFilter
  standing?: SkillStatus | ''
  /** Results only: the kind of what was made, in the words of its record. */
  kind?: string
  entry?: string
  /** D805: which template the entry is when two share its name (the card's `family`); only beside an entry. */
  family?: string
  /** The text of the skill the entry names is open. */
  read?: boolean
  size?: string | null
}

/** The address params in their one order (`tab, team, q, origin, standing, kind, entry, family, read, size`); empty values are left out and `page` is never carried:
 *  a change of tab, filter or search starts at page 1. */
export function libraryParams(a: LibraryAddress): URLSearchParams {
  const p = new URLSearchParams()
  p.set('tab', a.tab)
  if (a.team) p.set('team', a.team)
  if (a.q) p.set('q', a.q)
  if (a.origin && a.origin !== 'all') p.set('origin', a.origin)
  if (a.standing) p.set('standing', a.standing)
  if (a.kind) p.set('kind', a.kind)
  if (a.entry) p.set('entry', a.entry)
  if (a.entry && a.family) p.set('family', a.family)
  if (a.entry && a.read) p.set('read', '1')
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
    standing: standingOf(params),
    kind: params.get('kind') || undefined,
    entry: params.get('entry') || undefined,
    family: params.get('family') || undefined,
    read: params.get('read') === '1',
    size: params.get('size'),
  }
}

/** Which template the address names beside its entry (`library/<artifact>/<section>/<slug>`), or null. */
export const familyOf = (params: URLSearchParams): string | null => {
  const v = (params.get('family') ?? '').trim()
  return /^library\/[A-Za-z0-9_./-]{1,280}$/.test(v) && !v.includes('..') ? v : null
}
