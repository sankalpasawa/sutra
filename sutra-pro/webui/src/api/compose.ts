/** The start composer's send, when a project is picked (old home.js sendToProject, R1.10). A prompt
 *  for a named project goes straight to that team — not through the org chat — with the files of the
 *  box, then its page opens:
 *
 *    POST /api/say?dept=<dept>  {text, files?, usd_budget?} -> {ok} | 409 (busy) | 403 (deleted)
 *      sutra_app/engine/api/commands.py:103-131 (say), views.py:959-1010 (body: usd_budget, files [{id,name}])
 *
 *  This STARTS a run and spends the owner's quota (RULE 5/7): it is WIRED here and reached only by the
 *  owner pressing send in the served app; the tests exercise it with a stubbed fetch.
 */
import { api } from './client'
import type { FileCarry } from './attachments'

const enc = encodeURIComponent

/** POST /api/say?dept {text, files?} — deliver the owner's words (and the box's files) to a picked
 *  project. A 409 means the project is working; a 403 means it was deleted (ApiError.status). */
export async function sendToProject(dept: string, text: string, files: FileCarry[] = []): Promise<void> {
  const body: { text: string; files?: FileCarry[] } = { text }
  if (files.length > 0) body.files = files
  await api.post(`/api/say?dept=${enc(dept)}`, body)
}

/** Pure: the sentence for a refusal of a picked-project send (project_pick.js refusal). */
export function projectSendRefusal(status: number | undefined, name: string): string {
  if (status === 409) return `${name} is working. Wait for it or stop it.`
  if (status === 403) return 'This project was deleted.'
  return 'That did not work. Try again.'
}
