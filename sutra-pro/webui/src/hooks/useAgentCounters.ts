import { useEffect, useState } from 'react'
import { fetchAgentCounters } from '../api/agentCounters'
import type { AgentCounters } from '../api/agentCounters'

/** How often the counts are read again while they are on screen: a number that never changed would be a stale one. */
export const COUNTERS_REFRESH_MS = 10_000

/** The counts of a team's run (`GET /api/agent-counters`; the current run when `run` is left out), read at once and every 10 s while the tab is visible.
 *  Null until they arrive, when `enabled` is false, and when the read failed with nothing read before: nothing is drawn for a count that was not read, and a
 *  failed refresh keeps the counts it has. The read is for the function agents only, so a caller passes `enabled` false for any other agent. */
export function useAgentCounters(dept: string | undefined, run: string | undefined, enabled = true): AgentCounters | null {
  const [counters, setCounters] = useState<AgentCounters | null>(null)

  useEffect(() => {
    setCounters(null)
    if (!enabled || !dept) return
    let alive = true
    const read = (): void => {
      fetchAgentCounters(dept, run).then(
        (got) => alive && setCounters(got),
        () => undefined,
      )
    }
    read()
    const t = window.setInterval(() => {
      if (!document.hidden) read()
    }, COUNTERS_REFRESH_MS)
    return () => {
      alive = false
      window.clearInterval(t)
    }
  }, [dept, run, enabled])

  return counters
}
