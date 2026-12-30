/** Settings groups: the reads, the writes and the pure mappers behind Models, Working folder, Limits, Notifications,
 *  Recurring work and Notes (the Engine group is api/engineSettings.ts). Every shape here is the backend's own:
 *
 *    Models          GET/PUT /api/connectors/policy, GET /api/connectors/models     sutra_app/connectors/api.py:218,230,258
 *    Working folder  GET/PUT/DELETE /api/connectors/workdir                          sutra_app/connectors/api.py:234,312,322
 *    Limits          GET/PUT /api/limits, POST /api/limits/continue                  sutra_app/orchestrator/api/limits.py:65,69,78
 *    Notifications   GET/PUT /api/ops/attention                                      sutra_app/ops/attention_api.py:65,69
 *    Recurring work  /api/recurring (+ /{id}, /{id}/run, /{id}/runs), /api/departments   orchestrator/api/recurring.py:78-111, api/departments.py:43
 *    Notes           GET/POST /api/notes, PUT/DELETE /api/notes/{id}                 sutra_app/orchestrator/api/rules_notes.py:70-85
 *
 *  Writes go through `api` (client.ts attaches X-Sutra-Token). That client keeps only the HTTP status of a refusal, not
 *  the server's sentence, so each write is checked here first with the server's own rules where they can be known, and a
 *  refusal is told by its status (`failureWords`). Nothing here invents a row, a count or a name. */
import { api, ApiError } from './client'
import type { ProviderStatus } from './types'

/* =================================================================== shared */

/** A refusal decided here, before any request (or after a fresh read): its message is the sentence the owner reads. */
export class Refused extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'Refused'
  }
}

const NO_ANSWER = 'Sutra Pro did not answer. Check that the app is still running, then try again.'
const NO_KEY = 'This window was opened without its access key, so nothing can be changed. Reload it from the app.'

/** The sentence for a failed read or write: a refusal of our own, else the call's own sentence for that HTTP status,
 *  else the fallback; a request that never got an answer says so. */
export function failureWords(err: unknown, fallback: string, byStatus: Partial<Record<number, string>> = {}): string {
  if (err instanceof Refused) return err.message
  if (err instanceof ApiError) {
    const own = byStatus[err.status]
    if (own) return own
    if (err.status === 401) return NO_KEY
    return fallback
  }
  return NO_ANSWER
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '')
/** One line: control characters and runs of white space become one space, the ends trimmed. */
export const clean = (v: unknown): string =>
  text(v)
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const pad2 = (n: number): string => String(n).padStart(2, '0')

/** The owner's date today, YYYY-MM-DD in this machine's time zone (the server's `local_today`). */
export function localDay(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

/* =================================================================== Models: the routing policy and the model list */

const POLICY_PATH = '/api/connectors/policy'
const MODELS_PATH = '/api/connectors/models'

/** `Effort` (sutra_app/connectors/models.py:29). The app shows them by these very names, the ones Claude uses. */
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export type Effort = (typeof EFFORTS)[number]
export const isEffort = (v: unknown): v is Effort => typeof v === 'string' && (EFFORTS as readonly string[]).includes(v)

const PROVIDER_NAMES: Record<string, string> = { claude: 'Claude', codex: 'Codex' }
export const providerName = (p: string): string => PROVIDER_NAMES[p] ?? (p ? p[0].toUpperCase() + p.slice(1) : 'Provider')

/** `RoutingPolicy` (connectors/policy.py:186) as GET /api/connectors/policy answers it. The model is closed and a PUT
 *  replaces the whole policy, so every key is carried through untouched. */
export interface LivePolicy {
  version?: number
  providers?: Record<string, { enabled?: boolean; model?: string; [key: string]: unknown }>
  defaults?: { order?: string[]; effort_text?: string; [key: string]: unknown }
  [key: string]: unknown
}

/** `ModelInfo` (connectors/models.py:196) plus the `provider` the union of GET /api/connectors/models adds (api.py:225). */
export interface LiveModelInfo {
  slug?: string
  label?: string
  efforts?: string[]
  note?: string
  group?: string
  provider?: string
  context_window?: number | null
  images?: boolean
  listed?: boolean
}

export interface ModelChoice {
  slug: string
  label: string
  note: string
  group: 'main' | 'more'
  efforts: Effort[]
}
export type ModelsByProvider = Record<string, ModelChoice[]>
export interface ModelsData {
  policy: LivePolicy
  models: ModelsByProvider
}

/** Pure: the union of every provider's models → by provider. A model that lists no effort takes all five
 *  (model_catalog.efforts_of). A provider that could not list (not signed in) is simply absent. */
export function groupModels(list: LiveModelInfo[]): ModelsByProvider {
  const out: ModelsByProvider = {}
  for (const m of list) {
    if (!isObj(m)) continue
    const provider = clean(m.provider)
    const slug = clean(m.slug)
    if (!provider || !slug) continue
    const efforts = Array.isArray(m.efforts) ? m.efforts.filter(isEffort) : []
    ;(out[provider] ??= []).push({
      slug,
      label: clean(m.label) || slug,
      note: clean(m.note),
      group: m.group === 'more' ? 'more' : 'main',
      efforts: efforts.length ? efforts : [...EFFORTS],
    })
  }
  return out
}

/** The providers of a policy in the order they are tried: `defaults.order` first, then any other (never `stub`). */
export function policyOrder(policy: LivePolicy): string[] {
  const have = Object.keys(policy.providers ?? {}).filter((n) => n !== 'stub')
  const listed = Array.isArray(policy.defaults?.order) ? (policy.defaults?.order ?? []) : []
  const order = listed.filter((n, i) => have.includes(n) && listed.indexOf(n) === i)
  const rest = have.filter((n) => !order.includes(n))
  const known = ['claude', 'codex'].filter((n) => rest.includes(n))
  return [...order, ...known, ...rest.filter((n) => !known.includes(n)).sort()]
}

export interface ModelRow {
  provider: string
  name: string
  enabled: boolean
  /** 0 = tried first, 1 = second …; -1 while it is off. */
  rank: number
  model: string
  main: ModelChoice[]
  more: ModelChoice[]
  /** false when the provider listed no models (it is not signed in, or the list could not be read). */
  listed: boolean
  /** the chosen model's one-line note, when the provider gives one. */
  note: string
}

/** Pure: one row per provider of the policy. The saved model is always an option, so the select never shows a model the
 *  policy does not hold. */
export function modelRows(policy: LivePolicy, models: ModelsByProvider): ModelRow[] {
  const order = policyOrder(policy)
  const on = order.filter((n) => policy.providers?.[n]?.enabled === true)
  return order.map((provider) => {
    const entry = policy.providers?.[provider] ?? {}
    const model = clean(entry.model)
    const list = models[provider] ?? []
    const main = list.filter((m) => m.group === 'main')
    const more = list.filter((m) => m.group === 'more')
    if (model && !list.some((m) => m.slug === model)) {
      main.unshift({ slug: model, label: model, note: '', group: 'main', efforts: [...EFFORTS] })
    }
    return {
      provider,
      name: providerName(provider),
      enabled: entry.enabled === true,
      rank: on.indexOf(provider),
      model,
      main,
      more,
      listed: list.length > 0,
      note: list.find((m) => m.slug === model)?.note ?? '',
    }
  })
}

/** The effort a new chat starts with when it has none of its own (`defaults.effort_text`, policy.py:78; the router's
 *  chat_start takes `spec.effort or resolved.effort`, router.py:956). The server's default is high. */
export function policyEffort(policy: LivePolicy): Effort {
  const e = policy.defaults?.effort_text
  return isEffort(e) ? e : 'high'
}

/** What the Models group changes: the first provider, a provider's switch, a provider's model, the default effort. */
export interface PolicyEdits {
  first?: string
  enabled?: Record<string, boolean>
  model?: Record<string, string>
  effort?: string
}

/** Pure: the whole policy with only defaults.order, providers.<p>.enabled, providers.<p>.model and defaults.effort_text
 *  changed. Everything else (rules, rates, timeouts, the sandbox, keys this page does not know) is copied as it was. */
export function policyBody(policy: LivePolicy, edits: PolicyEdits): LivePolicy {
  const body = JSON.parse(JSON.stringify(policy)) as LivePolicy
  const providers = body.providers ?? {}
  for (const [p, on] of Object.entries(edits.enabled ?? {})) {
    if (isObj(providers[p]) && typeof on === 'boolean') providers[p].enabled = on
  }
  for (const [p, m] of Object.entries(edits.model ?? {})) {
    if (isObj(providers[p]) && typeof m === 'string') providers[p].model = clean(m)
  }
  if (edits.first && isObj(providers[edits.first])) {
    const d = (body.defaults ??= {})
    const order = Array.isArray(d.order) ? d.order : []
    d.order = [edits.first, ...order.filter((n) => n !== edits.first)]
  }
  if (isEffort(edits.effort)) (body.defaults ??= {}).effort_text = edits.effort
  return body
}

/** Pure: the sentence for an edit refused before anything is sent; '' when it is fine. The server checks again. */
export function policyProblem(policy: LivePolicy | null, edits: PolicyEdits): string {
  if (!policy || !isObj(policy.providers) || !isObj(policy.defaults)) return 'The model settings are not loaded yet.'
  const body = policyBody(policy, edits)
  const names = Object.keys(body.providers ?? {}).filter((n) => n !== 'stub')
  if (!names.some((n) => body.providers?.[n]?.enabled === true)) return 'At least one model must stay on, or nothing could answer.'
  if (edits.first && body.providers?.[edits.first]?.enabled !== true) return `Turn ${providerName(edits.first)} on before making it first.`
  for (const [p, m] of Object.entries(edits.model ?? {})) {
    if (!clean(m)) return `Choose a model for ${providerName(p)}.`
  }
  if (edits.effort !== undefined && !isEffort(edits.effort)) return 'Choose an effort: low, medium, high, extra high or max.'
  return ''
}

/** GET the policy in force and every provider's models (a provider that cannot list is left out; the list failing
 *  altogether leaves each select with its saved model alone). */
export async function fetchModels(): Promise<ModelsData> {
  const [policy, models] = await Promise.all([
    api.get<LivePolicy>(POLICY_PATH),
    api
      .get<{ models?: LiveModelInfo[] }>(MODELS_PATH)
      .then((a) => groupModels(Array.isArray(a?.models) ? a.models : []))
      .catch((): ModelsByProvider => ({})),
  ])
  if (!isObj(policy) || !isObj(policy.providers) || !isObj(policy.defaults)) throw new Refused('The routing policy could not be read.')
  return { policy, models }
}

/** A real read-modify-write: the stored policy is read again and the edit goes on top of THAT (a PUT replaces the whole
 *  policy, so an older copy would undo another window's save). Answers the policy now stored. */
export async function savePolicy(edits: PolicyEdits): Promise<LivePolicy> {
  const current = await api.get<LivePolicy>(POLICY_PATH)
  const problem = policyProblem(current, edits)
  if (problem) throw new Refused(problem)
  return api.put<LivePolicy>(POLICY_PATH, policyBody(current, edits))
}

export const POLICY_REFUSED: Partial<Record<number, string>> = {
  422: 'That choice was refused by the routing policy check. Reload Settings and try again.',
}

/* readiness, from GET /api/connectors/status (router.py:153, HealthBook states connectors/health.py) */
const NOT_READY: Record<string, string> = {
  signed_out: 'not signed in',
  quota: 'out of quota',
  cooldown: 'cooling down',
  breaker: 'paused after errors',
  missing: 'not installed',
}

/** Can this provider answer now? null when the connectors have not said. */
export function providerReady(p: ProviderStatus | undefined): boolean | null {
  if (!p) return null
  if (!p.installed || !p.signedIn) return false
  return !(p.health.state in NOT_READY)
}

function notReadyWhy(p: ProviderStatus | undefined): string {
  if (!p) return ''
  if (!p.installed) return 'not installed'
  if (!p.signedIn) return 'not signed in'
  return NOT_READY[p.health.state] ?? ''
}

/** Pure: the line under the first model when it cannot answer now, and who answers instead ('' when all is well or the
 *  connectors are not read yet). Offline, the built-in demo (`stub`) answers every call by design. */
export function firstModelNote(rows: ModelRow[], providers: ProviderStatus[] | null): string {
  if (!providers) return ''
  const first = rows.find((r) => r.rank === 0)
  if (!first) return ''
  const of = (name: string): ProviderStatus | undefined => providers.find((p) => p.name === name)
  if (providerReady(of(first.provider)) !== false) return ''
  if (providerReady(of('stub')) === true) return 'The app runs offline: its built-in demo answers for now.'
  const why = notReadyWhy(of(first.provider))
  const next = rows.find((r) => r.rank > 0 && providerReady(of(r.provider)) === true)
  return `${first.name} cannot answer now${why ? ` (${why})` : ''}; ${next ? `${next.name} answers instead.` : 'no other model is ready either.'}`
}

/* =================================================================== Working folder */

const WORKDIR_PATH = '/api/connectors/workdir'

export type Access = 'read' | 'edit'
export interface WorkdirEntry {
  name: string
  dir: boolean
}
export interface WorkdirPreview {
  entries: WorkdirEntry[]
  total: number
  capped: boolean
  readable: boolean
}
export interface Workdir {
  /** '' when no folder is set. */
  path: string
  usable: boolean
  problem: string
  access: Access
  preview: WorkdirPreview | null
  /** CLAUDE.md, .claude/CLAUDE.md or AGENTS.md when the folder has one the team follows; '' otherwise. */
  instructions: string
}

/** `workdir_body` (connectors/api.py:182): {path, usable, problem, access, preview, instructions}. */
export interface LiveWorkdir {
  path?: string | null
  usable?: boolean
  problem?: string | null
  access?: string | null
  preview?: { entries?: Array<{ name?: string; kind?: string }>; total?: number; shown?: number; capped?: boolean; readable?: boolean } | null
  instructions?: { file?: string; chars?: number } | null
}

export function mapWorkdir(raw: LiveWorkdir): Workdir {
  const p = isObj(raw.preview) ? raw.preview : null
  const entries = p && Array.isArray(p.entries) ? p.entries.filter(isObj).map((e) => ({ name: clean(e.name), dir: e.kind === 'dir' })) : []
  return {
    path: clean(raw.path),
    usable: raw.usable === true,
    problem: clean(raw.problem),
    access: raw.access === 'read' ? 'read' : 'edit',
    preview: p
      ? { entries: entries.filter((e) => e.name), total: num(p.total) ?? entries.length, capped: p.capped === true, readable: p.readable !== false }
      : null,
    instructions: isObj(raw.instructions) ? clean(raw.instructions.file) : '',
  }
}

/** Pure: where the setting stands, in one sentence. */
export function workdirStatus(w: Workdir): { state: 'none' | 'broken' | 'set'; text: string } {
  if (!w.path) return { state: 'none', text: 'No folder is set. Chats run in a private empty folder and cannot see your files.' }
  if (!w.usable) {
    return {
      state: 'broken',
      text: `The folder you chose cannot be used now, so chats run without it: ${w.problem || 'it cannot be read.'}`,
    }
  }
  return { state: 'set', text: `In use: ${w.path}` }
}

/** Pure: the count under the preview ("Showing 60 of at least 20000 entries…", "3 entries.", "The folder is empty."). */
export function previewWords(p: WorkdirPreview): string {
  const shown = p.entries.length
  if (p.total > shown || p.capped) {
    return `Showing ${shown} of ${p.capped ? 'at least ' : ''}${p.total} entries. The model can see all of them.`
  }
  if (p.total === 0) return 'The folder is empty.'
  return `${p.total} ${p.total === 1 ? 'entry' : 'entries'}.`
}

export const fetchWorkdir = async (): Promise<Workdir> => mapWorkdir(await api.get<LiveWorkdir>(WORKDIR_PATH))

/** PUT {path}: the folder is checked first; a refusal writes nothing. */
export async function saveWorkdir(path: string): Promise<Workdir> {
  const chosen = path.trim()
  if (!chosen) throw new Refused('Write the full path of the folder, for example ~/Documents/my-project.')
  return mapWorkdir(await api.put<LiveWorkdir>(WORKDIR_PATH, { path: chosen }))
}

/** PUT {access} with no path: only what a team may do in the folder already chosen changes. */
export const saveWorkdirAccess = async (access: Access): Promise<Workdir> =>
  mapWorkdir(await api.put<LiveWorkdir>(WORKDIR_PATH, { access }))

export const clearWorkdir = async (): Promise<Workdir> => mapWorkdir(await api.del<LiveWorkdir>(WORKDIR_PATH))

/** The folder rules of check_folder (connectors/workdir.py): the refusal names them, since the client drops the reason. */
export const WORKDIR_REFUSED: Partial<Record<number, string>> = {
  422: 'That folder could not be used. Write the full path of a folder that exists and that you can read; the top of the disk and Sutra Pro’s own data folder are refused.',
}

/* =================================================================== Limits */

const LIMITS_PATH = '/api/limits'
export const MAX_LIMIT_USD = 100_000 // orchestrator/limits.py:57

export type SpendLevel = 'none' | 'ok' | 'warn' | 'over'
export type GuardLevel = 'none' | 'ok' | 'warn' | 'hold'
export interface Spend {
  limit: number | null
  spent: number
  /** spent / limit; null without a limit. */
  pct: number | null
  level: SpendLevel
  line: string
  unpricedCalls: number
  month: string
}
export interface Guard {
  enabled: boolean
  level: GuardLevel
  holding: boolean
  line: string
  /** the fullest window is running on a Continue. */
  continued: boolean
}
export interface LimitsState {
  spend: Spend
  guard: Guard
}

/** `Limits.state()` (orchestrator/limits.py:283): spend_status (:168) and guard_reading (:229). */
export interface LiveLimits {
  spend?: {
    limit?: number | null
    spent?: number
    pct?: number | null
    level?: string
    line?: string
    unpriced_calls?: number
    month?: string
    month_ends_at?: string
  }
  guard?: { enabled?: boolean; level?: string; holding?: boolean; top?: { continued?: boolean } | null; line?: string; windows?: unknown[] }
}

const SPEND_LEVELS: SpendLevel[] = ['none', 'ok', 'warn', 'over']
const GUARD_LEVELS: GuardLevel[] = ['none', 'ok', 'warn', 'hold']

export function mapLimits(raw: LiveLimits): LimitsState {
  const s = isObj(raw.spend) ? raw.spend : {}
  const g = isObj(raw.guard) ? raw.guard : {}
  const limit = num(s.limit)
  return {
    spend: {
      limit: limit && limit > 0 ? limit : null,
      spent: num(s.spent) ?? 0,
      pct: num(s.pct),
      level: (SPEND_LEVELS as string[]).includes(String(s.level)) ? (s.level as SpendLevel) : 'none',
      line: clean(s.line),
      unpricedCalls: Math.max(0, Math.floor(num(s.unpriced_calls) ?? 0)),
      month: clean(s.month),
    },
    guard: {
      enabled: g.enabled === true,
      level: (GUARD_LEVELS as string[]).includes(String(g.level)) ? (g.level as GuardLevel) : 'none',
      holding: g.holding === true,
      line: clean(g.line),
      continued: isObj(g.top) && g.top.continued === true,
    },
  }
}

const BAD_AMOUNT = 'Type a dollar amount like 10 or 12.50, or leave it empty for no limit.'

/** Pure: what was typed → the monthly limit. "" or 0 clears it (null); "10", "12.50" and "$1,250" are dollars. */
export function parseLimit(raw: string): { ok: boolean; value: number | null; error: string } {
  const t = clean(raw).replace(/^\$/, '').replace(/,/g, '')
  if (t === '') return { ok: true, value: null, error: '' }
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return { ok: false, value: null, error: BAD_AMOUNT }
  const n = Number(t)
  if (n === 0) return { ok: true, value: null, error: '' }
  if (n > MAX_LIMIT_USD) return { ok: false, value: null, error: 'The most is $100,000.' }
  return { ok: true, value: n, error: '' }
}

/** Pure: the plan-window guard in words (the server's own `line` carries the window and its reset). */
export function guardWords(g: Guard): string {
  if (g.level === 'none') return 'No plan window figure yet. The guard stays out of the way until a model has answered once.'
  if (g.level === 'ok') return 'The plan windows have room.'
  if (g.holding) return `${g.line}. New team runs wait. Press Continue to let them proceed until it resets.`
  if (g.level === 'hold' && g.continued) return `${g.line}. Continuing: work proceeds until that window resets.`
  if (g.level === 'hold' && !g.enabled) return `${g.line}. The guard is off, so nothing waits.`
  return `${g.line}.`
}

export const fetchLimits = async (): Promise<LimitsState> => mapLimits(await api.get<LiveLimits>(LIMITS_PATH))

/** PUT {monthly_usd}: null clears the limit. Raising it starts what waited for it (limits.py:7). */
export const saveMonthlyLimit = async (value: number | null): Promise<LimitsState> =>
  mapLimits(await api.put<LiveLimits>(LIMITS_PATH, { monthly_usd: value }))

export const saveGuard = async (enabled: boolean): Promise<LimitsState> =>
  mapLimits(await api.put<LiveLimits>(LIMITS_PATH, { guard_enabled: enabled }))

/** POST /api/limits/continue: one Continue; work held by a plan window proceeds until that window resets. */
export const continueGuard = async (): Promise<LimitsState> => mapLimits(await api.post<LiveLimits>(`${LIMITS_PATH}/continue`))

/* =================================================================== Notifications (quiet hours + the hourly cap) */

const ATTENTION_PATH = '/api/ops/attention'
const HM = /^([01]\d|2[0-3]):([0-5]\d)$/

export interface QuietHours {
  start: string
  end: string
}
export interface AttentionPrefs {
  quietHours: QuietHours | null
  nudgesPerHour: number
  maxNudges: number
}

/** GET /api/ops/attention (ops/attention_api.py:3): {quiet_hours, nudges_per_hour, default_nudges_per_hour, max_nudges_per_hour, quiet_now}. */
export interface LiveAttention {
  quiet_hours?: { start?: string; end?: string } | null
  nudges_per_hour?: number
  default_nudges_per_hour?: number
  max_nudges_per_hour?: number
  quiet_now?: boolean
}

export function mapAttentionPrefs(raw: LiveAttention): AttentionPrefs {
  const q = isObj(raw.quiet_hours) ? raw.quiet_hours : null
  const start = clean(q?.start)
  const end = clean(q?.end)
  return {
    quietHours: HM.test(start) && HM.test(end) ? { start, end } : null,
    nudgesPerHour: num(raw.nudges_per_hour) ?? num(raw.default_nudges_per_hour) ?? 3,
    maxNudges: num(raw.max_nudges_per_hour) ?? 10,
  }
}

const minutesOf = (hm: string): number => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5))

/** Pure twin of `window_active` (ops/attention_prefs.py): quiet at `minute` (after midnight)? Inclusive at the start,
 *  exclusive at the end, wrapping midnight. No window is never quiet. */
export function quietNow(q: QuietHours | null, minute: number): boolean {
  if (!q) return false
  const start = minutesOf(q.start)
  const end = minutesOf(q.end)
  return start < end ? start <= minute && minute < end : minute >= start || minute < end
}

/** The PUT body of /api/ops/attention; a key left out is kept and `quiet_hours: null` clears the window. */
export interface AttentionBody {
  quiet_hours?: QuietHours | null
  nudges_per_hour?: number
}

/** Pure: the form → the PUT body, checked by the server's own rules (both times or neither, HH:MM, start ≠ end, a whole
 *  number from 0 to the ceiling). */
export function noticesBody(
  form: { start: string; end: string; nudges: string },
  max = 10,
): { ok: boolean; body: AttentionBody | null; error: string } {
  const start = clean(form.start)
  const end = clean(form.end)
  const body: AttentionBody = {}
  if (start === '' && end === '') body.quiet_hours = null
  else if (start === '' || end === '') return { ok: false, body: null, error: 'Choose both times for quiet hours, or neither.' }
  else if (!HM.test(start) || !HM.test(end)) return { ok: false, body: null, error: 'A time of day is like 21:00.' }
  else if (start === end) {
    return {
      ok: false,
      body: null,
      error: 'Quiet hours that start and end at the same time could mean all day or no time at all: choose different times.',
    }
  } else body.quiet_hours = { start, end }
  const n = clean(form.nudges)
  if (!/^\d{1,3}$/.test(n) || Number(n) > max) return { ok: false, body: null, error: `The cap is a whole number from 0 to ${max}.` }
  body.nudges_per_hour = Number(n)
  return { ok: true, body, error: '' }
}

export const fetchAttentionPrefs = async (): Promise<AttentionPrefs> => mapAttentionPrefs(await api.get<LiveAttention>(ATTENTION_PATH))

export const saveAttentionPrefs = async (body: AttentionBody): Promise<AttentionPrefs> =>
  mapAttentionPrefs(await api.put<LiveAttention>(ATTENTION_PATH, body))

/* =================================================================== Recurring work */

const RECURRING_PATH = '/api/recurring'
const REC_ID = /^rec_[0-9a-f]{12}$/
export const MAX_RECURRING = 50 // orchestrator/recurring.py:56
export const MAX_REC_TEXT = 4000 // orchestrator/recurring.py:57

export type Every = 'hour' | 'day' | 'weekdays' | 'week'
export const EVERY: Array<[Every, string]> = [
  ['hour', 'Every hour'],
  ['day', 'Every day'],
  ['weekdays', 'Every weekday'],
  ['week', 'Every week'],
]
/** Monday is 0 (orchestrator/schedule.py WEEKDAY_NAMES). */
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

export type RunResult = 'skipped' | 'working' | 'held' | 'waiting' | 'done' | 'open_items' | 'crashed' | 'stopped'
export interface RecurringRun {
  id: number
  dueAt: string
  at: string
  trigger: 'schedule' | 'catch_up' | 'manual'
  result: RunResult
  folded: number
  reason: string
}
export interface RecurringTask {
  id: string
  teamId: string
  teamName: string
  text: string
  /** the schedule in the server's words, "Every weekday at 9:00 AM (local)". */
  human: string
  /** the schedule itself, for the form that changes it; null when the server did not send one. */
  schedule: LiveSchedule | null
  enabled: boolean
  pausedReason: string
  nextDueAt: string
  lastRun: RecurringRun | null
  neverFiredOnSchedule: boolean
}
export interface Team {
  id: string
  name: string
}

/** `Schedule` (orchestrator/schedule.py): local time, Monday is 0. */
export interface LiveSchedule {
  every?: string
  hour?: number
  minute?: number
  weekday?: number
}
/** `RunOut` (orchestrator/recurring.py:68). */
export interface LiveRun {
  id?: number
  due_at?: string
  at?: string
  trigger?: string
  result?: string
  task_id?: string | null
  folded?: number
  reason?: string
}
/** `RecurringOut` (orchestrator/recurring.py:82). */
export interface LiveRecurring {
  id?: string
  dept_id?: string
  dept_name?: string
  text?: string
  schedule?: LiveSchedule | null
  human?: string
  enabled?: boolean
  paused_reason?: string
  next_due_at?: string | null
  created_at?: string
  last_run?: LiveRun | null
  never_fired_on_schedule?: boolean
}

const RESULTS: RunResult[] = ['skipped', 'working', 'held', 'waiting', 'done', 'open_items', 'crashed', 'stopped']
const TRIGGERS = ['schedule', 'catch_up', 'manual'] as const

export function mapRun(r: LiveRun): RecurringRun {
  return {
    id: num(r.id) ?? 0,
    dueAt: clean(r.due_at),
    at: clean(r.at),
    trigger: (TRIGGERS as readonly string[]).includes(String(r.trigger)) ? (r.trigger as RecurringRun['trigger']) : 'schedule',
    result: (RESULTS as string[]).includes(String(r.result)) ? (r.result as RunResult) : 'stopped',
    folded: Math.max(0, Math.floor(num(r.folded) ?? 0)),
    reason: clean(r.reason),
  }
}

/** Pure: the standing tasks as listed (oldest first); a row without a valid id is left out. */
export function mapRecurring(rows: LiveRecurring[]): RecurringTask[] {
  return (Array.isArray(rows) ? rows : [])
    .filter((r) => isObj(r) && REC_ID.test(clean(r.id)))
    .map((r) => ({
      id: clean(r.id),
      teamId: clean(r.dept_id),
      teamName: clean(r.dept_name) || clean(r.dept_id),
      text: clean(r.text),
      human: clean(r.human),
      schedule: isObj(r.schedule) ? (r.schedule as LiveSchedule) : null,
      enabled: r.enabled === true,
      pausedReason: clean(r.paused_reason),
      nextDueAt: clean(r.next_due_at),
      lastRun: isObj(r.last_run) ? mapRun(r.last_run) : null,
      neverFiredOnSchedule: r.never_fired_on_schedule === true,
    }))
}

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] // Date.getDay() order
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MANY_FOLDED = 1999 // schedule.py COUNT_CAP - 1: a count that reached it is "at least", told as many
const RESULT_WORDS: Record<RunResult, string> = {
  skipped: 'skipped',
  working: 'working',
  held: 'waiting on a limit',
  waiting: 'waiting for you',
  done: 'done',
  open_items: 'done, with open items',
  crashed: 'ended with a problem',
  stopped: 'stopped',
}
const TRIGGER_WORDS: Record<RecurringRun['trigger'], string> = { schedule: 'on schedule', catch_up: 'as a catch-up', manual: 'by you' }

const parseIso = (iso: string): Date | null => {
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? new Date(ms) : null
}
const clock12 = (d: Date): string => `${d.getHours() % 12 || 12}:${pad2(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'}`
const dueWords = (iso: string): string => {
  const d = parseIso(iso)
  return d ? `${SHORT_DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}, ${clock12(d)}` : ''
}

/** Pure: "today 9:00 AM", "tomorrow 9:00 AM", "Fri 9:00 AM", else "Fri 11 Dec, 9:00 AM", in local time. */
export function nextWords(iso: string, nowMs: number = Date.now()): string {
  const d = parseIso(iso)
  if (!d) return ''
  const now = new Date(nowMs)
  const day = (x: Date): number => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate())
  const apart = Math.round((day(d) - day(now)) / 86_400_000)
  if (apart === 0) return `today ${clock12(d)}`
  if (apart === 1) return `tomorrow ${clock12(d)}`
  if (apart > 1 && apart < 7) return `${SHORT_DAYS[d.getDay()]} ${clock12(d)}`
  return `${SHORT_DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}, ${clock12(d)}`
}

/** Pure: one history line — "Wed 4 Nov, 9:00 AM: started on schedule, done", "…: skipped, the team is busy",
 *  "…: queued by you, waiting on a limit" (a limit keeps it from starting). */
export function runWords(run: RecurringRun): string {
  const when = dueWords(run.dueAt)
  const lead = when ? `${when}: ` : ''
  if (run.result === 'skipped') return `${lead}skipped${run.reason ? `, ${run.reason}` : ''}`
  const folded =
    run.folded > 0
      ? ` (${run.folded >= MANY_FOLDED ? 'many' : run.folded} earlier time${run.folded === 1 ? '' : 's'} folded in)`
      : ''
  return `${lead}${run.result === 'held' ? 'queued' : 'started'} ${TRIGGER_WORDS[run.trigger]}${folded}, ${RESULT_WORDS[run.result]}`
}

export interface RecurringDraft {
  teamId: string
  text: string
  every: Every
  /** HH:MM, for day / weekdays / week. */
  time: string
  /** the minute past the hour, for hour. */
  minute: string
  /** 0 = Monday, for week. */
  weekday: string
}
export const DEFAULT_DRAFT: RecurringDraft = { teamId: '', text: '', every: 'weekdays', time: '09:00', minute: '0', weekday: '0' }

/** `RecurringIn` (orchestrator/api/recurring.py:31): {dept_id, text, schedule}; `Schedule` (schedule.py:33) is
 *  {every, hour, minute, weekday} and nothing else. */
export interface RecurringBody {
  dept_id: string
  text: string
  schedule: { every: Every; hour?: number; minute: number; weekday?: number }
}

/** Pure: the add form → the POST body, checked before any request (the server's own rules: a team, words under 4000
 *  characters, at most once an hour, a real time of day). */
export function scheduleBody(draft: RecurringDraft): { ok: boolean; body: RecurringBody | null; error: string } {
  const dept = clean(draft.teamId)
  const words = draft.text.trim()
  if (!dept) return { ok: false, body: null, error: 'Choose the team.' }
  if (!words) return { ok: false, body: null, error: 'Write what the team should do each time.' }
  if (words.length > MAX_REC_TEXT) return { ok: false, body: null, error: `Keep it under ${MAX_REC_TEXT} characters.` }
  if (!EVERY.some(([e]) => e === draft.every)) {
    return { ok: false, body: null, error: 'A schedule runs at most once an hour: choose hour, day, weekday or week.' }
  }
  if (draft.every === 'hour') {
    const m = clean(draft.minute)
    if (!/^\d{1,2}$/.test(m) || Number(m) > 59) return { ok: false, body: null, error: 'The minute past the hour is from 0 to 59.' }
    return { ok: true, body: { dept_id: dept, text: words, schedule: { every: 'hour', minute: Number(m) } }, error: '' }
  }
  const t = HM.exec(clean(draft.time))
  if (!t) return { ok: false, body: null, error: 'Choose a time of day, like 09:00.' }
  const schedule: RecurringBody['schedule'] = { every: draft.every, hour: Number(t[1]), minute: Number(t[2]) }
  if (draft.every === 'week') {
    const w = clean(draft.weekday)
    if (!/^[0-6]$/.test(w)) return { ok: false, body: null, error: 'Choose the day of the week.' }
    schedule.weekday = Number(w)
  }
  return { ok: true, body: { dept_id: dept, text: words, schedule }, error: '' }
}

const recPath = (id: string): string => {
  if (!REC_ID.test(id)) throw new Refused('That schedule is not known.')
  return `${RECURRING_PATH}/${id}`
}

export const fetchRecurring = async (): Promise<RecurringTask[]> => mapRecurring(await api.get<LiveRecurring[]>(RECURRING_PATH))

export async function createRecurring(body: RecurringBody): Promise<RecurringTask> {
  const [made] = mapRecurring([await api.post<LiveRecurring>(RECURRING_PATH, body)])
  if (!made) throw new Refused('The app answered something unexpected. Reload Settings to see the standing tasks.')
  return made
}

/** PUT {text, schedule}: other words or another time. The team stays: work for another team is another task. */
export async function changeRecurring(id: string, body: Pick<RecurringBody, 'text' | 'schedule'>): Promise<RecurringTask> {
  const [made] = mapRecurring([await api.put<LiveRecurring>(recPath(id), { text: body.text, schedule: body.schedule })])
  if (!made) throw new Refused('The app answered something unexpected. Reload Settings to see the standing tasks.')
  return made
}

/** PUT {enabled}: Pause, or Switch on (a schedule switched on again counts from now). */
export async function setRecurringEnabled(id: string, enabled: boolean): Promise<RecurringTask> {
  const [made] = mapRecurring([await api.put<LiveRecurring>(recPath(id), { enabled })])
  if (!made) throw new Refused('The app answered something unexpected. Reload Settings to see the standing tasks.')
  return made
}

/** POST /{id}/run: the owner's Run now. It starts a real team task (a busy team is a 409, never skipped quietly). */
export const runRecurringNow = async (id: string): Promise<RecurringRun> => mapRun(await api.post<LiveRun>(`${recPath(id)}/run`))

/** DELETE /{id}: the schedule and its history go; the tasks it made stay. */
export const removeRecurring = async (id: string): Promise<void> => {
  await api.del(recPath(id))
}

export async function fetchRecurringRuns(id: string, limit = 5): Promise<RecurringRun[]> {
  const rows = await api.get<LiveRun[]>(`${recPath(id)}/runs?limit=${limit}`)
  return (Array.isArray(rows) ? rows : []).filter(isObj).map(mapRun)
}

/* =================================================================== Notes */

const NOTES_PATH = '/api/notes'

export type NoteGroup = 'about-you' | 'work' | 'preferences'
export const NOTE_GROUPS: Array<[NoteGroup, string]> = [
  ['about-you', 'About you'],
  ['work', 'Your work'],
  ['preferences', 'How you like things done'],
]
const isNoteGroup = (v: unknown): v is NoteGroup => NOTE_GROUPS.some(([g]) => g === v)

export interface Note {
  id: number
  group: NoteGroup
  text: string
  expires: string | null
  expired: boolean
}
export interface NotesData {
  notes: Note[]
  /** the server's group labels, in its order. */
  groups: Array<{ id: NoteGroup; label: string }>
  perGroup: number
  maxChars: number
}

/** `NotesOut` (orchestrator/notes.py:73): {notes: NoteOut[], groups: [{id, label}], per_group, max_chars}. */
export interface LiveNotes {
  notes?: Array<{ id?: number; group?: string; text?: string; expires?: string | null; expired?: boolean }>
  groups?: Array<{ id?: string; label?: string }>
  per_group?: number
  max_chars?: number
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const isDay = (v: string): boolean => DATE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v)

export function mapNotes(raw: LiveNotes): NotesData {
  const groups = (Array.isArray(raw.groups) ? raw.groups : [])
    .filter((g) => isObj(g) && isNoteGroup(g.id))
    .map((g) => ({ id: g.id as NoteGroup, label: clean(g.label) || (NOTE_GROUPS.find(([id]) => id === g.id)?.[1] ?? '') }))
  return {
    notes: (Array.isArray(raw.notes) ? raw.notes : [])
      .filter((n) => isObj(n) && Number.isInteger(n.id) && (n.id as number) > 0 && isNoteGroup(n.group) && clean(n.text))
      .map((n) => {
        const expires = clean(n.expires)
        return { id: n.id as number, group: n.group as NoteGroup, text: clean(n.text), expires: DATE.test(expires) ? expires : null, expired: n.expired === true }
      }),
    groups: groups.length ? groups : NOTE_GROUPS.map(([id, label]) => ({ id, label })),
    perGroup: num(raw.per_group) ?? 10,
    maxChars: num(raw.max_chars) ?? 300,
  }
}

/** Pure: "until 2027-01-31", or "expired 2026-10-01: it no longer applies"; '' for an undated note. */
export function noteDateWords(n: Note): string {
  if (!n.expires) return ''
  return n.expired ? `expired ${n.expires}: it no longer applies` : `until ${n.expires}`
}

export interface NoteForm {
  group: NoteGroup
  text: string
  /** YYYY-MM-DD, or '' for an undated note. */
  expires: string
}

/** Pure: the server's refusals that can be known before sending (OwnerNotes._check and add, notes.py:146,163): an empty
 *  or too long line, a bad or past date, a full group. '' when the note may be sent. A key in the text is the server's
 *  to find. `editing` is the id of the note being changed (it does not count against its own group). */
export function noteProblem(data: NotesData, form: NoteForm, today: string, editing = 0): string {
  const line = clean(form.text)
  if (!line) return 'Write the note first.'
  if (line.length > data.maxChars) return `That line is ${line.length} characters long; the most is ${data.maxChars}. Make it shorter.`
  const date = clean(form.expires)
  if (date && !isDay(date)) return 'Write the date as year-month-day, for example 2027-01-31.'
  if (date && date < today) return 'That date has already passed, so the note would not bind. Pick a later date.'
  if (!editing && data.notes.filter((n) => n.group === form.group).length >= data.perGroup) {
    const label = NOTE_GROUPS.find(([g]) => g === form.group)?.[1] ?? form.group
    return `“${label}” already holds ${data.perGroup} notes. Forget one first (a note that has expired counts until you forget it).`
  }
  return ''
}

export const NOTE_REFUSED: Partial<Record<number, string>> = {
  422: 'That note could not be kept. A note never holds a key, a token or a password, and it may not repeat one you already have.',
  404: 'That note is gone already. The list is read again.',
}

/* =================================================================== Connectors: per-provider detail, test, CLI path, Codex sign-in

 *  The richer provider status the Connectors group draws (the shared ProviderStatus / api/live.ts drops the quota,
 *  plan and account this group needs). Shapes are the backend's own:
 *
 *    detail        GET  /api/connectors/status                          sutra_app/connectors/api.py:207 (ProviderStatus, router.py:154)
 *    test          POST /api/connectors/{provider}/test                 sutra_app/connectors/api.py:268
 *    cli path      PUT  /api/connectors/{provider}/path                 sutra_app/connectors/api.py:300 ({path: string|null})
 *    sign-in       POST /api/connectors/codex/sign-in                   sutra_app/connectors/api.py:281 -> {id, url, code, expires_in}
 *                  GET  /api/connectors/codex/sign-in/{id}              sutra_app/connectors/api.py:246 -> {state, reason}
 *                  DEL  /api/connectors/codex/sign-in/{id}              sutra_app/connectors/api.py:285 (204)
 */
const CONNECTORS_PATH = '/api/connectors'
/** The providers whose CLI file can be chosen and that offer the device sign-in (connectors/bins.py:36 CHOOSABLE). */
export const CHOOSABLE = ['claude', 'codex'] as const

/** `HealthState.state` (connectors/health.py:51). */
export type Health = 'ok' | 'cooldown' | 'quota' | 'breaker' | 'signed_out' | 'missing' | 'unknown'
/** The health word the group shows (the task's Ready / Not signed in / Limited / Out of quota). */
export type ConnState = 'ready' | 'not_installed' | 'signed_out' | 'quota' | 'limited' | 'unknown'
export const CONN_STATE_LABEL: Record<ConnState, string> = {
  ready: 'Ready',
  not_installed: 'Not installed',
  signed_out: 'Not signed in',
  quota: 'Out of quota',
  limited: 'Limited',
  unknown: 'Unknown',
}
/** The status dot tone for each state (reuses the set-dot classes). */
export const CONN_STATE_DOT: Record<ConnState, 'ok' | 'warn' | 'idle'> = {
  ready: 'ok',
  not_installed: 'idle',
  signed_out: 'idle',
  quota: 'warn',
  limited: 'warn',
  unknown: 'idle',
}

export interface QuotaWindow {
  key: string
  label: string
  /** a fraction 0..1 (0.62 = 62 %); null when the provider sent no figure (never shown as 0 %). */
  used: number | null
  /** epoch seconds, or null. */
  resetsAt: number | null
}
export interface ConnectorQuota {
  windows: QuotaWindow[]
  /** epoch seconds the book saw this snapshot; null when unknown. */
  seenAt: number | null
  planLabel: string
  account: string
  billing: 'subscription' | 'api_key' | 'unknown'
}
export interface ConnectorDetail {
  name: string
  label: string
  installed: boolean
  version: string
  signedIn: boolean
  method: string
  detail: string
  health: Health
  state: ConnState
  /** true when the provider has a CLI file to choose and the device sign-in (claude / codex). */
  choosable: boolean
  quota: ConnectorQuota | null
  today: { calls: number; tokens: number; usd: number }
}

/** `ProviderStatus` as GET /api/connectors/status serialises it (router.py:154). */
export interface LiveProvider {
  name?: string
  installed?: boolean
  version?: string | null
  signed_in?: boolean | null
  method?: string | null
  billing?: string
  plan_label?: string | null
  account?: string | null
  detail?: string
  health?: { state?: string; until?: number | null; reason?: string | null } | null
  quota?: {
    windows?: Array<{ key?: string; label?: string; used?: number | null; resets_at?: number | null }>
    seen_at?: number | null
    window?: string | null
    used?: number | null
    resets_at?: number | null
  } | null
  today?: { calls?: number; tokens?: number; usd?: number } | null
}

const HEALTHS: Health[] = ['ok', 'cooldown', 'quota', 'breaker', 'signed_out', 'missing']
const BILLINGS = ['subscription', 'api_key', 'unknown'] as const

/** Pure: install + sign-in + health → the one word the group shows. */
export function connState(p: { installed: boolean; signedIn: boolean; health: Health }): ConnState {
  if (!p.installed || p.health === 'missing') return 'not_installed'
  if (!p.signedIn || p.health === 'signed_out') return 'signed_out'
  if (p.health === 'quota') return 'quota'
  if (p.health === 'cooldown' || p.health === 'breaker') return 'limited'
  if (p.health === 'ok') return 'ready'
  return 'unknown'
}

/** Pure: the quota windows of one provider (every window with a figure), newest `seen_at`, and the plan line
 *  ("Claude Max, you@example.com, counted against your plan"). null when the provider sent no window. */
export function mapQuota(raw: LiveProvider['quota'], planLabel: string, account: string, billing: string): ConnectorQuota | null {
  if (!isObj(raw)) return null
  const list = Array.isArray(raw.windows) ? raw.windows.filter(isObj) : []
  let windows: QuotaWindow[] = list
    .map((w) => ({ key: clean(w.key), label: clean(w.label) || clean(w.key) || 'Limit', used: num(w.used), resetsAt: num(w.resets_at) }))
    .filter((w) => w.key !== '')
  // an older snapshot: only the one metering window (quota.window / used / resets_at)
  if (windows.length === 0 && num(raw.used) !== null) {
    const key = clean(raw.window).toLowerCase().replace(/[^a-z0-9_]+/g, '_').slice(0, 40) || 'window'
    windows = [{ key, label: clean(raw.window) || 'Plan window', used: num(raw.used), resetsAt: num(raw.resets_at) }]
  }
  const bill = (BILLINGS as readonly string[]).includes(billing) ? (billing as ConnectorQuota['billing']) : 'unknown'
  if (windows.length === 0 && !planLabel && !account) return null
  return { windows, seenAt: num(raw.seen_at), planLabel, account, billing: bill }
}

const PROVIDER_LABEL = (name: string): string => providerName(name)

export function mapConnector(raw: LiveProvider): ConnectorDetail {
  const name = clean(raw.name)
  const installed = raw.installed === true
  const signedIn = raw.signed_in === true
  const hs = clean(raw.health?.state)
  const health: Health = (HEALTHS as string[]).includes(hs) ? (hs as Health) : 'unknown'
  const planLabel = clean(raw.plan_label)
  const account = clean(raw.account)
  const billing = clean(raw.billing)
  const t = isObj(raw.today) ? raw.today : {}
  return {
    name,
    label: PROVIDER_LABEL(name),
    installed,
    version: clean(raw.version),
    signedIn,
    method: clean(raw.method),
    detail: clean(raw.detail),
    health,
    state: connState({ installed, signedIn, health }),
    choosable: (CHOOSABLE as readonly string[]).includes(name),
    quota: mapQuota(raw.quota, planLabel, account, billing),
    today: { calls: Math.max(0, Math.floor(num(t.calls) ?? 0)), tokens: Math.max(0, Math.floor(num(t.tokens) ?? 0)), usd: num(t.usd) ?? 0 },
  }
}

/** GET /api/connectors/status → the providers (stub left out: it is the offline demo, not a connector the owner signs in to). */
export async function fetchConnectors(): Promise<ConnectorDetail[]> {
  const res = await api.get<{ providers?: LiveProvider[] }>(`${CONNECTORS_PATH}/status`)
  return (Array.isArray(res?.providers) ? res.providers : []).filter((p) => isObj(p) && clean(p.name) && clean(p.name) !== 'stub').map(mapConnector)
}

export interface TestResult {
  provider: string
  model: string
  seconds: number
  tokensIn: number
  tokensOut: number
  usd: number | null
  reply: string
}
/** `{ok, provider, model, seconds, tokens_in, tokens_out, usd, reply}` (api.py:277). */
export interface LiveTest {
  ok?: boolean
  provider?: string
  model?: string
  seconds?: number
  tokens_in?: number
  tokens_out?: number
  usd?: number | null
  reply?: string
}

/** POST /api/connectors/{provider}/test: one tiny "reply ok" call. A real model call — never fire it from a workflow;
 *  the Connectors group's button is the owner's own click, and the tests stub fetch. */
export async function testConnector(provider: string): Promise<TestResult> {
  if (!(CHOOSABLE as readonly string[]).includes(provider)) throw new Refused('That provider has no test.')
  const r = await api.post<LiveTest>(`${CONNECTORS_PATH}/${provider}/test`)
  return {
    provider: clean(r.provider) || provider,
    model: clean(r.model),
    seconds: num(r.seconds) ?? 0,
    tokensIn: Math.max(0, Math.floor(num(r.tokens_in) ?? 0)),
    tokensOut: Math.max(0, Math.floor(num(r.tokens_out) ?? 0)),
    usd: num(r.usd),
    reply: clean(r.reply),
  }
}

/** Pure: the sentence a finished test shows. */
export function testWords(t: TestResult): string {
  const cost = t.usd != null ? `, ${money(_cents(t.usd))}` : ''
  return `${providerName(t.provider)} answered in ${t.seconds.toFixed(1)}s on ${t.model || 'its model'} (${num(t.tokensIn + t.tokensOut)} tokens${cost}).`
}
const money = (usd: number): string => `$${usd.toFixed(2)}`
const _cents = (n: number): number => Math.round(n * 100) / 100

export const TEST_REFUSED: Partial<Record<number, string>> = {
  409: 'The test is not available while the app runs offline.',
  503: 'That provider is not configured. Check the routing policy.',
  429: 'The provider is rate limited right now. Wait a moment and try again.',
}

export interface CliPathResult {
  provider: string
  path: string
  installed: boolean
  signedIn: boolean
  detail: string
}
/** PUT /api/connectors/{provider}/path {path}: choose the CLI file (or forget it with null). The running router follows
 *  at once. A refused path is a 422 that names why. */
export async function saveCliPath(provider: string, path: string | null): Promise<CliPathResult> {
  if (!(CHOOSABLE as readonly string[]).includes(provider)) throw new Refused('That provider has no command-line file to choose.')
  const chosen = typeof path === 'string' ? path.trim() : null
  const r = await api.put<Record<string, unknown>>(`${CONNECTORS_PATH}/${provider}/path`, { path: chosen === '' ? null : chosen })
  return {
    provider: clean(r.provider) || provider,
    path: clean(r.path),
    installed: r.installed === true,
    signedIn: r.signed_in === true,
    detail: clean(r.detail),
  }
}
export const CLI_PATH_REFUSED: Partial<Record<number, string>> = {
  422: 'That file could not be used as the command: write the full path of the provider’s CLI, a file you can run.',
  404: 'That provider has no command-line file to choose.',
  409: 'Choosing the file of a CLI is not available while the app runs offline.',
}

/* ---- Codex device sign-in (codex.py CodexSignIn) ---- */
export type SignInState = 'pending' | 'signed_in' | 'failed' | 'expired'
export interface SignInStart {
  id: string
  url: string
  code: string
  /** seconds the one-time code is good for. */
  expiresIn: number
}
export interface SignInStatus {
  state: SignInState
  reason: string
}
const SIGN_IN_STATES: SignInState[] = ['pending', 'signed_in', 'failed', 'expired']

/** POST /api/connectors/codex/sign-in → {id, url, code, expires_in}. Starts `codex login --device-auth`. */
export async function startCodexSignIn(): Promise<SignInStart> {
  const r = await api.post<{ id?: string; url?: string; code?: string; expires_in?: number }>(`${CONNECTORS_PATH}/codex/sign-in`)
  const id = clean(r.id)
  if (!id) throw new Refused('The sign-in could not be started. Try again.')
  return { id, url: clean(r.url), code: clean(r.code), expiresIn: Math.max(0, Math.floor(num(r.expires_in) ?? 0)) }
}

/** GET /api/connectors/codex/sign-in/{id} → {state, reason}. Poll until signed_in, failed or expired. */
export async function pollCodexSignIn(id: string): Promise<SignInStatus> {
  const r = await api.get<{ state?: string; reason?: string | null }>(`${CONNECTORS_PATH}/codex/sign-in/${encodeURIComponent(id)}`)
  const state = (SIGN_IN_STATES as string[]).includes(clean(r.state)) ? (clean(r.state) as SignInState) : 'failed'
  return { state, reason: clean(r.reason) }
}

/** DELETE /api/connectors/codex/sign-in/{id}: stop a pending sign-in. */
export async function cancelCodexSignIn(id: string): Promise<void> {
  await api.del(`${CONNECTORS_PATH}/codex/sign-in/${encodeURIComponent(id)}`)
}

export const SIGN_IN_REFUSED: Partial<Record<number, string>> = {
  409: 'The device sign-in is not available while the app runs offline.',
  503: 'Codex is not configured. Check the routing policy.',
}

/* ---- the near-limit line the Needs-you strip shows (D wires it into the attention strip) ---- */
/** Pure: one short line for the Needs-you strip when a plan window is near or at its limit, '' otherwise. The guard's own
 *  `line` carries the window and its reset; `holding` means new team runs are waiting. */
export function needsYouLimitLine(limits: LimitsState | null): string {
  if (!limits) return ''
  const g = limits.guard
  if (g.holding) return `${g.line}. New team runs are waiting — open Settings → Limits to continue.`
  if (g.level === 'hold' || g.level === 'warn') return `${g.line}.`
  const s = limits.spend
  if (s.level === 'over') return s.line
  return ''
}

export const fetchNotes = async (): Promise<NotesData> => mapNotes(await api.get<LiveNotes>(NOTES_PATH))

/** POST {group, text, expires}: it binds at once. */
export async function addNote(form: NoteForm): Promise<void> {
  await api.post(NOTES_PATH, { group: form.group, text: clean(form.text), expires: clean(form.expires) || null })
}

/** PUT {text, expires}: the text and the date as they stand; an empty date makes the note undated. */
export async function editNote(id: number, form: Pick<NoteForm, 'text' | 'expires'>): Promise<void> {
  await api.put(`${NOTES_PATH}/${id}`, { text: clean(form.text), expires: clean(form.expires) || null })
}

/** DELETE: the note is forgotten (the server keeps a short history of what was forgotten). */
export async function forgetNote(id: number): Promise<void> {
  await api.del(`${NOTES_PATH}/${id}`)
}
