import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { TEAM_NAME_CHARS, cleanTeamName, renameErrorWords, renameTeam, teamNameProblem } from '../../api/teams'

/** A team's name as a box in the head of its panel: Enter or leaving the box keeps it, Escape and the X of the panel give the old one back. A refused name stays; its reason
 *  stands in the panel under it (`org-rename-says`), because the head has room for one line. */
export function RenameTeam({ id, name, refused, onRefused, onDone }: { id: string; name: string; refused: boolean; onRefused: (why: string) => void; onDone: (name: string) => void }): ReactElement {
  const [value, setValue] = useState(name), [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null), over = useRef(false)
  useEffect(() => input.current?.select(), [])
  const leave = (said: string): void => {
    over.current = true
    onRefused('')
    onDone(said)
  }
  const keep = (): void => {
    if (over.current || busy) return
    const next = cleanTeamName(value), problem = next === '' ? '' : teamNameProblem(next)
    if (next === '' || next === name) return leave(name)
    if (problem) return onRefused(problem)
    setBusy(true)
    renameTeam(id, next).then(
      () => leave(next),
      (err) => {
        onRefused(renameErrorWords(err))
        setBusy(false)
      },
    )
  }
  return (
    <span className="org-rename">
      <input
        ref={input}
        className="k-in"
        aria-label="Name of the team"
        aria-invalid={refused || undefined}
        aria-describedby={refused ? 'org-rename-says' : undefined}
        value={value}
        maxLength={TEAM_NAME_CHARS}
        autoComplete="off"
        spellCheck={false}
        readOnly={busy}
        onChange={(e) => (setValue(e.target.value), onRefused(''))}
        onBlur={(e) => (e.relatedTarget?.getAttribute('aria-label') === 'Close' ? leave(name) : keep())}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== 'Escape') return
          e.preventDefault()
          e.stopPropagation()
          if (e.key === 'Enter') keep()
          else leave(name)
        }}
      />
    </span>
  )
}
