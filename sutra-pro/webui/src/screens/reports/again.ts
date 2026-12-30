import type { Overview, RunCard, StoppedBy } from '../../api/diagnostics'
import type { NamedRun } from '../../lib/runNames'
import { several } from '../../lib/words'
import { minutes, RULE } from './words'

/** Something that held up more than this one run, and what can be done about it. */
export interface Again {
  key: string
  title: string
  runs: string[]
  /** The time it took, where the record says it. */
  lost: number | null
  to?: string
  go?: string
  /** The first sentence of the page when this came up most. */
  said: string
}
const ENGINE = '/settings?group=engine'
const ENDED: Partial<Record<StoppedBy, { title: string; to?: string; go?: string }>> = {
  budget: { title: 'The budget was used up before the end', to: ENGINE, go: 'Begin with more money' },
  signed_out: { title: 'The model was signed out', to: '/settings?group=models', go: 'Look at your models' },
  offline: { title: 'There was no connection', to: '/logs?tab=health', go: 'Open Health' },
  closed: { title: 'The app was closed while it worked' },
  fault: { title: 'The run broke off' },
}
const DO: Record<string, { to: string; go: string }> = {
  model_off_plan: { to: '/settings?group=models', go: 'Look at your models' },
  limit_reached: { to: ENGINE, go: 'Look at the limits' },
}

/** What came up in the runs, the most frequent first. */
export function againOf(o: Overview): Again[] {
  const runs = runsOf(o)
  const out: Again[] = []
  const add = (key: string, title: string, had: RunCard[], more: { to?: string; go?: string; lost?: number | null; said?: string } = {}): void => {
    if (had.length) out.push({ key, title, runs: had.map((r) => r.task_id), lost: more.lost ?? null, to: more.to, go: more.go, said: more.said ?? `${title}, in ${several(had.length, 'run')}.` })
  }
  const waited = runs.filter((r) => (r.waited_seconds ?? 0) >= 60)
  const lost = waited.reduce((n, r) => n + (r.waited_seconds ?? 0), 0)
  add('waited', 'Work waited for your answer', waited, { lost, to: ENGINE, go: 'Choose what it may decide', said: `Your runs waited ${minutes(lost)} for you.` })
  for (const [why, x] of Object.entries(ENDED)) add(why, x.title, runs.filter((r) => r.stopped_by === why), x)
  for (const [rule, x] of Object.entries(RULE)) {
    // a run that broke off and a spent budget are counted by how the run ended
    if (rule === 'run_process_crash') continue
    add(rule, x.all, runs.filter((r) => !(rule === 'limit_reached' && r.stopped_by === 'budget') && r.issues.some((i) => i.rule === rule && i.status === 'Needs attention')), DO[rule])
  }
  return out.sort((a, b) => b.runs.length - a.runs.length || (b.lost ?? 0) - (a.lost ?? 0))
}
/** Every run of every project, the newest first. */
export const runsOf = (o: Overview): RunCard[] => o.projects.flatMap((p) => p.runs).sort((a, b) => begin(b) - begin(a))
export const begin = (r: RunCard): number => r.started_at ?? r.created_at ?? 0
export const namedRun = (r: RunCard): NamedRun => ({ id: r.task_id, title: r.title, request: r.request, at: begin(r) })
