import { useEffect, useState } from 'react'
import { api } from '../api/client'

/** How far back the newest finished run is looked for. */
const RECENT_TASKS = 100
/** A run that ended with its work kept; a stopped or crashed run may have made nothing. */
const FINISHED: ReadonlySet<string> = new Set(['done', 'done_with_open_items'])

/** The teams of the newest finished runs, newest first, each once. */
export function recentTeams(raw: unknown): string[] {
  const rows = Array.isArray(raw) ? raw : []
  const ids = rows
    .filter((r): r is { dept_id: string; status: string } => r !== null && typeof r === 'object' && typeof r.dept_id === 'string' && FINISHED.has(r.status))
    .map((r) => r.dept_id)
  return [...new Set(ids)]
}

/** D883: GET /api/tasks (newest first), read once, and only while `wanted` (the address names no team). null: still out. A read that fails
 *  is an empty list, so the page falls back to the first team. It is not read again: a run that ends later must not move the page. */
export function useRecentTeams(wanted: boolean): string[] | null {
  const [ids, setIds] = useState<string[] | null>(null)
  const ask = wanted && ids === null
  useEffect(() => {
    if (!ask) return
    let alive = true
    api
      .get<unknown>(`/api/tasks?limit=${RECENT_TASKS}`)
      .then((raw) => alive && setIds(recentTeams(raw)))
      .catch(() => alive && setIds([]))
    return () => {
      alive = false
    }
  }, [ask])
  return ids
}
