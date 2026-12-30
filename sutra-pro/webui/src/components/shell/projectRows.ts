import type { Project } from '../../api/types'
import type { TeamRow } from '../../api/orgTeams'
import { isArchivedOnItsOwn, sectionOfTeam } from '../../api/sections'
import type { SectionsDoc } from '../../api/sections'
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
  /** The pages of the teams that stand inside of it. */
  inside?: readonly string[]
}

const PLAN: Record<string, [State, string]> = {
  awaiting_approval: ['ask', 'Needs your answer'],
  planning: ['live', 'Being planned'],
  running: ['live', 'Being made'],
  reviewing: ['live', 'Being checked'],
  done: ['done', 'Done'],
  done_with_open_items: ['done', 'Done, with something left open'],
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

const isOver = (p: Project): boolean => ['done', 'bad', 'stop'].includes(PLAN[p.state]?.[0] ?? '')

export function rowOfPlan(p: Project): ProjectRow {
  const [state, word] = isOver(p) ? PLAN[p.state]! : p.waiting > 0 ? PLAN.awaiting_approval! : p.paused ? (['stop', 'Paused'] as const) : (PLAN[p.state] ?? (['next', 'Not started yet'] as const))
  return { id: p.id, name: p.name, state, word, to: projectRoute(p.id) }
}

/** The plans that stand in the sidebar: every one that is not over, and of those that have ended the newest few that several teams worked on. The rest are on
 *  the Work page, because a plan cannot be archived. */
const ENDED = 5
export function shownPlans(plans: ReadonlyArray<Project>): ProjectRow[] {
  let ended = 0
  return plans.filter((p) => !isOver(p) || (p.teams > 1 && (ended += 1) <= ENDED)).map(rowOfPlan)
}

/** The plans and the teams as they stand in the sidebar: a team that shares a project with others stands inside of it for as long as the project has a row. One
 *  that you filed in a section or archived keeps its place. `coming`: the plans are not read yet, and such a team is held back until they are. */
export function placed(projects: ReadonlyArray<Project>, teams: readonly TeamRow[], doc: SectionsDoc, coming = false): { plans: ProjectRow[]; alone: TeamRow[] } {
  const plans = shownPlans(projects)
  const isInside = (t: TeamRow): boolean => t.project !== undefined && (coming || plans.some((p) => p.id === t.project)) && sectionOfTeam(doc, t.id) === null && !isArchivedOnItsOwn(doc, t.id)
  const inside = teams.filter(isInside)
  return { plans: plans.map((p) => ({ ...p, inside: inside.filter((t) => t.project === p.id).map((t) => teamRoute(t.id)) })), alone: teams.filter((t) => !inside.includes(t)) }
}

/** This page is that of the project, or of a team inside of it. */
export const isOpen = (r: ProjectRow, pathname: string): boolean => pathname === r.to || (r.inside?.includes(pathname) ?? false)
