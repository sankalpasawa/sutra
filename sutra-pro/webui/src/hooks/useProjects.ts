import { useCallback, useEffect, useRef, useState } from 'react'
import type { Project } from '../api/types'
import { fetchProjects } from '../api/live'
import { subscribeEvents } from '../api/events'

/** Project-level invalidations that should refetch the list + status dots. */
const REFETCH_ON = new Set(['project.created', 'project.updated', 'node.updated'])

/** The projects (sidebar, Agent Org map): starts empty and fills from GET /api/projects, refetching on
 *  SSE invalidations. A failed read leaves the list as it was (empty at first) — never a sample project.
 *  Only the sidebar's plans group reads it (Sidebar.tsx). */
export function useProjects(): { projects: Project[]; reload: () => void } {
  const [projects, setProjects] = useState<Project[]>([])
  const read = useRef<() => void>(() => {})

  useEffect(() => {
    let alive = true
    let asked = 0
    let shown = 0
    const load = (): void => {
      const mine = ++asked
      fetchProjects()
        .then((p) => {
          // a read that was asked earlier and answers later never brings back what a newer one took away
          if (alive && mine > shown) {
            shown = mine
            setProjects(p)
          }
        })
        .catch(() => {})
    }
    read.current = load
    load()
    const unsubscribe = subscribeEvents((e) => {
      if (REFETCH_ON.has(e.type)) load()
    }, ['project', 'node'])
    return () => {
      alive = false
      unsubscribe()
    }
  }, [])

  const reload = useCallback(() => read.current(), [])
  return { projects, reload }
}
