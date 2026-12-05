/** Continue, repeat or branch a finished run (old start_from.js, D475/D500), and draft a recipe
 *  from a project (D-recipes). WIRED here and from the finished-run controls, but a send starts a
 *  run and spends the owner's quota, so it is NEVER invoked against a live server in this code —
 *  only the owner's click reaches it at runtime; the tests drive it with a stubbed fetch (RULE 5/6).
 *
 *    POST /api/tasks                     {dept_id, text, follows?} -> 201 TaskOut
 *                                        sutra_app/orchestrator/api/tasks.py:3-6,83-102 (TaskIn :54-60; follows a task of the SAME dept)
 *    POST /api/tasks/{id}/retry          -> 201 TaskOut            tasks.py:12,156-158 (a fresh task, parent = id)
 *    POST /api/projects/{id}/save-as-recipe {} -> {title, body, draft: true}
 *                                        sutra_app/orchestrator/api/recipes.py:13,156-159 (a draft made by code; nothing is saved)
 */
import { api } from './client'

/** A run that can be continued with "Start from this" (start_from.js FINISHED). */
export const CONTINUABLE = ['done', 'done_with_open_items'] as const

/** Pure: whether "Start from this" is offered for a run of this status (start_from.js canStart). */
export const canContinue = (status: string | null | undefined): boolean =>
  (CONTINUABLE as readonly string[]).includes(String(status ?? ''))

/** One task row (TaskOut subset the controls read). */
export interface TaskOut {
  id: string
  dept_id: string
  status: string
}

/** "Start from this": POST /api/tasks {dept_id, text, follows} — the team keeps the finished run's
 *  plan and files, and `text` is the change request. A run that did not finish is refused (409
 *  `not_continuable`); a live run makes the new task wait (status `queued`). */
export function startFromRun(deptId: string, taskId: string, text: string): Promise<TaskOut> {
  return api.post<TaskOut>('/api/tasks', { dept_id: deptId, text, follows: taskId })
}

/** "+ New run": POST /api/tasks {dept_id, text} — a fresh run with the owner's words, no plan carried. */
export function newRun(deptId: string, text: string): Promise<TaskOut> {
  return api.post<TaskOut>('/api/tasks', { dept_id: deptId, text })
}
