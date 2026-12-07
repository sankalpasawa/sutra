/** What the header menu takes out of a team: its files as one zip, and where its folder is.
 *
 *    GET /api/teams/<dept>/archive[?run=<j2-...>]  -> a zip of every file the run's Files tab lists   sutra_app/orchestrator/api/teams.py
 *        a plain link with `download`, never a fetch: the browser saves it; 404 when the team made nothing
 *    GET /api/teams/<dept>/folder                  -> {path}   the team's folder as `~/...`, "" when it has none
 *
 *  Both are reads: no token, no model call. */
import { api } from './client'

const enc = encodeURIComponent

/** The link that downloads every file of the team's run (the saved run named by `run`, else the current one). */
export const archiveHref = (dept: string, run?: string): string => `/api/teams/${enc(dept)}/archive${run ? `?run=${enc(run)}` : ''}`

/** The team's folder as the owner writes it (`~/Documents/Pulse`), or '' when the team has none. */
export async function fetchFolderPath(dept: string): Promise<string> {
  const answer = await api.get<{ path?: unknown }>(`/api/teams/${enc(dept)}/folder`)
  return typeof answer?.path === 'string' ? answer.path : ''
}

/** Put `text` on the clipboard; false when the browser refuses (no permission, no clipboard). */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}
