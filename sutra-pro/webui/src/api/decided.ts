/** What Decide for me answered for the owner, across every project: GET /api/decided?limit= -> {total, rows}
 *  (sutra_app/orchestrator/api/projects.py, NodeStore.decided_rows). A row is a `gate.decided` audit row written by the rule table, with
 *  its project's title; the words of an answer are the project page's own (`decidedList`, api/project.ts), so the two lists say the same
 *  thing. Newest first. The route exists only with the nodes feature: without it the read fails and the Start page draws nothing. */
import { api } from './client'
import { decidedList } from './project'
import type { AuditRow } from './project'

/** How many rows Start asks for: the list is a glance, the project page holds the whole history. */
export const DECIDED_LIMIT = 20

export interface DecidedItem {
  seq: number
  at: string
  /** The plan (`prj_...`) that asked. */
  projectId: string
  /** Its title; '' when it has none. */
  projectTitle: string
  decision: 'yes' | 'no'
  /** The rule's own words for the answer ("Read-only access, for this project only"). */
  why: string
}

export interface DecidedFeed {
  total: number
  rows: DecidedItem[]
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

/** Pure: the wire body -> the feed. A body that is not `{total, rows}` is an empty feed, never a sample row. */
export function decidedFeed(body: unknown): DecidedFeed {
  const raw = isObj(body) && Array.isArray(body.rows) ? body.rows.filter(isObj) : []
  const rows = raw as unknown as Array<AuditRow & { project_title?: string }>
  const bySeq = new Map(rows.map((r) => [r.seq, r]))
  const items = decidedList(rows).map((d) => {
    const row = bySeq.get(d.seq)
    return {
      seq: d.seq,
      at: d.at,
      projectId: typeof row?.project_id === 'string' ? row.project_id : '',
      projectTitle: typeof row?.project_title === 'string' ? row.project_title.trim() : '',
      decision: d.decision,
      why: d.why,
    }
  })
  // decidedList keeps oldest first for the project page; Start lists newest first, as the route sent them
  items.sort((a, b) => b.seq - a.seq)
  const total = isObj(body) && typeof body.total === 'number' && Number.isFinite(body.total) ? Math.max(0, Math.floor(body.total)) : items.length
  return { total: Math.max(total, items.length), rows: items }
}

export async function fetchDecided(limit: number = DECIDED_LIMIT): Promise<DecidedFeed> {
  return decidedFeed(await api.get<unknown>(`/api/decided?limit=${limit}`))
}
