import { useState } from 'react'
import type { FormEvent, ReactElement } from 'react'
import { IconButton } from '../../components/ui/Button'
import { useTeamRules } from '../../hooks/useTeamRules'
import { Coming, Part } from '../team/side/parts'

/** The rules that everybody in a team keeps in every run: take one away, or write one more. */
export function TeamRules({ deptId }: { deptId: string }): ReactElement {
  const state = useTeamRules(deptId), [text, setText] = useState('')
  const rules = state.status === 'ready' ? state.rules : null
  const add = (e: FormEvent): void => {
    e.preventDefault()
    if (text.trim() === '' || state.saving) return
    state.add(text)
    setText('')
  }
  return (
    <Part title="Rules it always keeps" end={rules && rules.rules.length > 0 && <span className="k-num k-t12 k-m">{rules.rules.length}</span>}>
      {state.status === 'loading' && <Coming label="Loading its rules" />}
      {state.status === 'error' && <p className="k-t13 k-bad" role="alert">{state.message}</p>}
      {rules && (
        <>
          {rules.rules.length > 0 && (
            <ul className="org-rules">
              {rules.rules.map((r, i) => (
                <li key={`${i} ${r.text}`}>
                  <span className="k-gr k-wrap">{r.text}</span>
                  <IconButton small icon="x" label={`Take this rule away: ${r.text}`} disabled={state.saving} onClick={() => state.remove(i)} />
                </li>
              ))}
            </ul>
          )}
          {rules.full ? (
            <p className="k-t13 k-m">{rules.maxRules} rules are the most a team can keep.</p>
          ) : (
            <form onSubmit={add}>
              <input className="k-in" aria-label="Add a rule" placeholder="Add a rule" value={text} maxLength={rules.maxChars} readOnly={state.saving} onChange={(e) => setText(e.target.value)} />
            </form>
          )}
        </>
      )}
    </Part>
  )
}
