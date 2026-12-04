import { useEffect, useState } from 'react'
import { LIVE } from '../api/config'
import { fetchTeams } from '../api/library'
import type { Team } from '../api/library'

export type TeamsState =
  | { status: 'loading'; teams: Team[] }
  | { status: 'ready'; teams: Team[] }
  | { status: 'error'; teams: Team[] }

const MOCK_TEAMS: Team[] = [
  { id: 'web', name: 'Web' },
  { id: 'growth', name: 'Growth' },
  { id: 'ops', name: 'Operations' },
]

/** Every team (GET /api/departments), for the team picker the catalog / shared / rules views share.
 *  Served app: loading, then ready, or error. Vite dev / tests: the mock, synchronously. */
export function useTeams(): TeamsState {
  const [state, setState] = useState<TeamsState>(() =>
    LIVE ? { status: 'loading', teams: [] } : { status: 'ready', teams: MOCK_TEAMS },
  )
  useEffect(() => {
    if (!LIVE) return
    let alive = true
    fetchTeams()
      .then((teams) => {
        if (alive) setState({ status: 'ready', teams })
      })
      .catch(() => {
        if (alive) setState({ status: 'error', teams: [] })
      })
    return () => {
      alive = false
    }
  }, [])
  return state
}
