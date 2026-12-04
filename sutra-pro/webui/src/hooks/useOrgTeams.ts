import { useEffect, useState } from 'react'
import { LIVE } from '../api/config'
import { subscribeEvents } from '../api/events'
import { MOCK_DEPARTMENTS, MOCK_NEEDS, fetchTeamCards, mapTeamCards, type TeamCardView } from '../api/orgTeams'

export interface OrgTeamsState {
  status: 'loading' | 'ready' | 'error'
  teams: TeamCardView[]
}

const REFRESH_ON = new Set(['node.updated', 'needs_you.changed', 'task.updated', 'chart.changed', 'server.resync'])

/** The Agent Org team cards. Served app: GET /api/departments + /api/needs-you, refreshed on team/needs
 *  events; on a first-load error it shows the honest empty state — never the sample teams. A failed
 *  refresh keeps what is shown. Vite dev / tests: a synchronous mock. */
export function useOrgTeams(): OrgTeamsState {
  const [state, setState] = useState<OrgTeamsState>(() =>
    LIVE ? { status: 'loading', teams: [] } : { status: 'ready', teams: mapTeamCards(MOCK_DEPARTMENTS, MOCK_NEEDS) },
  )

  useEffect(() => {
    if (!LIVE) return
    let alive = true
    const load = (): void => {
      fetchTeamCards()
        .then((teams) => {
          if (alive) setState({ status: 'ready', teams })
        })
        .catch(() => {
          if (!alive) return
          setState((prev) => (prev.status === 'ready' ? prev : { status: 'error', teams: [] }))
        })
    }
    load()
    const unsubscribe = subscribeEvents((e) => {
      if (REFRESH_ON.has(e.type)) load()
    }, ['node', 'needs_you', 'task', 'chart', 'server'])
    return () => {
      alive = false
      unsubscribe()
    }
  }, [])

  return state
}
