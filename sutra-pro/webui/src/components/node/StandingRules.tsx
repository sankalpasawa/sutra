/** StandingRules — a team node's "Standing rules" panel in the node drawer (GAP2 rules-notes). It lists
 *  the owner's lines for the team with a remove button each, and a small form to add one. Reads
 *  GET /api/departments/{id}/rules; add / remove save through the PUT (no model quota). */
import { useState } from 'react'
import type { ReactElement } from 'react'
import { Icon } from '../ui/Icon'
import { useTeamRules } from '../../hooks/useTeamRules'

export function StandingRules({ deptId }: { deptId: string }): ReactElement {
  const state = useTeamRules(deptId)
  const [draft, setDraft] = useState('')

  if (state.status === 'loading') return <p className="nd-muted">Loading the rules…</p>
  if (state.status === 'error') return <p className="nd-muted">Could not load the standing rules.</p>

  const { rules, maxRules, maxChars, full, pack } = state.rules
  const canAdd = draft.trim().length > 0 && !full && !state.saving

  return (
    <div className="nd-rules">
      {pack && <p className="nd-rules-pack">Practice pack: {pack.name}</p>}
      {rules.length === 0 ? (
        <p className="nd-empty">No standing rules yet.</p>
      ) : (
        <ul className="nd-rules-list">
          {rules.map((r, i) => (
            <li key={i} className="nd-rule">
              <span className="nd-rule-text">{r.text}</span>
              <button type="button" className="nd-rule-rm" aria-label="Remove this rule" disabled={state.saving} onClick={() => state.remove(i)}>
                <Icon name="close" size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="nd-rule-add"
        onSubmit={(e) => {
          e.preventDefault()
          if (!canAdd) return
          state.add(draft.trim())
          setDraft('')
        }}
      >
        <input
          type="text"
          value={draft}
          maxLength={maxChars}
          placeholder={full ? `Full — ${maxRules} rules` : 'Add a standing rule…'}
          aria-label="Add a standing rule"
          disabled={full || state.saving}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" className="btn" disabled={!canAdd}>
          Add
        </button>
      </form>
      {full && <p className="nd-muted">This team is at its {maxRules}-rule limit. Remove one to add another.</p>}
    </div>
  )
}
