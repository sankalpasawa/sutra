import { useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { actionRefusal, resetTeam } from '../../../api/teamActions'
import { Confirm } from '../../../components/ui/Dialog'
import { Field } from '../../../components/ui/controls'
import { useGate } from '../../start/useGate'
import { emptyBox, keepRequest } from '../../../lib/keptRequest'
import { sendRequest } from '../../../lib/sendRequest'
import { useRun } from '../RunContext'
import { dollars, sentence } from './words'

/** "Start over?" with the request in it, to be sent again as it is or changed. The run of now moves to the earlier runs; then the request goes to the
 *  team. When it does not arrive, this says why and sends it again on the next press; closed, the project's empty page still holds it. */
export function StartOver({ onClose }: { onClose: () => void }): ReactElement {
  const { deptId, name, chat, state, reload, expect } = useRun()
  const [text, setText] = useState(() => chat.find((m) => m.who === 'user')?.text ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { pass, gate } = useGate()
  const words = text.trim()
  // what is left of a budget has more places than the server takes, and it can be less than the least that it takes
  const [usd] = useState(() => (state.usd?.limit == null ? null : Math.max(1, Math.round(state.usd.limit * 100) / 100)))
  const gone = useRef(false)
  const close = (): void => {
    onClose()
    if (gone.current) reload()
  }

  async function start(): Promise<void> {
    if (!words) return setError('Write what the team should do.')
    setBusy(true)
    setError('')
    try {
      if (!(await pass())) return
      try {
        if (!gone.current) await resetTeam(deptId)
      } catch (err) {
        return setError(actionRefusal('reset', err))
      }
      gone.current = true
      keepRequest(deptId, words, usd)
      try {
        await sendRequest({ id: deptId, name }, words, [], usd)
      } catch (err) {
        return setError(`Your request was not sent. ${err instanceof Error ? sentence(err.message) : ''} The run before is kept under “Earlier versions and runs”.`.replace(/\s+/g, ' '))
      }
      emptyBox(deptId)
      expect()
      close()
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Confirm
        title="Start over?"
        text={`The team plans your request again and builds it from the beginning. What is built now moves to the earlier runs.${usd === null ? '' : ` It may cost up to ${dollars(usd)}.`}`}
        yes={gone.current ? 'Send it again' : 'Start over'}
        busy={busy}
        error={error}
        onYes={() => void start()}
        onClose={close}
      >
        <Field label="Your request">
          <textarea className="k-in" rows={3} aria-label="Your request" value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
      </Confirm>
      {gate}
    </>
  )
}
