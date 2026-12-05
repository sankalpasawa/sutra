/** Output-type pick ("What should we make?") for a run before its first message, and the
 *  project last picked on the start heading. Faithful ports of the old modules — no endpoint
 *  and no field is invented:
 *
 *    GET  /api/engine/settings[?dept=]   -> {output_types, next_run?: {output}, effective?: {output}, ...}
 *                                          sutra_app/engine/api/settings.py:19-96,180 (output_types, D166)
 *    POST /api/output?dept=<dept>  {type} -> {output}        sutra_app/engine/api/commands.py:155-163,205-217
 *                                          writes page.next_settings.J2_OUTPUT before the run's first message;
 *                                          409 once a run exists (set_output: current_ref is not None → refuses, :157).
 *    GET  /api/teams/last                 -> {dept}          sutra_app/orchestrator/api/teams.py:62-64 ("" = Let Sutra choose)
 *    PUT  /api/teams/last          {dept} -> {dept}          sutra_app/orchestrator/api/teams.py:66-68
 *
 *  The choices ARE the data: the page names no type, every option is a row of `output_types`
 *  the owner may pin, plus "auto" (let the team's planner choose, D129/D165). This mirrors
 *  output_pick.js (typesOf / optionsFor / outputOf) exactly.
 */
import { api } from './client'

/** One output type the engine lists (settings.py:84-96). `pin` true → the owner may choose it. */
export interface OutputTypeRow {
  name: string
  label: string
  form: string
  pin: boolean
}

/** The `auto` option, first in every list: let the team's planner choose the output for the brief. */
export const AUTO_VALUE = 'auto'
export const AUTO_LABEL = 'Let the team decide'

/** The subset of GET /api/engine/settings this module reads (the full shape lives in engineSettings.ts,
 *  which another area owns — this reads only the three keys the pick needs). */
interface EngineSettingsLite {
  output_types?: unknown
  next_run?: { output?: unknown } | null
  effective?: { output?: unknown } | null
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const clean = (v: unknown): string =>
  (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** Pure: the types the owner may pin, cleaned (output_pick.js typesOf). A row with no name is
 *  dropped, a missing label falls back to the name, `pin` must be strictly true. */
export function typesOf(settings: unknown): OutputTypeRow[] {
  const list = isObj(settings) && Array.isArray((settings as EngineSettingsLite).output_types) ? (settings as { output_types: unknown[] }).output_types : []
  return list
    .filter((t): t is Record<string, unknown> => isObj(t) && clean((t as Record<string, unknown>).name) !== '')
    .map((t) => ({ name: clean(t.name), label: clean(t.label) || clean(t.name), form: clean(t.form), pin: t.pin === true }))
}

/** Pure: the label for a value against the listed types (output_pick.js labelOf). */
export function labelOf(value: string, types: OutputTypeRow[]): string {
  if (value === AUTO_VALUE) return AUTO_LABEL
  const found = types.find((t) => t.name === value)
  return found ? found.label || value : value
}

/** Pure: the option list the select shows (output_pick.js optionsFor): auto first, then every
 *  pinnable type in the data's order, then the value in force if the data no longer lists it
 *  (so a choice is shown, never lost). */
export function optionsFor(current: string, types: OutputTypeRow[]): Array<{ value: string; label: string }> {
  const now = clean(current)
  const out: Array<{ value: string; label: string }> = [{ value: AUTO_VALUE, label: AUTO_LABEL }]
  for (const t of types) {
    if (t.pin && t.name && !out.some((o) => o.value === t.name)) out.push({ value: t.name, label: t.label || t.name })
  }
  if (now !== '' && !out.some((o) => o.value === now)) out.push({ value: now, label: labelOf(now, types) })
  return out
}

/** Pure: what the team's next run would make (output_pick.js outputOf): next_run.output (the
 *  start page's own pick included), else the default effective.output, else "auto". */
export function outputOf(settings: unknown): string {
  const s = isObj(settings) ? (settings as EngineSettingsLite) : {}
  const next = isObj(s.next_run) ? clean(s.next_run.output) : ''
  if (next !== '') return next
  const fallback = isObj(s.effective) ? clean(s.effective.output) : ''
  return fallback !== '' ? fallback : AUTO_VALUE
}

/** D517: the `output` key of a NEW request's body (POST /api/projects and POST /api/chats/cs_org/messages:
 *  StartBody.output / ChatPost.output). Only a real type the owner picked goes: null, '' and `auto` leave the key
 *  OUT, so the body of an ordinary request is unchanged. (On the wire `auto` means "the engine picks per brief when
 *  the run starts" and an absent key means "the planner chooses": always sending `auto` would change every brief.) */
export function outputBody(picked: string | null | undefined): { output?: string } {
  const v = clean(picked)
  return v === '' || v === AUTO_VALUE ? {} : { output: v }
}

const enc = encodeURIComponent

/** The path for GET /api/engine/settings, scoped to a team when one is given. */
export const engineSettingsPath = (dept: string): string =>
  dept.trim() ? `/api/engine/settings?dept=${enc(dept.trim())}` : '/api/engine/settings'

/** GET /api/engine/settings[?dept] — the output types and the current output. Read → no token needed. */
export async function fetchOutputSettings(dept: string): Promise<{ output: string; types: OutputTypeRow[] }> {
  const got = await api.get<EngineSettingsLite>(engineSettingsPath(dept))
  return { output: outputOf(got), types: typesOf(got) }
}

/** POST /api/output?dept {type} — pin the next run's output (commands.py:205-217). Writes
 *  page.next_settings.J2_OUTPUT; no model call, no quota. The server echoes the stored `output`
 *  (an unknown type pins nothing: the planner chooses). A 409 means a run already exists, so the
 *  choice is closed (ApiError.status === 409). */
export async function pinOutput(dept: string, type: string): Promise<string> {
  const reply = await api.post<{ output?: string }>(`/api/output?dept=${enc(dept)}`, { type })
  return clean(reply && reply.output) || type
}

/* ---------------- the project last picked on the start heading ---------------- */

/** GET /api/teams/last — the project last routed to on the start heading ("" = Let Sutra choose). */
export async function fetchLastProject(): Promise<string> {
  const got = await api.get<{ dept?: string }>('/api/teams/last')
  return clean(got && got.dept)
}

/** PUT /api/teams/last {dept} — remember the project picked on the start heading. "" clears it. */
export async function saveLastProject(dept: string): Promise<string> {
  const got = await api.put<{ dept?: string }>('/api/teams/last', { dept })
  return clean(got && got.dept)
}
