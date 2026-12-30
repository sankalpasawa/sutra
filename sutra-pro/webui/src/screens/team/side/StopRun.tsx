import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { actionRefusal, isTaskId, stopTask } from '../../../api/teamActions'
import { fetchDepartment } from '../../../api/teamRun'
import { Button } from '../../../components/ui/Button'
import { Confirm } from '../../../components/ui/Dialog'
import { useRun } from '../RunContext'
import { several } from './words'

const NOTHING_TO_STOP = 'There is no work to stop any more.'

/** The Stop button of a run at work, with its question. The task to stop is read again when it is pressed, because a new run may have begun since the page
 *  read the project. */
export function StopRun(): ReactElement | null {
  const { deptId, run, state, nest, archived, reload } = useRun()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [error, setError] = useState('')
  const working = state.status === 'running'
  useEffect(() => {
    if (!working) setStopping(false)
  }, [working])
  if (run !== undefined || archived || !working) return null

  const crew = state.live.filter((l) => /^W-/.test(l.key)).length
  const built = nest?.root.done ?? 0
  const text = [
    crew > 1 ? `The ${crew} builders stop where they are.` : 'The team stops where it is.',
    built > 0 ? `The ${several(built, 'workflow')} that ${built === 1 ? 'is' : 'are'} built ${built === 1 ? 'stays' : 'stay'}.` : '',
    'You can go on from here at any time.',
  ]
    .filter(Boolean)
    .join(' ')

  async function stop(): Promise<void> {
    setBusy(true)
    setError('')
    try {
      const id = (await fetchDepartment(deptId)).live_task_id
      if (!isTaskId(id)) return setError(NOTHING_TO_STOP)
      await stopTask(id)
      setAsking(false)
      setStopping(true)
      reload()
    } catch (err) {
      setError(actionRefusal('stop', err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button look="ghost" icon="stop" disabled={stopping} onClick={() => setAsking(true)}>
        {stopping ? 'Stopping…' : 'Stop'}
      </Button>
      {asking && (
        <Confirm
          title="Stop the work?"
          text={text}
          yes="Stop"
          no="Let it go on"
          busy={busy}
          error={error}
          onYes={() => void stop()}
          onClose={() => {
            setAsking(false)
            setError('')
          }}
        />
      )}
    </>
  )
}
