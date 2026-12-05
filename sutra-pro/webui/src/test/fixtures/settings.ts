/** Wire-shaped answers for the Settings groups, shaped exactly like the backend's (see api/settings.ts and api/engineSettings.ts),
 *  for the live harness (`../liveHarness`; `../openSettings` serves them). Test-only: the app reads them over the network. */
import type {
  LiveAttention,
  LiveLimits,
  LiveModelInfo,
  LiveNotes,
  LivePolicy,
  LiveProvider,
  LiveRecurring,
  LiveRun,
  LiveWorkdir,
} from '../../api/settings'
import type { EngineSettings, EngineValue } from '../../api/engineSettings'
import type { LiveAppearance } from '../../api/appearance'
import type { LiveSetting } from '../../api/updates'
import type { LivePill } from '../../api/chatModel'

/** connectors/policy.default.json, as GET /api/connectors/policy answers it. */
export const wirePolicy: LivePolicy = {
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
export const wireModels: LiveModelInfo[] = [
  { provider: 'claude', slug: 'best', label: 'Best available', note: 'the newest model this account can run', group: 'main', efforts: ALL_EFFORTS },
  { provider: 'claude', slug: 'opus', label: 'Opus', note: 'most capable, slowest, highest cost', group: 'main', efforts: ALL_EFFORTS },
  { provider: 'claude', slug: 'sonnet', label: 'Sonnet', note: 'balanced default for most work', group: 'main', efforts: ALL_EFFORTS },
  { provider: 'claude', slug: 'haiku', label: 'Haiku', note: 'fastest and cheapest, least capable', group: 'main', efforts: ALL_EFFORTS },
  { provider: 'claude', slug: 'claude-opus-4-8', label: 'Opus 4.8', note: 'pinned snapshot', group: 'more', efforts: ALL_EFFORTS },
  { provider: 'codex', slug: 'gpt-5.6-luna', label: 'gpt-5.6-luna', note: '', group: 'main', efforts: ['low', 'medium', 'high', 'xhigh'] },
]

export const wireWorkdir: LiveWorkdir = {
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

export const wireLimits: LiveLimits = {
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

export const wireAttention: LiveAttention = {
  quiet_hours: { start: '21:00', end: '08:00' },
  nudges_per_hour: 3,
  default_nudges_per_hour: 3,
  max_nudges_per_hour: 10,
  quiet_now: false,
}

/** GET /api/departments (the fields the Settings team selects read). */
export const wireTeams = [{ id: 'pulse', name: 'Pulse' }]

/** GET /api/connectors/status providers, with quota windows and the plan line (so the Connectors group's meters and
 *  plan line render outside the served app). A clock-relative reset keeps the "resets in …" line plausible in dev. */
const NOW_S = Math.floor(Date.now() / 1000)
export const wireConnectors: LiveProvider[] = [
  {
    name: 'claude',
    installed: true,
    version: '2.1.308',
    signed_in: true,
    method: 'subscription',
    billing: 'subscription',
    plan_label: 'Claude Max',
    account: 'you@example.com',
    detail: 'Signed in',
    health: { state: 'ok', until: null, reason: null },
    quota: {
      seen_at: NOW_S - 300,
      windows: [
        { key: 'five_hour', label: '5-hour', used: 0.42, resets_at: NOW_S + 3600 },
        { key: 'seven_day', label: 'Weekly', used: 0.81, resets_at: NOW_S + 3 * 86400 },
      ],
    },
    today: { calls: 128, tokens: 184000, usd: 2.14 },
  },
  {
    name: 'codex',
    installed: true,
    version: '0.146.0',
    signed_in: true,
    method: 'ChatGPT',
    billing: 'subscription',
    plan_label: 'ChatGPT Plus',
    account: 'you@example.com',
    detail: 'Signed in with ChatGPT',
    health: { state: 'ok', until: null, reason: null },
    quota: { seen_at: NOW_S - 120, windows: [{ key: 'thirty_day', label: 'Monthly', used: 0.12, resets_at: NOW_S + 20 * 86400 }] },
    today: { calls: 12, tokens: 9400, usd: 0 },
  },
]

/** GET /api/appearance. */
export const wireAppearance: LiveAppearance = { version: 1, avatars: 'classic' }

/** GET /api/ops/update-setting (a desktop build that is up to date, auto-check on). */
export const wireUpdateSetting: LiveSetting = {
  auto: true,
  chosen: false,
  default: true,
  desktop: true,
  offline: false,
  last: { at: NOW_S - 7200, state: 'up_to_date', version: null, message: 'You are up to date.' },
  install: { can: true, why: '' },
}

/** GET /api/chats/{sid}/providers: the pills the per-chat model + effort picker draws. */
export const wireChatPills: LivePill[] = [
  {
    name: 'claude',
    ready: true,
    why_not: '',
    model: 'sonnet',
    chat_model: 'sonnet',
    chat_effort: 'high',
    can_pick: true,
    chosen: true,
    model_options: [
      { slug: 'opus', label: 'Opus', note: 'most capable, slowest', group: 'main', efforts: ALL_EFFORTS },
      { slug: 'sonnet', label: 'Sonnet', note: 'balanced default', group: 'main', efforts: ALL_EFFORTS },
      { slug: 'haiku', label: 'Haiku', note: 'fastest and cheapest', group: 'main', efforts: ALL_EFFORTS },
      { slug: 'claude-opus-4-8', label: 'Opus 4.8', note: 'pinned snapshot', group: 'more', efforts: ALL_EFFORTS },
    ],
  },
  {
    name: 'codex',
    ready: true,
    why_not: '',
    model: 'gpt-5.6-luna',
    chat_model: 'gpt-5.6-luna',
    chat_effort: '',
    can_pick: false,
    chosen: false,
    model_options: [{ slug: 'gpt-5.6-luna', label: 'gpt-5.6-luna', note: '', group: 'main', efforts: ['low', 'medium', 'high', 'xhigh'] }],
  },
]

export const wireRuns: LiveRun[] = [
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

export const wireRecurring: LiveRecurring[] = [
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
    last_run: wireRuns[0],
    never_fired_on_schedule: false,
  },
]

export const wireNotes: LiveNotes = {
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
export function wireEngineSettings(scope: string): EngineSettings {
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
