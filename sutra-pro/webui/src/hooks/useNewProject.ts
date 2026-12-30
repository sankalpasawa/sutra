import { useCallback, useRef, useState } from 'react'
import { FAILED, RefusedError, addProjectFile, createTeam, readBase64, teamBody } from '../api/newProject'
import type { Access } from '../api/newProject'
import { pinOutput } from '../api/output'
import { saveDecideDefault } from '../api/startDecide'
import { emptyBox, keepRequest } from '../lib/keptRequest'
import { sendRequest } from '../lib/sendRequest'
import { useHere } from './useHere'
import { sectionsStore } from './useSections'

/** What the owner asked for when they pressed Create, or sent a request that has no project yet. */
export interface CreateRequest {
  name: string
  /** A folder of the owner's own, '' for a new one. */
  folder: string
  access: Access | null
  /** The first request, '' for none. */
  brief: string
  /** The dollars of the first request; null for the usual budget (nothing is sent). */
  usd: number | null
  /** Only the files that passed checkFiles. */
  files: File[]
  /** The sidebar section it goes in, null for none. */
  section?: string | null
  /** What to make and whether the team decides for the owner: null keeps what the engine would do. */
  output?: string | null
  decide?: boolean | null
}

/** A file on its way to the project: '' once it is there, else why it is not. */
export interface SentFile {
  file: File
  problem: string
}

export interface MadeProject {
  id: string
  name: string
  /** The folder the server keeps: the chosen one, or the one it made. */
  folder: string
  access: Access
  files: SentFile[]
  brief: string
  /** The first request: none written, sent, held back because a file is missing, or refused. */
  start: 'none' | 'sent' | 'held' | 'failed'
  startError: string
}

export interface FormError {
  field: 'name' | 'folder' | 'form'
  message: string
}

export type NewProjectState = { phase: 'editing'; error: FormError | null } | { phase: 'working' } | { phase: 'done'; busy: boolean; made: MadeProject }

const words = (err: unknown): string => (err instanceof Error && err.message ? err.message : FAILED)

function formErrorOf(err: unknown): FormError {
  if (!(err instanceof RefusedError)) return { field: 'form', message: FAILED }
  return { field: err.field === 'name' ? 'name' : err.field === 'folder' || err.field === 'access' ? 'folder' : 'form', message: err.message }
}

/** A request that did not reach the team stands in the project's own box too: the owner may be on another page by now. */
function hold(made: MadeProject, usd: number | null): MadeProject {
  const files = (arrived: boolean): File[] => made.files.filter((f) => !f.problem === arrived).map((f) => f.file)
  if (made.start === 'held' || made.start === 'failed') keepRequest(made.id, made.brief, usd, files(false), files(true))
  else emptyBox(made.id)
  return made
}

async function upload(id: string, file: File): Promise<SentFile> {
  try {
    if (!id) throw new Error(FAILED)
    await addProjectFile(id, file.name, await readBase64(file))
    return { file, problem: '' }
  } catch (err) {
    return { file, problem: words(err) }
  }
}

/** Makes a project and sends its first request: POST /api/teams (no model call), each file to POST /api/teams/{id}/files, then the request to that
 *  team (POST /api/say?dept=) with its dollars. What to make and Decide for me are set on the new project first, so its run reads them. When a
 *  file did not arrive the request waits for the owner, and goes by itself once every file is there. */
export function useNewProject(): {
  state: NewProjectState
  /** Answers how it ended, also when the page is closed by then. */
  create: (req: CreateRequest) => Promise<NewProjectState>
  /** Send the request without the files that are missing, or again after a refusal. */
  start: () => void
  /** Try a file that did not arrive once more. */
  retry: (name: string) => void
  dismissError: () => void
  /** Leave the project that was made, for the next request. */
  again: () => void
} {
  const [state, setState] = useState<NewProjectState>({ phase: 'editing', error: null })
  const here = useHere()
  const busy = useRef(false)
  const asked = useRef<CreateRequest | null>(null)
  const put = useCallback(
    (next: NewProjectState): NewProjectState => {
      if (here.current) setState(next)
      return next
    },
    [here],
  )

  const send = useCallback(async (made: MadeProject): Promise<MadeProject> => {
    const req = asked.current
    if (!req) return { ...made, start: 'none' }
    try {
      if (req.output) await pinOutput(made.id, req.output)
      if (req.decide !== null && req.decide !== undefined) await saveDecideDefault(made.id, req.decide)
      if (!made.brief) return { ...made, start: 'none' }
      await sendRequest(made, made.brief, [], req.usd)
      return { ...made, start: 'sent', startError: '' }
    } catch (err) {
      return made.brief ? { ...made, start: 'failed', startError: words(err) } : { ...made, start: 'none' } // the project's own box shows the options as they are
    }
  }, [])

  const create = useCallback(
    async (req: CreateRequest): Promise<NewProjectState> => {
      if (busy.current) return { phase: 'working' }
      busy.current = true
      asked.current = req
      put({ phase: 'working' })
      try {
        const team = await createTeam(teamBody(req.name, req.folder, req.access))
        if (req.section) sectionsStore.move(team.id, req.section)
        const files: SentFile[] = []
        for (const file of req.files) files.push(await upload(team.id, file))
        const made: MadeProject = { ...team, files, brief: req.brief.trim(), start: 'none', startError: '' }
        const missing = files.some((f) => f.problem)
        const next = missing ? { ...made, start: made.brief ? ('held' as const) : ('none' as const) } : await send(made)
        return put({ phase: 'done', busy: false, made: hold(next, req.usd) })
      } catch (err) {
        return put({ phase: 'editing', error: formErrorOf(err) })
      } finally {
        busy.current = false
      }
    },
    [put, send],
  )

  /** One step on a project that is made: busy while it runs. */
  const then = useCallback(
    (step: (made: MadeProject) => Promise<MadeProject>): void => {
      if (state.phase !== 'done' || busy.current) return
      busy.current = true
      setState({ ...state, busy: true })
      void step(state.made).then((made) => {
        busy.current = false
        put({ phase: 'done', busy: false, made: hold(made, asked.current?.usd ?? null) })
      })
    },
    [state, put],
  )
  const start = useCallback((): void => {
    if (state.phase === 'done' && (state.made.start === 'held' || state.made.start === 'failed')) then(send)
  }, [state, then, send])
  const retry = useCallback(
    (name: string): void =>
      then(async (made) => {
        const files = await Promise.all(made.files.map((f) => (f.file.name === name && f.problem ? upload(made.id, f.file) : f)))
        const next = { ...made, files }
        return next.start === 'held' && files.every((f) => !f.problem) ? send(next) : next
      }),
    [then, send],
  )

  const dismissError = useCallback((): void => {
    setState((prev) => (prev.phase === 'editing' && prev.error ? { phase: 'editing', error: null } : prev))
  }, [])
  const again = useCallback((): void => setState({ phase: 'editing', error: null }), [])
  return { state, create, start, retry, dismissError, again }
}
