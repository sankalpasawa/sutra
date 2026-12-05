import type { ReactElement } from 'react'
import { useState } from 'react'
import { FUNCTION_WORD, TAG_WORD, TAGS } from '../../api/library'
import type { Pack, PackLine, Rule, RuleTag, TeamRules } from '../../api/library'
import { addRuleBody, packBody, removeRuleBody, useRules } from '../../hooks/useRules'

const INTRO =
  'Rules you give this team once. Every task of the team starts with them in front, so you do not have to repeat them. They are guidance the team reads, not a lock.'
const PRACTICE_INTRO = 'A starter pick adds lines for the five functions. It only adds or tightens; it never loosens a rule.'

const words = (query: string): string[] => query.trim().toLowerCase().split(/\s+/).filter(Boolean)
const hasAll = (hay: string, ws: string[]): boolean => ws.every((w) => hay.includes(w))

/** Whether a rule answers a search: its text or its tag word ("Never", "Ask me first") holds every word. */
export const ruleMatches = (r: Rule, query: string): boolean => hasAll(`${TAG_WORD[r.tag]} ${r.text}`.toLowerCase(), words(query))

/** Whether a practice-pack line answers a search: its function, tag or text holds every word. */
export const packLineMatches = (l: PackLine, query: string): boolean =>
  hasAll(`${FUNCTION_WORD[l.function] ?? l.function} ${TAG_WORD[l.tag as RuleTag] ?? l.tag} ${l.text}`.toLowerCase(), words(query))

/** A team's standing rules (Always / Ask me first / Never) with an add form and Remove, and the
 *  practice picks (GAP2 rules-notes). Every save PUTs the whole list and the pick; a save that
 *  another window beat shows the server's current list again (the `rev` guard). */
export function RulesEditor({ deptId, query = '' }: { deptId: string | null; query?: string }): ReactElement {
  const rules = useRules(deptId)
  const [tag, setTag] = useState<RuleTag>('always')
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')

  if (rules.status === 'loading') {
    return <div className="rl-state" role="status">Loading the rules…</div>
  }
  if (rules.status === 'missing') {
    return <div className="rl-state" role="status">Pick a team to see its standing rules.</div>
  }
  if (rules.status === 'error') {
    return (
      <div className="rl-state" role="alert">
        <p>The rules could not load right now.</p>
        <button type="button" className="btn" onClick={rules.reload}>Try again</button>
      </div>
    )
  }

  const data: TeamRules = rules.rules
  const atMax = data.rules.length >= data.maxRules
  const q = query.trim()
  // a rule keeps its place in the whole list (Remove names it by that place), whatever the search hides
  const rows = data.rules.map((rule, at) => ({ rule, at })).filter(({ rule }) => !q || ruleMatches(rule, q))
  const chosen = data.pack ? (rules.packs.find((p) => p.id === data.pack?.id) ?? null) : null
  const lines = chosen ? chosen.lines.filter((l) => !q || packLineMatches(l, q)) : []

  const run = async (body: Parameters<typeof rules.save>[0], after?: () => void): Promise<void> => {
    setError('')
    setSaved('')
    const got = await rules.save(body)
    if (got.ok) {
      setSaved('Saved.')
      after?.()
    } else {
      setError(got.error)
    }
  }

  const add = (): void => {
    const line = text.trim()
    if (!line) return
    void run(addRuleBody(data, tag, line), () => setText(''))
  }

  return (
    <section className="rl" aria-label="Standing rules">
      <h3 className="bric">Standing rules</h3>
      <p className="rl-intro">{INTRO}</p>

      {error && <p className="rl-err" role="alert">{error}</p>}

      {rows.length > 0 ? (
        <ul className="rl-list">
          {rows.map(({ rule: r, at: i }) => (
            <li key={`${r.tag}:${r.text}:${i}`} className="rl-row">
              <span className={`rule-tag ${r.tag}`}>{TAG_WORD[r.tag]}</span>
              <span className="rl-text">{r.text}</span>
              <button
                type="button"
                className="linkbtn rl-remove"
                onClick={() => void run(removeRuleBody(data, i))}
                disabled={rules.busy}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : q ? (
        lines.length === 0 && <p className="rl-empty">No rules or pack lines match “{q}”.</p>
      ) : (
        <p className="rl-empty">No rules yet.</p>
      )}
      <p className="rl-count">
        {data.rules.length} of {data.maxRules} rules
      </p>

      <div className="rl-add">
        <select value={tag} onChange={(e) => setTag(e.target.value as RuleTag)} aria-label="What kind of rule" disabled={rules.busy || atMax}>
          {TAGS.map((t) => (
            <option key={t} value={t}>
              {TAG_WORD[t]}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={text}
          maxLength={data.maxChars}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add()
            }
          }}
          aria-label="The rule"
          placeholder="For example: Never email a client without asking"
          disabled={rules.busy || atMax}
        />
        <button type="button" className="btn" onClick={add} disabled={rules.busy || atMax || !text.trim()}>
          Add
        </button>
      </div>

      <Practice packs={rules.packs} data={data} lines={lines} busy={rules.busy} onPick={(id) => void run(packBody(id))} />

      {saved && <p className="rl-saved" role="status">{saved}</p>}
    </section>
  )
}

function Practice({
  packs,
  data,
  lines,
  busy,
  onPick,
}: {
  packs: Pack[]
  data: TeamRules
  /** The chosen pack's lines that answer the search. */
  lines: PackLine[]
  busy: boolean
  onPick: (id: string) => void
}): ReactElement | null {
  if (packs.length === 0) return null
  const picked = data.pack ? data.pack.id : ''
  const chosen = packs.find((p) => p.id === picked) ?? null
  return (
    <div className="rl-practice">
      <h4 className="bric">Practice</h4>
      <p className="rl-intro">{PRACTICE_INTRO}</p>
      <div className="rl-packs" role="group" aria-label="Practice">
        <button type="button" className={`btn ghost${picked === '' ? ' on' : ''}`} aria-pressed={picked === ''} onClick={() => onPick('')} disabled={busy}>
          None
        </button>
        {packs.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`btn ghost${p.id === picked ? ' on' : ''}`}
            aria-pressed={p.id === picked}
            onClick={() => onPick(p.id)}
            disabled={busy}
          >
            {p.name}
          </button>
        ))}
      </div>
      {chosen && (
        <>
          <p className="rl-use">{chosen.useCase}</p>
          <ul className="rl-packlines">
            {lines.map((l, i) => (
              <li key={i}>
                <b>{FUNCTION_WORD[l.function] ?? l.function}</b>, {(TAG_WORD[l.tag as RuleTag] ?? l.tag).toLowerCase()}: {l.text}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
