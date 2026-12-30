/** Decide for me on the Start composer (the switch of deck screen 02's run popover).
 *
 *    read    GET /api/engine/settings[?dept=<d>]  -> effective.decide_for_me   the team's own choice (kept in its page.json) else the owner's engine setting
 *    save    picked project  POST /api/settings?dept=<d> {decide_for_me}        the team's switch, as the team page's own switch writes it (api/teamActions.ts)
 *            no project      PUT  /api/engine/settings {set: {decide_for_me}}   the owner's default for every team (Settings, Engine)
 *    send    `decide_for_me: true` rides POST /api/projects and POST /api/chats/cs_org/messages (StartBody, ChatPost: projects.py:79, models.py:587), the
 *            two routes a brief with no project picked takes. A brief for a picked project goes to POST /api/say?dept, which takes no such key: the team's
 *            saved switch is what its run reads. Nothing is sent while the switch is off, so an ordinary request is unchanged.
 *
 *  None of these starts a run or a model call; the owner's click is the only way in, and tests stub fetch. */
import { setDecideForMe } from './teamActions'
import { fetchEngineSettings, saveEngineSettings } from './engineSettings'

/** What the switch gives away beside the team's own questions, and what it never does (gatekeeper.py, the table of `decide_for_me_answer`). */
export const DECIDE_GIVES = 'It also says yes for you when a team wants to read your GitHub or to change several places of your folder, and it begins a large plan that has no budget. When a team changes files outside of its place, its work is set aside and the teams that need it are cancelled. It never raises a budget. What this app knows about your teams, and this computer, still come to you.'

/** Pure: what the engine's effective settings say the switch is. Anything but `true` is off. */
export const decideOf = (effective: Record<string, unknown> | null | undefined): boolean => effective?.decide_for_me === true

/** The switch as the engine holds it for the scope ('' = the owner's default for every team). */
export async function fetchDecideDefault(dept: string): Promise<boolean> {
  const got = await fetchEngineSettings(dept)
  return decideOf(got?.effective)
}

/** Keep the switch where the engine reads it; resolves to what the engine says it is now. */
export async function saveDecideDefault(dept: string, on: boolean): Promise<boolean> {
  if (dept) return setDecideForMe(dept, on)
  const got = await saveEngineSettings('', { set: { decide_for_me: on }, unset: [] })
  return got?.effective ? decideOf(got.effective) : on
}

/** The key a start request carries: `{decide_for_me: true}` when the switch is on, `{}` otherwise. */
export const decideBody = (on: boolean | null | undefined): { decide_for_me?: true } => (on === true ? { decide_for_me: true } : {})
