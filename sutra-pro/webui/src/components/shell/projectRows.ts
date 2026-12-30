import type { Project } from '../../api/types'
import type { TeamRow } from '../../api/orgTeams'
import { projectRoute, teamRoute } from '../../lib/routes'
import type { State } from '../ui/Mark'
import { teamState } from './teamState'

/** A project as the sidebar and the Find window name it: the work of one team, or of several (a plan, id `prj_…`). */
export interface ProjectRow {
  id: string
  name: string
  state: State
  word: string
  to: string
}

const PLAN: Record<string, [State, string]> = {
  awaiting_approval: ['ask', 'Needs your answer'],
  planning: ['live', 'Being planned'],
  running: ['live', 'Being made'],
  reviewing: ['live', 'Being checked'],
  done: ['done', 'Done'],
  done_with_open_items: ['done', 'Done, with some things left open'],
  failed: ['bad', 'Did not finish'],
  stopped: ['stop', 'Stopped'],
}

/** Names that begin with the same this many letters look the same once they are cut in the sidebar. */
const ALIKE = 16
const TAIL = 12
/** The last words of a name that another name begins like: they stay in sight when it is cut. '' when no other does. */
export function tailOf(name: string, others: readonly string[]): string {
  if (name.length <= ALIKE + TAIL || !others.some((o) => o !== name && o.slice(0, ALIKE) === name.slice(0, ALIKE))) return ''
  const end = name.slice(-TAIL), word = end.search(/\s\S/)
  return word < 0 ? end : end.slice(word)
}

export const rowOfTeam = (t: TeamRow): ProjectRow => ({ id: t.id, name: t.name, state: teamState(t), word: t.word, to: teamRoute(t.id) })

export function rowOfPlan(p: Project): ProjectRow {
  const [state, word] = p.status === 'attention' && p.state !== 'awaiting_approval' ? (['stop', 'Paused'] as const) : (PLAN[p.state ?? ''] ?? (['next', 'Not started yet'] as const))
  return { id: p.id, name: p.name, state, word, to: projectRoute(p.id) }
}

/** The plans that have ended and still stand in the sidebar: the newest few, and only those that several teams worked on. The rest are on the Work page, because a plan cannot be archived. */
const ENDED = 5
export function shownPlans(plans: ReadonlyArray<Project>): ProjectRow[] {
  let ended = 0
  return plans.filter((p) => ['live', 'ask'].includes(rowOfPlan(p).state) || ((p.teams ?? 0) > 1 && (ended += 1) <= ENDED)).map(rowOfPlan)
}
