import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { actionRefusal, stopTask, stoppableTask } from '../../../api/teamActions'
import { fetchDepartment } from '../../../api/teamRun'
import { Button } from '../../../components/ui/Button'
import { Confirm } from '../../../components/ui/Dialog'
import { useRun } from '../RunContext'
import { isPlanned } from '../map/nest'
import { comesOf, takenAlong } from '../phase'
import { several } from '../../../lib/words'

const NOTHING_TO_STOP = 'There is no work to stop any more.'

/** The Stop button of a run at work, or of a request that is still to begin. */
export function StopRun(): ReactElement | null {
  const { dept, run, state, archived } = useRun()
  const [asking, setAsking] = useState(false)
  const [stopping, setStopping] = useState(false)
  const on = state.status === 'running' || (comesOf(dept, true) !== null && stoppableTask(dept) !== null)
  useEffect(() => {
    if (!on) setStopping(false)
  }, [on])
  if (run !== undefined || archived || !on) return null
  return (
    <>
      <Button look="ghost" icon="stop" disabled={stopping} onClick={() => setAsking(true)}>
        {stopping ? 'Stopping…' : 'Stop'}
      </Button>
      {asking && <StopQuestion onClose={() => setAsking(false)} onStopped={() => setStopping(true)} />}
    </>
  )
}

/** "Stop the work?", for a run at work and for one that waits for you. The task to stop is read again when it is pressed, because a new run may have begun
 *  since the page read the project. */
export function StopQuestion({ onClose, onStopped }: { onClose: () => void; onStopped?: () => void }): ReactElement {
  const { deptId, dept, state, chat, nest, reload } = useRun()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const crew = state.live.filter((l) => /^W-/.test(l.key)).length
  const built = nest?.root.done ?? 0
  // the run itself knows sooner than its team's row that it is at work
  const begun = state.runId !== '' && state.status === 'running'
  const text = !begun && comesOf(dept, state.runId !== '') !== null ? 'The team has not begun. Your request stays in the chat.' : [
    crew > 1 ? `The ${crew} builders stop where they are.` : 'The team stops where it is.',
    built > 0 ? `The ${several(built, 'workflow')} that ${built === 1 ? 'is' : 'are'} built ${built === 1 ? 'stays' : 'stay'}.` : '',
    isPlanned(nest) ? 'You can go on from here at any time.' : `The plan is not finished. When you go on, it is made again, from ${takenAlong(chat)}.`,
  ]
    .filter(Boolean)
    .join(' ')

  async function stop(): Promise<void> {
    setBusy(true)
    setError('')
    try {
      const id = stoppableTask(await fetchDepartment(deptId))
      if (!id) return setError(NOTHING_TO_STOP)
      await stopTask(id)
      onStopped?.()
      onClose()
      reload()
    } catch (err) {
      setError(actionRefusal('stop', err))
    } finally {
      setBusy(false)
    }
  }

  return <Confirm title="Stop the work?" text={text} yes="Stop" no="Let it go on" busy={busy} error={error} onYes={() => void stop()} onClose={onClose} />
}
