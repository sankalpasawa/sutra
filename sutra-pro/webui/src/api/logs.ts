/** The app's own facts, the doctor's checks, and what was used. The wire shapes are the backend's own; every mapper here is
 *  pure (src/__tests__/logs-live.test.ts, usage-live.test.ts).
 *
 *    GET /api/ops/info                sutra_app/ops/api.py (collect_info)
 *    GET /api/ops/doctor[?refresh=1]  sutra_app/ops/api.py (doctor_answer; Check and Report.to_dict in ops/doctor.py), cached 30 s server-side */
import { api, ApiError } from './client'
import { agentOrgRoute, isTeamId, teamRoute } from '../lib/routes'
import type { TeamAgent } from '../lib/routes'

export const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
export const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null)
export const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
export const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObj) : [])
export const texts = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : []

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
  const checks: DoctorCheck[] = list(o.checks).map((c) => ({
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

// ================================================================ usage & cost (the owner console)
//
// What Settings, Usage shows.
//
//   GET /api/ops/usage?period=today|7d|month|all&include_stub=0|1
//       sutra_app/ops/api.py:379-382 (usage_report :261-305): one report for the period —
//       totals, per provider (with the basis of each dollar figure and whether it is notional),
//       per day of the server's computer (`from_day` to `to_day`), per team and function, per purpose (the dearest first, D159), and the ten
//       atoms that cost most. A sum is null when every row's part is null (Codex reports tokens,
//       not dollars). Stub rows (test runs) are left out unless include_stub.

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
      usdBasis: texts(p.usd_basis),
      billing: texts(p.billing),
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

/** 12.5 → "$12.50", 0.0031 → "$0.0031", null → "no figure". */
export function money(usd: number | null): string {
  if (usd === null) return 'no figure'
  return `$${usd >= 0.01 || usd === 0 ? usd.toFixed(2) : usd.toFixed(4)}`
}
/** A token count grouped with commas, "none" for null. */
export function tokensText(n: number | null): string {
  return n === null ? 'none' : n.toLocaleString('en-US')
}

/** What a call was for, in the owner's words (D159). */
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
