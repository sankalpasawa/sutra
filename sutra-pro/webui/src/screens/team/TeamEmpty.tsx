import { useId, useState } from 'react'
import type { FormEvent, ReactElement } from 'react'
import { ApiError } from '../../api/client'
import { projectSendRefusal, sendToProject } from '../../api/compose'
import { Icon } from '../../components/ui/Icon'
import { TeamAvatar } from './TeamAvatar'

/** A team with no run: say so, and let the owner tell Asha what to make. Sending is `POST /api/say?dept=` (a 409 means the team is
 *  working, a 403 that it was deleted); an archived team cannot be written to. `onSent` runs after the server took the message. */
export function TeamEmpty({
  dept,
  name,
  archived,
  onSent,
}: {
  dept: string
  name: string
  archived: boolean
  onSent: () => void
}): ReactElement {
  const id = useId()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const can = !archived && !busy && text.trim().length > 0

  async function send(e: FormEvent): Promise<void> {
    e.preventDefault()
    if (!can) return
    setBusy(true)
    setError('')
    try {
      await sendToProject(dept, text.trim())
      setText('')
      onSent()
    } catch (err) {
      setError(err instanceof ApiError ? projectSendRefusal(err.status, name) : 'Sutra Pro could not be reached. Check that it is still open.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="team-empty">
      <TeamAvatar who="asha" size={56} />
      <h2 className="bric">Nothing is running here. Tell Asha what to make.</h2>
      <form className="team-ask tb" onSubmit={(e) => void send(e)}>
        <label className="sr-only" htmlFor={id}>
          What should Asha make?
        </label>
        <textarea
          id={id}
          className="team-ask-box"
          rows={3}
          value={text}
          disabled={archived}
          placeholder={archived ? 'This project was deleted. It cannot be changed.' : 'Write what you want made…'}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="btn primary ctl tb-end" disabled={!can}>
          <Icon name="send" size={16} />
          <span className="lbl">Send to Asha</span>
        </button>
        {error && (
          <p className="tb-note team-error" role="alert">
            {error}
          </p>
        )}
      </form>
    </div>
  )
}
