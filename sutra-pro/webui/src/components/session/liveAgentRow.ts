import { useEffect, useState } from 'react'
import { fetchTeamAgents } from '../../api/chat'
import type { TeamAgent } from '../../api/chat'

/** How often an open agent dialog reads its row again: the facts beside a streaming conversation must move with it. */
export const AGENT_ROW_REFRESH_MS = 10_000

/** An agent state the way a person reads it: `handing_off` is "handing off", never the engine's underscores. */
export const agentStateWords = (state: string): string => state.replace(/_/g, ' ')

/** The row of an agent that is open in a dialog, kept live. `first` is the row as it was when the opener drew it (a snapshot); with
 *  the team (`deptId`) the row is read again at once and every 10 s while the tab is visible (`GET /api/teams/{dept}/agents?run=`, the
 *  run of the row), and the row of the same session replaces the snapshot. A failed read keeps the last row; without a team the
 *  snapshot is all there is. */
export function useLiveAgentRow(first: TeamAgent, deptId?: string, runId?: string): TeamAgent {
  const [latest, setLatest] = useState<TeamAgent | null>(null)
  const sid = first.session_id
  const run = runId ?? first.run_id ?? undefined

  useEffect(() => {
    if (!deptId) return
    let alive = true
    const read = (): void => {
      fetchTeamAgents(deptId, run)
        .then((rows) => {
          const row = Array.isArray(rows) ? rows.find((r) => r.session_id === sid) : undefined
          if (alive && row) setLatest(row)
        })
        .catch(() => {
          /* keep the last row */
        })
    }
    read()
    const timer = window.setInterval(() => {
      if (!document.hidden) read()
    }, AGENT_ROW_REFRESH_MS)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [deptId, run, sid])

  // another agent opened in the same dialog never shows the last one's row
  return latest !== null && latest.session_id === sid ? latest : first
}
