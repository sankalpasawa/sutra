import { ApiError } from '../../api/client'
import { fetchRunMap } from '../../api/runMap'
import { fetchOutbox } from '../../api/teamDocs'
import type { Outbox } from '../../api/teamDocs'
import { fetchTeamState } from '../../api/teamRun'
import type { StateRead } from '../../api/teamRun'
import { buildNest, isPlanned } from '../team/map/nest'
import { isSend } from '../team/run/standing'
import { useRead } from '../../hooks/useRead'

/** What the record of a project's newest run adds to a question or a stop. */
export interface RunFacts {
  /** The workflow that waits: its number and its name. */
  waits: { tag: string; name: string } | null
  /** Workflows that are built, of all that count; `total` is 0 before there is a plan. */
  built: number
  total: number
  /** It came to a plan, so there is something to go on with. */
  planned: boolean
  usd: { used: number; limit: number | null } | null
  /** What goes out when you say yes, 'unread' when it does and nothing says to whom; null when the question is about no message. */
  outbox: Outbox | 'unread' | null
}

/** Nobody needs the chat of the run here: the read asks for no row of it. */
const NO_CHAT = 1_000_000_000

/** null when the project has no run yet: its question stands without these facts. */
const stateOf = (dept: string): Promise<StateRead | null> =>
  fetchTeamState(dept, NO_CHAT).catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 404) return null
    throw e
  })

async function read(dept: string): Promise<RunFacts> {
  const [got, map] = await Promise.all([stateOf(dept), fetchRunMap(dept).catch(() => null)])
  if (!got) return { waits: null, built: 0, total: 0, planned: false, usd: null, outbox: null }
  const { state } = got
  const outbox = isSend(state) ? ((await fetchOutbox(dept, undefined, state.runId)) ?? 'unread') : null
  const nest = map && buildNest(map, dept, { busy: new Set(), asks: new Set(), live: state.status === 'running', quiet: state.quietS !== null })
  const node = state.paused?.workflow ? nest?.byId.get(state.paused.workflow) : undefined
  return { waits: node ? { tag: node.tag, name: node.name } : null, built: nest?.root.done ?? 0, total: nest?.root.total ?? 0, planned: isPlanned(nest), usd: state.usd, outbox }
}

/** The facts of the run behind an open line; null until they are here. `failed`: they could not be read. */
export function useRunFacts(dept: string | null): { facts: RunFacts | null; failed: boolean; again: () => void } {
  const { read: got, again } = useRead(async () => (dept ? read(dept) : null), dept ?? '')
  return { facts: got.status === 'ready' ? got.data : null, failed: got.status === 'failed', again }
}
