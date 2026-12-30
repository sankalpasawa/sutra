/** Logs & diagnostics: the Atom log, the doctor's health checks, the app's own facts and
 *  the diagnostics zip. The wire shapes are the backend's own; every mapper here is pure
 *  and unit-tested (src/__tests__/logs-live.test.ts).
 *
 *  Routes (all four are reads):
 *    GET /api/atoms/log?node_id=&after=&limit=
 *        sutra_app/orchestrator/api/atoms.py:44-51 -> AtomStore.log (orchestrator/atoms.py:160-170):
 *        AtomLogRow[] (orchestrator/models.py:673-681) in `seq` order, only rows with seq > after,
 *        limit 1..500. `body` is the library LedgerRow (library/atom.py:742-768). The log is
 *        append-only (orchestrator/schema.py:130-135), so it can only be read forward.
 *    GET /api/ops/info                sutra_app/ops/api.py:374-377 (collect_info :145-167)
 *    GET /api/ops/doctor[?refresh=1]  sutra_app/ops/api.py:379-382 (doctor_answer :185-199; Check and
 *                                     Report.to_dict in ops/doctor.py:54-91), cached 30 s server-side
 *    GET /api/ops/diagnostics         sutra_app/ops/api.py:391-403: a zip, and the X-Sutra-Token header
 *                                     is required although it is a GET (require_header_token :78-89)
 *
 *  Newest first over a forward-only log (the old console's way, ui/static/js/console_view.js:17-18):
 *  read the newest LOG_WINDOW seqs (the last seq comes from /api/ops/info's `atom_log`), show them
 *  newest first, and read the window below when the pager asks for a page past the loaded rows. A node filter goes to the server (it must
 *  cover the whole log) and keeps the newest LOG_KEEP rows of that node. */
import { api, ApiError } from './client'
import { agentOrgRoute, isTeamId, teamRoute } from '../lib/routes'
import type { TeamAgent } from '../lib/routes'

// ---------------------------------------------------------------- the Atom log

/** The four words a log row can end in (models.py:679). */
export type AtomLogStatus = 'closed' | 'verify_failed' | 'abandoned' | 'refused'
export const ATOM_LOG_STATUSES: readonly AtomLogStatus[] = ['closed', 'verify_failed', 'abandoned', 'refused']

export interface AtomLogEntry {
  seq: number
  atomId: string
  nodeId: string
  /** one of ATOM_LOG_STATUSES; any other word is kept as sent */
  status: string
  /** the row's time as the server wrote it (ISO, UTC) */
  ts: string
  /** epoch milliseconds of the row's time, or null when it carries none */
  at: number | null
  goal: string
  /** the check that decided the row (`verify.template`), null when none ran */
  check: string | null
  exitCode: number | null
  /** close attempts used, 0 to MAX_TRIES */
  attempt: number | null
  model: string | null
  effort: string | null
  touches: string[]
  relevance: string | null
  relevanceSource: string | null
  reason: string | null
  departmentId: string | null
  sessionId: string | null
}

/** Rows read per request: the route's own limit (atoms.py:49). */
export const LOG_FETCH = 500
/** Seqs in the first window and in each "load older" step (console_view.js:49). */
export const LOG_WINDOW = 1000
/** The page sizes of the table (25 by default; the pager's "Rows" menu). */
export const LOG_PAGE_SIZES: readonly number[] = [25, 50, 100]
/** The most rows a whole read keeps: a node filter keeps its newest this many (console_view.js:52). */
export const LOG_KEEP = 5000
/** Close attempts an atom may use (MAX_ATTEMPTS, sutra_app/library/atom.py:45). */
export const MAX_TRIES = 3

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const texts = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : []
const isoSeconds = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z')

/** One log row as the table shows it; null for a row without a usable seq. Every field is the
 *  row's own (no defaults are made up): a missing value stays null or empty. */
export function mapAtomLogRow(raw: unknown): AtomLogEntry | null {
  if (!isObj(raw)) return null
  const seq = num(raw.seq)
  if (seq === null || seq < 1 || !Number.isInteger(seq)) return null
  const body = isObj(raw.body) ? raw.body : {}
  const verify = isObj(body.verify) ? body.verify : null
  const ts = text(raw.ts) ?? ''
  const parsed = ts ? Date.parse(ts) : Number.NaN
  const bodyTs = num(body.ts)
  const at = Number.isFinite(parsed) ? parsed : bodyTs !== null ? bodyTs * 1000 : null
  return {
    seq,
    atomId: text(raw.atom_id) ?? text(body.atom_id) ?? '',
    nodeId: text(raw.node_id) ?? text(body.node_id) ?? '',
    status: text(raw.status) ?? text(body.status) ?? '',
    ts: ts || (at !== null ? isoSeconds(at) : ''),
    at,
    goal: text(body.goal) ?? '',
    check: verify ? text(verify.template) : null,
    exitCode: verify ? num(verify.exit_code) : null,
    attempt: num(body.attempt),
    model: text(body.model),
    effort: text(body.effort),
    touches: texts(body.touches),
    relevance: text(body.relevance),
    relevanceSource: text(body.relevance_source),
    reason: text(body.reason),
    departmentId: text(body.department_id),
    sessionId: text(body.session_id),
  }
}

/** The union of two row lists by seq, in seq order (a row seen twice is kept once). */
export function mergeRows(a: AtomLogEntry[], b: AtomLogEntry[]): AtomLogEntry[] {
  const bySeq = new Map<number, AtomLogEntry>()
  for (const r of a) bySeq.set(r.seq, r)
  for (const r of b) bySeq.set(r.seq, r)
  return [...bySeq.values()].sort((x, y) => x.seq - y.seq)
}

/** YYYY-MM-DD of an epoch-ms moment in this computer's time zone (what a date input holds). */
export function localDay(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// ---------------------------------------------------------------- reading the log

async function fetchLogPage(after: number, nodeId: string, limit: number): Promise<unknown[]> {
  const q = new URLSearchParams({ after: String(after), limit: String(limit) })
  if (nodeId) q.set('node_id', nodeId)
  const raw = await api.get<unknown>(`/api/atoms/log?${q.toString()}`)
  return Array.isArray(raw) ? raw : []
}

export interface ReadOptions {
  /** read rows with a seq above this one */
  after: number
  /** only this node's rows ('' for all) */
  nodeId?: string
  /** stop at this seq (rows above it are already loaded) */
  until?: number
  /** keep at most the newest this many rows */
  keep?: number
}

/** Read forward from `after` in pages of LOG_FETCH until a short page, `until`, or a page that does
 *  not move on. Keeps the newest `keep` rows; `dropped` counts the older ones it let go. */
export async function readAtomLog(o: ReadOptions): Promise<{ rows: AtomLogEntry[]; dropped: number }> {
  const keep = o.keep ?? LOG_KEEP
  const nodeId = o.nodeId ?? ''
  let cursor = Math.max(0, Math.floor(o.after))
  let rows: AtomLogEntry[] = []
  let dropped = 0
  for (;;) {
    const page = await fetchLogPage(cursor, nodeId, LOG_FETCH)
    let last = cursor
    for (const raw of page) {
      const row = mapAtomLogRow(raw)
      if (!row || row.seq <= cursor) continue // the route sends only seq > after; anything else is not trusted
      last = Math.max(last, row.seq)
      if (o.until === undefined || row.seq <= o.until) rows.push(row)
    }
    if (rows.length > keep) {
      dropped += rows.length - keep
      rows = rows.slice(rows.length - keep)
    }
    if (page.length < LOG_FETCH || last <= cursor) break
    if (o.until !== undefined && last >= o.until) break
    cursor = last
  }
  return { rows, dropped }
}

export interface AtomLogWindow {
  /** seq order */
  rows: AtomLogEntry[]
  /** the loaded rows are the ones above this seq (0: from the start) */
  after: number
  canLoadOlder: boolean
  /** older rows a whole read did not keep (more than LOG_KEEP) */
  dropped: number
  /** rows in the whole log, or in this node's log, when known */
  total: number | null
}

/** The first load. No node: the newest LOG_WINDOW seqs, found from /api/ops/info's last seq.
 *  A node, or a server that does not say its last seq: the whole log read forward, the newest
 *  LOG_KEEP rows kept. */
export async function loadAtomLog(nodeId: string): Promise<AtomLogWindow> {
  if (!nodeId) {
    const info = await fetchOpsInfo().catch(() => null)
    const counts = info?.atomLog ?? null
    if (counts) {
      const after = Math.max(0, counts.lastSeq - LOG_WINDOW)
      const { rows } = await readAtomLog({ after })
      const fresh = rows.filter((r) => r.seq > counts.lastSeq).length
      return { rows, after, canLoadOlder: after > 0, dropped: 0, total: counts.rows + fresh }
    }
  }
  const { rows, dropped } = await readAtomLog({ after: 0, nodeId })
  return { rows, after: 0, canLoadOlder: false, dropped, total: rows.length + dropped }
}

/** The LOG_WINDOW seqs below a window that starts above `after`. */
export async function loadOlderAtomLog(after: number): Promise<{ rows: AtomLogEntry[]; after: number; canLoadOlder: boolean }> {
  const from = Math.max(0, after - LOG_WINDOW)
  const { rows } = await readAtomLog({ after: from, until: after })
  return { rows, after: from, canLoadOlder: from > 0 }
}

/** Rows newer than `seq` (the newest loaded), for a live refresh. */
export async function loadNewerAtomLog(seq: number, nodeId: string): Promise<AtomLogEntry[]> {
  return (await readAtomLog({ after: seq, nodeId })).rows
}

// ---------------------------------------------------------------- one step

/** One check of a step (ViewCheck, sutra_app/library/atom.py): `met` is null when it did not run. */
export interface StepCheck {
  method: string
  met: boolean | null
  evidence: string
}
/** What the app keeps of one step beyond its row: GET /api/atoms/{id} (AtomOut, orchestrator/models.py). */
export interface Step {
  owner: string | null
  checks: StepCheck[]
  constraints: string[]
  notes: string
  /** seconds from its beginning to its end; null when it has not ended */
  tookS: number | null
  calls: number
  usd: number | null
}

export function mapStep(raw: unknown): Step {
  const o = isObj(raw) ? raw : {}
  const body = isObj(o.body) ? o.body : {}
  const usage = isObj(o.usage) ? o.usage : {}
  const open = Date.parse(text(o.ts_open) ?? '')
  const closed = Date.parse(text(o.ts_closed) ?? '')
  return {
    owner: text(body.owner),
    checks: (Array.isArray(body.verification) ? body.verification : []).filter(isObj).map((c) => ({ method: text(c.method) ?? text(c.template) ?? '', met: typeof c.met === 'boolean' ? c.met : null, evidence: text(c.evidence) ?? '' })),
    constraints: texts(body.constraints),
    notes: text(body.notes) ?? '',
    tookS: closed >= open ? (closed - open) / 1000 : null,
    calls: num(usage.calls) ?? 0,
    usd: num(usage.usd),
  }
}

export const fetchStep = async (atomId: string): Promise<Step> => mapStep(await api.get<unknown>(`/api/atoms/${encodeURIComponent(atomId)}`))

// ---------------------------------------------------------------- the app's facts

export interface EngineSettingsSource {
  /** "defaults", "data/engine.json", "the process environment", or both joined by " + " */
  source: string | null
  file: string | null
  fileExists: boolean | null
  /** field names set in engine.json (never their values) */
  fields: string[]
  /** the J2_* variables that are set */
  env: string[]
  /** why engine.json could not be read, when it could not */
  problem: string | null
}

/** GET /api/ops/info (collect_info, sutra_app/ops/api.py:145-167). */
export interface OpsInfo {
  app: string | null
  version: string | null
  schema: number | null
  schemaExpected: number | null
  dataDir: string | null
  dbPath: string | null
  dbBytes: number | null
  freeBytes: number | null
  logPath: string | null
  uptimeS: number | null
  liveTasks: number | null
  engineSettings: EngineSettingsSource | null
  connector: string | null
  engine: string | null
  offline: boolean | null
  port: number | null
  atomLog: { rows: number; lastSeq: number } | null
  usageRows: number | null
  python: string | null
  platform: string | null
}

export function mapOpsInfo(raw: unknown): OpsInfo {
  const o = isObj(raw) ? raw : {}
  const es = isObj(o.engine_settings) ? o.engine_settings : null
  const al = isObj(o.atom_log) ? o.atom_log : null
  const rows = al ? num(al.rows) : null
  const lastSeq = al ? num(al.last_seq) : null
  return {
    app: text(o.app),
    version: text(o.version),
    schema: num(o.schema),
    schemaExpected: num(o.schema_expected),
    dataDir: text(o.data_dir),
    dbPath: text(o.db_path),
    dbBytes: num(o.db_bytes),
    freeBytes: num(o.free_bytes),
    logPath: text(o.log_path),
    uptimeS: num(o.uptime_s),
    liveTasks: num(o.live_tasks),
    engineSettings: es
      ? {
          source: text(es.source),
          file: text(es.file),
          fileExists: typeof es.file_exists === 'boolean' ? es.file_exists : null,
          fields: texts(es.fields),
          env: texts(es.env),
          problem: text(es.problem),
        }
      : null,
    connector: text(o.connector),
    engine: text(o.engine),
    offline: typeof o.offline === 'boolean' ? o.offline : null,
    port: num(o.port),
    atomLog: rows !== null && lastSeq !== null ? { rows, lastSeq } : null,
    usageRows: num(o.usage_rows),
    python: text(o.python),
    platform: text(o.platform),
  }
}

export async function fetchOpsInfo(): Promise<OpsInfo> {
  return mapOpsInfo(await api.get<unknown>('/api/ops/info'))
}

// ---------------------------------------------------------------- the doctor

export type CheckStatus = 'ok' | 'warn' | 'fail' | 'skip'

/** One check (Check.to_dict, sutra_app/ops/doctor.py:67-68). */
export interface DoctorCheck {
  id: string
  title: string
  /** one of CheckStatus; any other word is kept as sent */
  status: string
  /** what the check found */
  detail: string
  /** what to do about it (the doctor writes one for a warning or a failure) */
  fix: string
}

/** GET /api/ops/doctor (doctor_answer, sutra_app/ops/api.py:185-199; Report.to_dict, doctor.py:90-91). */
export interface DoctorReport {
  ok: boolean
  summary: Record<CheckStatus, number>
  checks: DoctorCheck[]
  /** when the checks ran (ISO, UTC) */
  checkedAt: string | null
  /** true when the server answered with a report younger than ttlS */
  cached: boolean
  ageS: number | null
  ttlS: number | null
}

function countChecks(checks: DoctorCheck[]): Record<CheckStatus, number> {
  const out: Record<CheckStatus, number> = { ok: 0, warn: 0, fail: 0, skip: 0 }
  for (const c of checks) if (c.status in out) out[c.status as CheckStatus] += 1
  return out
}

export function mapDoctor(raw: unknown): DoctorReport {
  const o = isObj(raw) ? raw : {}
  const checks: DoctorCheck[] = (Array.isArray(o.checks) ? o.checks : []).filter(isObj).map((c) => ({
    id: text(c.id) ?? '',
    title: text(c.title) ?? text(c.id) ?? 'Check',
    status: text(c.status) ?? '',
    detail: typeof c.detail === 'string' ? c.detail : '',
    fix: typeof c.fix === 'string' ? c.fix : '',
  }))
  const s = isObj(o.summary) ? o.summary : null
  const ok = s ? num(s.ok) : null
  const warn = s ? num(s.warn) : null
  const fail = s ? num(s.fail) : null
  const skip = s ? num(s.skip) : null
  const summary =
    ok !== null && warn !== null && fail !== null && skip !== null ? { ok, warn, fail, skip } : countChecks(checks)
  return {
    ok: typeof o.ok === 'boolean' ? o.ok : summary.fail === 0,
    summary,
    checks,
    checkedAt: text(o.checked_at),
    cached: o.cached === true,
    ageS: num(o.age_s),
    ttlS: num(o.ttl_s),
  }
}

export async function fetchDoctor(refresh = false): Promise<DoctorReport> {
  return mapDoctor(await api.get<unknown>(refresh ? '/api/ops/doctor?refresh=1' : '/api/ops/doctor'))
}

/** The checks with the failures first, then the warnings, then the rest, each group in the
 *  doctor's own order. */
export function sortChecks(checks: DoctorCheck[]): DoctorCheck[] {
  const rank = (s: string): number => (s === 'fail' ? 0 : s === 'warn' ? 1 : s === 'ok' ? 3 : s === 'skip' ? 4 : 2)
  return checks
    .map((c, i) => ({ c, i }))
    .sort((a, b) => rank(a.c.status) - rank(b.c.status) || a.i - b.i)
    .map((x) => x.c)
}

/** A fix with its `commands` marked, for code styling (the doctor writes commands in backticks). */
export function splitTicks(s: string): { code: boolean; text: string }[] {
  const parts: { code: boolean; text: string }[] = []
  const re = /`([^`]+)`/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(s)) !== null) {
    if (m.index > last) parts.push({ code: false, text: s.slice(last, m.index) })
    parts.push({ code: true, text: m[1] })
    last = m.index + m[0].length
  }
  if (last < s.length) parts.push({ code: false, text: s.slice(last) })
  return parts
}

// ---------------------------------------------------------------- numbers and times in words

export function bytesText(n: number | null): string {
  if (n === null || n < 0) return 'unknown'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = n
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i += 1
  }
  return `${i === 0 ? String(Math.round(v)) : v.toFixed(v >= 100 ? 0 : 1)} ${units[i]}`
}

/** A failed read in words, for the panel that asked. */
export function errorText(err: unknown, what: string): string {
  if (err instanceof ApiError) {
    return err.status === 503
      ? `${what} could not load: the app is busy. Try again in a moment.`
      : `${what} could not load (the app answered ${err.status}).`
  }
  if (err instanceof TypeError) return `${what} could not load: the Sutra Pro server did not answer.`
  return `${what} could not load.`
}

export const DIAGNOSTICS_FALLBACK_NAME = 'sutra-pro-diagnostics.zip'

/** The file name from the response's Content-Disposition (`attachment; filename="sutra-pro-
 *  diagnostics-20261204T101500Z.zip"`, ops/api.py:401-403); a plain fallback otherwise. */
export function diagnosticsFileName(header: string | null): string {
  const m = header ? /filename="([^"]+)"/.exec(header) : null
  return m && /^[A-Za-z0-9._-]{1,120}$/.test(m[1]) ? m[1] : DIAGNOSTICS_FALLBACK_NAME
}

/** GET /api/ops/diagnostics with the launch token in the header (the route refuses it otherwise:
 *  401 bad_token). A refusal throws the server's own words. */
export async function fetchDiagnostics(): Promise<{ blob: Blob; fileName: string }> {
  const res = await fetch('/api/ops/diagnostics', { headers: { 'X-Sutra-Token': api.token }, cache: 'no-store' })
  if (!res.ok) {
    let words = `the app answered ${res.status}`
    try {
      const body: unknown = await res.json()
      const message = isObj(body) && isObj(body.error) ? text(body.error.message) : null
      if (message) words = message
    } catch {
      // not JSON: keep the status
    }
    throw new Error(words)
  }
  return { blob: await res.blob(), fileName: diagnosticsFileName(res.headers.get('content-disposition')) }
}

/** Hand a blob to the browser as a download under `fileName`. */
export function saveBlob(blob: Blob, fileName: string, doc: Document = document): void {
  const url = URL.createObjectURL(blob)
  const a = doc.createElement('a')
  a.href = url
  a.setAttribute('download', fileName)
  a.rel = 'noopener'
  a.style.display = 'none'
  doc.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => {
    try {
      URL.revokeObjectURL(url)
    } catch {
      // the page is gone
    }
  }, 10_000)
}

// ================================================================ usage & cost (the owner console)
//
// The Usage tab of the Logs screen (the old server UI's console_view.js usage + connectors panels).
//
//   GET /api/ops/usage?period=today|7d|month|all&include_stub=0|1
//       sutra_app/ops/api.py:379-382 (usage_report :261-305): one report for the period —
//       totals, per provider (with the basis of each dollar figure and whether it is notional),
//       per day of the server's computer (`from_day` to `to_day`), per team and function, per purpose (the dearest first, D159), and the ten
//       atoms that cost most. A sum is null when every row's part is null (Codex reports tokens,
//       not dollars). Stub rows (test runs) are left out unless include_stub.
//   GET /api/connectors/status
//       sutra_app/connectors/api.py:207-215 -> Router.status (RouterStatus, connectors/router.py:169-173):
//       {mode, policy, providers: ProviderStatus[]}. ProviderStatus (router.py:154-167) carries
//       installed, signed_in, health (HealthState, health.py:63-68), quota (Quota, models.py:92-104)
//       with its windows (QuotaWindow, models.py:82-90: `used` is a 0..1 fraction), and today's counts.

// ---------------------------------------------------------------- the period picker

export type UsagePeriod = 'today' | '7d' | 'month' | 'all'
export const USAGE_PERIODS: { key: UsagePeriod; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: '7d', label: '7 days' },
  { key: 'month', label: 'This month' },
  { key: 'all', label: 'All' },
]
/** The month is what the limit counts, so the page opens on it. */
export const DEFAULT_PERIOD: UsagePeriod = 'month'
const isPeriod = (v: string): v is UsagePeriod => USAGE_PERIODS.some((p) => p.key === v)
export const asPeriod = (v: string | null): UsagePeriod => (v && isPeriod(v) ? v : DEFAULT_PERIOD)

// ---------------------------------------------------------------- wire → mapped

/** Calls, dollars and tokens of one group. A dollar or token sum is null when the server sent none
 *  (round-trips the backend's own null, never a made-up 0: a 0 and a null mean different things). */
export interface UsageSums {
  calls: number
  usd: number | null
  tokensIn: number | null
  tokensOut: number | null
}

function sumsOf(raw: Record<string, unknown>): UsageSums {
  return { calls: num(raw.calls) ?? 0, usd: num(raw.usd), tokensIn: num(raw.tokens_in), tokensOut: num(raw.tokens_out) }
}

export interface UsageProvider extends UsageSums {
  key: string
  /** how each dollar figure was arrived at: 'reported', 'rate_card', 'unknown', 'none' */
  usdBasis: string[]
  billing: string[]
  /** true when the rows say the money was not actually billed (a subscription) */
  notional: boolean
}
export interface UsageDay extends UsageSums {
  key: string
}
export interface UsageTeam extends UsageSums {
  key: string
  name: string
}
export interface UsageFunction extends UsageSums {
  dept: string
  name: string
  fn: string
}
export interface UsagePurpose extends UsageSums {
  key: string
}
export interface UsageModel extends UsageSums {
  key: string
  provider: string
}
export interface UsageAtom extends UsageSums {
  atomId: string
  dept: string | null
  fn: string | null
  nodeId: string | null
}

export interface UsageReport {
  period: UsagePeriod
  since: string | null
  /** The first and the last day of the period ("2026-12-04"), on the clock of the computer the server runs on. */
  fromDay: string
  toDay: string
  includeStub: boolean
  /** `unpriced`: the calls that came without a dollar figure (Codex reports tokens only). */
  totals: UsageSums & { unpriced: number }
  providers: UsageProvider[]
  days: UsageDay[]
  teams: UsageTeam[]
  functions: UsageFunction[]
  purposes: UsagePurpose[]
  models: UsageModel[]
  atoms: UsageAtom[]
}

const list = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter(isObj) : []
const strList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : []

export function mapUsage(raw: unknown): UsageReport {
  const o = isObj(raw) ? raw : {}
  const period = asPeriod(text(o.period))
  return {
    period,
    since: text(o.since),
    fromDay: text(o.from_day) ?? '',
    toDay: text(o.to_day) ?? '',
    includeStub: o.include_stub === true,
    totals: { ...sumsOf(isObj(o.totals) ? o.totals : {}), unpriced: (isObj(o.totals) ? num(o.totals.unpriced) : null) ?? 0 },
    providers: list(o.providers).map((p) => ({
      key: text(p.key) ?? '',
      ...sumsOf(p),
      usdBasis: strList(p.usd_basis),
      billing: strList(p.billing),
      notional: p.notional === true,
    })),
    days: list(o.days).map((d) => ({ key: text(d.key) ?? '', ...sumsOf(d) })),
    teams: list(o.teams).map((t) => ({ key: text(t.key) ?? '', name: text(t.name) ?? text(t.key) ?? '', ...sumsOf(t) })),
    functions: list(o.functions).map((f) => ({
      dept: text(f.dept) ?? '',
      name: text(f.name) ?? text(f.dept) ?? '',
      fn: text(f.fn) ?? '(none)',
      ...sumsOf(f),
    })),
    purposes: list(o.purposes)
      .filter((p) => text(p.key) !== null)
      .map((p) => ({ key: text(p.key) as string, ...sumsOf(p) })),
    models: list(o.models).map((m) => ({ key: text(m.key) ?? '', provider: text(m.provider) ?? '', ...sumsOf(m) })),
    atoms: list(o.atoms).map((a) => ({
      atomId: text(a.atom_id) ?? '',
      dept: text(a.dept),
      fn: text(a.fn),
      nodeId: text(a.node_id),
      ...sumsOf(a),
    })),
  }
}

/** The five engine functions a usage row can name (the server's FN_TABS, sutra_app/ops/api.py:54). */
const ENGINE_FUNCTIONS: readonly TeamAgent[] = ['identity', 'adaptation', 'priority', 'coordination', 'audit']

/** Where a row of "the ten atoms that cost most" opens, as in-app routes (lib/routes.ts): its team page (on the function's
 *  panel when `fn` is an engine function) and its node in the Agent Org. The server's own `team_href` / `node_href` point at
 *  the old console and are never read. No team id, no team link; no engine function or no node id, no node link. */
export function usageLinks(a: { dept: string | null; fn: string | null; nodeId: string | null }): { team: string | null; node: string | null } {
  const fn = ENGINE_FUNCTIONS.find((f) => f === a.fn)
  return {
    team: isTeamId(a.dept) ? teamRoute(a.dept, { agent: fn }) : null,
    node: fn && a.nodeId ? agentOrgRoute({ node: a.nodeId }) : null,
  }
}

export async function fetchUsage(period: UsagePeriod, includeStub: boolean): Promise<UsageReport> {
  const q = new URLSearchParams({ period, include_stub: includeStub ? '1' : '0' })
  return mapUsage(await api.get<unknown>(`/api/ops/usage?${q.toString()}`))
}

// ---------------------------------------------------------------- usage/connectors in words

/** 12.5 → "$12.50", 0.0031 → "$0.0031", null → "no figure" (console_view.js:61-64). */
export function money(usd: number | null): string {
  if (usd === null) return 'no figure'
  return `$${usd >= 0.01 || usd === 0 ? usd.toFixed(2) : usd.toFixed(4)}`
}
/** A token count grouped with commas, "none" for null (console_view.js:65). */
export function tokensText(n: number | null): string {
  return n === null ? 'none' : n.toLocaleString('en-US')
}


/** What a call was for, in the owner's words (D159, console_view.js:50-52). */
export const PURPOSE_WORDS: Record<string, string> = {
  agent_turn: 'Agents at work',
  plan: 'Planning workflows',
  judge: 'Judging workflows',
  change: 'Charter changes',
  summary: 'Chat summaries',
  template: 'Template writing',
  review: 'Run reviews',
  chat: 'Direct chat',
  chat_plan: 'Chat with Sutra',
  agent_chat: 'Questions to agents',
  connector_test: 'Connector tests',
  aside: 'Questions on the side',
}
export function purposeName(key: string): string {
  return PURPOSE_WORDS[key] ?? key
}
