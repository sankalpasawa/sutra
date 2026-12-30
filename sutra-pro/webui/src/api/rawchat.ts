/** Raw chat: every call that a run of a team made to a model, word for word. All reads; the server takes keys and passwords out of them.
 *
 *    GET /api/departments                         the teams
 *    GET /api/runlist?dept=                       {live, runs}: a team's runs, newest first
 *    GET /api/calls?dept=&run=&fn=&q=&offset=&limit=&order=new
 *                                                 {total, matched, usd, fns, calls, run, live}: one page of the calls, newest first, each with the
 *                                                 beginning of what was asked and answered; `usd` and `fns` are about the whole run
 *    GET /api/call?dept=&run=&id=                 one call in full
 *    GET /api/chats/{sid}/transcript?call=         where the Claude session of a call can be opened again
 *    GET /api/agent-live?dept=&run=               what each agent has written so far of the answer it is on
 */
import { ApiError, api } from './client'
import { fetchTranscript, resolveSessionTarget } from './sessionFeed'
import type { TranscriptResume } from './sessionFeed'

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v))
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** The longest search text the server takes. */
export const Q_CHARS = 200
/** Calls on one page of the list. */
export const PAGE_SIZE = 50

export interface RawCall {
  /** Its number in the run: the key of the whole record. */
  id: number
  /** The clock time it ended ("15:35:12"). */
  t: string
  seconds: number | null
  fn: string
  step: number | null
  cycle: number | null
  /** The part of its workflow that it was for. */
  atom: string | null
  model: string | null
  usd: number | null
  tokens: { input: number | null; output: number | null } | null
  /** Why it answered so, in its own words. */
  reason: string | null
  replyPreview: string
}

export interface RawCallFull extends RawCall {
  system: string
  prompt: string
  raw: string
  /** What the app read out of the reply, as JSON in order; '' when the reply is only text to it. */
  parsed: string
  /** The call kept its Claude session, so it can be opened again. */
  session: boolean
}

export interface CallListResult {
  /** Every call of the run. */
  total: number
  matched: number
  /** What every call of the run cost together, at API prices. */
  usd: number
  /** Who made the calls of the run, and how many each. */
  fns: Array<{ fn: string; calls: number }>
  calls: RawCall[]
  /** The run they are of, also when none was asked for. */
  run: string
  live: boolean
}

/** An agent that writes now. */
export interface LiveAgent {
  /** A function's key or a workflow's id. */
  name: string
  text: string
  tool: string
}

export interface RunRow {
  id: string
  title: string
  /** running, done or stopped. */
  status: string
  /** When it began; '' when its id does not say. */
  when: string
}

export interface Department {
  id: string
  name: string
}

function tokensOf(v: unknown): { input: number | null; output: number | null } | null {
  if (!isObj(v)) return null
  return { input: num(v.input), output: num(v.output) }
}

/** One row of the list; null for one without a number, which cannot be opened. */
export function mapCallRow(raw: unknown): RawCall | null {
  const o = isObj(raw) ? raw : {}
  const id = num(o.id)
  if (id === null) return null
  return {
    id,
    t: str(o.t),
    seconds: num(o.seconds),
    fn: str(o.fn),
    step: num(o.step),
    cycle: num(o.cycle),
    atom: text(o.atom),
    model: text(o.model),
    usd: num(o.usd),
    tokens: tokensOf(o.tokens),
    reason: text(o.reason),
    replyPreview: str(o.reply_preview),
  }
}

export function mapCallFull(raw: unknown): RawCallFull | null {
  const base = mapCallRow(raw)
  if (!base) return null
  const o = isObj(raw) ? raw : {}
  const tools = isObj(o.tools) ? o.tools : {}
  return {
    ...base,
    system: str(o.system),
    prompt: str(o.prompt),
    raw: str(o.raw),
    parsed: isObj(o.reply) || Array.isArray(o.reply) ? JSON.stringify(o.reply, null, 2) : '',
    session: text(tools.session) !== null,
  }
}

export function mapLiveAgents(raw: unknown): LiveAgent[] {
  const agents = isObj(raw) && isObj(raw.agents) ? raw.agents : {}
  return Object.entries(agents).filter((e): e is [string, Record<string, unknown>] => isObj(e[1])).map(([name, a]) => ({ name, text: str(a.text), tool: str(a.tool) }))
}

export function mapCallList(raw: unknown): CallListResult {
  const o = isObj(raw) ? raw : {}
  const rows = Array.isArray(o.calls) ? o.calls : []
  return {
    total: num(o.total) ?? 0,
    matched: num(o.matched) ?? 0,
    usd: num(o.usd) ?? 0,
    fns: (Array.isArray(o.fns) ? o.fns : []).filter(isObj).map((f) => ({ fn: str(f.fn), calls: num(f.calls) ?? 0 })),
    calls: rows.map(mapCallRow).filter((c): c is RawCall => c !== null),
    run: str(o.run),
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
  }
}

export function mapDepartment(raw: unknown): Department | null {
  const o = isObj(raw) ? raw : {}
  const id = text(o.id)
  if (id === null) return null
  return { id, name: text(o.name) ?? id }
}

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

/** How many times `needle` (case-insensitive) is in `text`. */
export function countMatches(textValue: string, needle: string): number {
  const n = str(needle).trim().toLowerCase()
  if (!n) return 0
  const low = str(textValue).toLowerCase()
  let k = 0
  for (let i = low.indexOf(n); i >= 0; i = low.indexOf(n, i + n.length)) k += 1
  return k
}

function qs(params: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') q.set(k, String(v))
  }
  const s = q.toString()
  return s ? `?${s}` : ''
}

/** Every team. */
export async function fetchDepartments(): Promise<Department[]> {
  const raw = await api.get<unknown>('/api/departments')
  return (Array.isArray(raw) ? raw : []).map(mapDepartment).filter((d): d is Department => d !== null)
}

/** A team's runs, newest first. */
export async function fetchRunList(dept: string): Promise<RunRow[]> {
  const raw = await api.get<unknown>(`/api/runlist${qs({ dept })}`)
  const o = isObj(raw) ? raw : {}
  return (Array.isArray(o.runs) ? o.runs : []).map(mapRunRow).filter((r): r is RunRow => r !== null)
}

export interface CallsQuery {
  dept: string
  /** a saved run id; '' for the team's current run */
  run?: string
  /** Only the calls of one agent: a function's key or a workflow's id. */
  fn?: string
  q?: string
  offset?: number
  limit?: number
}

/** One page of a run's calls, the newest first. */
export async function fetchCalls(o: CallsQuery): Promise<CallListResult> {
  const raw = await api.get<unknown>(
    `/api/calls${qs({ dept: o.dept, run: o.run, fn: o.fn, q: (o.q ?? '').slice(0, Q_CHARS), offset: o.offset, limit: o.limit, order: 'new' })}`,
  )
  return mapCallList(raw)
}

/** One call in full; null when the run has no call of that number. */
export async function fetchCall(dept: string, run: string, id: number): Promise<RawCallFull | null> {
  try {
    return mapCallFull(await api.get<unknown>(`/api/call${qs({ dept, run, id })}`))
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null
    throw err
  }
}

/** Where the Claude session of a call can be opened again; null when it is not on this computer any more. The record names the folder only from inside its run,
 *  so the whole path comes from the session's own page. */
export async function fetchResume(dept: string, run: string, call: Pick<RawCall, 'id' | 'fn'>): Promise<TranscriptResume | null> {
  const found = await resolveSessionTarget({ deptId: dept, runId: run, agent: call.fn })
  return found.kind === 'session' ? (await fetchTranscript(found.sid, { call: call.id, limit: 1 })).resume : null
}

/** What each working agent has written so far, while a run is live. */
export async function fetchAgentLive(dept: string, run: string): Promise<LiveAgent[]> {
  return mapLiveAgents(await api.get<unknown>(`/api/agent-live${qs({ dept, run })}`))
}
