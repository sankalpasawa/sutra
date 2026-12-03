import { useEffect, useState } from 'react'
import type { Project } from '../api/types'
import { getProjects } from '../data/source'
import { subscribeEvents } from '../api/events'
import { mockProjects } from '../data/mock'

/** Project-level invalidations that should refetch the list + status dots. */
const REFETCH_ON = new Set(['project.created', 'project.updated', 'node.updated'])

/** The projects for the sidebar. Starts from mock (instant, no flash), refines
 *  from GET /api/projects in live mode, and refetches on SSE invalidations. */
export function useProjects(): { projects: Project[] } {
  const [projects, setProjects] = useState<Project[]>(mockProjects)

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
  }, [])

  return { projects }
}
