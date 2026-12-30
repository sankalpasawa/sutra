import type { ProjectNode, ProjectSnapshot } from '../../api/project'
import type { RunMap } from '../../api/runMap'
import { mapTeamState } from '../../api/teamRun'
import type { LiveAgent, TeamState } from '../../api/teamRun'
import { isJob } from '../../lib/faces'
import { isActive, moved, under } from './projectNest'
import { quietOf } from './projectStanding'
import type { TeamRead } from './useTeams'

/** The project as one run: what the map, the headline and the foot of a run's page ask for, added up over its teams. */

const running = (t: TeamRead): boolean => t.state?.status === 'running'

/** Who is at work in all teams: every builder with the step in front of its workflow, and each of the five functions once. */
function liveOf(teams: ReadonlyMap<string, TeamRead>): LiveAgent[] {
  const all = [...teams].flatMap(([step, t]) => (running(t) ? t.state!.live.map((l) => (isJob(l.key) ? l : { ...l, key: under(step, l.key) })) : []))
  return all.filter((l, i) => all.findIndex((x) => x.key === l.key) === i).sort((a, b) => a.since - b.since)
}

const OVER = ['done', 'failed', 'cancelled', 'expired']
/** Who decides without you, and who asks: a team at work says it itself, one that has not begun does as the project says. A team that is over is in neither. */
export function whoDecides(s: ProjectSnapshot, steps: readonly ProjectNode[], teams: ReadonlyMap<string, TeamRead>): { alone: string[]; asks: string[] } {
  const own = s.project.decide_for_me === true, does = (n: ProjectNode): boolean => (isActive(n) ? (teams.get(n.id)?.state?.decideForMe ?? own) : own)
  const open = steps.filter((n) => !OVER.includes(n.state))
  return { alone: open.filter(does).map((n) => n.id), asks: open.filter((n) => !does(n)).map((n) => n.id) }
}

export function wholeState(s: ProjectSnapshot, steps: readonly ProjectNode[], teams: ReadonlyMap<string, TeamRead>): TeamState {
  const at = [...teams.values()].flatMap((t) => (t.state ? [t.state] : [])), { alone, asks } = whoDecides(s, steps, teams)
  return {
    ...mapTeamState({}),
    status: [...teams.values()].some(running) || s.project.status === 'planning' ? 'running' : at.length ? 'idle' : '',
    // while no team has begun there is only a plan
    step: steps.length ? 6 : 2,
    live: liveOf(teams),
    versions: at.reduce((n, x) => n + x.versions, 0),
    total: at.reduce((n, x) => n + x.total, 0),
    decideForMe: alone.length + asks.length ? asks.length === 0 : s.project.decide_for_me === true,
    quietS: quietOf({ snapshot: s, steps, teams }),
    usd: typeof s.spend?.usd === 'number' ? { used: s.spend.usd, limit: s.project.budget_usd ?? null, unpriced: s.spend.unpriced ?? 0 } : null,
  }
}

/** The map of all teams: every workflow with its step in front, each function once (at the team where it works now, else where it worked last), and the
 *  Charter of each team under the team's own name. */
export function wholeMap(id: string, teams: ReadonlyMap<string, TeamRead>, names: ReadonlyMap<string, string>): RunMap | null {
  const maps = [...teams].flatMap(([step, t]) => (t.map ? [{ step, t, map: t.map }] : []))
  if (maps.length === 0) return null
  const busy = (t: TeamRead, fn: string): number => (running(t) && t.state!.live.some((l) => `fn:${l.key}` === fn) ? 1 : 0)
  const jobs = new Map<string, { at: number; node: RunMap['nodes'][number] }>()
  for (const { step, t, map } of maps)
    for (const node of map.nodes.filter((n) => n.id.startsWith('fn:'))) {
      const at = busy(t, node.id), had = jobs.get(node.id)
      if (!node.detail || (had && had.at > at)) continue
      jobs.set(node.id, { at, node: maps.length > 1 ? { ...node, detail: `${names.get(step) ?? ''}: ${node.detail}` } : node })
    }
  const papers = maps.flatMap(({ step, map }) => map.nodes.filter((n) => n.id === 'work:charter' && n.file).map((n) => ({ ...n, id: under(step, n.id), file: under(step, n.file) })))
  return {
    run: id,
    live: maps.some(({ map }) => map.live),
    state: '',
    stateStatus: '',
    checks: { passed: 0, run: 0 },
    notRecorded: [],
    nodes: [...[...jobs.values()].map((j) => j.node), ...papers, ...papers.slice(0, 1).map((p) => ({ ...p, id: 'work:charter' }))],
    edges: [],
    workflows: maps.flatMap(({ step, map }) => map.workflows.map((w) => moved(step, w))),
    groups: [],
  }
}
