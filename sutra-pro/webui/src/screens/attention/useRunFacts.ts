import { useEffect, useState } from 'react'
import { fetchRunMap } from '../../api/runMap'
import { fetchOutbox } from '../../api/teamDocs'
import type { Outbox } from '../../api/teamDocs'
import { fetchTeamState } from '../../api/teamRun'
import { buildNest } from '../team/map/nest'
import { isSend } from '../team/run/standing'

/** What the record of a project's newest run adds to a question or a stop. */
export interface RunFacts {
  /** The workflow that waits: its number and its name. */
  waits: { tag: string; name: string } | null
  /** Workflows that are built, of all that count; `total` is 0 before there is a plan. */
  built: number
  total: number
  usd: { used: number; limit: number | null } | null
  /** What goes out when you say yes; null when the question is about no message. */
  outbox: Outbox | null
}

/** Nobody needs the chat of the run here: the read asks for no row of it. */
const NO_CHAT = 1_000_000_000

async function read(dept: string): Promise<RunFacts> {
  const [{ state }, map] = await Promise.all([fetchTeamState(dept, NO_CHAT), fetchRunMap(dept).catch(() => null)])
  const outbox = isSend(state) ? await fetchOutbox(dept) : null
  const nest = map && buildNest(map, dept, { busy: new Set(), asks: new Set(), live: state.status === 'running' })
  const node = state.paused?.workflow ? nest?.byId.get(state.paused.workflow) : undefined
  return { waits: node ? { tag: node.tag, name: node.name } : null, built: nest?.root.done ?? 0, total: nest?.root.total ?? 0, usd: state.usd, outbox }
}

/** The facts of the run behind an open line; null until they are here, and for a project that has no run (its question stands without them). */
export function useRunFacts(dept: string | null): RunFacts | null {
  const [facts, setFacts] = useState<RunFacts | null>(null)
  useEffect(() => {
    if (!dept) return
    let alive = true
    read(dept).then(
      (f) => alive && setFacts(f),
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [dept])
  return facts
}
