/** Wire-shaped Atom log rows and the routes the Logs screen reads, for the live harness (`../liveHarness`). Test-only.
 *
 *  A row is an AtomLogRow (orchestrator/models.py) whose body is the library LedgerRow (library/atom.py).
 *  The log route sends rows with seq above `after`, at most `limit` of them, in seq order (orchestrator/api/atoms.py). */
import type { RouteTable } from '../liveHarness'

export interface WireRow {
  seq: number
  atom_id: string
  node_id: string
  status: string
  ts: string
  body: Record<string, unknown>
  checks: { passed: number; run: number; all: number } | null
  workflow: string
}

export interface RowOpts {
  status?: string
  node?: string
  goal?: string
  check?: string | null
  attempt?: number
  reason?: string | null
  /** its number, when it is a step of a workflow: `<run>:W-3.2.a1` */
  id?: string
  workflow?: string
  checks?: WireRow['checks']
}

export function atomRow(seq: number, o: RowOpts = {}): WireRow {
  const status = o.status ?? 'closed'
  const node = o.node ?? 'shop.audit'
  const at = 1793786412 + seq * 60
  const id = o.id ?? `a-5d0c2a9e11-${String(seq).padStart(2, '0')}`
  const check = o.check === undefined ? (status === 'closed' ? 'named-test' : null) : o.check
  return {
    seq,
    atom_id: id,
    node_id: node,
    status,
    ts: new Date(at * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    body: {
      kind: 'atom_ledger_row',
      schema_version: 1,
      atom_id: id,
      node_id: node,
      department_id: node.split('.')[0],
      session_id: '5d0c2a9e11',
      goal: o.goal ?? `goal of row ${seq}`,
      status,
      verify: check ? { template: check, exit_code: status === 'closed' ? 0 : 1 } : null,
      attempt: o.attempt ?? (status === 'closed' ? 1 : 0),
      model: 'opus',
      effort: null,
      touches: [],
      relevance: null,
      relevance_source: null,
      reason: o.reason ?? null,
      ts: at,
    },
    checks: o.checks === undefined ? (check ? { passed: status === 'closed' ? 4 : 3, run: 4, all: 4 } : null) : o.checks,
    workflow: o.workflow ?? '',
  }
}

/** `GET /api/ops/info`: the facts the Atom log window starts from (`atom_log.last_seq`). */
export function opsInfo(rows: number, lastSeq: number): Record<string, unknown> {
  return { app: 'Sutra Pro', version: '0.0.0-test', schema: 41, schema_expected: 41, atom_log: { rows, last_seq: lastSeq }, live_tasks: 0 }
}

export const DOCTOR_OK = {
  ok: true,
  summary: { ok: 1, warn: 0, fail: 0, skip: 0 },
  checks: [{ id: 'python', title: 'Python', status: 'ok', detail: '3.12.7', fix: '' }],
  checked_at: '2026-12-04T10:15:00Z',
  cached: false,
  age_s: 0,
  ttl_s: 30,
}

/** One log read the way the route answers it. */
export const logRead = (held: readonly WireRow[], after: number, limit = 500): WireRow[] => held.filter((r) => r.seq > after).slice(0, limit)

/** The routes of the Logs screen on its first tab: the info, the doctor (the health chip reads it), and one log read for each
 *  `after` the test expects (`GET /api/atoms/log?after=<n>&limit=500`). Any other URL is unmatched, which fails the test. */
export function atomLogRoutes(held: readonly WireRow[], afters: readonly number[], info: Record<string, unknown> | null = null): RouteTable {
  const last = held.length ? held[held.length - 1].seq : 0
  const table: RouteTable = {
    'GET /api/ops/info': info ?? opsInfo(held.length, last),
    'GET /api/ops/doctor': DOCTOR_OK,
  }
  for (const after of afters) table[`GET /api/atoms/log?after=${after}&limit=500`] = () => logRead(held, after)
  return table
}
