import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { TEAM_NAME_CHARS, cleanTeamName, renameErrorWords, renameTeam, teamNameProblem } from '../../api/teams'

/** A team's name as a box in the head of its panel: Enter or leaving the box keeps it, Escape gives the old one back. A refused name stays, with its reason. */
export function RenameTeam({ id, name, onDone }: { id: string; name: string; onDone: (name: string) => void }): ReactElement {
  const [value, setValue] = useState(name), [wrong, setWrong] = useState(''), [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null), over = useRef(false)
  useEffect(() => input.current?.select(), [])
  const leave = (said: string): void => {
    over.current = true
    onDone(said)
  }
  const keep = (): void => {
    if (over.current || busy) return
    const next = cleanTeamName(value), problem = next === '' ? '' : teamNameProblem(next)
    if (next === '' || next === name) return leave(name)
    if (problem) return setWrong(problem)
    setBusy(true)
    renameTeam(id, next).then(
      () => leave(next),
      (err) => {
        setWrong(renameErrorWords(err))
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
        aria-invalid={wrong ? true : undefined}
        aria-describedby={wrong ? 'org-rename-says' : undefined}
        value={value}
        maxLength={TEAM_NAME_CHARS}
        autoComplete="off"
        spellCheck={false}
        readOnly={busy}
        onChange={(e) => (setValue(e.target.value), setWrong(''))}
        onBlur={keep}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== 'Escape') return
          e.preventDefault()
          e.stopPropagation()
          if (e.key === 'Enter') keep()
          else leave(name)
        }}
      />
      {wrong && <span id="org-rename-says" role="alert" className="k-t12 k-bad">{wrong}</span>}
    </span>
  )
}
