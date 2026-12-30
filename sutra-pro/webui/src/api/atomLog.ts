/** The work log: the steps that ended (the Atom log), and one step with its checks and its tries. The mappers are pure
 *  (src/__tests__/logs-live.test.ts).
 *
 *    GET /api/atoms/log?node_id=&after=&limit=   sutra_app/orchestrator/api/atoms.py -> AtomLogRow[] in `seq` order, only rows with
 *                                                seq > after, limit 1..500. The log is append-only, so it can only be read forward.
 *    GET /api/atoms/{id}                         AtomOut: the checks of the last try, the time and the money
 *    GET /api/atoms/{id}/tries                   AtomTry[]: how each try went
 *
 *  Newest first over a forward-only log: read the newest LOG_WINDOW seqs (the last seq comes from /api/ops/info's `atom_log`), show them newest
 *  first, and read the window below when the pager asks for a page past the loaded rows. A node filter goes to the server (it must cover the
 *  whole log) and keeps the newest LOG_KEEP rows of that node. */
import { api } from './client'
import { fetchOpsInfo, isObj, list, num, text, texts } from './logs'

// ---------------------------------------------------------------- the Atom log

/** The four words a log row can end in (AtomLogRow, orchestrator/models.py). */
export type AtomLogStatus = 'closed' | 'verify_failed' | 'abandoned' | 'refused'

/** How many checks passed, how many ran, and how many there are. */
export interface Counts {
  passed: number
  run: number
  all: number
}
function countsOf(raw: unknown): Counts | null {
  const o = isObj(raw) ? raw : {}
  const [passed, run, all] = [num(o.passed), num(o.run), num(o.all)]
  return passed === null || run === null || all === null ? null : { passed, run, all }
}

export interface AtomLogEntry {
  seq: number
  atomId: string
  nodeId: string
  /** an AtomLogStatus; any other word is kept as sent */
  status: string
  /** the row's time as the server wrote it (ISO, UTC) */
  ts: string
  /** epoch milliseconds of the row's time, or null when it carries none */
  at: number | null
  goal: string
  /** the check that decided the row (`verify.template`), null when none ran */
  check: string | null
  exitCode: number | null
  /** close attempts used, 0 to 3 */
  attempt: number | null
  model: string | null
  effort: string | null
  touches: string[]
  relevance: string | null
  relevanceSource: string | null
  reason: string | null
  departmentId: string | null
  sessionId: string | null
  /** the checks of the last try; null when none ran, or when the step is not kept any more */
  checks: Counts | null
  /** the name of its workflow, '' for the turn of an agent */
  workflow: string
}

/** Rows read per request: the route's own limit. */
export const LOG_FETCH = 500
/** Seqs in the first window and in each "load older" step (the pager past the loaded rows). */
const LOG_WINDOW = 1000
/** The page sizes of the table (25 by default; the pager's "Rows" menu). */
export const LOG_PAGE_SIZES: readonly number[] = [25, 50, 100]
/** The most rows a whole read keeps: a node filter keeps its newest this many. */
const LOG_KEEP = 5000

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
    checks: countsOf(raw.checks),
    workflow: text(raw.workflow) ?? '',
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

/** Every row there is, for the file. */
export const readWholeLog = async (): Promise<AtomLogEntry[]> => (await readAtomLog({ after: 0, keep: Infinity })).rows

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

/** The checks of an agent's turn: each keeps the result of every try, and the last one counts. One that waits for the end of the turn did not run. */
const turnChecks = (verify: unknown): StepCheck[] =>
  list(isObj(verify) ? verify.checks : null).map((c) => {
    const last = list(c.results).pop()
    const evidence = text(last?.evidence) ?? ''
    const code = num(last?.exit_code)
    return { method: text(c.text) ?? text(c.template) ?? '', met: code === null || evidence.startsWith('deferred:') ? null : code === 0, evidence }
  })

export function mapStep(raw: unknown): Step {
  const o = isObj(raw) ? raw : {}
  const body = isObj(o.body) ? o.body : {}
  const usage = isObj(o.usage) ? o.usage : {}
  const open = Date.parse(text(o.ts_open) ?? '')
  const closed = Date.parse(text(o.ts_closed) ?? '')
  return {
    owner: text(body.owner),
    checks: body.verification === undefined ? turnChecks(body.verify) : list(body.verification).map((c) => ({ method: text(c.method) ?? '', met: typeof c.met === 'boolean' ? c.met : null, evidence: text(c.evidence) ?? '' })),
    constraints: texts(body.constraints),
    notes: text(body.notes) ?? '',
    tookS: closed >= open ? (closed - open) / 1000 : null,
    calls: num(usage.calls) ?? 0,
    usd: num(usage.usd),
  }
}

export const fetchStep = async (atomId: string): Promise<Step> => mapStep(await api.get<unknown>(`/api/atoms/${encodeURIComponent(atomId)}`))

/** One try of a step (AtomTry): `check` and `reason` are the first check that found a fault, and what it found. `passed` is null when the record of
 *  the try was not kept. */
export interface Try {
  no: number
  passed: boolean | null
  checks: Counts | null
  check: string
  reason: string
  at: string | null
}
export async function fetchTries(atomId: string): Promise<Try[]> {
  const raw = await api.get<unknown>(`/api/atoms/${encodeURIComponent(atomId)}/tries`)
  return list(raw).map((t, i) => ({ no: num(t.no) ?? i + 1, passed: typeof t.passed === 'boolean' ? t.passed : null, checks: countsOf(t.checks), check: text(t.check) ?? '', reason: text(t.reason) ?? '', at: text(t.at) }))
}
