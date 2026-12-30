import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { actionRefusal, setDecideForMe } from '../../../api/teamActions'
import { Switch } from '../../../components/ui/controls'
import { IconButton } from '../../../components/ui/Button'
import { Toast } from '../../../components/ui/Toast'

/** "Decide for me": the team answers its own questions. A press shows at once; the engine's answer then wins, and a refusal puts the old value
 *  back and says why. */
export function DecideSwitch({ deptId, value, disabled }: { deptId: string; value: boolean; disabled: boolean }): ReactElement {
  const [own, setOwn] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState('')
  // a newer state from the engine (another window, the run itself) replaces whatever this press showed
  useEffect(() => setOwn(null), [value])

  async function flip(next: boolean): Promise<void> {
    if (busy) return
    setOwn(next)
    setBusy(true)
    setRefused('')
    try {
      setOwn(await setDecideForMe(deptId, next))
    } catch (err) {
      setOwn(null)
      setRefused(actionRefusal('decide', err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Switch small label="Decide for me" title="The team answers its own questions. What costs money or sends something still comes to you." checked={own ?? value} disabled={disabled} onChange={(on) => void flip(on)} />
      {refused && (
        <Toast text={refused}>
          <IconButton small icon="x" label="Dismiss" onClick={() => setRefused('')} />
        </Toast>
      )}
    </>
  )
}
