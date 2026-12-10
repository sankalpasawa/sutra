/** Deleting a multi-team plan (D630), with the meaning deleting a project has: it is HIDDEN, nothing is erased.
 *
 *    DELETE /api/projects/{prj_id}  -> {"hidden": true}   the token (api.del attaches it); 409 while the plan has not ended or a step
 *                                                         of it is still running, with the server's own sentence; 404 when it is gone
 *  (sutra_app/orchestrator/api/projects.py, ProjectService.hide) */
import { ApiError, api } from './client'

/** The question the owner answers before the delete. It says what is kept, as the server keeps it. */
export const deletePlanQuestion = (name: string): string =>
  `Delete ${name.trim() || 'this plan'}? It leaves the sidebar. Its steps, history and files stay on disk, it stays listed in Work, and the projects that worked on it stay.`

/** Why a delete failed. A refusal shows the server's own sentence. */
export function deletePlanErrorWords(err: unknown): string {
  if (!(err instanceof ApiError)) return 'Sutra Pro could not be reached. Check that it is still open.'
  if (err.status === 404) return 'That plan is already gone.'
  if (err.status === 409) return err.message || 'That plan is not finished. Stop it first, then delete it.'
  if (err.status === 401) return 'Sutra Pro did not accept the change from this window. Reload it and try again.'
  return err.message || 'The plan could not be deleted. Try again.'
}

/** Delete (hide) a plan. Resolves true when the server reports it hidden. */
export async function hidePlan(planId: string): Promise<boolean> {
  const res = await api.del<unknown>(`/api/projects/${encodeURIComponent(planId)}`)
  return res !== null && typeof res === 'object' && (res as { hidden?: unknown }).hidden === true
}
