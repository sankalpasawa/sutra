import type { ModelCall } from '../../api/diagnostics'
import { JOBS } from '../../lib/faces'
import { modelName } from '../settings/usage/usageWords'
import { idleBuilders } from './lanes'
import { total } from './runModel'
import type { Run } from './runModel'
import { isFlow, whose, whoIs } from './words'
import type { Who } from './words'

/** Everyone who made a call, with what they read, wrote, took and cost. */
export interface AgentRow {
  key: string
  who: Who
  calls: ModelCall[]
  models: string
  read: number | null
  wrote: number | null
  usd: number | null
  seconds: number | null
  /** How long a builder had nothing to do; null for whom it means nothing. */
  waited: number | null
  /** The workflows of a builder. */
  flows: string[]
}
export function agentsOf(run: Run): AgentRow[] {
  const idle = new Map(idleBuilders(run).map((b) => [b.no, b.seconds]))
  const by = new Map<string, ModelCall[]>()
  for (const c of run.d.model_calls) {
    const who = whose(c.fn)
    const key = isFlow(who) ? `builder-${run.builders.get(who) ?? 0}` : who
    by.set(key, [...(by.get(key) ?? []), c])
  }
  const rank = (key: string): number => (key === 'app' ? 1000 : key.startsWith('builder-') ? 100 + Number(key.slice(8)) : JOBS.indexOf(key as (typeof JOBS)[number]))
  return [...by]
    .sort((a, b) => rank(a[0]) - rank(b[0]))
    .map(([key, calls]) => {
      const no = key.startsWith('builder-') ? Number(key.slice(8)) : null
      return {
        key,
        who: no === null ? whoIs(key, run.builders) : { name: no ? `Builder ${no}` : 'Builder', face: 'builder' as const, no: no || undefined },
        calls,
        models: [...new Set(calls.flatMap((c) => (c.model ? [modelName(c.model)] : [])))].join(', '),
        read: total(calls.map((c) => c.tokens_in)),
        wrote: total(calls.map((c) => c.tokens_out)),
        usd: total(calls.map((c) => c.usd)),
        seconds: total(calls.map((c) => c.seconds)),
        waited: no === null ? null : (idle.get(no) ?? null),
        flows: no === null ? [] : [...new Set(calls.map((c) => c.fn!))],
      }
    })
}
