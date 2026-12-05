/** Sample data for the Logs screen in vite dev and tests ONLY (LIVE is false). The served app
 *  never reads this file's values: it shows the real Atom log, doctor and facts, or an empty or
 *  error state. The rows are wire-shaped (like tests/ui/fixtures/atom-log.json) and go through
 *  the same mappers as the live answers. */
import { mapAtomLogRow, mapDoctor, mapOpsInfo } from '../api/logs'
import type { AtomLogEntry, DoctorReport, OpsInfo } from '../api/logs'

interface Sample {
  node: string
  status: 'closed' | 'verify_failed' | 'abandoned' | 'refused'
  goal: string
  check?: string
  attempt: number
  reason?: string
  touches?: string[]
}

const SAMPLES: Sample[] = [
  { node: 'web.identity', status: 'closed', goal: "the owner's answer is read and passed on", check: 'audience-split', attempt: 1 },
  { node: 'web.identity', status: 'refused', goal: 'done', attempt: 0, reason: "goal is banal ('done'): state the observable outcome" },
  {
    node: 'web.identity',
    status: 'verify_failed',
    goal: 'the brief becomes a charter that passes the stamp, or the owner is asked what is missing',
    check: 'charter-stamp',
    attempt: 3,
    reason: "verify failed: charter-stamp: Charter rejected: fewer than 3 'done when' criteria.",
  },
  { node: 'web.adaptation', status: 'closed', goal: 'the landing page lists the three plans with their prices', check: 'facts-present', attempt: 2, touches: ['site/index.html'] },
  { node: 'web.adaptation', status: 'abandoned', goal: "the owner's answer is read and passed on", attempt: 1, reason: 'replaced: a newer turn opened on this node' },
  { node: 'web.audit', status: 'closed', goal: 'every page has one heading and no empty section', check: 'heading-present', attempt: 1, touches: ['site/index.html', 'site/pricing.html'] },
  { node: 'web.audit', status: 'verify_failed', goal: 'every tap target is at least 44 px', check: 'tap-targets', attempt: 2, reason: 'verify failed: tap-targets: 3 buttons are 32 px tall.' },
  { node: 'web.priority', status: 'closed', goal: 'the work order is registered before any build starts', check: 'order-registered', attempt: 1 },
]

const START = Date.UTC(2026, 11, 3, 8, 30, 0) / 1000 // epoch seconds
const STEP_S = 37 * 60

function sampleRow(seq: number): unknown {
  const s = SAMPLES[(seq * 5) % SAMPLES.length]
  const ts = START + seq * STEP_S
  const atom = `a-7c41e09b2d-${String(seq).padStart(2, '0')}`
  return {
    seq,
    atom_id: atom,
    node_id: s.node,
    status: s.status,
    ts: new Date(ts * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    body: {
      atom_id: atom,
      node_id: s.node,
      department_id: s.node.split('.')[0],
      session_id: '7c41e09b2d',
      goal: s.goal,
      status: s.status,
      verify: s.check ? { template: s.check, exit_code: s.status === 'closed' ? 0 : 1 } : null,
      attempt: s.attempt,
      model: s.status === 'refused' ? null : 'sonnet',
      effort: null,
      touches: s.touches ?? [],
      relevance: null,
      relevance_source: null,
      reason: s.reason ?? null,
      ts,
    },
  }
}

/** 32 rows over four nodes and all four states: two pages of the table. */
export const mockAtomLog: AtomLogEntry[] = Array.from({ length: 32 }, (_, i) => mapAtomLogRow(sampleRow(i + 1))).filter(
  (r): r is AtomLogEntry => r !== null,
)

export const mockOpsInfo: OpsInfo = mapOpsInfo({
  app: 'Sutra Pro',
  version: '0.0.0-dev',
  schema: 41,
  schema_expected: 41,
  data_dir: '~/.sutra-pro',
  db_path: '~/.sutra-pro/sutra.db',
  db_bytes: 1_310_720,
  free_bytes: 42_949_672_960,
  log_path: '~/.sutra-pro/logs/server.log',
  uptime_s: 7_380,
  live_tasks: 1,
  engine_settings: { source: 'defaults', file: '~/.sutra-pro/engine.json', file_exists: false, fields: [], env: [], problem: '' },
  connector: 'auto',
  engine: 'process',
  offline: false,
  port: 8780,
  atom_log: { rows: 32, last_seq: 32 },
  usage_rows: 214,
  python: '3.12.7',
  platform: 'macOS-15.1-arm64',
})

export const mockDoctor: DoctorReport = mapDoctor({
  ok: false,
  summary: { ok: 10, warn: 2, fail: 1, skip: 1 },
  checks: [
    { id: 'python', title: 'Python', status: 'ok', detail: '3.12.7', fix: '' },
    { id: 'data_dir', title: 'Data folder', status: 'ok', detail: '~/.sutra-pro (writable, mode 700)', fix: '' },
    { id: 'disk', title: 'Free space', status: 'ok', detail: '40.0 GB free', fix: '' },
    { id: 'database', title: 'Database', status: 'ok', detail: 'schema version 41', fix: '' },
    { id: 'env_file', title: '.env file', status: 'warn', detail: '~/.sutra-pro/.env: readable by others (mode 644)', fix: 'chmod 600 ~/.sutra-pro/.env' },
    { id: 'claude', title: 'claude', status: 'ok', detail: '2.1.308 signed in, subscription', fix: '' },
    { id: 'codex', title: 'codex', status: 'fail', detail: '0.98.0: not signed in', fix: 'run `codex login`' },
    { id: 'gh', title: 'gh', status: 'skip', detail: 'not installed (optional: only the GitHub tool uses it)', fix: '' },
    { id: 'chrome', title: 'Chrome', status: 'ok', detail: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', fix: '' },
    { id: 'port', title: 'Port', status: 'ok', detail: 'this server listens on 127.0.0.1:8780', fix: '' },
    { id: 'instance', title: 'Second instance', status: 'ok', detail: 'this process holds the data folder', fix: '' },
    {
      id: 'library',
      title: 'Template library',
      status: 'warn',
      detail: '2 seed version(s) are missing from ~/.sutra-pro/library: prd/generic/base@v3, hld/generic/base@v2',
      fix: 'run `sutra-pro config sync-library` (adds only what is missing, never overwrites)',
    },
    { id: 'browser', title: 'Default browser', status: 'ok', detail: 'Safari; Sutra Pro opens Chrome instead (D92)', fix: '' },
    { id: 'settings', title: 'Locked settings', status: 'ok', detail: 'valid (send_mode is not live)', fix: '' },
  ],
  checked_at: '2026-12-04T10:15:00Z',
  cached: false,
  age_s: 0,
  ttl_s: 30,
})
