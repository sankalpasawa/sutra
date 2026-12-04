/** The team's standing rules and practice pick (GAP2 rules-notes). The contract is the router
 *  sutra_app/orchestrator/api/rules_notes.py and the models in sutra_app/orchestrator/standing_rules.py.
 *
 *    GET /api/departments                     -> [{id, name, ...}]   every team, chart order (departments.py)
 *    GET /api/packs                           -> PackOut[]           the practice packs (standing_rules.py packs_out)
 *    GET /api/departments/{id}/rules          -> TeamRulesOut        the team's rules, its pick, its rev (404 not_found)
 *    PUT /api/departments/{id}/rules {rules?, pack?, rev?}           replace the list and/or the pick (token)
 *
 *  Reads need no token; the PUT carries X-Sutra-Token. A rule is guidance the team reads in front of
 *  every task — not a lock. A pick only ADDS lines; it never loosens a rule. */
import { api, ApiError } from './client'

/* ---------------- wire shapes ---------------- */

export type RuleTag = 'always' | 'ask' | 'never'

/** One row of GET /api/departments (models.py DepartmentOut: id + name are what we use). */
export interface LiveTeam {
  id: string
  name: string
}

/** RuleOut (standing_rules.py:55). */
export interface LiveRule {
  tag: string
  text: string
}

/** PackLineOut (standing_rules.py:60). */
export interface LivePackLine {
  function: string
  tag: string
  text: string
}

/** PackOut (standing_rules.py:66). */
export interface LivePack {
  id: string
  name: string
  use_case: string
  fits: string
  lines: LivePackLine[]
}

/** TeamRulesOut (standing_rules.py:79). */
export interface LiveTeamRules {
  dept_id: string
  rules: LiveRule[]
  pack: LivePack | null
  declined: string[]
  rev: string
  max_rules?: number
  max_chars?: number
}

/** PUT /api/departments/{id}/rules (RulesIn, standing_rules.py:44). A key left out stays as it is;
 *  `pack: null` takes the pick off. `rev` guards against another window saving first. */
export interface RulesPayload {
  rules?: LiveRule[]
  pack?: string | null
  rev?: string
}

/* ---------------- UI shapes ---------------- */

export interface Team {
  id: string
  name: string
}

export interface Rule {
  tag: RuleTag
  text: string
}

export interface PackLine {
  function: string
  tag: string
  text: string
}

export interface Pack {
  id: string
  name: string
  useCase: string
  fits: string
  lines: PackLine[]
}

export interface TeamRules {
  deptId: string
  rules: Rule[]
  pack: Pack | null
  declined: string[]
  /** A digest of the list the owner is looking at; sent back with a whole-list edit so the server
   *  can tell another window saved since (TeamRulesOut.rev). */
  rev: string
  maxRules: number
  maxChars: number
}

/* ---------------- the five functions a pack speaks to ---------------- */
export const FUNCTION_WORD: Record<string, string> = {
  identity: 'Identity',
  adaptation: 'Adaptation',
  priority: 'Priority',
  coordination: 'Coordination',
  audit: 'Audit',
}

export const TAG_WORD: Record<RuleTag, string> = { always: 'Always', ask: 'Ask me first', never: 'Never' }
export const TAGS: ReadonlyArray<RuleTag> = ['always', 'ask', 'never']

/* ---------------- pure helpers ---------------- */

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const posInt = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : fallback)
/** Collapse control chars and runs of white space, trim (rules_view.js `clean`). */
export const clean = (v: unknown): string =>
  (typeof v === 'string' ? v : '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const isTag = (v: unknown): v is RuleTag => v === 'always' || v === 'ask' || v === 'never'

export function mapTeams(raw: unknown): Team[] {
  return (Array.isArray(raw) ? raw : [])
    .filter(isObj)
    .filter((r) => typeof r.id === 'string' && r.id)
    .map((r) => ({ id: str(r.id), name: clean(r.name) || str(r.id) }))
}

function mapPack(raw: unknown): Pack | null {
  if (!isObj(raw) || !raw.id) return null
  const lines = (Array.isArray(raw.lines) ? raw.lines : [])
    .filter(isObj)
    .filter((l) => typeof l.function === 'string' && clean(l.text) !== '')
    .map((l) => ({ function: str(l.function), tag: str(l.tag), text: clean(l.text) }))
  return { id: str(raw.id), name: clean(raw.name), useCase: clean(raw.use_case), fits: clean(raw.fits), lines }
}

export function mapPacks(raw: unknown): Pack[] {
  return (Array.isArray(raw) ? raw : []).map(mapPack).filter((p): p is Pack => p !== null && p.id !== '' && p.name !== '')
}

export function mapTeamRules(raw: unknown): TeamRules {
  const d = isObj(raw) ? raw : {}
  const rules = (Array.isArray(d.rules) ? d.rules : [])
    .filter(isObj)
    .filter((r) => isTag(r.tag) && clean(r.text) !== '')
    .map((r) => ({ tag: r.tag as RuleTag, text: clean(r.text) }))
  return {
    deptId: str(d.dept_id),
    rules,
    pack: mapPack(d.pack),
    declined: (Array.isArray(d.declined) ? d.declined : []).filter((x): x is string => typeof x === 'string'),
    rev: str(d.rev),
    maxRules: posInt(d.max_rules, 20),
    maxChars: posInt(d.max_chars, 300),
  }
}

const wire = (rules: readonly Rule[]): LiveRule[] => rules.map((r) => ({ tag: r.tag, text: clean(r.text) }))
const revOf = (data: TeamRules | null): { rev?: string } => (data && data.rev ? { rev: data.rev } : {})

/** The PUT body to add one rule: the whole list with one line more, and the rev it was built from. */
export function addRuleBody(data: TeamRules | null, tag: RuleTag, text: string): RulesPayload {
  const base = data ? data.rules : []
  return { rules: [...wire(base), { tag: isTag(tag) ? tag : 'always', text: clean(text) }], ...revOf(data) }
}

/** The PUT body to remove the rule at `index`: the whole list with one line fewer, and the rev. */
export function removeRuleBody(data: TeamRules, index: number): RulesPayload {
  return { rules: wire(data.rules).filter((_, i) => i !== index), ...revOf(data) }
}

/** The PUT body to change only the practice pick (`''` takes it off: pack null). */
export function packBody(id: string): RulesPayload {
  return { pack: clean(id) === '' ? null : clean(id) }
}

/** The server's own words for a refused save (a violation, a repeat, a full list, a secret), else a fallback. */
export function errorWords(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return 'This window was opened without its access token. Reload it from the app.'
    const details = isObj(err.details) ? err.details : {}
    const violations = Array.isArray(details.violations) ? details.violations : []
    const first = violations.find((v) => isObj(v) && clean(v.message) !== '')
    if (first && isObj(first)) return clean(first.message)
    if (err.message) return err.message
  }
  return 'The rules could not be saved. Try again.'
}

/** The list a stale-save refusal carries (details.current), so the page can show it again. */
export function currentFromError(err: unknown): TeamRules | null {
  if (!(err instanceof ApiError) || !isObj(err.details)) return null
  const current = err.details.current
  return isObj(current) && Array.isArray(current.rules) ? mapTeamRules(current) : null
}

/* ---------------- calls ---------------- */

/** GET /api/departments (read). */
export async function fetchTeams(): Promise<Team[]> {
  return mapTeams(await api.get<unknown>('/api/departments'))
}

/** GET /api/packs (read). */
export async function fetchPacks(): Promise<Pack[]> {
  return mapPacks(await api.get<unknown>('/api/packs'))
}

/** GET /api/departments/{id}/rules (read). */
export async function fetchTeamRules(deptId: string): Promise<TeamRules> {
  return mapTeamRules(await api.get<unknown>(`/api/departments/${encodeURIComponent(deptId)}/rules`))
}

/** PUT /api/departments/{id}/rules (token). The answer is the team's rules after the change. */
export async function saveTeamRules(deptId: string, body: RulesPayload): Promise<TeamRules> {
  return mapTeamRules(await api.put<unknown>(`/api/departments/${encodeURIComponent(deptId)}/rules`, body))
}
