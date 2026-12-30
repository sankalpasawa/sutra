import { useState } from 'react'
import type { ReactElement } from 'react'
import { actionRefusal, resetTeam } from '../../../api/teamActions'
import { Confirm } from '../../../components/ui/Dialog'
import { Field } from '../../../components/ui/controls'
import { useGate } from '../../start/useGate'
import { emptyBox, keepRequest } from '../../../lib/keptRequest'
import { sendRequest } from '../../../lib/sendRequest'
import { useRun } from '../RunContext'

/** "Start over?" with the request in it, to be sent again as it is or changed. The run of now moves to the earlier runs; then the request goes to the
 *  team. When it does not arrive, the project's empty page still holds it. */
export function StartOver({ onClose }: { onClose: () => void }): ReactElement {
  const { deptId, name, chat, state, reload, expect } = useRun()
  const [text, setText] = useState(() => chat.find((m) => m.who === 'user')?.text ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { pass, gate } = useGate()
  const words = text.trim()

  async function start(): Promise<void> {
    if (!words) return setError('Write what the team should do.')
    setBusy(true)
    setError('')
    try {
      if (!(await pass())) return
      try {
        await resetTeam(deptId)
      } catch (err) {
        return setError(actionRefusal('reset', err))
      }
      const usd = state.usd?.limit ?? null
      keepRequest(deptId, words, usd)
      try {
        await sendRequest({ id: deptId, name }, words, [], usd)
        emptyBox(deptId)
        expect()
      } catch {
        // the request stands in the box of the empty page, which says that it is still there
      }
      onClose()
      reload()
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Confirm
        title="Start over?"
        text="The team plans your request again and builds it from the beginning. What is built now moves to the earlier runs."
        yes="Start over"
        busy={busy}
        error={error}
        onYes={() => void start()}
        onClose={onClose}
      >
        <Field label="Your request">
          <textarea className="k-in" rows={3} aria-label="Your request" value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
      </Confirm>
      {gate}
    </>
  )
}
