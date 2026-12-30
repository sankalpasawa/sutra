import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { actionRefusal } from '../../../api/teamActions'
import { Switch } from '../../../components/ui/controls'
import { IconButton } from '../../../components/ui/Button'
import { Toast } from '../../../components/ui/Toast'

/** "Decide for me": the team answers its own questions. A press shows at once; the engine's answer (`save`) then wins, and a refusal puts the old value
 *  back and says why. */
export function DecideSwitch({ value, disabled, title = 'The team answers its own questions. What costs money or sends something still comes to you.', save }: { value: boolean; disabled?: boolean; title?: string; save: (on: boolean) => Promise<boolean> }): ReactElement {
  const [own, setOwn] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState('')
  // a newer state from the engine (another window, the run itself) replaces whatever this press showed
  useEffect(() => setOwn(null), [value])
  const now = own ?? value

  async function flip(next: boolean): Promise<void> {
    if (busy) return
    setOwn(next)
    setBusy(true)
    setRefused('')
    try {
      setOwn(await save(next))
    } catch (err) {
      setOwn(now)
      setRefused(actionRefusal('decide', err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Switch small label="Decide for me" title={title} checked={now} disabled={disabled} onChange={(on) => void flip(on)} />
      {refused && (
        <Toast text={refused}>
          <IconButton small icon="x" label="Dismiss" onClick={() => setRefused('')} />
        </Toast>
      )}
    </>
  )
}
