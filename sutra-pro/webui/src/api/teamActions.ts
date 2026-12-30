/** Team actions: the three writes a team page makes on its own run. Each is the engine's own route, answered for `?dept=`.
 *
 *    POST /api/settings?dept=<d>   {decide_for_me: bool}  -> {ok, decide_for_me}   engine/api/commands.py:39 -> views.py:1061
 *        the Decide for me switch; the answer says what the switch is NOW (the server's value wins over a click)
 *    POST /api/reset?dept=<d>      (no body)              -> {ok}                  views.py:1087; 409 = a run is going on
 *    POST /api/tasks/<tsk_...>/stop  {}                   -> TaskOut               orchestrator/api/tasks.py:126; 409 = it has ended
 *    POST /api/tasks/<tsk_...>/continue {}                -> TaskOut               orchestrator/api/tasks.py (D699); 409 = it did not stop
 *
 *  None of these starts a run or a model call, but each changes a live team: they are wired here and reached only by the owner's
 *  click in the served app. Tests stub `fetch`; nothing here is ever called against a live server by a test. */
import { ApiError, api } from './client'
import type { DepartmentWire } from './orgTeams'
import { fetchDepartment } from './teamRun'

const enc = encodeURIComponent

/** A task id as the engine writes it (`DepartmentOut.live_task_id`); anything else is never put into a URL. */
export const TASK_ID_RE = /^tsk_[0-9a-f]{12}$/
export const isTaskId = (v: unknown): v is string => typeof v === 'string' && TASK_ID_RE.test(v)

/** Turn the Decide for me switch on or off for a team. Resolves to what the engine says the switch is now. */
export async function setDecideForMe(dept: string, on: boolean): Promise<boolean> {
  const answer = await api.post<{ decide_for_me?: unknown } | null>(`/api/settings?dept=${enc(dept)}`, { decide_for_me: on })
  return typeof answer?.decide_for_me === 'boolean' ? answer.decide_for_me : on
}

/** Start over: the engine clears the team's run (the saved runs stay). A run that is going on refuses it: ApiError status 409. */
export async function resetTeam(dept: string): Promise<void> {
  await api.post(`/api/reset?dept=${enc(dept)}`)
}

/** Stop the team's live task. Only a real task id goes into the URL. */
export async function stopTask(taskId: string): Promise<void> {
  if (!isTaskId(taskId)) throw new Error('That run cannot be stopped from here.')
  await api.post(`/api/tasks/${taskId}/stop`, {})
}

/** Still to begin: it stands in line, or the work before it is not done. */
export const inLine = ({ live_task_id, last_status }: Pick<DepartmentWire, 'live_task_id' | 'last_status'>): boolean => !live_task_id && (last_status === 'queued' || last_status === 'blocked')

/** The task that Stop ends: the one at work or waiting for you, else the newest while it is still to begin. A step of a project of several teams that has not
 *  begun is that project's own; null when there is nothing to end. */
export function stoppableTask(dept: Pick<DepartmentWire, 'live_task_id' | 'last_status' | 'last_task_id' | 'project_id'>): string | null {
  const id = dept.live_task_id || (inLine(dept) && !dept.project_id ? dept.last_task_id : null)
  return isTaskId(id) ? id : null
}

/** Before a project is deleted or starts over: ends its work when that stands still, waiting for your answer or for its turn. What is at work goes on, and
 *  the server then refuses what comes after this; so it does when the work could not be ended. */
export async function endWaiting(deptId: string): Promise<void> {
  const dept = await fetchDepartment(deptId).catch(() => null), id = dept && stoppableTask(dept)
  if (id && (dept.last_status === 'waiting_user' || inLine(dept))) await stopTask(id).catch(() => undefined)
}

/** D699: the task "Continue from where it stopped" continues: the team's newest task, when it stopped, crashed or ended with items open and
 *  nothing runs now; null otherwise. A step of a project of several teams goes on from that project, never by hand (the server refuses it). */
export function continuableTask(dept: Pick<DepartmentWire, 'live_task_id' | 'last_status' | 'last_task_id' | 'project_id'>): string | null {
  const ended = ['stopped', 'crashed', 'done_with_open_items'].includes(dept.last_status ?? '')
  return ended && !dept.live_task_id && !dept.project_id && isTaskId(dept.last_task_id) ? dept.last_task_id : null
}

/** D699: continue a stopped task from where it stopped, its work kept (a new attempt seeded from its run). The owner's click only. */
export async function continueTask(taskId: string): Promise<void> {
  if (!isTaskId(taskId)) throw new Error('That run cannot be continued from here.')
  await api.post(`/api/tasks/${taskId}/continue`, {})
}

export type TeamAction = 'decide' | 'reset' | 'stop' | 'continue'

/** The sentence a refused action says, in plain words: what the engine meant, not the route that failed. */
export function actionRefusal(action: TeamAction, err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 409) {
      if (action === 'reset') return 'A run is going on.'
      if (action === 'stop') return 'That run has already ended.'
      if (action === 'continue') return 'That run cannot be continued: it did not stop, or it is part of a plan.'
    }
    if (err.status === 403) return 'This project was deleted. It cannot be changed.'
    return action === 'decide' ? 'The setting did not change. Try again.' : 'That did not work. Try again.'
  }
  return 'Sutra Pro could not be reached. Check that it is still open.'
}
