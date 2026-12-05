import { useCallback, useEffect, useState } from 'react'
import { fetchTeamAgents } from '../api/chat'
import type { TeamAgent } from '../api/chat'
import { fetchTask } from '../api/sessionFeed'
import type { TaskOut } from '../api/sessionFeed'

/** The agents behind one plan step, read in two GETs: the step's task (`GET /api/tasks/{id}`: its run and its team), then
 *  that run's agents (`GET /api/teams/{dept}/agents?run={run}`). A step with no task has not started: nothing is requested. */
export type RunAgents =
  | { status: 'not-started' }
  | { status: 'loading' }
  | { status: 'ready'; task: TaskOut; run: string; agents: TeamAgent[] }
  | { status: 'error'; message: string }

export interface UseRunAgents {
  read: RunAgents
  /** Read both again (the "Try again" of an error). */
  retry: () => void
}

/** The agents of ONE run: the server is asked for the run, and a row stamped with another run is dropped here too. */
export async function readRunAgents(taskId: string): Promise<Exclude<RunAgents, { status: 'loading' | 'error' }>> {
  const task = await fetchTask(taskId)
  if (!task.run_id) return { status: 'not-started' }
  const rows = await fetchTeamAgents(task.dept_id, task.run_id)
  return { status: 'ready', task, run: task.run_id, agents: rows.filter((a) => a.run_id === task.run_id) }
}

/** The agents of a plan step's run. Nothing is read before this hook mounts, so a host mounts it only once the step is opened.
 *  `stamp` is anything that changes when the step moves (its state): a new value reads again, keeping what is shown meanwhile. */
export function useRunAgents(taskId: string | null | undefined, stamp = ''): UseRunAgents {
  const [read, setRead] = useState<RunAgents>(taskId ? { status: 'loading' } : { status: 'not-started' })
  const [tick, setTick] = useState(0)
  const retry = useCallback(() => {
    setRead({ status: 'loading' })
    setTick((t) => t + 1)
  }, [])

  useEffect(() => {
    if (!taskId) {
      setRead({ status: 'not-started' })
      return
    }
    let alive = true
    readRunAgents(taskId)
      .then((got) => {
        if (alive) setRead(got)
      })
      .catch((err: unknown) => {
        if (!alive) return
        // a failed refresh keeps what is shown; only a first read turns into an error
        setRead((prev) => (prev.status === 'ready' ? prev : { status: 'error', message: err instanceof Error ? err.message : 'The agents could not be read.' }))
      })
    return () => {
      alive = false
    }
  }, [taskId, stamp, tick])

  return { read, retry }
}
