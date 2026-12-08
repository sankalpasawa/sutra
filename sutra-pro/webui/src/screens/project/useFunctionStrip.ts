import { useCallback, useEffect, useState } from 'react'
import { fetchTeamAgents } from '../../api/chat'
import type { TeamAgent } from '../../api/chat'
import { fetchStory } from '../../api/agentStory'
import type { Story } from '../../api/agentStory'
import { fetchAgentCounters } from '../../api/agentCounters'
import type { AgentCounters } from '../../api/agentCounters'

/** How often the strip reads again while it is on screen: a "Working" that never changed would be a stale one. */
export const STRIP_REFRESH_MS = 10_000

export type StripRead =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  /** `story` is null when the run's state could not be read: the cards then say only what the agent rows say. `counters` is null when the run's counts
   *  could not be read: the cards then draw none. */
  | { status: 'ready'; agents: TeamAgent[]; story: Story | null; counters: AgentCounters | null }

/** What the five function cards are drawn from: the team's agent rows (`GET /api/teams/{dept}/agents`, the live run, else the latest), the
 *  run's state (`GET /api/state?dept=&since=0`: the chat, who works now, whether it waits on a question) and the run's counts
 *  (`GET /api/agent-counters?dept=`, D578). Read at once and every 10 s while the tab is visible; a failed refresh keeps what is shown. Nothing is read
 *  without a team. */
export function useFunctionStrip(dept: string | undefined): { read: StripRead; retry: () => void } {
  const [read, setRead] = useState<StripRead>({ status: 'loading' })
  const [tick, setTick] = useState(0)
  const retry = useCallback(() => setTick((t) => t + 1), [])

  useEffect(() => {
    if (!dept) return
    let alive = true
    Promise.all([fetchTeamAgents(dept), fetchStory(dept).catch(() => null), fetchAgentCounters(dept).catch(() => null)]).then(
      ([agents, story, counters]) =>
        alive &&
        // a count that could not be read this time is the count read before, never a blank
        setRead((prev) => ({ status: 'ready', agents: Array.isArray(agents) ? agents : [], story, counters: counters ?? (prev.status === 'ready' ? prev.counters : null) })),
      (e: unknown) => {
        if (!alive) return
        setRead((prev) => (prev.status === 'ready' ? prev : { status: 'error', message: e instanceof Error && e.message ? e.message : 'The agents could not be read.' }))
      },
    )
    return () => {
      alive = false
    }
  }, [dept, tick])

  useEffect(() => {
    if (!dept) return
    const t = window.setInterval(() => {
      if (!document.hidden) setTick((n) => n + 1)
    }, STRIP_REFRESH_MS)
    return () => window.clearInterval(t)
  }, [dept])

  return { read, retry }
}
