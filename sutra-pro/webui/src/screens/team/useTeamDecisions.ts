import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../../api/client'
import { fetchProjectAudit, fetchProjectSnapshot, deptOf } from '../../api/project'
import type { AuditRow, ProjectRow } from '../../api/project'
import { decisionRows } from '../project/decisions'
import type { DecisionsFeed } from '../project/LiveLineButton'

/** The most audit rows one read gives (nodes_store.py clamps `limit` to 500). */
const PAGE = 500
/** Reads of the audit past which the feed stops (a project of 5,000 rows): the newest moments are in the last reads, so it reads on to the end. */
const MAX_READS = 40

/** The newest project whose plan has a step in this team: `GET /api/projects` lists newest first, each with its frozen cap table
 *  (`caps.plan[].dept`). Null when none of the newest page has one. */
async function projectOfTeam(dept: string): Promise<ProjectRow | null> {
  const rows = await api.get<ProjectRow[]>('/api/projects')
  return (Array.isArray(rows) ? rows : []).find((r) => deptOf({ caps: r.caps ?? {} }) === dept) ?? null
}

async function readAudit(id: string): Promise<AuditRow[]> {
  let rows: AuditRow[] = []
  for (let i = 0; i < MAX_READS; i += 1) {
    const got = await fetchProjectAudit(id, rows.length > 0 ? rows[rows.length - 1].seq : 0, PAGE)
    if (!Array.isArray(got) || got.length === 0) break
    rows = rows.concat(got)
    if (got.length < PAGE) break
  }
  return rows
}

/** "Decisions so far" for a team's page: the moments of the newest plan that ran in the team (the project page's own feed, decisions.ts).
 *  Nothing is read until `load` runs (the owner opens the line); each open reads again, so what changed since shows. */
export function useTeamDecisions(dept: string): { feed: DecisionsFeed; load: () => void } {
  const [feed, setFeed] = useState<DecisionsFeed>({ status: 'none' })
  const alive = useRef(true)
  const turn = useRef(0)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const load = useCallback(() => {
    const mine = ++turn.current
    setFeed((f) => (f.status === 'ready' ? f : { status: 'loading' }))
    projectOfTeam(dept)
      .then(async (project) => {
        if (!project) return { status: 'none' } as DecisionsFeed
        const [snapshot, audit] = await Promise.all([fetchProjectSnapshot(project.id), readAudit(project.id)])
        return { status: 'ready', rows: decisionRows(audit, snapshot.nodes, snapshot.project) } as DecisionsFeed
      })
      .then((next) => alive.current && mine === turn.current && setFeed(next))
      .catch(() => alive.current && mine === turn.current && setFeed({ status: 'error', message: 'What changed could not be read. Try again.' }))
  }, [dept])
  return { feed, load }
}
