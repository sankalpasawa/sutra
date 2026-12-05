/** Raw AI chat debugger — every AI call a team's run made, read from the engine's own
 *  calls.jsonl, plus the live tail of the agents writing right now. This is Sutra's own
 *  debugger (the old server UI's ui/static/js/raw_chat.js), not a J2 row.
 *
 *  Routes (all reads; no token needed, like every engine GET — the engine redacts the bodies):
 *    GET /api/departments            sutra_app/orchestrator/api/departments.py:43-45 -> DepartmentOut[]
 *        (orchestrator/models.py:635-643) {id, name, purpose, node_status, live_task_id, ...}: the team picker.
 *    GET /api/runlist?dept=          sutra_app/engine/api/state.py:11 (view "runlist") -> runlist.run_list
 *        (engine/runlist.py:47-54): {live, runs: run_row[]} where run_row (engine/runlist.py:19-43) is
 *        {id, title, status(running|done|stopped), output, label, form, when(ISO), brief}: the run picker.
 *    GET /api/calls?dept=&run=&q=&offset=&limit=   sutra_app/engine/api/rawchat.py:29-34 -> rawchat.call_list
 *        (engine/rawchat.py:82-104): {total, matched, offset, limit, q, calls: row_of[]} + {run, mode, live}.
 *        row_of (engine/rawchat.py:38-65) is one call's metadata and previews, never the full text.
 *    GET /api/call?dept=&run=&id=    sutra_app/engine/api/state.py:11 (view "call") -> views.call
 *        (engine/views.py:376-378) = j2.call_record (engine/j2.py:4404-4406): the WHOLE call record
 *        (system, prompt, raw, reply, reason, ...); {error} 404 for an unknown id.
 *    GET /api/agent-live?dept=&run=  sutra_app/engine/api/rawchat.py:36-40 -> rawchat.live_tail
 *        (engine/rawchat.py:107-126): {at, agents: {name: {call, since, step, text, tool, tools}}} + {run, live}.
 *
 *  Every read shows an honest empty/error state on failure — never sample data. */
import { api, ApiError } from './client'

// ---------------------------------------------------------------- wire shapes (the engine's own)

/** One row of GET /api/calls (rawchat.row_of, sutra_app/engine/rawchat.py:38-65): metadata + previews. */
export interface WireCallRow {
  id?: number | string | null
  t?: string | null
  seconds?: number | null
  fn?: string
  step?: number | string | null
  cycle?: number | string | null
  atom?: string | null
  model?: string | null
  provider?: string | null
  usd?: number | null
  tokens?: { input?: number | null; output?: number | null } | null
  chars?: { system?: number; prompt?: number; reply?: number; total?: number | null } | null
  reason?: string | null
  prompt_preview?: string
  reply_preview?: string
}

/** GET /api/calls (rawchat.call_list, engine/rawchat.py:82-104) plus the route's own run/mode/live. */
export interface WireCallList {
  total?: number
  matched?: number
  offset?: number
  limit?: number
  q?: string
  calls?: unknown[]
  run?: string
  mode?: string
  live?: boolean
}

/** The whole call record (j2.call_record, engine/j2.py:4404): calls.jsonl's own line. The engine
 *  writes `system`, `prompt`, `raw` (the reply text) and often `reply` (the parsed JSON) and `reason`. */
export interface WireCallFull extends WireCallRow {
  system?: string | null
  prompt?: string | null
  raw?: string | null
  reply?: unknown
  error?: string
}

/** One working agent (rawchat.live_tail's agents value, engine/rawchat.py:118-124). */
export interface WireLiveAgent {
  call?: number | string | null
  since?: number | null
  step?: number | null
  text?: string
  tool?: string
  tools?: number
}

/** GET /api/agent-live (rawchat.live_tail, engine/rawchat.py:107-126) plus the route's run/live. */
export interface WireLiveTail {
  at?: number | null
  agents?: Record<string, unknown>
  run?: string
  live?: boolean
}

/** One run_row (engine/runlist.py:19-43). */
export interface WireRunRow {
  id?: string
  title?: string
  status?: string
  output?: string
  label?: string
  form?: string
  when?: string
  brief?: string
}

/** GET /api/runlist (engine/runlist.py:47-54). */
export interface WireRunList {
  live?: string
  runs?: unknown[]
}

/** One DepartmentOut (orchestrator/models.py:635-643); the picker reads id + name only. */
export interface WireDepartment {
  id?: string
  name?: string
  node_status?: string
  live_task_id?: string | null
}

// ---------------------------------------------------------------- small helpers

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v))
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** The longest search text the server takes (Q_CHARS, engine/rawchat.py:26). */
export const Q_CHARS = 200
/** Calls on one page of the call list unless the reader picks another size; the sizes they may pick (the server
 *  answers up to MAX_LIMIT = 500 rows, engine/rawchat.py:23). */
export const PAGE_SIZE = 50
export const PAGE_SIZES = [25, 50, 100] as const

// ---------------------------------------------------------------- who made a call (faces)

export interface Person {
  name: string
  role: string
  /** a CSS custom-property name for the face colour, e.g. "--s-asha" */
  color: string
}

/** The studio people behind the functions, as the old debugger named them (raw_chat.js:18-19). */
const PEOPLE: Record<string, [string, string]> = {
  identity: ['Asha', '--s-asha'],
  audit: ['Nora', '--s-nora'],
  adaptation: ['Planner', '--s-kabir'],
  priority: ['Budget lead', '--s-mira'],
  coordination: ['Scheduler', '--s-mira'],
  validator: ['Gatekeeper', '--s-kabir'],
}

/** Who made a call: a studio person for a function that has one, "Builder W-n" for a workflow
 *  builder, else the function's own name (raw_chat.js:22-27). */
export function personOf(fn: unknown): Person {
  const k = str(fn)
  if (PEOPLE[k]) return { name: PEOPLE[k][0], role: k, color: PEOPLE[k][1] }
  if (/^W-\d+$/.test(k)) return { name: `Builder ${k}`, role: 'builder', color: '--s-dev' }
  return { name: k || 'call', role: '', color: '--s-muted' }
}

/** The two letters shown on a face (raw_chat.js:30-33). */
export function faceInitials(name: string): string {
  return name.replace(/^Builder /, '').replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || '?'
}

// ---------------------------------------------------------------- numbers in words (raw_chat.js:35-44)

export function fmtTokens(tokens: { input: number | null; output: number | null } | null): string {
  if (!tokens) return ''
  const n = (v: number | null): string => (v === null ? '?' : v >= 10000 ? `${Math.round(v / 1000)}k` : String(v))
  return `${n(tokens.input)} in / ${n(tokens.output)} out`
}

export function fmtUsd(usd: number | null): string {
  if (usd === null) return ''
  return `$${usd < 0.01 ? usd.toFixed(4) : usd.toFixed(3)}`
}

export function fmtChars(n: number | null): string {
  if (n === null) return ''
  return `${n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n)} chars`
}

// ---------------------------------------------------------------- mapped shapes

export interface RawCall {
  /** the call's id (an integer in calls.jsonl); the key used to read the full record */
  id: number | null
  /** the id as the server sent it, for display when it is not a number */
  idText: string
  t: string | null
  seconds: number | null
  fn: string
  person: Person
  step: number | null
  cycle: number | null
  atom: string | null
  model: string | null
  provider: string | null
  usd: number | null
  tokens: { input: number | null; output: number | null } | null
  chars: { system: number; prompt: number; reply: number; total: number | null } | null
  reason: string | null
  promptPreview: string
  replyPreview: string
}

export interface RawCallFull extends RawCall {
  system: string
  prompt: string
  raw: string
  /** the parsed reply pretty-printed, '' when the engine stored none */
  parsed: string
}

export interface CallListResult {
  total: number
  matched: number
  offset: number
  limit: number
  q: string
  calls: RawCall[]
  run: string
  mode: string
  live: boolean
}

export interface LiveAgent {
  name: string
  person: Person
  call: string
  since: number | null
  step: number | null
  text: string
  tool: string
  tools: number
}

export interface LiveTail {
  at: number | null
  agents: LiveAgent[]
  run: string
  live: boolean
}

export interface RunRow {
  id: string
  title: string
  status: 'running' | 'done' | 'stopped' | string
  when: string
  brief: string
}

export interface Department {
  id: string
  name: string
}

// ---------------------------------------------------------------- mappers (pure, unit-tested)

function idOf(v: unknown): { id: number | null; idText: string } {
  if (typeof v === 'number' && Number.isInteger(v)) return { id: v, idText: String(v) }
  const asNum = typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : null
  return { id: asNum, idText: str(v) }
}

function tokensOf(v: unknown): { input: number | null; output: number | null } | null {
  if (!isObj(v)) return null
  return { input: num(v.input), output: num(v.output) }
}

function charsOf(v: unknown): RawCall['chars'] {
  if (!isObj(v)) return null
  return {
    system: num(v.system) ?? 0,
    prompt: num(v.prompt) ?? 0,
    reply: num(v.reply) ?? 0,
    total: num(v.total),
  }
}

/** One call-list row (rawchat.row_of). Every field is the row's own; a missing one stays null. */
export function mapCallRow(raw: unknown): RawCall {
  const o = isObj(raw) ? raw : {}
  const { id, idText } = idOf(o.id)
  const fn = str(o.fn)
  return {
    id,
    idText,
    t: text(o.t),
    seconds: num(o.seconds),
    fn,
    person: personOf(fn),
    step: num(o.step),
    cycle: num(o.cycle),
    atom: text(o.atom),
    model: text(o.model),
    provider: text(o.provider),
    usd: num(o.usd),
    tokens: tokensOf(o.tokens),
    chars: charsOf(o.chars),
    reason: text(o.reason),
    promptPreview: str(o.prompt_preview),
    replyPreview: str(o.reply_preview),
  }
}

/** The whole call record (j2.call_record): the row's fields plus the full text and parsed reply. */
export function mapCallFull(raw: unknown): RawCallFull {
  const base = mapCallRow(raw)
  const o = isObj(raw) ? raw : {}
  return {
    ...base,
    system: str(o.system),
    prompt: str(o.prompt),
    raw: str(o.raw),
    parsed: isObj(o.reply) || Array.isArray(o.reply) ? JSON.stringify(o.reply, null, 2) : '',
  }
}

export function mapLiveAgent(name: string, raw: unknown): LiveAgent {
  const o = isObj(raw) ? raw : {}
  return {
    name,
    person: personOf(name),
    call: str(o.call),
    since: num(o.since),
    step: num(o.step),
    text: str(o.text),
    tool: str(o.tool),
    tools: num(o.tools) ?? 0,
  }
}

export function mapLiveTail(raw: unknown): LiveTail {
  const o = isObj(raw) ? raw : {}
  const agentsObj = isObj(o.agents) ? o.agents : {}
  const agents = Object.keys(agentsObj).map((name) => mapLiveAgent(name, agentsObj[name]))
  return { at: num(o.at), agents, run: str(o.run), live: o.live === true }
}

export function mapCallList(raw: unknown): CallListResult {
  const o = isObj(raw) ? raw : {}
  const rows = Array.isArray(o.calls) ? o.calls : []
  return {
    total: num(o.total) ?? 0,
    matched: num(o.matched) ?? 0,
    offset: num(o.offset) ?? 0,
    limit: num(o.limit) ?? PAGE_SIZE,
    q: str(o.q),
    calls: rows.map(mapCallRow),
    run: str(o.run),
    mode: str(o.mode),
    live: o.live === true,
  }
}

export function mapRunRow(raw: unknown): RunRow | null {
  const o = isObj(raw) ? raw : {}
  const id = text(o.id)
  if (id === null) return null
  return {
    id,
    title: text(o.title) ?? id,
    status: text(o.status) ?? 'stopped',
    when: str(o.when),
    brief: str(o.brief),
  }
}

export function mapDepartment(raw: unknown): Department | null {
  const o = isObj(raw) ? raw : {}
  const id = text(o.id)
  if (id === null) return null
  return { id, name: text(o.name) ?? id }
}

// ---------------------------------------------------------------- search highlight (raw_chat.js:81-110)

export interface MarkPart {
  mark: boolean
  text: string
}

/** The text split into plain and matched (`needle`, case-insensitive) parts, for highlighting. */
export function markParts(textValue: string, needle: string): MarkPart[] {
  const n = str(needle).trim()
  if (!n) return [{ mark: false, text: str(textValue) }]
  const t = str(textValue)
  const low = t.toLowerCase()
  const want = n.toLowerCase()
  const parts: MarkPart[] = []
  let at = 0
  for (let i = low.indexOf(want); i >= 0; i = low.indexOf(want, at)) {
    if (i > at) parts.push({ mark: false, text: t.slice(at, i) })
    parts.push({ mark: true, text: t.slice(i, i + n.length) })
    at = i + n.length
  }
  if (at < t.length) parts.push({ mark: false, text: t.slice(at) })
  return parts
}

/** How many times `needle` (case-insensitive) is in `text` (raw_chat.js:112-119). */
export function countMatches(textValue: string, needle: string): number {
  const n = str(needle).trim().toLowerCase()
  if (!n) return 0
  const low = str(textValue).toLowerCase()
  let k = 0
  for (let i = low.indexOf(n); i >= 0; i = low.indexOf(n, i + n.length)) k += 1
  return k
}

/** The meta bits of a call row/head: step.cycle, model, tokens (or chars), cost (raw_chat.js:52-62). */
export function metaBits(c: RawCall): string[] {
  const bits: string[] = []
  if (c.step !== null) bits.push(`step ${c.step}${c.cycle ? `.${c.cycle}` : ''}`)
  if (c.model) bits.push(c.model)
  const tk = fmtTokens(c.tokens)
  if (tk) bits.push(tk)
  else if (c.chars && c.chars.total !== null) bits.push(fmtChars(c.chars.total))
  const usd = fmtUsd(c.usd)
  if (usd) bits.push(usd)
  return bits
}

// ---------------------------------------------------------------- the reads

function qs(params: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') q.set(k, String(v))
  }
  const s = q.toString()
  return s ? `?${s}` : ''
}

/** Every team (DepartmentOut[]), for the picker. */
export async function fetchDepartments(): Promise<Department[]> {
  const raw = await api.get<unknown>('/api/departments')
  return (Array.isArray(raw) ? raw : []).map(mapDepartment).filter((d): d is Department => d !== null)
}

/** A team's saved runs, newest first, with the live run's id (engine/runlist.py). */
export async function fetchRunList(dept: string): Promise<{ live: string; runs: RunRow[] }> {
  const raw = await api.get<unknown>(`/api/runlist${qs({ dept })}`)
  const o = isObj(raw) ? raw : {}
  const runs = (Array.isArray(o.runs) ? o.runs : []).map(mapRunRow).filter((r): r is RunRow => r !== null)
  return { live: str(o.live), runs }
}

export interface CallsQuery {
  dept: string
  /** a saved run id; '' for the team's current run */
  run?: string
  q?: string
  offset?: number
  limit?: number
}

/** A run's list of AI calls (metadata + previews), paged and searchable. */
export async function fetchCalls(o: CallsQuery): Promise<CallListResult> {
  const raw = await api.get<unknown>(
    `/api/calls${qs({ dept: o.dept, run: o.run, q: (o.q ?? '').slice(0, Q_CHARS) || undefined, offset: o.offset, limit: o.limit })}`,
  )
  return mapCallList(raw)
}

/** One call in full, read as a chat. Returns null when the id is unknown (the engine's 404 body is
 *  `{error}`, which the client turns into a 404 ApiError). */
export async function fetchCall(dept: string, run: string, id: number): Promise<RawCallFull> {
  const raw = await api.get<unknown>(`/api/call${qs({ dept, run: run || undefined, id })}`)
  return mapCallFull(raw)
}

/** What each working agent has written so far, while a run is live. */
export async function fetchAgentLive(dept: string, run: string): Promise<LiveTail> {
  const raw = await api.get<unknown>(`/api/agent-live${qs({ dept, run: run || undefined })}`)
  return mapLiveTail(raw)
}

/** A failed read in words, for the panel that asked (mirrors logs.ts errorText). */
export function errorText(err: unknown, what: string): string {
  if (err instanceof ApiError) {
    return err.status === 503
      ? `${what} could not load: the app is busy. Try again in a moment.`
      : `${what} could not load (the app answered ${err.status}).`
  }
  if (err instanceof TypeError) return `${what} could not load: the Sutra Pro server did not answer.`
  return `${what} could not load.`
}
