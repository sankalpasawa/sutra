import { createContext, useContext } from 'react'
import { QUIET_REFRESH_MS, useTeamQuiet } from '../../hooks/useTeamQuiet'
import type { QuietByTeam } from '../../hooks/useTeamQuiet'

export { QUIET_REFRESH_MS }

/** The verdicts the project page has read; empty until it has read some (and outside a project page), so nothing says "Waiting" that the engine did not say. */
export const QuietContext = createContext<QuietByTeam>({})
export const useQuiet = (): QuietByTeam => useContext(QuietContext)

/** The quiet verdict of each team in `teams` (the shared read of `hooks/useTeamQuiet`: one `GET /api/state?dept=` per team however many surfaces ask, at once and
 *  every 10 s while the tab is visible). A team that cannot be read is not quiet; a team that is no longer asked about is dropped. Nothing is read for a
 *  list that is empty, or while `going` is false (a project that is over). */
export const useProjectQuiet = (teams: string[], going: boolean): QuietByTeam => useTeamQuiet(teams, going)
