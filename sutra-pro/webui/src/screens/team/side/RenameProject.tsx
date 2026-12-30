import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { TEAM_NAME_CHARS, cleanTeamName, renameErrorWords, renameTeam, teamNameProblem } from '../../../api/teams'
import { Kbd } from '../../../components/ui/controls'
import { useTeamList } from '../../../hooks/useTeamList'
import { useRun } from '../RunContext'

/** The project's name as a box, in its own place in the bar. Enter keeps what is written, Escape gives the old name back, and leaving the box keeps it
 *  too. A name that is refused stays in the box, with the reason beside it, and is not sent again: leaving the box then gives the old name back. */
export function RenameProject({ onDone }: { onDone: () => void }): ReactElement {
  const { deptId, name, reload } = useRun()
  const teams = useTeamList()
  const [value, setValue] = useState(name)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const over = useRef(false)
  const refused = useRef('')
  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])

  const leave = (): void => {
    over.current = true
    onDone()
  }
  const refuse = (what: string, why: string): void => {
    refused.current = what
    setError(why)
  }
  async function keep(left: boolean): Promise<void> {
    if (over.current || busy) return
    const next = cleanTeamName(value)
    if (next === '' || next === name) return leave()
    if (next === refused.current) return left ? leave() : undefined
    const wrong = teamNameProblem(next)
    if (wrong) return refuse(next, wrong)
    setBusy(true)
    try {
      await renameTeam(deptId, next)
      teams.reload()
      reload()
      leave()
    } catch (err) {
      refuse(next, renameErrorWords(err))
      setBusy(false)
    }
  }

  return (
    <span className="rs-rename">
      <input
        ref={input}
        className="k-in"
        aria-label="Name of the project"
        aria-invalid={error ? true : undefined}
        aria-describedby="rs-rename-says"
        value={value}
        maxLength={TEAM_NAME_CHARS}
        autoComplete="off"
        spellCheck={false}
        readOnly={busy}
        onChange={(e) => {
          setValue(e.target.value)
          setError('')
          refused.current = ''
        }}
        onBlur={() => void keep(true)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== 'Escape') return
          e.preventDefault()
          e.stopPropagation()
          if (e.key === 'Enter') void keep(false)
          else leave()
        }}
      />
      <span id="rs-rename-says" role={error ? 'alert' : undefined} className={`k-t12 ${error ? 'k-bad' : 'k-m'}`}>
        {error || (
          <>
            <Kbd>Enter</Kbd> keeps it
          </>
        )}
      </span>
    </span>
  )
}
