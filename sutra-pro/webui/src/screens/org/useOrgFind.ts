import { useMemo } from 'react'
import { useFind } from '../../hooks/useFind'
import type { FindChat } from '../../api/find'
import type { OrgGroup, OrgTeam } from './teams'

export interface OrgFind {
  query: string
  setQuery: (text: string) => void
  /** Why a team is among the hits when its name does not say it: "found in its work: ...". Null while nothing is looked for. */
  hits: ReadonlyMap<string, string> | null
  chats: readonly FindChat[]
}

/** Finds a team by its name, its purpose or its group at once, and by its work and its chats a moment later. */
export function useOrgFind(groups: readonly OrgGroup[]): OrgFind {
  const { query, setQuery, result: last, searching } = useFind(true)
  const result = searching ? null : last
  return useMemo(() => {
    const words = query.trim().toLowerCase()
    if (words === '') return { query, setQuery, hits: null, chats: [] }
    const hits = new Map<string, string>(), has = (s: string): boolean => s.toLowerCase().includes(words)
    for (const g of groups) for (const t of g.teams) if (has(t.name) || has(t.purpose) || has(g.name)) hits.set(t.id, '')
    for (const t of result?.teams ?? []) if (!hits.has(t.teamId)) hits.set(t.teamId, t.why)
    return { query, setQuery, hits, chats: result?.chats ?? [] }
  }, [groups, query, setQuery, result])
}

export const foundIn = (groups: readonly OrgGroup[], hits: OrgFind['hits']): OrgGroup[] =>
  hits ? groups.map((g) => ({ ...g, teams: g.teams.filter((t: OrgTeam) => hits.has(t.id)) })).filter((g) => g.teams.length > 0) : [...groups]
