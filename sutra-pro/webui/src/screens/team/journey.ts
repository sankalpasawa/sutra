/** The journey in five stops: Your idea, Plan, Build, Check, Ready (ports j2_ui.html sJourneyModel :1658). The header's bar says
 *  "N% of the way" from it while the plan has no parts yet. A run with change requests adds a stop per change; those only exist
 *  once the plan has parts (and the header then counts parts), so they are not read here. Pure. */
import type { TeamState } from '../../api/teamRun'
import { isReady, partsBuilt, settledCount, stage } from './phase'

export type StopKey = 'idea' | 'plan' | 'build' | 'check' | 'ready'
export type StopState = 'done' | 'now' | 'todo'

export interface Stop {
  key: StopKey
  state: StopState
}

export interface Journey {
  stops: Stop[]
  /** Whole percent of the stops done. */
  pct: number
}

const KEYS: StopKey[] = ['idea', 'plan', 'build', 'check', 'ready']

export function journey(s: TeamState): Journey {
  const st = stage(s)
  // the index of the stop under way (past the end: all done)
  const cur = isReady(s) ? 5 : st <= 1 ? 1 : st === 2 ? 2 : 3
  const stops: Stop[] = KEYS.map((key, i) => ({ key, state: i === 0 || i < cur ? 'done' : i === cur ? 'now' : 'todo' }))
  return { stops, pct: Math.round((100 * stops.filter((x) => x.state === 'done').length) / stops.length) }
}

export interface Progress {
  pct: number
  /** "3 of 11 parts built" with parts, else "20% of the way". */
  label: string
}

/** The header's bar: the parts when the plan has them, else the journey; null when there is nothing to measure (not running, no parts). */
export function progressOf(s: TeamState): Progress | null {
  if (s.partsTotal) return { pct: Math.round((100 * settledCount(s)) / s.partsTotal), label: partsBuilt(s) }
  if (s.status !== 'running') return null
  const { pct } = journey(s)
  return { pct, label: `${pct}% of the way` }
}
