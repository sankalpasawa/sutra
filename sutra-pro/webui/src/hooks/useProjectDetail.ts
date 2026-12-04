import { useEffect, useState } from 'react'
import type { ProjectDetail } from '../api/types'
import { ApiError } from '../api/client'
import { LIVE } from '../api/config'
import { subscribeEvents } from '../api/events'
import { getProjectDetail } from '../data/source'
import { projectDetail as mockProjectDetail } from '../data/mock'

export type ProjectDetailState =
  | { status: 'loading' }
  | { status: 'ready'; detail: ProjectDetail }
  | { status: 'missing' }
  | { status: 'error'; message: string }

/** Events that change what the project page shows. */
const REFRESH_ON = new Set(['project.updated', 'project.message', 'node.updated'])

/** One project's page. In the served app it reads GET /api/projects/{id} and refreshes
 *  on project/node events; a project that does not exist is 'missing' — never a sample
 *  project. In vite dev / tests (no live backend) it returns the mock synchronously. */
export function useProjectDetail(id: string | undefined): ProjectDetailState {
  const [state, setState] = useState<ProjectDetailState>(() =>
    LIVE ? { status: 'loading' } : { status: 'ready', detail: mockProjectDetail(id) },
  )

  useEffect(() => {
    if (!LIVE) {
      setState({ status: 'ready', detail: mockProjectDetail(id) })
      return
    }
    if (!id) {
      setState({ status: 'missing' })
      return
    }
    let alive = true
    setState({ status: 'loading' })
    const load = (): void => {
      getProjectDetail(id)
        .then((detail) => {
          if (alive) setState({ status: 'ready', detail })
        })
        .catch((err: unknown) => {
          if (!alive) return
          if (err instanceof ApiError && err.status === 404) {
            setState({ status: 'missing' })
            return
          }
          // a failed refresh keeps what is shown; only a first load turns into an error
          setState((prev) =>
            prev.status === 'ready'
              ? prev
              : { status: 'error', message: err instanceof Error ? err.message : 'Could not load this project' },
          )
        })
    }
    load()
    const unsubscribe = subscribeEvents((e) => {
      if (REFRESH_ON.has(e.type)) load()
    }, ['project', 'node'])
    return () => {
      alive = false
      unsubscribe()
    }
  }, [id])

  return state
}
