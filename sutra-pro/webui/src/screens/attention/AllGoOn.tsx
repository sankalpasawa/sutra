import type { ReactElement } from 'react'
import { useState } from 'react'
import type { HeadsUpRow } from '../../api/attention'
import { actionRefusal, continueTask } from '../../api/teamActions'
import { Button } from '../../components/ui/Button'
import { useGate } from '../../hooks/useGate'

/** One press for all the projects whose question the closed app cut off: each goes on, and asks again. */
export function AllGoOn({ rows, onStarted, onSaid }: { rows: readonly HeadsUpRow[]; onStarted: (taskId: string) => void; onSaid: (words: string) => void }): ReactElement {
  const { pass, gate } = useGate()
  const [busy, setBusy] = useState(false)
  const start = async (): Promise<void> => {
    setBusy(true)
    let on = 0
    let refused = ''
    try {
      if (!(await pass())) return
      for (const row of rows) {
        try {
          await continueTask(row.taskId)
          on += 1
          onStarted(row.taskId)
        } catch (err) {
          refused ||= `${row.deptName || 'One project'} did not go on. ${actionRefusal('continue', err)}`
        }
      }
      onSaid([on > 0 && `${on === 1 ? '1 project goes' : `${on} projects go`} on and ${on === 1 ? 'asks' : 'ask'} you again.`, refused].filter(Boolean).join(' '))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Button look="primary" icon="play" disabled={busy} onClick={() => void start()}>
        {busy ? 'Starting…' : `Let all ${rows.length} go on`}
      </Button>
      {gate}
    </>
  )
}
