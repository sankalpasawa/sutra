import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { PURPOSE_CHARS, putPurpose } from '../../api/org'
import { Button } from '../../components/ui/Button'
import type { OrgTeam } from './teams'

/** What a team is for, in its own words, and the box that changes it. */
export function Purpose({ team, open, onOpen, onKept }: { team: OrgTeam; open: boolean; onOpen: (open: boolean) => void; onKept: () => void }): ReactElement {
  const [kept, setKept] = useState<string | null>(null), said = kept ?? team.purpose
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), [wrong, setWrong] = useState('')
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => setKept(null), [team.purpose])
  useEffect(() => {
    if (!open) return
    setText(said)
    setWrong('')
    box.current?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the box begins with the words of the moment it opens
  }, [open])

  if (!open)
    return said ? (
      <p className="k-t14 k-f2 k-wrap">{said}</p>
    ) : (
      <div className="k-row org-nopurpose">
        <p className="k-t14 k-m k-gr">It has no purpose yet.</p>
        <Button small onClick={() => onOpen(true)}>Say what it is for</Button>
      </div>
    )

  const next = text.replace(/\s+/g, ' ').trim()
  const keep = (): void => {
    if (next === '' || busy) return
    if (next === said) return onOpen(false)
    setBusy(true)
    putPurpose(team.id, next).then(
      () => {
        setKept(next)
        setBusy(false)
        onOpen(false)
        onKept()
      },
      () => {
        setBusy(false)
        setWrong('It could not be kept. Try again.')
      },
    )
  }
  return (
    <div className="k-col org-purpose">
      <textarea
        ref={box}
        className="k-in"
        rows={3}
        aria-label="What the team is for"
        placeholder="What is this team for?"
        maxLength={PURPOSE_CHARS}
        value={text}
        readOnly={busy}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' && !(e.key === 'Enter' && !e.shiftKey)) return
          e.preventDefault()
          e.stopPropagation()
          if (e.key === 'Enter') keep()
          else onOpen(false)
        }}
      />
      {wrong && <p className="k-t12 k-bad" role="alert">{wrong}</p>}
      <div className="k-row org-acts">
        <Button small disabled={next === '' || busy} onClick={keep}>Keep it</Button>
        <Button small look="ghost" disabled={busy} onClick={() => onOpen(false)}>Cancel</Button>
      </div>
    </div>
  )
}
