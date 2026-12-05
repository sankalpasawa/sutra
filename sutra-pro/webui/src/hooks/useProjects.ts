import { useCallback, useEffect, useState } from 'react'
import type { Project } from '../api/types'
import { getProjects } from '../data/source'
import { subscribeEvents } from '../api/events'
import { LIVE } from '../api/config'
import { mockProjects } from '../data/mock'

/** Project-level invalidations that should refetch the list + status dots. */
const REFETCH_ON = new Set(['project.created', 'project.updated', 'node.updated'])

/** The projects (sidebar, Agent Org map). Served app: starts empty and fills from
 *  GET /api/projects, refetching on SSE invalidations — never a flash of sample
 *  projects. Vite dev / tests: the mock, synchronously. `reload` re-reads it now (the
 *  sidebar calls it after a rename or delete, which emits no project event of its own). */
export function useProjects(): { projects: Project[]; reload: () => void } {
  const [projects, setProjects] = useState<Project[]>(() => (LIVE ? [] : mockProjects))
  const [tick, setTick] = useState(0)
  const reload = useCallback(() => setTick((t) => t + 1), [])

  useEffect(() => {
    let alive = true
    const load = (): void => {
      getProjects()
        .then((p) => {
          if (alive) setProjects(p)
        })
        .catch(() => {})
    }
    load()
    const unsubscribe = subscribeEvents((e) => {
      if (REFETCH_ON.has(e.type)) load()
    }, ['project', 'node'])
    return () => {
      alive = false
      unsubscribe()
    }
  }, [tick])

  return { projects, reload }
}
