import { createContext, useContext, useEffect, useState } from 'react'
import { fetchTeamState } from '../../api/teamRun'
import { DEPT_ID_RE } from '../../api/teams'
import type { QuietByTeam } from './quiet'

/** How often the verdict is read again while the page is on screen: quiet is a matter of time, not of events. */
export const QUIET_REFRESH_MS = 10_000

/** The verdicts the project page has read; empty until it has read some (and outside a project page), so nothing says "Waiting" that the engine did not say. */
export const QuietContext = createContext<QuietByTeam>({})
export const useQuiet = (): QuietByTeam => useContext(QuietContext)

/** The quiet verdict of each team in `teams` (`quietS` of `GET /api/state?dept=&since=<past the end>`, so no chat rows come back), read at once and every
 *  10 s while the tab is visible. A team that cannot be read is not quiet; a team that is no longer asked about is dropped. Nothing is read for a
 *  list that is empty, or while `going` is false (a project that is over). */
export function useProjectQuiet(teams: string[], going: boolean): QuietByTeam {
  const [quiet, setQuiet] = useState<QuietByTeam>({})
  const key = going ? teams.filter((t) => DEPT_ID_RE.test(t)).join(',') : ''
  useEffect(() => {
    const asked = key ? key.split(',') : []
    setQuiet((prev) => Object.fromEntries(asked.filter((t) => t in prev).map((t) => [t, prev[t]])))
    if (asked.length === 0) return
    let alive = true
    const read = (): void => {
      for (const team of asked) {
        const set = (seconds: number | null): void => setQuiet((prev) => (prev[team] === seconds ? prev : { ...prev, [team]: seconds }))
        fetchTeamState(team, 1_000_000_000).then(
          (got) => alive && set(got.state.quietS),
          () => alive && set(null), // a team that cannot be read is not known to be quiet
        )
      }
    }
    read()
    const timer = window.setInterval(() => {
      if (!document.hidden) read()
    }, QUIET_REFRESH_MS)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [key])
  return quiet
}
