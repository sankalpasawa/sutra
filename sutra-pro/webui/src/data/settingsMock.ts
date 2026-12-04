/** Sample answers for the Settings groups, shaped exactly like the backend's (see api/settings.ts and
 *  api/engineSettings.ts). Used ONLY outside the served app (vite dev / tests, `!LIVE`): the hooks in
 *  hooks/useSettings.ts return them synchronously there and never in the live app. */
import type {
  LiveAttention,
  LiveDepartment,
  LiveLimits,
  LiveModelInfo,
  LiveNotes,
  LivePolicy,
  LiveRecurring,
  LiveRun,
  LiveWorkdir,
} from '../api/settings'
import type { EngineSettings, EngineValue } from '../api/engineSettings'

/** connectors/policy.default.json, as GET /api/connectors/policy answers it. */
export const mockPolicy: LivePolicy = {
  version: 1,
  providers: {
    claude: { enabled: true, model: 'sonnet', max_concurrency: 4, sandbox: null },
    codex: { enabled: true, model: 'gpt-5.6-luna', max_concurrency: 2, sandbox: 'read-only' },
  },
  defaults: {
    order: ['claude', 'codex'],
    effort_json: 'low',
    effort_text: 'high',
    timeout_s: 900,
    max_attempts: 2,
    retry_delays_s: [2, 5],
    repair_rounds: 2,
    max_calls_per_request: 6,
    fallback_on_invalid_json: false,
    tool_profile: 'none',
    idle_timeout_s: 120,
    independent_audit: false,
  },
  rules: [
    { match: { function: 'chat_agent' }, timeout_s: 120 },
    { match: { purpose: 'summary' }, effort: 'low', timeout_s: 300 },
  ],
  rates: {},
}

const ALL_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']

/** GET /api/connectors/models: Claude's own table (connectors/model_catalog.py) and one Codex model. */
export const mockModels: LiveModelInfo[] = [
  { provider: 'claude', slug: 'best', label: 'Best available', note: 'the newest model this account can run', group: 'main', efforts: ALL_EFFORTS },
  { provider: 'claude', slug: 'opus', label: 'Opus', note: 'most capable, slowest, highest cost', group: 'main', efforts: ALL_EFFORTS },
  { provider: 'claude', slug: 'sonnet', label: 'Sonnet', note: 'balanced default for most work', group: 'main', efforts: ALL_EFFORTS },
  { provider: 'claude', slug: 'haiku', label: 'Haiku', note: 'fastest and cheapest, least capable', group: 'main', efforts: ALL_EFFORTS },
  { provider: 'claude', slug: 'claude-opus-4-8', label: 'Opus 4.8', note: 'pinned snapshot', group: 'more', efforts: ALL_EFFORTS },
  { provider: 'codex', slug: 'gpt-5.6-luna', label: 'gpt-5.6-luna', note: '', group: 'main', efforts: ['low', 'medium', 'high', 'xhigh'] },
]

export const mockWorkdir: LiveWorkdir = {
  path: '~/Documents/my-project',
  usable: true,
  problem: null,
  access: 'edit',
  preview: {
    entries: [
      { name: 'docs', kind: 'dir' },
      { name: 'src', kind: 'dir' },
      { name: 'CLAUDE.md', kind: 'file' },
      { name: 'README.md', kind: 'file' },
    ],
    total: 4,
    shown: 4,
    capped: false,
    readable: true,
  },
  instructions: { file: 'CLAUDE.md', chars: 1840 },
}

export const mockLimits: LiveLimits = {
  spend: {
    limit: 50,
    spent: 12.4,
    pct: 0.248,
    level: 'ok',
    line: 'About $12.40 of your $50 monthly limit',
    unpriced_calls: 3,
    month: '2026-12',
    month_ends_at: '2027-01-01T00:00:00Z',
  },
  guard: { enabled: false, level: 'ok', holding: false, top: null, line: '', windows: [] },
}

export const mockAttention: LiveAttention = {
  quiet_hours: { start: '21:00', end: '08:00' },
  nudges_per_hour: 3,
  default_nudges_per_hour: 3,
  max_nudges_per_hour: 10,
  quiet_now: false,
}

export const mockTeams: LiveDepartment[] = [{ id: 'pulse', name: 'Pulse' }]

export const mockRuns: LiveRun[] = [
  { id: 2, due_at: '2026-11-30T09:00:00Z', at: '2026-11-30T09:00:12Z', trigger: 'schedule', result: 'done', task_id: null, folded: 0, reason: '' },
  {
    id: 1,
    due_at: '2026-11-23T09:00:00Z',
    at: '2026-11-23T09:00:08Z',
    trigger: 'schedule',
    result: 'skipped',
    task_id: null,
    folded: 0,
    reason: 'the team was still working',
  },
]

export const mockRecurring: LiveRecurring[] = [
  {
    id: 'rec_0a1b2c3d4e5f',
    dept_id: 'pulse',
    dept_name: 'Pulse',
    text: 'Write the pipeline summary for the week',
    schedule: { every: 'week', hour: 9, minute: 0, weekday: 0 },
    human: 'Every Monday at 9:00 AM (local)',
    enabled: true,
    paused_reason: '',
    next_due_at: '2026-12-07T09:00:00Z',
    created_at: '2026-11-16T10:00:00Z',
    last_run: mockRuns[0],
    never_fired_on_schedule: false,
  },
]

export const mockNotes: LiveNotes = {
  notes: [
    { id: 1, group: 'work', text: 'Pulse serves five team mailboxes.', expires: null, expired: false },
    { id: 2, group: 'preferences', text: 'Plain words, no jargon.', expires: null, expired: false },
    { id: 3, group: 'preferences', text: 'Send the digest before 9 in the morning.', expires: '2027-01-31', expired: false },
  ],
  groups: [
    { id: 'about-you', label: 'About you' },
    { id: 'work', label: 'Your work' },
    { id: 'preferences', label: 'How you like things done' },
  ],
  per_group: 10,
  max_chars: 300,
}

/** EngineSettings' own defaults (sutra_app/engine/spec.py:219), in field order. */
const ENGINE_DEFAULTS: Record<string, EngineValue> = {
  output: 'auto',
  fixes: 0,
  budget: 100,
  budget_cap: null,
  usd_budget: 20,
  usd_cap: null,
  max_cycles: 6,
  limit_add: 30,
  bargain_minutes: 15,
  bargain_calls: 8,
  max_turns: 30,
  chat_full_chars: 60000,
  delay: 0,
  rates: true,
  slim: true,
  memory: true,
  realization: true,
  change: false,
  board: false,
  artifact_schema: false,
  template_library: false,
  run_templates: false,
  auto_reuse: false,
  artifact_library: false,
  send_mode: 'dry-run',
  send_cap: 10,
  milestone_emails: false,
  test_email: '',
  test_slack_target: '',
  tap_min: 44,
  chrome: '',
  force_audit_fail: 0,
  force_audit_note: '',
  force_question: '',
  memory_test_lessons: false,
  workspace: 'auto',
  builder_timeout: 600,
  decide_for_me: false,
  reviewer: true,
  reviewer_wait: 120,
  agent_tools: null,
  sandbox: null,
}
const ENGINE_LOCKED = [
  'send_mode',
  'send_cap',
  'milestone_emails',
  'test_email',
  'test_slack_target',
  'chrome',
  'force_audit_fail',
  'force_audit_note',
  'force_question',
  'memory_test_lessons',
  'agent_tools',
  'sandbox',
]

/** GET /api/engine/settings[?dept=]: the all-teams file sets a $30 budget; a team's own file is empty. */
export function mockEngineSettings(scope: string): EngineSettings {
  const global: Record<string, EngineValue> = { usd_budget: 30 }
  const effective = { ...ENGINE_DEFAULTS, ...global }
  return {
    schema: 'engine-settings/1',
    defaults: { ...ENGINE_DEFAULTS },
    global,
    ...(scope ? { department: {}, next_run: { output: 'auto' } } : {}),
    effective,
    editable: Object.keys(ENGINE_DEFAULTS).filter((f) => !ENGINE_LOCKED.includes(f)),
    locked: [...ENGINE_LOCKED],
    effective_flags: { auto_reuse: false, run_templates: false, template_library: false, artifact_schema: false },
    output_types: [
      { name: 'website', label: 'Website', form: 'page', pin: true },
      { name: 'documents', label: 'Documents', form: 'notes', pin: true },
      { name: 'business_report', label: 'Report', form: 'document', pin: false },
    ],
  }
}
