import { useState } from 'react'
import type { FormEvent, ReactElement } from 'react'
import type { RuleOut } from '../../api/teamRules'
import { Button, IconButton } from '../../components/ui/Button'
import { UndoToast } from '../../components/ui/Toast'
import { useTeamRules } from '../../hooks/useTeamRules'
import { Coming, Part } from '../team/side/parts'

/** The rules that everybody in a team keeps in every run: take one away (for ten seconds it can be brought back), or write one more. */
export function TeamRules({ deptId }: { deptId: string }): ReactElement {
  const { rules, problem, saving, save, reload } = useTeamRules(deptId)
  const [text, setText] = useState('')
  const [gone, setGone] = useState<{ rule: RuleOut; at: number } | null>(null)
  const add = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    const line = text.replace(/\s+/g, ' ').trim()
    if (line && !saving && (await save((all) => [...all, { tag: 'custom', text: line }]))) setText('')
  }
  const take = async (rule: RuleOut, at: number): Promise<void> => {
    const one = (all: RuleOut[]): number => all.findIndex((r) => r.tag === rule.tag && r.text === rule.text)
    if (await save((all) => all.filter((_r, i) => i !== (all[at]?.text === rule.text ? at : one(all))))) setGone({ rule, at })
  }
  const back = async (): Promise<void> => {
    if (gone && !saving && (await save((all) => [...all.slice(0, gone.at), gone.rule, ...all.slice(gone.at)]))) setGone(null)
  }
  return (
    <Part title="Rules it always keeps" end={rules && rules.rules.length > 0 && <span className="k-num k-t12 k-m">{rules.rules.length}</span>}>
      {!rules && !problem && <Coming label="Loading its rules" />}
      {rules && (
        <>
          {rules.rules.length > 0 && (
            <ul className="org-rules">
              {rules.rules.map((r, i) => (
                <li key={`${i} ${r.text}`}>
                  <span className="k-gr k-wrap">{r.text}</span>
                  <IconButton small icon="x" label={`Take this rule away: ${r.text}`} disabled={saving} onClick={() => void take(r, i)} />
                </li>
              ))}
            </ul>
          )}
          {rules.full ? (
            <p className="k-t13 k-m">{rules.maxRules} rules are the most a team can keep.</p>
          ) : (
            <form onSubmit={(e) => void add(e)}>
              <input className="k-in" aria-label="Add a rule" placeholder="Add a rule" value={text} maxLength={rules.maxChars} readOnly={saving} onChange={(e) => setText(e.target.value)} />
            </form>
          )}
        </>
      )}
      {problem && (
        <p className="k-t13 k-bad" role="alert">
          {problem}{' '}
          {!rules && (
            <Button small onClick={reload}>
              Try again
            </Button>
          )}
        </p>
      )}
      {gone && <UndoToast key={`${gone.at} ${gone.rule.text}`} text={`“${gone.rule.text}” is taken away.`} onUndo={() => void back()} onGone={() => setGone(null)} />}
    </Part>
  )
}
