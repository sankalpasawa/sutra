/** "Open in default app" (D570): a document's own file, opened in the owner's own program for its type. The desktop app only.
 *
 *    GET /api/teams/<dept>/file-path?name=<file>[&run=<run>]   -> {path}   where the file is on this computer, a full real path (a read; 404 when the app
 *                                                                          would not serve the file)  sutra_app/orchestrator/api/teams.py
 *    window.sutraDesktop.openPath(path)                        -> {ok, error}   desktop/src/preload.js; the main process (src/open.js) opens a path ONLY when
 *                                                                          its real path is inside a folder the app serves, and refuses a program
 *
 *  In a plain browser the bridge is not there: `desktopOpener` is null and the action is not drawn at all. Nothing here starts a run or a model call. */
import { api } from './client'

const enc = encodeURIComponent
const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/** What opening a file came to: `error` is a sentence for the owner when `ok` is false. */
export interface OpenAnswer {
  ok: boolean
  error: string
}

export const OPEN_LABEL = 'Open in default app'
export const OPEN_FAILED = 'That file could not be opened.'

/** The desktop app's way to open a file in its own program (desktop/src/preload.js: window.sutraDesktop.openPath). null in a browser, where there is none:
 *  the page cannot open a file on the computer, so it does not offer to. The answer is always an OpenAnswer, however the bridge answers or fails. */
export function desktopOpener(host: unknown = typeof window === 'undefined' ? undefined : window): ((path: string) => Promise<OpenAnswer>) | null {
  const bridge = host !== null && (typeof host === 'object' || typeof host === 'function') ? (host as { sutraDesktop?: unknown }).sutraDesktop : undefined
  if (!isObj(bridge) || typeof bridge.openPath !== 'function') return null
  const open = bridge.openPath as (path: string) => unknown
  return async (path) => {
    try {
      const answer = await open.call(bridge, path)
      if (isObj(answer) && answer.ok === true) return { ok: true, error: '' }
      const said = isObj(answer) && typeof answer.error === 'string' ? answer.error.trim() : ''
      return { ok: false, error: said || OPEN_FAILED }
    } catch {
      return { ok: false, error: OPEN_FAILED }
    }
  }
}

/** The URL that says where a file of a team's run is on this computer (the current run, or the saved run named by `run`). */
export const filePathUrl = (dept: string, file: string, run?: string): string => `/api/teams/${enc(dept)}/file-path?name=${enc(file)}${run ? `&run=${enc(run)}` : ''}`

/** GET /api/teams/<dept>/file-path: the file's full real path. Throws the server's refusal (ApiError) when it is not a file the app serves. */
export async function fetchFilePath(dept: string, file: string, run?: string): Promise<string> {
  const answer = await api.get<{ path?: unknown }>(filePathUrl(dept, file, run))
  const path = typeof answer?.path === 'string' ? answer.path : ''
  if (!path) throw new Error(OPEN_FAILED)
  return path
}
