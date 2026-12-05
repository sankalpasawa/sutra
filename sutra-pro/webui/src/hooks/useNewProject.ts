import { useCallback, useEffect, useRef, useState } from 'react'
import { LIVE } from '../api/config'
import { subscribeEvents } from '../api/events'
import { mockProjects } from '../data/mock'
import {
  FAILED,
  RefusedError,
  addProjectFile,
  createTeam,
  fileLine,
  findStartedProject,
  newClientId,
  readBase64,
  startBody,
  startFirstRequest,
  teamBody,
} from '../api/newProject'
import type { Access, StartIn, TeamIn, TeamMade } from '../api/newProject'

/** What the owner asked for when they pressed Create. */
export interface CreateRequest {
  name: string
  folder: string
  access: Access | null
  brief: string
  /** Work credits for each run of the first request; null = the default (nothing sent). */
  budget: number | null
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
  start: StartState
  turn: 'started' | 'queued' | null
  startError: string
  /** The client_id of the first request, kept so a retry starts nothing twice (D326). */
  clientId: string | null
  /** The started project, once GET /api/projects?client_id= finds it. */
  projectId: string | null
}

export interface FormError {
  field: 'name' | 'folder' | 'form'
  message: string
}

export type NewProjectState =
  | { phase: 'editing'; error: FormError | null }
  | { phase: 'working'; step: 'project' | 'files' | 'start' }
  | { phase: 'done'; sending: boolean; result: NewProjectResult }

/** A 404 on POST /api/projects: the route exists only with SUTRA_NODES_V1 on (api/projects.py:79-82). */
const START_OFF = 'This version of Sutra Pro cannot start a request from this page.'

function formErrorOf(err: unknown): FormError {
  if (err instanceof RefusedError) {
    const field = err.field === 'name' ? 'name' : err.field === 'folder' || err.field === 'access' ? 'folder' : 'form'
    return { field, message: err.message }
  }
  return { field: 'form', message: FAILED }
}

async function sendFirst(start: StartIn): Promise<Pick<NewProjectResult, 'start' | 'turn' | 'startError'>> {
  try {
    const accepted = await startFirstRequest(start)
    return { start: 'sent', turn: accepted.turn, startError: '' }
  } catch (err) {
    const message = err instanceof RefusedError ? (err.status === 404 ? START_OFF : err.message) : FAILED
    return { start: 'failed', turn: null, startError: message }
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

const mockProjectId = (): string | null => mockProjects[0]?.id ?? null

/** Vite dev / tests only (no backend): what the server would answer, at once. Never in the served app. */
function mockResult(team: TeamIn, files: number, start: StartIn | null): NewProjectResult {
  return {
    id: 'new-project',
    name: team.name,
    folder: team.folder ?? `~/Documents/Sutra Pro/${team.name}`,
    access: team.access ?? 'edit',
    added: files,
    failed: [],
    start: start ? 'sent' : 'none',
    turn: start ? 'started' : null,
    startError: '',
    clientId: start ? start.client_id : null,
    projectId: start ? mockProjectId() : null,
  }
}

/** The New project box. In the served app (LIVE): POST /api/teams makes the project (no model call), each
 *  file goes to POST /api/teams/{id}/files, and a written first request goes to POST /api/projects with its
 *  budget — credits (D252) and, since D516, the Budget chip's dollars (D423), each sent only when the owner
 *  set one; a refusal shows under the field it names, and nothing is ever made up. When a file could not be
 *  added the first request waits for the owner. After a send it looks for the started project
 *  (GET /api/projects?client_id=) on each project event. Vite dev / tests: a synchronous mock answer. */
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
      const start = startBody(req.brief, req.budget, newClientId(), req.usd)
      pending.current = start
      if (!LIVE) {
        setState({ phase: 'done', sending: false, result: mockResult(team, req.files.length, start) })
        return
      }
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
        if (req.files.length) put({ phase: 'working', step: 'files' })
        const { added, failed } = await uploadAll(made.id, req.files)
        const base: NewProjectResult = {
          ...made,
          added,
          failed,
          start: 'none',
          turn: null,
          startError: '',
          clientId: start ? start.client_id : null,
          projectId: null,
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
    if (!LIVE) {
      setState({ phase: 'done', sending: false, result: { ...result, start: 'sent', turn: 'started', startError: '', projectId: mockProjectId() } })
      return
    }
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

  // The started project shows up once its plan is made (D334): look on each project event until it is there.
  const lookFor = state.phase === 'done' && state.result.start === 'sent' && !state.result.projectId ? state.result.clientId : null
  useEffect(() => {
    if (!LIVE || !lookFor) return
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
    look()
    const off = subscribeEvents((e) => {
      if (e.type === 'project.created' || e.type === 'project.updated') look()
    }, ['project'])
    return () => {
      on = false
      off()
    }
  }, [lookFor])

  return { state, create, sendStart, dismissError, reset }
}
