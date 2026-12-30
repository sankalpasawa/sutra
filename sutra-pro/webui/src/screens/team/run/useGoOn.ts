import { useState } from 'react'
import type { ReactElement } from 'react'
import { actionRefusal, continuableTask, continueTask } from '../../../api/teamActions'
import { useGate } from '../../../hooks/useGate'
import { useRun } from '../RunContext'

export interface GoOn {
  /** The run can go on from where it stopped, and you may say so. */
  can: boolean
  /** It stopped as a part of a project of several teams, and goes on from there: that project; '' for any other run. */
  project: string
  busy: boolean
  /** Why it did not, in plain words, until it is read (`clear`) or pressed again. */
  refused: string
  clear: () => void
  start: () => void
  /** What stands in the way, when something does: a sign-in, or the room that programs run in. */
  gate: ReactElement | null
}

/** "Go on": the run's newest task goes on from where it stopped, with everything that is built. */
export function useGoOn(): GoOn {
  const { run, dept, archived, expect } = useRun()
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState('')
  const { pass, gate } = useGate()
  const task = run || archived ? null : continuableTask(dept)
  const go = async (id: string): Promise<void> => {
    setBusy(true)
    setRefused('')
    try {
      if (!(await pass())) return
      await continueTask(id)
      expect()
    } catch (err) {
      setRefused(actionRefusal('continue', err))
    } finally {
      setBusy(false)
    }
  }
  const project = !run && !archived && ['stopped', 'crashed'].includes(dept.last_status ?? '') ? (dept.project_id ?? '') : ''
  return { can: task !== null, project, busy, refused, clear: () => setRefused(''), start: () => void (task && !busy && go(task)), gate }
}
