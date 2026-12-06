import { useEffect, useState } from 'react'
import type { Project } from '../api/types'
import { fetchProjects } from '../api/live'
import { subscribeEvents } from '../api/events'

/** Project-level invalidations that should refetch the list + status dots. */
const REFETCH_ON = new Set(['project.created', 'project.updated', 'node.updated'])

/** The projects (sidebar, Agent Org map): starts empty and fills from GET /api/projects, refetching on
 *  SSE invalidations. A failed read leaves the list as it was (empty at first) — never a sample project.
 *  Only the sidebar's plans group reads it (Sidebar.tsx). */
export function useProjects(): { projects: Project[] } {
  const [projects, setProjects] = useState<Project[]>([])

  useEffect(() => {
    let alive = true
    const load = (): void => {
      fetchProjects()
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
