import { useCallback, useEffect, useRef, useState } from 'react'
import { sendToProjectWithBudget } from '../api/runBudget'
import {
  FAILED,
  RefusedError,
  addProjectFile,
  createTeam,
  fileLine,
  newClientId,
  readBase64,
  startBody,
  teamBody,
} from '../api/newProject'
import type { Access, StartIn, TeamMade } from '../api/newProject'

/** What the owner asked for when they pressed Create. */
export interface CreateRequest {
  name: string
  folder: string
  access: Access | null
  brief: string
  /** D516: the Budget chip's dollars for the first request; null = the team's own (nothing sent). */
  usd: number | null
  /** Only the files that passed checkFiles. */
  files: File[]
}

/** The first request: none written, sent, held back (a file could not be added, so the owner decides), or refused. */
export type StartState = 'none' | 'sent' | 'held' | 'failed'

export interface NewProjectResult {
  id: string
  name: string
  /** The folder the server stored: the chosen one, or the Documents/Sutra Pro/<name> it made. */
  folder: string
  access: Access
  added: number
  /** "<file>: <the server's sentence>" for each file that could not be added. */
  failed: string[]
  /** The request as it was written (trimmed), '' when none was: the confirmation echoes it back. */
  brief: string
  /** The dollars the owner set on the Budget chip for that request, null for the team's own. */
  usd: number | null
  start: StartState
  turn: 'started' | 'queued' | null
  startError: string
  /** The client_id of the first request (unused since D708: POST /api/say takes none; removed with the plan code, stage 3). */
  clientId: string | null
  /** Always null since D708 (no plan is made); removed with the plan code, stage 3. */
  projectId: string | null
  /** The owner's line of that request in the org chat (from the 202), where the server says whether its plan could be made; null when none was sent. */
  messageId: number | null
  /** Why the plan of that request ended with no project, in the server's own words ('' when it gave none); null while it has not ended that way. */
  planError: string | null
  /** True once PLAN_WAIT_MS passed with no project and no word from the server (the plan may be stuck, or the stream dropped). */
  overdue: boolean
}

export interface FormError {
  field: 'name' | 'folder' | 'form'
  message: string
}

export type NewProjectState =
  | { phase: 'editing'; error: FormError | null }
  | { phase: 'working'; step: 'project' | 'files' | 'start' }
  | { phase: 'done'; sending: boolean; result: NewProjectResult }

function formErrorOf(err: unknown): FormError {
  if (err instanceof RefusedError) {
    const field = err.field === 'name' ? 'name' : err.field === 'folder' || err.field === 'access' ? 'folder' : 'form'
    return { field, message: err.message }
  }
  return { field: 'form', message: FAILED }
}

type Outcome = Pick<NewProjectResult, 'start' | 'turn' | 'startError' | 'messageId' | 'planError' | 'overdue'>

/** The first request goes to the team that was just made, as any message to a team does (POST /api/say?dept=, with the Budget chip's
 *  dollars): it runs as that team's task and shows on its page. No multi-team plan is made (multi-team plans were removed). */
async function sendFirst(start: StartIn): Promise<Outcome> {
  try {
    await sendToProjectWithBudget(start.team_id, start.text, [], start.usd_budget ?? null)
    return { start: 'sent', turn: 'started', startError: '', messageId: null, planError: null, overdue: false }
  } catch (err) {
    const message = err instanceof Error && err.message ? err.message : FAILED
    return { start: 'failed', turn: null, startError: message, messageId: null, planError: null, overdue: false }
  }
}

async function uploadAll(teamId: string, files: File[]): Promise<{ added: number; failed: string[] }> {
  let added = 0
  const failed: string[] = []
  for (const file of files) {
    try {
      if (!teamId) throw new Error(FAILED)
      await addProjectFile(teamId, file.name, await readBase64(file))
      added += 1
    } catch (err) {
      failed.push(fileLine(file.name, err instanceof Error && err.message ? err.message : FAILED))
    }
  }
  return { added, failed }
}

/** The New project box. POST /api/teams makes the project (a team, listed under All projects; no model call), each
 *  file goes to POST /api/teams/{id}/files, and a written first request goes to that team (POST /api/say?dept=) with the Budget chip's
 *  dollars (D423, D516) when the owner set an amount; a refusal shows under the field it names, and nothing is ever made up. When a file could not be
 *  added the first request waits for the owner. */
export function useNewProject(): {
  state: NewProjectState
  create: (req: CreateRequest) => void
  sendStart: () => void
  dismissError: () => void
  reset: () => void
} {
  const [state, setState] = useState<NewProjectState>({ phase: 'editing', error: null })
  const alive = useRef(true)
  const busy = useRef(false)
  const pending = useRef<StartIn | null>(null)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const put = useCallback((next: NewProjectState): void => {
    if (alive.current) setState(next)
  }, [])

  const create = useCallback(
    (req: CreateRequest): void => {
      if (busy.current) return
      const team = teamBody(req.name, req.folder, req.access)
      const clientId = newClientId()
      pending.current = null
      busy.current = true
      void (async () => {
        put({ phase: 'working', step: 'project' })
        let made: TeamMade
        try {
          made = await createTeam(team)
        } catch (err) {
          busy.current = false
          put({ phase: 'editing', error: formErrorOf(err) })
          return
        }
        // The first request names the team that was just made (`team_id`): the server plans it inside that team, so a new project
        // is its own world. It can only be built now, once POST /api/teams has answered with the team's id.
        const start = startBody(req.brief, clientId, made.id, req.usd)
        pending.current = start
        if (req.files.length) put({ phase: 'working', step: 'files' })
        const { added, failed } = await uploadAll(made.id, req.files)
        const base: NewProjectResult = {
          ...made,
          added,
          failed,
          brief: start ? start.text : '',
          usd: start && start.usd_budget != null ? start.usd_budget : null,
          start: 'none',
          turn: null,
          startError: '',
          clientId: start ? start.client_id : null,
          projectId: null,
          messageId: null,
          planError: null,
          overdue: false,
        }
        if (!start || failed.length) {
          busy.current = false
          put({ phase: 'done', sending: false, result: { ...base, start: start ? 'held' : 'none' } })
          return
        }
        put({ phase: 'working', step: 'start' })
        const outcome = await sendFirst(start)
        busy.current = false
        put({ phase: 'done', sending: false, result: { ...base, ...outcome } })
      })()
    },
    [put],
  )

  /** "Send it anyway" (held) and "Try again" (failed): the same request again. A send that reached the team before its answer was lost
   *  would reach the team twice; a team that is already working never starts a second run for it. */
  const sendStart = useCallback((): void => {
    const start = pending.current
    if (state.phase !== 'done' || !start || busy.current) return
    const result = state.result
    if (result.start !== 'held' && result.start !== 'failed') return
    busy.current = true
    setState({ phase: 'done', sending: true, result })
    void sendFirst(start).then((outcome) => {
      busy.current = false
      put({ phase: 'done', sending: false, result: { ...result, ...outcome } })
    })
  }, [state, put])

  const dismissError = useCallback((): void => {
    setState((prev) => (prev.phase === 'editing' && prev.error ? { phase: 'editing', error: null } : prev))
  }, [])

  const reset = useCallback((): void => {
    if (busy.current) return
    pending.current = null
    setState({ phase: 'editing', error: null })
  }, [])

  return { state, create, sendStart, dismissError, reset }
}
