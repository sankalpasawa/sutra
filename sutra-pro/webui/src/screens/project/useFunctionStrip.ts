import { useCallback, useEffect, useState } from 'react'
import { fetchTeamAgents } from '../../api/chat'
import type { TeamAgent } from '../../api/chat'
import { fetchStory } from '../../api/agentStory'
import type { Story } from '../../api/agentStory'

/** How often the strip reads again while it is on screen: a "Working" that never changed would be a stale one. */
export const STRIP_REFRESH_MS = 10_000

export type StripRead =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  /** `story` is null when the run's state could not be read: the cards then say only what the agent rows say. */
  | { status: 'ready'; agents: TeamAgent[]; story: Story | null }

/** What the five function cards are drawn from: the team's agent rows (`GET /api/teams/{dept}/agents`, the live run, else the latest) and the
 *  run's state (`GET /api/state?dept=&since=0`: the chat, who works now, whether it waits on a question). Read at once and every 10 s while
 *  the tab is visible; a failed refresh keeps what is shown. Nothing is read without a team. */
export function useFunctionStrip(dept: string | undefined): { read: StripRead; retry: () => void } {
  const [read, setRead] = useState<StripRead>({ status: 'loading' })
  const [tick, setTick] = useState(0)
  const retry = useCallback(() => setTick((t) => t + 1), [])

  useEffect(() => {
    if (!dept) return
    let alive = true
    Promise.all([fetchTeamAgents(dept), fetchStory(dept).catch(() => null)]).then(
      ([agents, story]) => alive && setRead({ status: 'ready', agents: Array.isArray(agents) ? agents : [], story }),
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
