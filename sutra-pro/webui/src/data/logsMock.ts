/** Sample data for the Health tab in vite dev and tests ONLY (LIVE is false). The served app
 *  never reads this file's values: it shows the real doctor and facts, or an error state. The
 *  answers are wire-shaped and go through the same mappers as the live ones. The Atom log has no
 *  sample: it is read from the server or it is an error. */
import { mapDoctor, mapOpsInfo } from '../api/logs'
import type { DoctorReport, OpsInfo } from '../api/logs'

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
