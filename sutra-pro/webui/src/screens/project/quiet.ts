/** A live project that has nothing under way says "Waiting", never "Working" (D611, SUT-64 b). The verdict is the engine's own, read the way the team page reads it:
 *  `quiet.seconds` of the team's run state (`GET /api/state?dept=`, `TeamState.quietS`), present only while that run is live and nobody thinks, no part is made and no
 *  model call is in flight. Pure: the snapshot and the per-team verdicts in, words out; no list of words of its own (the words are the team page's: `WAITING_WORD`, `quietFor`). */
import type { ProjectNode, ProjectSnapshot } from '../../api/project'
import { WAITING_WORD, quietFor } from '../team/phase'
import { ACTIVE, FINAL, clean } from './projectText'

/** team id -> seconds that team's live run has been quiet; a team with no entry, or null, is not known to be quiet. */
export type QuietByTeam = Readonly<Record<string, number | null>>

/** The team a step runs in, from the plan the project holds (`caps.plan`: ref -> dept); '' when the plan does not name one. */
export function stepTeam(snapshot: Pick<ProjectSnapshot, 'caps'>, node: Pick<ProjectNode, 'plan_ref'>): string {
  const plan = (snapshot.caps as { plan?: Array<{ ref?: unknown; dept?: unknown }> } | undefined)?.plan
  const ref = clean(node.plan_ref)
  for (const s of Array.isArray(plan) ? plan : []) if (s && typeof s.ref === 'string' && typeof s.dept === 'string' && s.ref === ref) return s.dept
  return ''
}

/** The steps that are under way now, not the planner (plumbing, never an agent). */
const underWay = (snapshot: ProjectSnapshot): ProjectNode[] => (snapshot.nodes ?? []).filter((n) => n.role !== 'planner' && ACTIVE.indexOf(n.state) >= 0)

/** The teams that have a step under way, each once. */
export function liveTeams(snapshot: ProjectSnapshot): string[] {
  const found: string[] = []
  for (const n of underWay(snapshot)) {
    const team = stepTeam(snapshot, n)
    if (team && !found.includes(team)) found.push(team)
  }
  return found
}

/** A step that is under way and whose team's run is quiet: the seconds, else null. */
export function stepQuiet(snapshot: ProjectSnapshot, node: ProjectNode, quiet: QuietByTeam): number | null {
  if (ACTIVE.indexOf(node.state) < 0) return null
  const seconds = quiet[stepTeam(snapshot, node)]
  return typeof seconds === 'number' ? seconds : null
}

/** The seconds a project has had nothing under way, or null: only for a project that runs (not over, not paused, no question open), with at least one step under
 *  way, and every one of those steps' teams quiet. One team at work keeps the project working. */
export function projectQuiet(snapshot: ProjectSnapshot, quiet: QuietByTeam): number | null {
  const p = snapshot.project
  if (FINAL.indexOf(p.status) >= 0 || p.paused === true || p.status !== 'running') return null
  if ((snapshot.questions ?? []).length > 0) return null
  const steps = underWay(snapshot)
  if (steps.length === 0) return null
  let least: number | null = null
  for (const n of steps) {
    const seconds = stepQuiet(snapshot, n, quiet)
    if (seconds === null) return null
    least = least === null ? seconds : Math.min(least, seconds)
  }
  return least
}

/** The project's status word: the page's own (`word`), unless the project is quiet, which is Waiting. */
export const quietStatusWord = (word: string, snapshot: ProjectSnapshot, quiet: QuietByTeam): string => (projectQuiet(snapshot, quiet) === null ? word : WAITING_WORD)

/** The line under the header for a quiet project: "Waiting. No agent has been active for 2 h 3 min" (the team page's sentence), else ''. */
export function quietLine(snapshot: ProjectSnapshot, quiet: QuietByTeam): string {
  const seconds = projectQuiet(snapshot, quiet)
  return seconds === null ? '' : `${WAITING_WORD}. ${quietFor(seconds)}`
}
