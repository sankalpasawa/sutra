import { useState } from 'react'
import type { FormEvent, ReactElement } from 'react'
import { RULE_TAGS } from '../../api/teamRules'
import type { RuleOut, RuleTag } from '../../api/teamRules'
import { Button, IconButton } from '../../components/ui/Button'
import { Select } from '../../components/ui/controls'
import { UndoToast } from '../../components/ui/Toast'
import { useTeamRules } from '../../hooks/useTeamRules'
import { Coming, Part } from '../team/side/parts'

/** How a rule counts, in the words of the page. The title over the list says "always" already, so only the other two stand before their rule. */
const COUNTS: Record<RuleTag, string> = { always: 'Always', ask: 'Ask me first', never: 'Never' }

/** The rules that everybody in a team keeps in every run: take one away (for ten seconds it can be brought back), or write one more. */
export function TeamRules({ deptId }: { deptId: string }): ReactElement {
  const { rules, problem, saving, save, reload } = useTeamRules(deptId)
  const [text, setText] = useState(''), [tag, setTag] = useState<RuleTag>('always')
  const [gone, setGone] = useState<{ rule: RuleOut; at: number } | null>(null)
  const add = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    const line = text.replace(/\s+/g, ' ').trim()
    if (line && !saving && (await save((all) => [...all, { tag, text: line }]))) setText('')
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
                  <span className="k-gr k-wrap">{r.tag !== 'always' && <span className="k-m">{COUNTS[r.tag]}: </span>}{r.text}</span>
                  <IconButton small icon="x" label={`Take this rule away: ${r.text}`} disabled={saving} onClick={() => void take(r, i)} />
                </li>
              ))}
            </ul>
          )}
          {rules.full ? (
            <p className="k-t13 k-m">{rules.maxRules} rules are the most a team can keep.</p>
          ) : (
            <form className="org-rule" onSubmit={(e) => void add(e)}>
              <Select small width={124} label="How the rule counts" value={tag} disabled={saving} onChange={setTag} options={RULE_TAGS.map((value) => ({ value, label: COUNTS[value] }))} />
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
