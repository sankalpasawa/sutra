import { useMemo } from 'react'
import type { NeedsYouItem } from '../api/attention'
import { applyQuiet, fetchDepartments, mapTeamRows } from '../api/orgTeams'
import type { DepartmentWire, TeamRow } from '../api/orgTeams'
import { createFeed } from './feed'
import { needsFeed } from './useAttention'
import { useTeamQuiet } from './useTeamQuiet'

export type TeamListStatus = 'loading' | 'ready' | 'error'

export interface TeamListState {
  /** loading: the first read is out; error: the first read failed. */
  status: TeamListStatus
  teams: TeamRow[]
  /** Why the first read failed. */
  error?: unknown
  /** Read both lists again now. */
  reload: () => void
}

const NONE: TeamRow[] = []

/** GET /api/departments, read again on the frames that change a team's state or its open questions. */
const departmentsFeed = createFeed<DepartmentWire>({ read: fetchDepartments, events: ['node.updated', 'needs_you.changed', 'task.updated', 'chart.changed'] })

const reload = (): void => {
  departmentsFeed.reload()
  needsFeed.reload()
}

/** The rows of the last two lists: every part of the page that shows the teams has the very same ones. */
let made: { departments: readonly DepartmentWire[]; needs: readonly NeedsYouItem[]; teams: TeamRow[] } = { departments: [], needs: [], teams: [] }
function rowsOf(departments: readonly DepartmentWire[], needs: readonly NeedsYouItem[]): TeamRow[] {
  if (made.departments !== departments || made.needs !== needs) made = { departments, needs, teams: mapTeamRows(departments, needs) }
  return made.teams
}

/** Every team (the owner's "projects"), shared by the sidebar, the Agent Org cards, the Start picker, the Map and the team
 *  page: one read for all of them, one tone per team (api/orgTeams.ts teamTone). A team that is being made whose live run has had nothing
 *  active says Waiting, not "Being made", and its dot stands still (D611, D621): the verdict is the engine's, read once for every surface
 *  (`useTeamQuiet`: one `GET /api/state?dept=` per team being made, never one per surface or per row). A team that cannot be read keeps the word it has. */
export function useTeamList(): TeamListState {
  const { status: read, rows, error } = departmentsFeed.use(), needs = needsFeed.use()
  // a team without its open question would say something else for a moment; when the questions cannot be read, the teams stand without them
  const status = read === 'ready' && needs.status === 'loading' ? 'loading' : read
  const all = status === 'ready' ? rowsOf(rows, needs.rows) : NONE
  const quiet = useTeamQuiet(useMemo(() => all.filter((t) => t.tone === 'making').map((t) => t.id), [all]))
  const teams = useMemo(() => applyQuiet(all, quiet), [all, quiet])
  return useMemo(() => ({ status, teams, error, reload }), [status, teams, error])
}
