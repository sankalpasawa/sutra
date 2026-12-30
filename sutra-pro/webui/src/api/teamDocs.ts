/** What the document and code viewers say about a file of a run: who made it, whether it was checked, which tests ran and what was fixed.
 *
 *  Every word here is a pure function of rows the engine already writes; nothing is read from a route that does not exist and nothing is
 *  invented. The reads (all GET, no token):
 *    GET /api/record?dept=&art=<name>[&run=]     engine/views.py `record` -> j2_studio.deliverable_record: the parts that made the deliverable
 *                                                 (`method`: who), the audit's items met (`check.items_met` of `check.items`), `check.fixed`
 *                                                 (parts that were fixed) and `output.version`; 404 when the run has no such deliverable
 *    GET /api/artifact?name=receipts.jsonl&dept= the run's check receipts (one JSON object a line, written by code only, j2.py `_receipt`);
 *                                                 a `test-passed` receipt is one test run on a copy of the folder, its `evidence` the command, its
 *                                                 exit and the last line it printed
 *    GET /api/artifacts/groups?dept=             the Documents rows (teamResult.ts `mapDocRows`): the copies the run kept and the workflows of a file
 *    GET /api/artifact?name=summary.json&dept=   how the run ended (engine/j2.py `_write_summary`, written by code when the run ends): the Digest tab
 *
 *  A run that recorded none of these shows none of it: the callers draw nothing for a missing answer, never a placeholder. */
import { api } from './client'
import { fetchFileText } from './teamResult'
import { mapDeliverableRecord } from './teamRun'
import type { DeliverableRecord } from './teamRun'

const enc = encodeURIComponent
const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

/* ---------------- the record of one deliverable ---------------- */

/** `deliverable_record` with the two fields a document header needs besides what the drawer shows. */
export interface DocRecord extends DeliverableRecord {
  /** How many of its parts were fixed after a check sent them back. */
  fixed: number
  /** The version the record names (`output.version`); null when the run keeps none. */
  version: number | null
}

export function mapDocRecord(raw: unknown): DocRecord {
  const r = isObj(raw) ? raw : {}
  const out = isObj(r.output) ? r.output : {}
  const check = isObj(r.check) ? r.check : {}
  return { ...mapDeliverableRecord(raw), fixed: num(check.fixed), version: typeof out.version === 'number' && Number.isFinite(out.version) ? out.version : null }
}

/** GET /api/record?dept=&art=[&run=]. A run with no such deliverable (404) or a read that fails is `null`: the header then says only what the
 *  file's own row says. */
export async function fetchDocRecord(dept: string, art: string, run?: string): Promise<DocRecord | null> {
  try {
    return mapDocRecord(await api.get<unknown>(`/api/record?dept=${enc(dept)}&art=${enc(art)}${run ? `&run=${enc(run)}` : ''}`))
  } catch {
    return null
  }
}

/* ---------------- the check receipts ---------------- */

/** One line of receipts.jsonl that is a check: the atom (`W-6.a1`), the kind of check, the check's own text, its target and its result. */
export interface Receipt {
  atom: string
  type: string
  check: string
  target: string
  /** true passed, false failed, null could not run. */
  pass: boolean | null
  evidence: string
  attempt: number
}

/** The workflow an atom belongs to: `W-6.a1` -> `W-6`. */
export const workflowOf = (atom: string): string => atom.split('.')[0]

/** The check receipts of a JSONL text, in the order written. A line that is not JSON, not an object, or not a check (a send record, a budget
 *  stop, a real-run row: they have no `pass`) is skipped. Pure. */
export function mapReceipts(text: string): Receipt[] {
  const out: Receipt[] = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    let x: unknown
    try {
      x = JSON.parse(line)
    } catch {
      continue
    }
    if (!isObj(x) || !str(x.atom) || !str(x.type) || !str(x.check)) continue
    if (x.pass !== true && x.pass !== false && x.pass !== null) continue
    const target = Array.isArray(x.target) ? str(x.target[0]) : str(x.target)
    out.push({ atom: str(x.atom), type: str(x.type), check: str(x.check), target, pass: x.pass, evidence: str(x.evidence), attempt: num(x.attempt) || 1 })
  }
  return out
}

/** GET /api/artifact?name=receipts.jsonl&dept=[&run=]: every check receipt of the run, in the order written. null when they cannot be read (the
 *  file is over 2 MB, the run has none): the viewers then say nothing from them, not even "not checked", for no one knows. */
export async function fetchReceipts(dept: string, run?: string): Promise<Receipt[] | null> {
  try {
    return mapReceipts(await fetchFileText(dept, 'receipts.jsonl', run))
  } catch {
    return null
  }
}

/* ---------------- tests ---------------- */

/** One test run the engine did (a `test-passed` check): the last attempt of it. */
export interface TestCheck {
  workflow: string
  atom: string
  check: string
  target: string
  pass: boolean | null
  evidence: string
  /** "14" of "14 passed", when the last line the test printed said so; null when it did not. */
  passed: number | null
  failed: number | null
  /** Where the engine ran it: on a copy of the folder, inside the sandbox, or '' when the evidence does not say. */
  where: 'copy' | 'sandbox' | ''
}

export interface TestRun {
  checks: TestCheck[]
  /** Runs that passed, failed, and could not run. */
  ok: number
  bad: number
  notRun: number
  /** Tests that passed, summed over the runs that ran, when every one of them said how many; else null. */
  passed: number | null
  /** Tests that failed, summed, when every failing run said how many; else null. */
  failed: number | null
}

const PASSED = /\b(\d+) passed\b/
const FAILED = /\b(\d+) failed\b/
const RAN = /\bRan (\d+) tests?\b/

function counted(c: Pick<Receipt, 'pass' | 'evidence'>): { passed: number | null; failed: number | null } {
  const p = PASSED.exec(c.evidence)
  const f = FAILED.exec(c.evidence)
  const ran = RAN.exec(c.evidence)
  return { passed: p ? +p[1] : ran && c.pass === true ? +ran[1] : null, failed: f ? +f[1] : null }
}

/** The test runs among `receipts`, the last attempt of each (atom, target), of `workflows` when given (the workflows that made the file).
 *  null when the run recorded no test run. Pure. */
export function testsOf(receipts: readonly Receipt[], workflows?: readonly string[]): TestRun | null {
  const last = new Map<string, Receipt>()
  for (const r of receipts) {
    if (r.type !== 'test-passed') continue
    if (workflows && workflows.length && !workflows.includes(workflowOf(r.atom))) continue
    const k = `${r.atom}|${r.target}`
    const prev = last.get(k)
    if (!prev || r.attempt >= prev.attempt) last.set(k, r)
  }
  if (!last.size) return null
  const checks: TestCheck[] = [...last.values()].map((r) => ({
    workflow: workflowOf(r.atom),
    atom: r.atom,
    check: r.check,
    target: r.target,
    pass: r.pass,
    evidence: r.evidence,
    ...counted(r),
    where: /\bin the sandbox\b/.test(r.evidence) ? 'sandbox' : /\bon a copy\b/.test(r.evidence) ? 'copy' : '',
  }))
  const ok = checks.filter((c) => c.pass === true)
  const bad = checks.filter((c) => c.pass === false)
  const sum = (xs: Array<number | null>): number | null => (xs.length && xs.every((x) => x !== null) ? (xs as number[]).reduce((a, b) => a + b, 0) : null)
  return {
    checks,
    ok: ok.length,
    bad: bad.length,
    notRun: checks.length - ok.length - bad.length,
    passed: sum([...ok, ...bad].map((c) => c.passed)),
    failed: sum(bad.map((c) => c.failed)),
  }
}

const many = (n: number, one: string, more = one + 's'): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : more}`

/** The strip's words: "14 passed", "all passed", "2 failed, 12 passed", "1 of 2 runs failed", "could not run". */
export function testsLine(t: TestRun): string {
  if (t.bad > 0) {
    if (t.failed !== null) return t.passed !== null ? `${t.failed.toLocaleString('en-US')} failed, ${t.passed.toLocaleString('en-US')} passed` : `${t.failed.toLocaleString('en-US')} failed`
    return `${t.bad} of ${many(t.checks.length, 'run')} failed`
  }
  if (t.ok === 0) return 'could not run'
  const all = t.notRun === 0
  if (t.passed !== null) return `${t.passed.toLocaleString('en-US')} passed${all ? '' : ', the rest could not run'}`
  return all ? 'all passed' : `${t.ok} passed, the rest could not run`
}

/** The Tests view's headline: "14 tests, all passed", "2 of 14 tests failed". */
export function testsHeadline(t: TestRun): string {
  const total = t.passed !== null ? t.passed + (t.failed ?? 0) : null
  if (t.bad > 0) {
    if (t.failed !== null && total !== null) return `${t.failed.toLocaleString('en-US')} of ${many(total, 'test')} failed`
    return `${t.bad} of ${many(t.checks.length, 'test run')} failed`
  }
  if (t.ok === 0) return 'The tests could not run'
  const head = t.passed !== null ? many(t.passed, 'test') : many(t.checks.length, 'test run')
  return t.notRun === 0 ? `${head}, all passed` : `${head} passed, the rest could not run`
}

/* ---------------- what was fixed ---------------- */

export interface Fix {
  workflow: string
  /** The check's own text. */
  check: string
  /** How many times it failed before it passed. */
  failures: number
}

/** The checks of `workflows` (all when none) that failed at least once and then passed: what the team fixed after a check sent it back.
 *  In the order the first failure was written. Pure. */
export function fixesOf(receipts: readonly Receipt[], workflows?: readonly string[]): Fix[] {
  const by = new Map<string, Receipt[]>()
  for (const r of receipts) {
    if (r.pass === null) continue
    if (workflows && workflows.length && !workflows.includes(workflowOf(r.atom))) continue
    const k = `${r.atom}|${r.type}|${r.check}|${r.target}`
    by.set(k, [...(by.get(k) ?? []), r])
  }
  const out: Fix[] = []
  for (const rs of by.values()) {
    const firstFail = rs.findIndex((r) => r.pass === false)
    if (firstFail < 0) continue
    if (!rs.slice(firstFail + 1).some((r) => r.pass === true)) continue
    if (rs[rs.length - 1].pass !== true) continue
    out.push({ workflow: workflowOf(rs[0].atom), check: rs[0].check, failures: rs.filter((r) => r.pass === false).length })
  }
  return out
}

/* ---------------- what goes out, or went ---------------- */

/** What a run sends to people outside: what its practice run said, and, once you agreed, when it ran for real. The words of the messages are not recorded. */
export interface Outbox {
  /** The workflow that sends. */
  workflow: string
  /** The record of the practice run (`rr-...`); '' when it kept none. */
  practice: string
  /** How many messages go where, and by what. */
  lines: Array<{ via: string; to: string; count: number }>
  total: number
  /** Your answer; '' while there is none. */
  answer: 'yes' | 'no' | ''
  /** The run for real after your yes: when, its record, and whether it ended without an error. */
  real: { at: string; id: string; ok: boolean } | null
}

/** The last practice run in `receipts.jsonl` that says what it would send, and what came after it; null when the run sends nothing. Pure. */
export function mapOutbox(text: string): Outbox | null {
  let out: Outbox | null = null
  for (const line of text.split('\n')) {
    let x: unknown
    try {
      x = JSON.parse(line)
    } catch {
      continue
    }
    if (!isObj(x)) continue
    if (x.type === 'real_data_dry_run' && Array.isArray(x.preview)) {
      const lines = x.preview.flatMap((p) => (isObj(p) && num(p.count) > 0 ? [{ via: str(p.via), to: str(p.to), count: num(p.count) }] : []))
      out = lines.length ? { workflow: str(x.workflow), practice: str(x.id), lines, total: lines.reduce((n, l) => n + l.count, 0), answer: '', real: null } : null
    } else if (out && x.workflow === out.workflow) {
      if (x.type === 'send_approval') out.answer = x.answer === 'yes' ? 'yes' : 'no'
      if (x.type === 'real_run' && x.ran !== false && out.answer === 'yes') out.real = { at: str(x.t), id: str(x.id), ok: x.exit === 0 }
    }
  }
  return out
}

/** GET /api/artifact?name=receipts.jsonl&dept=[&run=]: what the run sends; null when it sends nothing or keeps no such record. */
export async function fetchOutbox(dept: string, run?: string): Promise<Outbox | null> {
  try {
    return mapOutbox(await fetchFileText(dept, 'receipts.jsonl', run))
  } catch {
    return null
  }
}

/* ---------------- how the run ended: the Digest ---------------- */

export interface RunDigest {
  /** The run's own closing sentence ("Done: ..."). */
  outcome: string
  /** done | done_with_open_items | stopped | crashed ('' when the file does not say). */
  status: string
  /** What the owner asked for. */
  brief: string
  /** The checks code ran; null when the summary has no tally. */
  checks: { run: number; passed: number; failed: number; couldNotRun: number } | null
  /** The necessary conditions; null when the run recorded none. */
  conditions: { met: number; total: number; warnings: number } | null
  /** Each audit round: its cycle, the version it read and whether every item passed. */
  audits: Array<{ cycle: number | null; version: number | null; allPass: boolean; items: number }>
  /** The builds of the page or document the run kept. */
  versions: number
}

const nul = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** `summary.json`, or null when it is not a summary (a run's summary always names its `run` and an `outcome`). Pure. */
export function mapSummary(raw: unknown): RunDigest | null {
  if (!isObj(raw) || !str(raw.run) || typeof raw.outcome !== 'string') return null
  const v = isObj(raw.verification) ? raw.verification : null
  const c = isObj(raw.necessary_conditions) ? raw.necessary_conditions : null
  return {
    outcome: raw.outcome,
    status: str(raw.status),
    brief: str(raw.brief),
    checks: v ? { run: num(v.checks_run), passed: num(v.passed), failed: num(v.failed), couldNotRun: num(v.could_not_run) } : null,
    conditions: c ? { met: num(c.met), total: num(c.total), warnings: num(c.warnings) } : null,
    audits: (Array.isArray(raw.audits) ? raw.audits : []).flatMap((a) =>
      isObj(a) && typeof a.all_pass === 'boolean' ? [{ cycle: nul(a.cycle), version: nul(a.version), allPass: a.all_pass, items: Array.isArray(a.verdicts) ? a.verdicts.length : 0 }] : [],
    ),
    versions: num(raw.site_versions),
  }
}

/** GET /api/artifact?name=summary.json&dept=[&run=]. A run that has not ended has no summary yet (404), a refusal or a file that is not a
 *  summary is `null`: the Digest tab is then not drawn. */
export async function fetchRunSummary(dept: string, run?: string): Promise<RunDigest | null> {
  try {
    return mapSummary(JSON.parse(await fetchFileText(dept, 'summary.json', run)))
  } catch {
    return null
  }
}
