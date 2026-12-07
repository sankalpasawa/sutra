import { useCallback, useEffect, useRef, useState } from 'react'
import { subscribeEvents } from '../api/events'
import { ORG_SESSION_ID } from '../api/orgChat'
import {
  FAILED,
  RefusedError,
  addProjectFile,
  createTeam,
  fileLine,
  PLAN_WAIT_MS,
  fetchPlanFailure,
  findStartedProject,
  newClientId,
  readBase64,
  startBody,
  startFirstRequest,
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
  /** The client_id of the first request, kept so a retry starts nothing twice (D326). */
  clientId: string | null
  /** The started project, once GET /api/projects?client_id= finds it. */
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

/** The route exists only with SUTRA_NODES_V1 on: with it off, POST /api/projects answers the guard's own bare `NotFound("that")` (api/projects.py `nodes_enabled`;
 *  errors.py NotFound). Any OTHER 404 is the server saying what it did not find, a `team_id` it refuses for one, and its sentence is the page's, as for every refusal. */
const ROUTE_OFF = 'that was not found'
const START_OFF = 'This version of Sutra Pro cannot start a request from this page.'

function formErrorOf(err: unknown): FormError {
  if (err instanceof RefusedError) {
    const field = err.field === 'name' ? 'name' : err.field === 'folder' || err.field === 'access' ? 'folder' : 'form'
    return { field, message: err.message }
  }
  return { field: 'form', message: FAILED }
}

/** The chat a `chat.message` frame is about (`{session_id, message}`, runner.py `_set_state`), '' for a frame that does not say. */
function sessionOf(data: unknown): string {
  return typeof data === 'object' && data !== null && typeof (data as { session_id?: unknown }).session_id === 'string'
    ? (data as { session_id: string }).session_id
    : ''
}

type Outcome = Pick<NewProjectResult, 'start' | 'turn' | 'startError' | 'messageId' | 'planError' | 'overdue'>

async function sendFirst(start: StartIn): Promise<Outcome> {
  try {
    const accepted = await startFirstRequest(start)
    return { start: 'sent', turn: accepted.turn, startError: '', messageId: accepted.messageId, planError: null, overdue: false }
  } catch (err) {
    const message = err instanceof RefusedError ? (err.status === 404 && err.message.trim().toLowerCase() === ROUTE_OFF ? START_OFF : err.message) : FAILED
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

/** The New project box. POST /api/teams makes the project (no model call), each
 *  file goes to POST /api/teams/{id}/files, and a written first request goes to POST /api/projects naming the team that was just made
 *  (`team_id`) and carrying the Budget chip's dollars (D423, D516), sent only when the owner set an amount; a refusal shows under the field it names, and nothing is ever made up. When a file could not be
 *  added the first request waits for the owner. After a send it looks for the started project
 *  (GET /api/projects?client_id=) on each project event, and for the word that its plan could not be made (its line in the org chat turns
 *  `error`), and stops waiting after PLAN_WAIT_MS whatever it has heard. */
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

  /** "Send it anyway" (held) and "Try again" (failed): the same client_id, so a request that did land starts nothing twice. */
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

  // After a send the page waits for what the first request becomes. Three things end the wait, and each is the server's word or a bound, never a guess:
  //  1. the started project shows up once its plan is made (D334): look on each project event until it is there (GET /api/projects?client_id=, this
  //     request's own id, so no other request's project is ever taken);
  //  2. the plan cannot be made: the owner's line of this request in the org chat turns `error` (planFailureOf), with the server's sentence;
  //  3. PLAN_WAIT_MS pass with neither, so a stuck plan or a dropped stream never leaves the button disabled for ever.
  // The project wins over the other two: one that turns up later (a retry from elsewhere) is still the page to open.
  const waiting = state.phase === 'done' && state.result.start === 'sent' && !state.result.projectId
  const lookFor = waiting ? state.result.clientId : null
  const lineOf = waiting ? state.result.messageId : null
  useEffect(() => {
    if (!lookFor) return
    let on = true
    const look = (): void => {
      findStartedProject(lookFor)
        .then((id) => {
          if (!on || !id) return
          setState((prev) =>
            prev.phase === 'done' && prev.result.clientId === lookFor && !prev.result.projectId
              ? { ...prev, result: { ...prev.result, projectId: id } }
              : prev,
          )
        })
        .catch(() => {})
    }
    const lookPlan = (): void => {
      if (lineOf === null) return
      fetchPlanFailure(lineOf)
        .then((why) => {
          if (!on) return
          setState((prev) =>
            prev.phase === 'done' && prev.result.clientId === lookFor && !prev.result.projectId && prev.result.planError !== why
              ? { ...prev, result: { ...prev.result, planError: why } }
              : prev,
          )
        })
        .catch(() => {})
    }
    look()
    lookPlan()
    const off = subscribeEvents((e) => {
      if (e.type === 'project.created' || e.type === 'project.updated') look()
      else if (e.type === 'chat.message' && sessionOf(e.data) === ORG_SESSION_ID) lookPlan()
    }, ['project', 'chat'])
    const bound = setTimeout(() => {
      if (!on) return
      setState((prev) =>
        prev.phase === 'done' && prev.result.clientId === lookFor && !prev.result.projectId && !prev.result.overdue
          ? { ...prev, result: { ...prev.result, overdue: true } }
          : prev,
      )
    }, PLAN_WAIT_MS)
    return () => {
      on = false
      clearTimeout(bound)
      off()
    }
  }, [lookFor, lineOf])

  return { state, create, sendStart, dismissError, reset }
}
