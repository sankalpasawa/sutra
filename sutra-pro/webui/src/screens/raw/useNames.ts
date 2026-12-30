import { useMemo } from 'react'
import { fetchRunMap } from '../../api/runMap'
import { fetchTeamState } from '../../api/teamRun'
import type { FlowNames } from '../../lib/addressed'
import { useRead } from '../../hooks/useRead'
import { handsOf } from '../team/run/hands'
import { isFlow } from './words'

/** A number of messages that no run has: the state comes without its chat. */
const NO_CHAT = 1_000_000_000

export interface Names {
  /** Workflow id to its name. */
  flows: FlowNames
  /** Workflow id to the number of its builder, as the run's own page counts them. */
  builders: ReadonlyMap<string, number>
}
const NONE: Names = { flows: {}, builders: new Map() }

/** A call names a builder only by its workflow's id. The names come from the run's map and the numbers from its state; while they are not here, or cannot be
 *  read, the id stands alone. */
export function useNames(team: string, run: string, fns: ReadonlyArray<{ fn: string }>): Names {
  const flows = fns.filter((f) => isFlow(f.fn)).map((f) => f.fn)
  const of = `${team}|${run}|${flows.join()}`
  const { read } = useRead(
    team && run && flows.length ? () => Promise.all([fetchRunMap(team, run).catch(() => null), fetchTeamState(team, NO_CHAT, run).catch(() => null)]) : null,
    of,
    of,
  )
  const data = read.status === 'ready' ? read.data : null
  return useMemo(() => {
    if (!data) return NONE
    const [map, state] = data
    return {
      flows: Object.fromEntries((map?.workflows ?? []).map((w) => [w.id, w.name])),
      builders: new Map([...(state ? handsOf(state.state) : [])].map(([id, hand]) => [id, hand.builder])),
    }
  }, [data])
}
