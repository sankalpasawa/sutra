import { api } from '../api/client'
import {
  LOG_FETCH,
  NO_CHECK,
  NO_FILTERS,
  bytesText,
  checkOptions,
  checkTitle,
  diagnosticsFileName,
  durationText,
  exitWords,
  fetchDiagnostics,
  fetchDoctor,
  filterLog,
  healthHeadline,
  loadAtomLog,
  loadNewerAtomLog,
  loadOlderAtomLog,
  localDay,
  mapAtomLogRow,
  mapDoctor,
  mapOpsInfo,
  mergeRows,
  readAtomLog,
  saveBlob,
  sortChecks,
  splitTicks,
  stateTone,
  stateWord,
} from '../api/logs'
import type { AtomLogEntry, DoctorReport } from '../api/logs'

/** The body of a log row: the library's LedgerRow (sutra_app/library/atom.py:748-768), with the
 *  Record's `kind` and `schema_version` (library/base.py:104-105). */
interface LiveLedgerBody {
  kind?: string
  schema_version?: number
  atom_id?: string
  node_id?: string
  department_id?: string | null
  session_id?: string | null
  goal?: string
  status?: string
  verify?: { template?: string; exit_code?: number } | null
  attempt?: number
  model?: string | null
  effort?: string | null
  touches?: string[]
  relevance?: string | null
  relevance_source?: string | null
  reason?: string | null
  /** epoch seconds */
  ts?: number
}

/** One row of GET /api/atoms/log (AtomLogRow, sutra_app/orchestrator/models.py:673-681). */
interface LiveAtomLogRow {
  seq: number
  atom_id: string
  node_id: string
  status: string
  body: LiveLedgerBody
  /** ISO UTC, `2026-11-04T10:00:12Z` (orchestrator/ids.py:60-62) */
  ts: string
}

/** Rows shaped like GET /api/atoms/log: AtomLogRow (orchestrator/models.py:673-681) whose body is
 *  the library LedgerRow (library/atom.py:748-768), as in tests/ui/fixtures/atom-log.json. */
function ledgerRow(seq: number, over: Partial<LiveAtomLogRow['body']> & { node?: string; at?: number } = {}): LiveAtomLogRow {
  const { node = 'web.identity', at = 1793786412 + seq * 21, ...body } = over
  const status = body.status ?? 'closed'
  const atom = `a-a810960e61-${String(seq).padStart(2, '0')}`
  return {
    seq,
    atom_id: atom,
    node_id: node,
    status,
    ts: new Date(at * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    body: {
      kind: 'atom_ledger_row',
      schema_version: 1,
      atom_id: atom,
      node_id: node,
      department_id: node.split('.')[0],
      session_id: 'a810960e61',
      goal: "the owner's answer is read and passed on",
      status,
      verify: status === 'closed' ? { template: 'audience-split', exit_code: 0 } : null,
      attempt: 1,
      model: 'sonnet',
      effort: null,
      touches: [],
      relevance: null,
      relevance_source: null,
      reason: null,
      ts: at,
      ...body,
    },
  }
}

const refused = ledgerRow(1, { status: 'refused', goal: 'done', verify: null, attempt: 0, model: null, reason: "goal is banal ('done'): state the observable outcome" })
const closed = ledgerRow(2, { attempt: 2 })
const failed = ledgerRow(3, {
  status: 'verify_failed',
  goal: 'the brief becomes a charter that passes the stamp, or the owner is asked what is missing',
  verify: { template: 'charter-stamp', exit_code: 1 },
  attempt: 2,
  reason: "verify failed: charter-stamp: Charter rejected: fewer than 3 'done when' criteria.",
})
const abandoned = ledgerRow(4, { status: 'abandoned', verify: null, reason: 'replaced: a newer turn opened on this node', node: 'web.audit' })

const entry = (r: LiveAtomLogRow): AtomLogEntry => {
  const e = mapAtomLogRow(r)
  if (!e) throw new Error(`row ${r.seq} did not map`)
  return e
}

describe('mapAtomLogRow', () => {
  it("maps a ledger row's own fields: state, check and exit code, tries, model, reason, team, session, time", () => {
    expect(entry(failed)).toEqual({
      seq: 3,
      atomId: 'a-a810960e61-03',
      nodeId: 'web.identity',
      status: 'verify_failed',
      ts: failed.ts,
      at: Date.parse(failed.ts),
      goal: 'the brief becomes a charter that passes the stamp, or the owner is asked what is missing',
      check: 'charter-stamp',
      exitCode: 1,
      attempt: 2,
      model: 'sonnet',
      effort: null,
      touches: [],
      relevance: null,
      relevanceSource: null,
      reason: "verify failed: charter-stamp: Charter rejected: fewer than 3 'done when' criteria.",
      departmentId: 'web',
      sessionId: 'a810960e61',
    })
  })

  it('a refused row ran no check and used no try', () => {
    expect(entry(refused)).toMatchObject({ status: 'refused', check: null, exitCode: null, attempt: 0, model: null })
  })

  it('drops a row without a usable seq', () => {
    for (const bad of [null, [], 'x', { seq: 0 }, { seq: -1 }, { seq: 1.5 }, { seq: '2' }]) expect(mapAtomLogRow(bad)).toBeNull()
  })

  it('invents nothing for a row with no body: empty goal, nulls, no touches', () => {
    expect(mapAtomLogRow({ seq: 9, atom_id: 'a-x-09', node_id: 'web.audit', status: 'closed', ts: '2026-11-04T10:00:12Z' })).toMatchObject({
      goal: '',
      check: null,
      attempt: null,
      model: null,
      reason: null,
      touches: [],
      departmentId: null,
    })
  })

  it("takes the time from the body's epoch seconds when the row has none", () => {
    const e = mapAtomLogRow({ seq: 5, atom_id: 'a', node_id: 'n', status: 'closed', body: { ts: 1793786412 } })
    expect(e?.at).toBe(1793786412000)
    expect(e?.ts).toBe('2026-11-04T10:00:12Z')
  })
})

describe('the log table helpers', () => {
  const rows = [refused, closed, failed, abandoned].map(entry)

  it('filters by state and by check, and "(none)" is a row that ran no check', () => {
    expect(filterLog(rows, { ...NO_FILTERS, state: 'verify_failed' }).map((r) => r.seq)).toEqual([3])
    expect(filterLog(rows, { ...NO_FILTERS, check: 'audience-split' }).map((r) => r.seq)).toEqual([2])
    expect(filterLog(rows, { ...NO_FILTERS, check: NO_CHECK }).map((r) => r.seq)).toEqual([1, 4])
    expect(filterLog(rows, NO_FILTERS)).toHaveLength(4)
  })

  it("filters by this computer's date, both ends included", () => {
    const days = [0, 1, 2].map((d) => entry(ledgerRow(10 + d, { at: Date.UTC(2026, 10, 3 + d, 12) / 1000 })))
    const middle = localDay(days[1].at as number)
    expect(filterLog(days, { ...NO_FILTERS, from: middle }).map((r) => r.seq)).toEqual([11, 12])
    expect(filterLog(days, { ...NO_FILTERS, to: middle }).map((r) => r.seq)).toEqual([10, 11])
    expect(filterLog(days, { ...NO_FILTERS, from: middle, to: middle }).map((r) => r.seq)).toEqual([11])
  })

  it('offers the checks in the rows, sorted, then "(none)"', () => {
    expect(checkOptions([failed, refused, closed].map(entry))).toEqual(['audience-split', 'charter-stamp', NO_CHECK])
    expect(checkOptions([closed].map(entry))).toEqual(['audience-split'])
  })

  it('merges two loads by seq, once each, in seq order', () => {
    expect(mergeRows([3, 1].map((s) => entry(ledgerRow(s))), [2, 3, 4].map((s) => entry(ledgerRow(s)))).map((r) => r.seq)).toEqual([1, 2, 3, 4])
  })

  it('says each state in words with its colour family, and keeps an unknown word as sent', () => {
    expect(['closed', 'verify_failed', 'abandoned', 'refused'].map((s) => [stateWord(s), stateTone(s)])).toEqual([
      ['Closed', 'ok'],
      ['Verify failed', 'fail'],
      ['Abandoned', 'skip'],
      ['Refused', 'warn'],
    ])
    expect(stateWord('half_done')).toBe('half done')
  })

  it("says a check's exit code in words (library/atom.py:46)", () => {
    expect([0, 1, 97, 127, 3].map(exitWords)).toEqual([
      'passed',
      'failed (exit code 1)',
      'failed: the pinned test changed since the atom opened',
      'failed: the check could not run (its runner is missing)',
      'failed (exit code 3)',
    ])
    expect(exitWords(null)).toBe('')
  })
})

describe('mapOpsInfo', () => {
  it("maps collect_info's facts (ops/api.py:145-167)", () => {
    const info = mapOpsInfo({
      app: 'Sutra Pro',
      version: '0.9.2',
      schema: 41,
      schema_expected: 42,
      data_dir: '~/.sutra-pro',
      db_path: '~/.sutra-pro/sutra.db',
      db_bytes: 1310720,
      free_bytes: null,
      log_path: '~/.sutra-pro/logs/server.log',
      uptime_s: 7380.4,
      live_tasks: 2,
      engine_settings: { source: 'data/engine.json + the process environment', file: '~/.sutra-pro/engine.json', file_exists: true, fields: ['budget', 'fixes'], env: ['J2_BUDGET'], problem: '' },
      connector: 'auto',
      engine: 'process',
      offline: false,
      port: 8781,
      atom_log: { rows: 2500, last_seq: 2500 },
      usage_rows: 9,
      python: '3.12.7',
      platform: 'macOS-15.1-arm64',
    })
    expect(info).toMatchObject({
      version: '0.9.2',
      schema: 41,
      schemaExpected: 42,
      freeBytes: null,
      uptimeS: 7380.4,
      liveTasks: 2,
      offline: false,
      port: 8781,
      atomLog: { rows: 2500, lastSeq: 2500 },
      usageRows: 9,
    })
    expect(info.engineSettings).toEqual({
      source: 'data/engine.json + the process environment',
      file: '~/.sutra-pro/engine.json',
      fileExists: true,
      fields: ['budget', 'fixes'],
      env: ['J2_BUDGET'],
      problem: null,
    })
  })

  it('leaves out what the server did not send (the UI fake backend sends five fields)', () => {
    const info = mapOpsInfo({ app: 'Sutra Pro', version: '0.9.2', data_dir: '/data/sutra-pro', db_bytes: 1310720, free_bytes: 42949672960 })
    expect(info).toMatchObject({ version: '0.9.2', dbBytes: 1310720, atomLog: null, uptimeS: null, liveTasks: null, offline: null, engineSettings: null })
    expect(mapOpsInfo(null).version).toBeNull()
  })
})

describe('mapDoctor and the health words', () => {
  const answer = {
    ok: false,
    summary: { ok: 11, warn: 1, fail: 1, skip: 1 },
    checks: [
      { id: 'python', title: 'Python', status: 'ok', detail: '3.12.7', fix: '' },
      { id: 'env_file', title: '.env file', status: 'warn', detail: '~/.sutra-pro/.env: mode 644', fix: 'chmod 600 ~/.sutra-pro/.env' },
      { id: 'claude', title: 'claude', status: 'ok', detail: '2.1.308 signed in, subscription', fix: '' },
      { id: 'codex', title: 'codex', status: 'fail', detail: '0.98.0: not signed in', fix: 'run `codex login`' },
      { id: 'gh', title: 'gh', status: 'skip', detail: 'not checked (offline)', fix: '' },
    ],
    checked_at: '2026-12-04T10:15:00Z',
    cached: true,
    age_s: 12.5,
    ttl_s: 30,
  }

  it("maps the doctor's report (ops/api.py:185-199, doctor.py:67-68, 90-91)", () => {
    const d = mapDoctor(answer)
    expect(d).toMatchObject({ ok: false, summary: { ok: 11, warn: 1, fail: 1, skip: 1 }, checkedAt: '2026-12-04T10:15:00Z', cached: true, ageS: 12.5, ttlS: 30 })
    expect(d.checks[3]).toEqual({ id: 'codex', title: 'codex', status: 'fail', detail: '0.98.0: not signed in', fix: 'run `codex login`' })
  })

  it('counts the checks itself only when the summary is missing', () => {
    const d = mapDoctor({ checks: answer.checks })
    expect(d.summary).toEqual({ ok: 2, warn: 1, fail: 1, skip: 1 })
    expect(d.ok).toBe(false)
    expect(mapDoctor({}).checks).toEqual([])
  })

  it('puts failures first, then warnings, then the rest in the doctor order', () => {
    expect(sortChecks(mapDoctor(answer).checks).map((c) => c.id)).toEqual(['codex', 'env_file', 'python', 'claude', 'gh'])
  })

  it('names a check titled by its bare id with the doctor title', () => {
    expect(checkTitle({ id: 'claude', title: 'claude', status: 'ok', detail: '', fix: '' })).toBe('Claude Code CLI')
    expect(checkTitle({ id: 'disk', title: 'disk', status: 'fail', detail: 'the check crashed', fix: 'report this' })).toBe('Free space')
    expect(checkTitle({ id: 'python', title: 'Python', status: 'ok', detail: '', fix: '' })).toBe('Python')
  })

  it('heads the report with what failed, else what warns, else what passed', () => {
    const with_ = (summary: DoctorReport['summary']): DoctorReport => ({ ...mapDoctor(answer), summary })
    const idle = { checking: false, error: null }
    expect(healthHeadline(with_({ ok: 11, warn: 1, fail: 1, skip: 1 }), idle)).toEqual({ tone: 'fail', text: '1 check failed' })
    expect(healthHeadline(with_({ ok: 12, warn: 2, fail: 0, skip: 0 }), idle)).toEqual({ tone: 'warn', text: '2 warnings' })
    expect(healthHeadline(with_({ ok: 14, warn: 0, fail: 0, skip: 0 }), idle)).toEqual({ tone: 'ok', text: 'All 14 checks passed' })
    expect(healthHeadline(with_({ ok: 9, warn: 0, fail: 0, skip: 5 }), idle)).toEqual({ tone: 'ok', text: '9 passed, 5 skipped' })
    expect(healthHeadline(null, { checking: true, error: null }).text).toBe('Checking health…')
    expect(healthHeadline(null, { checking: false, error: 'x' }).text).toBe('Health unknown')
  })

  it('marks the commands in a fix', () => {
    expect(splitTicks('run `codex login`, then `codex --version`')).toEqual([
      { code: false, text: 'run ' },
      { code: true, text: 'codex login' },
      { code: false, text: ', then ' },
      { code: true, text: 'codex --version' },
    ])
    expect(splitTicks('chmod 600 ~/.sutra-pro/.env')).toEqual([{ code: false, text: 'chmod 600 ~/.sutra-pro/.env' }])
  })

  it('writes sizes and durations in words', () => {
    expect([512, 1310720, 42949672960].map(bytesText)).toEqual(['512 B', '1.3 MB', '40.0 GB'])
    expect(bytesText(null)).toBe('unknown')
    expect([42, 600, 7380, 50 * 3600].map(durationText)).toEqual(['42 s', '10 min', '2 h 3 min', '2 days'])
  })
})

// ---------------------------------------------------------------- reads, against a stub of the routes

const answerWith = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body })

/** A server with `total` log rows that answers /api/atoms/log as AtomStore.log does (seq > after,
 *  seq order, at most `limit`) and /api/ops/info with the log's counts. */
function serve(total: number, o: { nodeOf?: (seq: number) => string; info?: unknown } = {}) {
  const nodeOf = o.nodeOf ?? (() => 'web.identity')
  const rows = Array.from({ length: total }, (_, i) => ledgerRow(i + 1, { node: nodeOf(i + 1) }))
  const asked: { path: string; after?: number; limit?: number; node?: string | null }[] = []
  const f = vi.fn(async (input: string) => {
    const url = new URL(input, 'http://127.0.0.1')
    if (url.pathname === '/api/ops/info') {
      asked.push({ path: url.pathname })
      return answerWith(o.info ?? { app: 'Sutra Pro', atom_log: { rows: total, last_seq: total } })
    }
    if (url.pathname === '/api/atoms/log') {
      const after = Number(url.searchParams.get('after'))
      const limit = Number(url.searchParams.get('limit'))
      const node = url.searchParams.get('node_id')
      asked.push({ path: url.pathname, after, limit, node })
      return answerWith(rows.filter((r) => r.seq > after && (!node || r.node_id === node)).slice(0, limit))
    }
    return answerWith({ error: { code: 'not_found', message: 'no route' } }, 404)
  })
  vi.stubGlobal('fetch', f)
  return { asked, logReads: () => asked.filter((a) => a.path === '/api/atoms/log') }
}

describe('reading the Atom log', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('loads the newest 1,000 seqs: after 1500 of 2500, in pages of 500 until a short page', async () => {
    const s = serve(2500)
    const w = await loadAtomLog('')
    expect(s.logReads().map((a) => [a.after, a.limit])).toEqual([
      [1500, LOG_FETCH],
      [2000, LOG_FETCH],
      [2500, LOG_FETCH],
    ])
    expect([w.rows.length, w.rows[0].seq, w.rows[w.rows.length - 1].seq]).toEqual([1000, 1501, 2500])
    expect([w.after, w.canLoadOlder, w.total, w.dropped]).toEqual([1500, true, 2500, 0])
  })

  it('a small log loads whole in one read and has nothing older', async () => {
    const s = serve(30)
    const w = await loadAtomLog('')
    expect(s.logReads().map((a) => a.after)).toEqual([0])
    expect([w.rows.length, w.canLoadOlder, w.total]).toEqual([30, false, 30])
  })

  it('reads the 1,000 seqs below the window and stops at its start', async () => {
    const s = serve(2500)
    const older = await loadOlderAtomLog(1500)
    expect(s.logReads().map((a) => a.after)).toEqual([500, 1000])
    expect([older.rows[0].seq, older.rows[older.rows.length - 1].seq, older.after, older.canLoadOlder]).toEqual([501, 1500, 500, true])
    const oldest = await loadOlderAtomLog(500)
    expect([oldest.rows.length, oldest.after, oldest.canLoadOlder]).toEqual([500, 0, false])
  })

  it('a node is read from the start on the server, without the window', async () => {
    const s = serve(40, { nodeOf: (seq) => (seq % 4 === 0 ? 'web.audit' : 'web.identity') })
    const w = await loadAtomLog('web.audit')
    expect(s.asked.some((a) => a.path === '/api/ops/info')).toBe(false)
    expect(s.logReads()).toEqual([{ path: '/api/atoms/log', after: 0, limit: LOG_FETCH, node: 'web.audit' }])
    expect(w.rows.map((r) => r.seq)).toEqual([4, 8, 12, 16, 20, 24, 28, 32, 36, 40])
    expect([w.canLoadOlder, w.total]).toEqual([false, 10])
  })

  it('a whole read keeps the newest rows and counts the ones it let go', async () => {
    serve(1200)
    const { rows, dropped } = await readAtomLog({ after: 0, keep: 700 })
    expect([rows.length, rows[0].seq, rows[rows.length - 1].seq, dropped]).toEqual([700, 501, 1200, 500])
  })

  it('reads the whole log when the server does not say its last seq', async () => {
    const s = serve(12, { info: { app: 'Sutra Pro', version: '0.9.2' } })
    const w = await loadAtomLog('')
    expect(s.logReads().map((a) => a.after)).toEqual([0])
    expect([w.rows.length, w.canLoadOlder, w.total]).toEqual([12, false, 12])
  })

  it('a live refresh asks only for what is newer than the newest row', async () => {
    const s = serve(30)
    expect((await loadNewerAtomLog(27, '')).map((r) => r.seq)).toEqual([28, 29, 30])
    expect(s.logReads().map((a) => a.after)).toEqual([27])
  })

  it('stops on a page that does not move on, and keeps nothing at or below its cursor', async () => {
    const stuck = Array.from({ length: LOG_FETCH }, (_, i) => ledgerRow(i + 1))
    const f = vi.fn(async () => answerWith(stuck))
    vi.stubGlobal('fetch', f)
    const { rows } = await readAtomLog({ after: LOG_FETCH })
    expect(f).toHaveBeenCalledTimes(1)
    expect(rows).toEqual([])
  })

  it('a failed read rejects, so the screen can say so', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => answerWith({ error: { code: 'internal', message: 'x' } }, 500)))
    await expect(loadAtomLog('web.audit')).rejects.toMatchObject({ status: 500 })
  })

  it('asks the doctor to run now with refresh=1', async () => {
    const f = vi.fn(async () => answerWith({ ok: true, summary: { ok: 1, warn: 0, fail: 0, skip: 0 }, checks: [] }))
    vi.stubGlobal('fetch', f)
    await fetchDoctor(true)
    await fetchDoctor()
    expect(f.mock.calls.map((c) => (c as unknown[])[0])).toEqual(['/api/ops/doctor?refresh=1', '/api/ops/doctor'])
  })
})

describe('the diagnostics download', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it("sends the launch token in the header and names the file as the server does", async () => {
    const zip = new Blob(['PK'], { type: 'application/zip' })
    const f = vi.fn(async () => ({
      ok: true,
      status: 200,
      blob: async () => zip,
      headers: new Headers({ 'content-disposition': 'attachment; filename="sutra-pro-diagnostics-20261204T101500Z.zip"' }),
    }))
    vi.stubGlobal('fetch', f)
    const got = await fetchDiagnostics()
    expect(got).toEqual({ blob: zip, fileName: 'sutra-pro-diagnostics-20261204T101500Z.zip' })
    expect(f).toHaveBeenCalledWith('/api/ops/diagnostics', { headers: { 'X-Sutra-Token': api.token }, cache: 'no-store' })
  })

  it("a refusal throws the server's own words, else the status", async () => {
    vi.stubGlobal('fetch', vi.fn(async () => answerWith({ error: { code: 'bad_token', message: 'A valid X-Sutra-Token header is required for this request' } }, 401)))
    await expect(fetchDiagnostics()).rejects.toThrow('A valid X-Sutra-Token header is required for this request')
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, json: async () => { throw new SyntaxError('not json') } })))
    await expect(fetchDiagnostics()).rejects.toThrow('the app answered 500')
  })

  it('takes only a plain file name from the header', () => {
    expect(diagnosticsFileName('attachment; filename="sutra-pro-diagnostics-20261204T101500Z.zip"')).toBe('sutra-pro-diagnostics-20261204T101500Z.zip')
    expect(diagnosticsFileName('attachment; filename="../../evil.zip"')).toBe('sutra-pro-diagnostics.zip')
    expect(diagnosticsFileName(null)).toBe('sutra-pro-diagnostics.zip')
  })

  it('saves a blob through a download link that is removed again', () => {
    const saved = { create: URL.createObjectURL, revoke: URL.revokeObjectURL }
    const made = vi.fn(() => 'blob:sutra/1')
    URL.createObjectURL = made
    URL.revokeObjectURL = vi.fn()
    const clicked: { href: string; download: string | null; attached: boolean }[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push({ href: this.getAttribute('href') ?? '', download: this.getAttribute('download'), attached: document.body.contains(this) })
    })
    try {
      saveBlob(new Blob(['PK']), 'sutra-pro-diagnostics-20261204T101500Z.zip')
      expect(made).toHaveBeenCalledTimes(1)
      expect(clicked).toEqual([{ href: 'blob:sutra/1', download: 'sutra-pro-diagnostics-20261204T101500Z.zip', attached: true }])
      expect(document.querySelector('a[download]')).toBeNull()
    } finally {
      URL.createObjectURL = saved.create
      URL.revokeObjectURL = saved.revoke
    }
  })
})
