/** The Engine group of Settings: GET and PUT /api/engine/settings[?dept=] (sutra_app/engine/api/settings.py:180,188).
 *
 *    GET  -> {schema, defaults, global, department (with dept), effective, editable, locked, effective_flags, output_types, next_run}
 *    PUT  {"set": {field: value}, "unset": [field]}  -> the same body again; 422 `validation` with {violations} on a refusal
 *
 *  Without `dept` the layer is `<data>/engine.json` (every team); with it the team's own file. A change applies to the
 *  NEXT run of that scope. The words, the kinds of control and the body rules are the old page's (settings_view.js
 *  engineHtml / engineBody / parseValue), kept so the two pages never disagree about a field. */
import { api } from './client'

const ENGINE_PATH = '/api/engine/settings'

export type EngineValue = string | number | boolean | null
/** One output type of the data (D166): `pin` is true for a type the owner may choose as "What to build". */
export interface OutputType {
  name: string
  label?: string
  form?: string
  pin?: boolean
}
/** `settings_view` (engine/api/settings.py:71). */
export interface EngineSettings {
  schema?: string
  defaults: Record<string, EngineValue>
  global: Record<string, EngineValue>
  department?: Record<string, EngineValue> | null
  effective: Record<string, EngineValue>
  editable: string[]
  locked: string[]
  effective_flags?: Record<string, boolean>
  output_types?: OutputType[]
  next_run?: { output?: string }
}

/** [label, hint] for every field of EngineSettings (sutra_app/engine/spec.py:219). A field not named here shows its own name. */
const FIELD_TEXT: Record<string, [string, string]> = {
  output: ['What to build', 'The kind of result a new run makes; “Let the team decide” lets the team’s planner choose it from the request.'],
  parallel_builders: [
    'Builders at the same time',
    'How many parts the team may build at once when they write different files (1 to 4, 3 by default); 1 builds one part at a time.',
  ],
  workflow_templates: [
    'Workflow templates',
    'For each part that builds with tools or writes one file, the planner writes the shape of its files, and code checks each file against it after every attempt.',
  ],
  template_choice: [
    'Template choice',
    'The planner picks, for each part, the Library template it reuses or extends, or says a new one is needed, with its reason. Code only refuses a template of another business or one shaped for a different part.',
  ],
  workflow_skills: [
    'Workflow skills',
    'The planner says what know-how each part needs and picks a skill for it from the Library, a listed source, or writes one. The builder reads the skill before it works, and each use is recorded.',
  ],
  builder_timeout: ['Builder time limit (seconds)', 'A builder’s AI call that runs longer is stopped and tried once more; 0 means no limit.'],
  agent_max_files: ['Most files in a builder’s folder', 'A safety stop for a runaway build. Installed packages do not count.'],
  agent_max_bytes: ['Largest builder folder (bytes)', 'A safety stop for a runaway build; 1000000000 is 1 GB. Installed packages do not count.'],
  fixes: ['Fix pass', 'Let a run make a second pass to repair what the checks refused.'],
  usd_budget: [
    'Budget (API price, $)',
    'What one run may use before the team stops and asks you. API price, estimated: runs use your Claude subscription; nobody is billed this amount.',
  ],
  usd_cap: ['Budget cap (API price, $)', 'The most a run may be raised to; empty means no cap. A cap below the budget leaves no room to raise it.'],
  max_cycles: ['Most cycles', 'How many build and check rounds one run may take.'],
  bargain_minutes: ['Bargaining time (minutes)', 'How long the functions may bargain over a conflict.'],
  bargain_calls: ['Bargaining calls', 'How many model calls the bargaining may use.'],
  max_turns: ['Most turns', 'How many turns one run may take.'],
  chat_full_chars: ['Chat kept in full (characters)', 'Older chat is shortened beyond this.'],
  delay: ['Pause between calls (seconds)', 'A wait before each model call.'],
  rates: ['Price the sends', 'Each email or Slack send costs its fixed price; off makes sends free. Work costs the team’s own estimates.'],
  slim: ['Shorter prompts', 'Send each function only what it needs.'],
  memory: ['Remember lessons', 'Keep lessons from earlier runs.'],
  realization: ['Realization pass', 'Adaptation plans how each result is made.'],
  change: ['Change requests', 'Allow a change request on a finished run.'],
  board: ['Board story', 'Show the Board and its story.'],
  artifact_schema: ['Artifact schema', 'Check artifacts against their schema.'],
  template_library: ['Template library', 'Builders use the template library.'],
  run_templates: ['Start from a run template', 'A new run may start from a run template: the plan of an earlier run, whole or in part. Off by default.'],
  auto_reuse: [
    'Reuse earlier work',
    'After the first charter the team picks a similar run template by itself and adapts the nearest section template before it makes a new one. Off by default. Turns on the template library and run templates with it.',
  ],
  reviewer: [
    'Reviewer notes',
    'When a run ends, a reviewer reads the run and writes notes on its report. This costs one more AI call per run; switch it off to save it.',
  ],
  reviewer_wait: [
    'Wait for the reviewer (seconds)',
    'How long a finished run waits for the reviewer’s notes before it shows Done; later notes are dropped. 0 means do not wait.',
  ],
  decide_for_me: ['Decide for me', 'The team answers its own questions with the suggested option instead of asking you.'],
  tap_min: ['Smallest tap target (px)', 'The least size a button may have on a phone.'],
  workspace: ['Working folder for agents', 'Let the team’s agents look at your working folder (about 3,000 more tokens per call).'],
  send_mode: ['Email sending', 'dry-run writes no email.'],
  send_cap: ['Emails per run', ''],
  milestone_emails: ['Milestone emails', ''],
  test_email: ['Test email address', ''],
  test_slack_target: ['Test Slack target', ''],
  chrome: ['Chrome path', ''],
  force_audit_fail: ['Force audit failures', 'A test switch.'],
  force_audit_note: ['Forced audit note', 'A test switch.'],
  force_question: ['Forced question', 'A test switch.'],
  memory_test_lessons: ['Test lessons', 'A test switch.'],
  agent_tools: ['Builder tools', ''],
  sandbox: ['Sandbox', ''],
  keep_sessions: [
    'Keep each agent’s Claude session',
    'The five function agents, the planner and the judge keep their Claude session, as the builders do, so the Session panel can show their tool results and thinking. It writes one file for each call under ~/.claude/projects, which Sutra does not clean up. Claude only: a call that works in your working folder keeps none. Off by default.',
  ],
}

/** Closed lists the page knows. `output` is not one: its choices are the engine's own answer (`output_types`). */
const CHOICES: Record<string, string[]> = { workspace: ['auto', 'off'] }
const CHOICE_LABELS: Record<string, Record<string, string>> = {
  workspace: { auto: 'Agents read the working folder', off: 'Agents do not read it' },
}
const OUTPUT_AUTO = 'Let the team decide'
const NAME_SHAPE = /^[a-z][a-z0-9_]{1,40}$/ // the shape of a type name when the engine has not listed its types
const FLAGS01 = ['fixes'] // 0 or 1 on the wire, a switch on the page
const FLOATS = ['bargain_minutes', 'delay', 'builder_timeout', 'reviewer_wait', 'usd_budget', 'usd_cap']
const NULLABLE = ['budget_cap', 'usd_cap'] // empty means "not set" (null)
/** D423: the credit fields stay valid when stored (the engine still reads each: J2_BUDGET, J2_BUDGET_CAP, J2_LIMIT_ADD), but the budget is set in
 *  dollars, so no row is drawn for them and they have no words here. */
const HIDDEN = ['budget', 'budget_cap', 'limit_add']
/** Sub-groups (D177, D179): layout only. A field named here that the engine does not list is not drawn. */
export const SUBGROUPS: Array<{ id: string; title: string; note: string; fields: string[] }> = [
  {
    id: 'reuse',
    title: 'Reuse (experimental)',
    note: 'Each of these is off by default. They let a run start from, adapt or copy what earlier runs made.',
    fields: ['run_templates', 'auto_reuse'],
  },
  { id: 'report', title: 'Run report', note: 'What happens at the end of a run.', fields: ['reviewer', 'reviewer_wait'] },
  { id: 'records', title: 'Agent records', note: 'What is kept of each agent’s work, beyond the run’s own files.', fields: ['keep_sessions'] },
]
const SUBGROUPED = SUBGROUPS.flatMap((g) => g.fields)

export type FieldKind = 'toggle' | 'flag' | 'choice' | 'int' | 'float' | 'nullint' | 'nullfloat' | 'text'
/** What the owner has in a control: a switch holds a boolean, every other control its text. */
export type FormValue = boolean | string
export type EngineForm = Record<string, FormValue>

const has = (o: object | null | undefined, k: string): boolean => !!o && Object.prototype.hasOwnProperty.call(o, k)
const listOf = (v: unknown): string[] => (Array.isArray(v) ? v.filter((f): f is string => typeof f === 'string') : [])

export const fieldText = (field: string): [string, string] => FIELD_TEXT[field] ?? [field.replace(/_/g, ' '), '']

/** The types an output may be pinned to, or null when the engine did not list its types (an older answer). */
function pinnable(settings: EngineSettings): Array<{ name: string; label: string }> | null {
  if (!Array.isArray(settings.output_types)) return null
  return settings.output_types
    .filter((t) => t && t.pin === true && typeof t.name === 'string' && t.name)
    .map((t) => ({ name: t.name, label: (t.label ?? '').trim() || t.name }))
}

export function choicesOf(field: string, settings: EngineSettings): string[] {
  if (field !== 'output') return [...(CHOICES[field] ?? [])]
  return ['auto', ...(pinnable(settings) ?? []).map((t) => t.name).filter((n) => n !== 'auto')]
}

export function choiceLabel(field: string, value: string, settings: EngineSettings): string {
  if (field === 'output') {
    if (value === 'auto') return OUTPUT_AUTO
    return (pinnable(settings) ?? []).find((t) => t.name === value)?.label ?? value
  }
  return CHOICE_LABELS[field]?.[value] ?? value
}

/** The kind of control a field gets, from its default: a switch (boolean), a flag (0/1), a choice, a number, text. */
export function kindOf(field: string, defaults: Record<string, EngineValue>): FieldKind {
  if (field === 'output' || has(CHOICES, field)) return 'choice'
  if (FLAGS01.includes(field)) return 'flag'
  if (NULLABLE.includes(field)) return FLOATS.includes(field) ? 'nullfloat' : 'nullint'
  const v = defaults[field]
  if (typeof v === 'boolean') return 'toggle'
  if (typeof v === 'number') return FLOATS.includes(field) ? 'float' : 'int'
  return 'text'
}

/** Pure: a control's value → the value sent, or not ok when it does not read. */
export function parseValue(kind: FieldKind, raw: FormValue | EngineValue | undefined, field: string, settings: EngineSettings): { ok: boolean; value?: EngineValue } {
  switch (kind) {
    case 'toggle':
      if (typeof raw === 'boolean') return { ok: true, value: raw }
      return { ok: false }
    case 'flag':
      if (typeof raw === 'boolean') return { ok: true, value: raw ? 1 : 0 }
      if (raw === 0 || raw === 1) return { ok: true, value: raw }
      return { ok: false }
    case 'choice':
      if (typeof raw !== 'string') return { ok: false }
      if (field === 'output' && pinnable(settings) === null) return raw === 'auto' || NAME_SHAPE.test(raw) ? { ok: true, value: raw } : { ok: false }
      return choicesOf(field, settings).includes(raw) ? { ok: true, value: raw } : { ok: false }
    case 'int':
    case 'float': {
      const s = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim() : ''
      if (!/^-?\d+(\.\d+)?$/.test(s)) return { ok: false }
      const n = Number(s)
      return Number.isFinite(n) && (kind === 'float' || Number.isInteger(n)) ? { ok: true, value: n } : { ok: false }
    }
    case 'nullint':
    case 'nullfloat':
      if (raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '')) return { ok: true, value: null }
      return parseValue(kind === 'nullfloat' ? 'float' : 'int', raw, field, settings)
    default:
      return typeof raw === 'string' ? { ok: true, value: raw } : { ok: false }
  }
}

/** For one team the layers below are the defaults and the all-teams file; for every team, the defaults. */
const scoped = (s: EngineSettings): boolean => !!s.department && typeof s.department === 'object'
const layerOf = (s: EngineSettings): Record<string, EngineValue> => (scoped(s) ? (s.department ?? {}) : (s.global ?? {}))
const baseOf = (s: EngineSettings): Record<string, EngineValue> => (scoped(s) ? { ...s.defaults, ...(s.global ?? {}) } : { ...s.defaults })
const storedOf = (s: EngineSettings, field: string): EngineValue =>
  has(s.effective, field) ? s.effective[field] : has(s.defaults, field) ? s.defaults[field] : null

/** Pure: the PUT body. Only editable fields the form holds, only a changed one; a field that goes back to the value of the
 *  layer below is removed from this layer (when this layer holds it) instead of being pinned. A value that does not read
 *  is left out (`formProblems` names it). */
export function engineBody(settings: EngineSettings, form: EngineForm): { set: Record<string, EngineValue>; unset: string[] } {
  const body: { set: Record<string, EngineValue>; unset: string[] } = { set: {}, unset: [] }
  const base = baseOf(settings)
  const layer = layerOf(settings)
  for (const field of listOf(settings.editable)) {
    if (!has(form, field)) continue
    const parsed = parseValue(kindOf(field, settings.defaults), form[field], field, settings)
    if (!parsed.ok) continue
    const value = parsed.value ?? null
    if (value === storedOf(settings, field)) continue
    if (value === (has(base, field) ? base[field] : null) && has(layer, field)) body.unset.push(field)
    else body.set[field] = value
  }
  return body
}

/** Pure: the fields whose text cannot be read, with the sentence for each ({} when all read). */
export function formProblems(settings: EngineSettings, form: EngineForm): Record<string, string> {
  const out: Record<string, string> = {}
  for (const field of listOf(settings.editable)) {
    if (!has(form, field)) continue
    const kind = kindOf(field, settings.defaults)
    if (!parseValue(kind, form[field], field, settings).ok) {
      out[field] = kind === 'int' || kind === 'nullint' ? 'Write a whole number.' : kind === 'float' || kind === 'nullfloat' ? 'Write a number.' : 'This value is not valid.'
    }
  }
  return out
}

/** What a control shows for a stored value. */
export function formValueOf(kind: FieldKind, value: EngineValue): FormValue {
  if (kind === 'toggle') return value === true
  if (kind === 'flag') return value === 1 || value === true
  return value === null || value === undefined ? '' : String(value)
}

export type Source = 'team' | 'all' | 'default'
export interface EngineRow {
  field: string
  label: string
  hint: string
  kind: FieldKind
  value: FormValue
  /** where the stored value comes from: this team's file, the all-teams file, or the engine's default. */
  source: Source
  /** off as chosen but on as the engine will run it (another switch turns it on, D178). */
  implied: boolean
  choices: Array<{ value: string; label: string }>
}
export interface LockedRow {
  field: string
  label: string
  shown: string
}
export interface EngineView {
  rows: EngineRow[]
  groups: Array<{ id: string; title: string; note: string; rows: EngineRow[] }>
  locked: LockedRow[]
  scoped: boolean
}

const showValue = (v: EngineValue | undefined): string =>
  v === null || v === undefined || v === '' ? '(empty)' : v === true ? 'on' : v === false ? 'off' : String(v)

/** Pure: the settings answer (+ what the owner changed) → the rows the group draws. */
export function engineView(settings: EngineSettings, form: EngineForm): EngineView {
  const editable = listOf(settings.editable).filter((f) => !HIDDEN.includes(f))
  const flags = settings.effective_flags ?? {}
  const row = (field: string): EngineRow => {
    const kind = kindOf(field, settings.defaults)
    const [label, hint] = fieldText(field)
    const stored = storedOf(settings, field)
    const value = has(form, field) ? form[field] : formValueOf(kind, stored)
    let choices: EngineRow['choices'] = []
    if (kind === 'choice') {
      const list = choicesOf(field, settings)
      const now = typeof value === 'string' ? value : ''
      choices = (now && !list.includes(now) ? [...list, now] : list).map((c) => ({ value: c, label: choiceLabel(field, c, settings) }))
    }
    const source: Source = scoped(settings) && has(settings.department, field) ? 'team' : has(settings.global, field) ? 'all' : 'default'
    return { field, label, hint, kind, value, source, implied: flags[field] === true && settings.effective[field] === false, choices }
  }
  return {
    rows: editable.filter((f) => !SUBGROUPED.includes(f)).map(row),
    groups: SUBGROUPS.map((g) => ({ id: g.id, title: g.title, note: g.note, rows: g.fields.filter((f) => editable.includes(f)).map(row) })).filter(
      (g) => g.rows.length > 0,
    ),
    locked: listOf(settings.locked).map((field) => ({ field, label: fieldText(field)[0], shown: showValue(settings.effective[field]) })),
    scoped: scoped(settings),
  }
}

/** The locked fields live in engine.json in the data folder: the note names that file when the data folder is known. */
export function lockedNote(dataDir: string): string {
  const dir = dataDir.trim()
  if (!dir) return 'Edit engine.json in your data folder (About shows where it is).'
  const windows = dir.includes('\\') && !dir.includes('/')
  return `Edit ${dir.replace(/[\\/]+$/, '')}${windows ? '\\' : '/'}engine.json by hand.`
}

export const enginePath = (scope: string): string => (scope.trim() ? `${ENGINE_PATH}?dept=${encodeURIComponent(scope.trim())}` : ENGINE_PATH)

export const fetchEngineSettings = (scope: string): Promise<EngineSettings> => api.get<EngineSettings>(enginePath(scope))

/** PUT {set, unset}: answers the settings as they stand after the change. */
export const saveEngineSettings = (scope: string, body: { set: Record<string, EngineValue>; unset: string[] }): Promise<EngineSettings> =>
  api.put<EngineSettings>(enginePath(scope), body)

export const ENGINE_REFUSED: Partial<Record<number, string>> = {
  422: 'A value was refused: each number has a smallest and a largest allowed. Check the values you changed and try again.',
  404: 'That team was not found. Choose All teams or another team.',
}

/* =================================================================== Budget chip (D423)

 *  The dollar budget one run may use (API price, estimated). The chip reads the effective `usd_budget` of a scope
 *  (GET /api/engine/settings[?dept=], effective.usd_budget) and offers half / default / double / Custom. A pick rides
 *  with the next request only (`usd_budget` in the request body the start form sends); nothing is sent for the default.
 *  These are the pure twins of the old budget_chip.js (fmt, parse, presets). */
export const BUDGET_MIN = 1
export const BUDGET_MAX = 10_000

/** "$20", "$12.50" — whole dollars with no decimals, otherwise exactly two. */
export function fmtUsd(x: number): string {
  const n = Math.round((Number(x) || 0) * 100) / 100
  return '$' + (Number.isInteger(n) ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
}

/** Pure: "$12.50", "12.5", "12" → the dollars from 1 to 10000 with at most two decimals, else null. */
export function parseBudget(text: unknown): number | null {
  const s = String(text === undefined || text === null ? '' : text)
    .trim()
    .replace(/^\$\s*/, '')
    .replace(/,/g, '')
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(s)) return null
  const n = Number(s)
  return n >= BUDGET_MIN && n <= BUDGET_MAX ? n : null
}

const cents = (x: number): number => Math.round(x * 100) / 100
/** The usual budget, three times and six times of it, each to the cent and none over the most a request may use. */
export const budgetPresets = (def: number): number[] => [...new Set([def, def * 3, def * 6].map((n) => Math.min(cents(n), BUDGET_MAX)))]

/** GET /api/engine/settings[?dept=] → the effective usd_budget of the scope ('' = every team), the chip's default.
 *  Falls back to 20 (the engine default) when the field is missing or unreadable. */
export async function fetchUsdBudget(scope: string): Promise<number> {
  const s = await api.get<EngineSettings>(enginePath(scope))
  const v = s?.effective?.usd_budget
  const n = typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null
  return n ?? 20
}
