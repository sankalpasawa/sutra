import type { ReactElement } from 'react'
import { useEffect, useRef, useState } from 'react'
import { fetchDecideDefault, saveDecideDefault } from '../../api/startDecide'
import { actionRefusal } from '../../api/teamActions'

/** The words of the switch, from deck 02's run popover: what it does, and what it never does. */
export const DECIDE_HINT = 'The team picks the suggested answer and keeps going. Money and approvals still come to you.'

/** Decide for me, on the composer beside the budget. It reads the switch for the project picked (GET /api/engine/settings?dept=, the team's own
 *  choice) or, with none picked, the owner's default for every team (GET /api/engine/settings), and a click KEEPS it where the engine reads it
 *  (api/startDecide.ts): the team's switch for a picked project, the engine default otherwise. `onChange` hands the composer what the request
 *  carries (`decide_for_me: true` on a brief for the org chat). It is not drawn until the engine has answered, so it never shows a guess. */
export function DecideForMe({ dept, onChange }: { dept: string; onChange: (on: boolean) => void }): ReactElement | null {
  const [on, setOn] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const handed = useRef(onChange)
  handed.current = onChange

  useEffect(() => {
    let alive = true
    setOn(null)
    setNote('')
    fetchDecideDefault(dept).then(
      (v) => alive && setOn(v),
      () => alive && setOn(false), // unreadable: shown off; a click still writes the real value
    )
    return () => {
      alive = false
    }
  }, [dept])

  useEffect(() => {
    if (on !== null) handed.current(on)
  }, [on])

  if (on === null) return null

  async function flip(): Promise<void> {
    if (busy || on === null) return
    const next = !on
    setOn(next) // shown at once; the engine's answer then wins, and a refusal puts it back
    setBusy(true)
    setNote('')
    try {
      setOn(await saveDecideDefault(dept, next))
    } catch (err) {
      setOn(!next)
      setNote(actionRefusal('decide', err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        className={`ctx-chip ctl start-switch${on ? ' on' : ''}`}
        title={DECIDE_HINT}
        disabled={busy}
        onClick={() => void flip()}
      >
        <span className="start-switch-track" aria-hidden="true">
          <i />
        </span>
        <span className="lbl">Decide for me</span>
      </button>
      {note && (
        <span className="tb-note start-switch-note" role="alert">
          {note}
        </span>
      )}
    </>
  )
}
