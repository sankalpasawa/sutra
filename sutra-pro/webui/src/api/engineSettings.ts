/** The Engine group of Settings: GET and PUT /api/engine/settings[?dept=] (sutra_app/engine/api/settings.py).
 *
 *    GET  -> {schema, defaults, global, department (with dept), effective, editable, locked, effective_flags, output_types, next_run}
 *    PUT  {"set": {field: value}, "unset": [field]}  -> the same body again; 422 `validation` with {violations} on a refusal
 *
 *  Without `dept` the layer is `<data>/engine.json` (every team); with it the team's own file. A change applies to the
 *  NEXT run of that scope. */
import { api, ApiError } from './client'
import { isObj } from './settings'

const ENGINE_PATH = '/api/engine/settings'

export type EngineValue = string | number | boolean | null
/** One output type of the data (D166): `pin` is true for a type the owner may choose as "What to build". */
interface OutputType {
  name: string
  label?: string
  form?: string
  pin?: boolean
}
/** `settings_view` (engine/api/settings.py). */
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

/** Closed lists the page knows. `output` is not one: its choices are the engine's own answer (`output_types`). */
const CHOICES: Record<string, string[]> = { workspace: ['auto', 'off'] }
const CHOICE_LABELS: Record<string, Record<string, string>> = {
  workspace: { auto: 'On', off: 'Off' },
}
const OUTPUT_AUTO = 'The team decides'
const NAME_SHAPE = /^[a-z][a-z0-9_]{1,40}$/ // the shape of a type name when the engine has not listed its types
const FLAGS01 = ['fixes'] // 0 or 1 on the wire, a switch on the page
const FLOATS = ['bargain_minutes', 'delay', 'builder_timeout', 'reviewer_wait', 'usd_budget', 'usd_cap']
const NULLABLE = ['budget_cap', 'usd_cap'] // empty means "not set" (null)
/** D423: the credit fields stay valid when stored (the engine still reads each: J2_BUDGET, J2_BUDGET_CAP, J2_LIMIT_ADD), but the budget is set in
 *  dollars, so no row is drawn for them and they have no words here. */
const HIDDEN = ['budget', 'budget_cap', 'limit_add']

export type FieldKind = 'toggle' | 'flag' | 'choice' | 'int' | 'float' | 'nullint' | 'nullfloat' | 'text'
/** What the owner has in a control: a switch holds a boolean, every other control its text. */
export type FormValue = boolean | string
export type EngineForm = Record<string, FormValue>

const has = (o: object | null | undefined, k: string): boolean => !!o && Object.prototype.hasOwnProperty.call(o, k)
const listOf = (v: unknown): string[] => (Array.isArray(v) ? v.filter((f): f is string => typeof f === 'string') : [])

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
  kind: FieldKind
  value: FormValue
  /** where the stored value comes from: this team's file, the all-teams file, or the engine's default. */
  source: Source
  /** off as chosen but on as the engine will run it (another switch turns it on, D178). */
  implied: boolean
  choices: Array<{ value: string; label: string }>
}

/** Pure: the settings answer (+ what the owner changed) → one row for each setting a page may change. */
export function engineRows(settings: EngineSettings, form: EngineForm): EngineRow[] {
  const editable = listOf(settings.editable).filter((f) => !HIDDEN.includes(f))
  const flags = settings.effective_flags ?? {}
  const row = (field: string): EngineRow => {
    const kind = kindOf(field, settings.defaults)
    const stored = storedOf(settings, field)
    const value = has(form, field) ? form[field] : formValueOf(kind, stored)
    let choices: EngineRow['choices'] = []
    if (kind === 'choice') {
      const list = choicesOf(field, settings)
      const now = typeof value === 'string' ? value : ''
      choices = (now && !list.includes(now) ? [...list, now] : list).map((c) => ({ value: c, label: choiceLabel(field, c, settings) }))
    }
    const source: Source = scoped(settings) && has(settings.department, field) ? 'team' : has(settings.global, field) ? 'all' : 'default'
    return { field, kind, value, source, implied: flags[field] === true && settings.effective[field] === false, choices }
  }
  return editable.map(row)
}

/** The file that holds what no page can change, by its full path when the data folder is known. */
export function engineFile(dataDir: string): string {
  const dir = dataDir.trim()
  const windows = dir.includes('\\') && !dir.includes('/')
  return dir ? `${dir.replace(/[\\/]+$/, '')}${windows ? '\\' : '/'}engine.json` : 'engine.json'
}

export const enginePath = (scope: string): string => (scope.trim() ? `${ENGINE_PATH}?dept=${encodeURIComponent(scope.trim())}` : ENGINE_PATH)

const onItsWay = new Map<string, Promise<EngineSettings>>()
/** Several parts of a page ask for the same settings when it opens: while one read is out, they all have its answer. */
export function fetchEngineSettings(scope: string): Promise<EngineSettings> {
  const path = enginePath(scope), out = onItsWay.get(path)
  if (out) return out
  const read = api.get<EngineSettings>(path).finally(() => {
    if (onItsWay.get(path) === read) onItsWay.delete(path)
  })
  onItsWay.set(path, read)
  return read
}

/** PUT {set, unset}: answers the settings as they stand after the change. */
export async function saveEngineSettings(scope: string, body: { set: Record<string, EngineValue>; unset: string[] }): Promise<EngineSettings> {
  const kept = await api.put<EngineSettings>(enginePath(scope), body)
  onItsWay.clear() // a read that was out meanwhile may not know of it
  return kept
}

/** Pure: the settings the engine refused, each with the least or the most it takes when it said so (engine/api/settings.py: {violations: [{path: "set.<field>", message}]}). */
export function refusedFields(err: unknown): Array<{ field: string; side?: 'least' | 'most'; limit?: number }> {
  const details = err instanceof ApiError && err.status === 422 && isObj(err.details) ? err.details.violations : null
  return (Array.isArray(details) ? details : []).filter(isObj).flatMap((v) => {
    const field = /^(?:set|unset|file)\.(\w+)/.exec(String(v.path))?.[1]
    if (!field) return []
    const [, word, limit] = /(greater|less) than or equal to (\d+(?:\.\d+)?)/.exec(String(v.message)) ?? []
    return [limit ? { field, side: word === 'greater' ? ('least' as const) : ('most' as const), limit: Number(limit) } : { field }]
  })
}

export const ENGINE_REFUSED: Partial<Record<number, string>> = {
  422: 'A value was refused, so nothing is saved. Look at what you changed and try again.',
  404: 'That team is not there any more. Choose another one.',
}

/* =================================================================== Budget chip (D423)

 *  The dollar budget one run may use (API price, estimated). The chip reads the effective `usd_budget` of a scope
 *  (GET /api/engine/settings[?dept=], effective.usd_budget) and offers half / default / double / Custom. A pick rides
 *  with the next request only (`usd_budget` in the request body the start form sends); nothing is sent for the default. */
const BUDGET_MIN = 1
const BUDGET_MAX = 10_000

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

const AMOUNT = String.raw`(?:\$\s*(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s*(?:dollars?|usd)\b)`
const WRITTEN = new RegExp(String.raw`\bbudget\b[^.!?\n$\d]{0,40}${AMOUNT}(?![\d.,]*\d|\s*(?:k|m|bn|thousand|million|billion|per|an?)\b|\s*/)|${AMOUNT}\s+budget\b`, 'i')
/** Pure: the budget that a request states in its own words ("Budget: keep it within $8.", "an $8 budget"), or null. Only an amount that stands with the
 *  word "budget" counts: a price of what is to be made is none. It is only ever offered, never taken by itself. */
export function writtenBudget(text: string): number | null {
  const found = WRITTEN.exec(text)
  return found ? parseBudget(found.slice(1).find(Boolean)) : null
}

const cents = (x: number): number => Math.round(x * 100) / 100
/** The usual budget, three times and six times of it, each to the cent and none over the most a request may use. */
export const budgetPresets = (def: number): number[] => [...new Set([def, def * 3, def * 6].map((n) => Math.min(cents(n), BUDGET_MAX)))]

/** GET /api/engine/settings[?dept=] → the effective usd_budget of the scope ('' = every team), the chip's default.
 *  null when the answer does not say it. */
export async function fetchUsdBudget(scope: string): Promise<number | null> {
  const s = await fetchEngineSettings(scope)
  const v = s?.effective?.usd_budget
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null
}
