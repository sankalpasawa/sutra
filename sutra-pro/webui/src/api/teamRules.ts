/** Standing rules of a team — the node drawer's "Standing rules" panel (add / remove a line). GAP2
 *  rules-notes; sutra_app/orchestrator/api/rules_notes.py.
 *
 *    GET /api/departments/{id}/rules   rules_notes.py:61 -> TeamRulesOut
 *      TeamRulesOut   standing_rules.py:79  {dept_id, rules: RuleOut[], pack: PackOut|null, declined, rev, max_rules, max_chars}
 *      RuleOut        standing_rules.py:55  {tag, text}
 *    PUT /api/departments/{id}/rules   {rules?, pack?, rev?} -> TeamRulesOut   (needs the token, D81)
 *      `rev` is the rev of the list the owner read: a list that changed since is refused (409-ish, `details.current`).
 *
 *  The PUT is a write but spends no model quota, so it is wired here; tests stub fetch. */
import { api, ApiError } from './client'

const ID_PATTERN = /^[A-Za-z0-9_.:\-]{1,120}$/

export interface RuleOut {
  tag: string
  text: string
}
export interface PackOut {
  id: string
  name: string
  use_case: string
  fits: string
  lines: Array<{ function: string; tag: string; text: string }>
}
export interface TeamRulesOut {
  dept_id: string
  rules: RuleOut[]
  pack: PackOut | null
  declined: string[]
  rev: string
  max_rules: number
  max_chars: number
}

export interface TeamRulesView {
  deptId: string
  rules: RuleOut[]
  pack: { id: string; name: string } | null
  rev: string
  maxRules: number
  maxChars: number
  full: boolean
}

export function mapRules(out: TeamRulesOut): TeamRulesView {
  const rules = Array.isArray(out?.rules) ? out.rules.filter((r) => r && typeof r.text === 'string') : []
  const maxRules = typeof out?.max_rules === 'number' ? out.max_rules : 12
  return {
    deptId: out?.dept_id ?? '',
    rules: rules.map((r) => ({ tag: String(r.tag ?? ''), text: String(r.text ?? '') })),
    pack: out?.pack ? { id: out.pack.id, name: out.pack.name } : null,
    rev: out?.rev ?? '',
    maxRules,
    maxChars: typeof out?.max_chars === 'number' ? out.max_chars : 2000,
    full: rules.length >= maxRules,
  }
}

/** GET /api/departments/{id}/rules. */
export async function fetchRules(deptId: string): Promise<TeamRulesView> {
  if (!ID_PATTERN.test(deptId)) throw new ApiError(404, `GET /api/departments/${deptId}/rules -> 404`, 'not_found')
  const out = await api.get<TeamRulesOut>(`/api/departments/${deptId}/rules`)
  return mapRules(out)
}

/** PUT /api/departments/{id}/rules — replaces the whole owner list (with `rev` for a safe save). */
export async function putRules(deptId: string, rules: RuleOut[], rev: string): Promise<TeamRulesView> {
  if (!ID_PATTERN.test(deptId)) throw new ApiError(404, `PUT /api/departments/${deptId}/rules -> 404`, 'not_found')
  const out = await api.put<TeamRulesOut>(`/api/departments/${deptId}/rules`, { rules, rev })
  return mapRules(out)
}

/** Add one line to the team's list, then save (the list the drawer shows is sent back). */
export function addRule(current: TeamRulesView, text: string): Promise<TeamRulesView> {
  const line = text.replace(/\s+/g, ' ').trim()
  const rules = [...current.rules, { tag: 'custom', text: line }]
  return putRules(current.deptId, rules, current.rev)
}

/** Remove the line at `index`, then save. */
export function removeRule(current: TeamRulesView, index: number): Promise<TeamRulesView> {
  const rules = current.rules.filter((_r, i) => i !== index)
  return putRules(current.deptId, rules, current.rev)
}

/* ---------------- mock (vite dev / tests only) ---------------- */

export function mockRules(deptId: string): TeamRulesOut {
  return {
    dept_id: ID_PATTERN.test(deptId) ? deptId : 'web',
    rules: [
      { tag: 'custom', text: 'Keep the hero copy under 12 words.' },
      { tag: 'custom', text: 'Never promise a launch date we have not agreed.' },
    ],
    pack: { id: 'money-movement', name: 'Money movement', use_case: 'payments', fits: 'teams that move money', lines: [] },
    declined: [],
    rev: 'abc123def456',
    max_rules: 12,
    max_chars: 2000,
  }
}
