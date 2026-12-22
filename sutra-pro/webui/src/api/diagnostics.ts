/** System overview and Agent diagnostics (Settings -> "System overview · Agent diagnostics").
 *
 *    GET /api/diagnostics/overview?limit=     how every project's recent runs went, and the top issues across them
 *    GET /api/diagnostics/runs/{taskId}       one run's diagnostic record
 *
 *  Both are reads of the runs recorded on this machine (sutra_app/orchestrator/api/diagnostics.py): the server writes nothing for them.
 *  A value the run did not record is `null`; the page says "Not recorded", never 0. */
import { api } from './client'

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'miss'
export type FindingKind = 'confirmed' | 'recovered' | 'unknown' | 'info'
export type FindingStatus = 'Needs attention' | 'Resolved' | 'Not verified' | 'Run stopped'
export type Severity = 'high' | 'medium' | 'low' | 'info'

export interface RunIssue {
  fingerprint: string
  rule: string
  title: string
  actual: string
  status: FindingStatus
  kind: FindingKind
  severity: Severity
}

export interface RunCard {
  task_id: string
  run_id: string | null
  team_id: string
  team: string
  title: string
  status: string
  outcome: string
  created_at: number | null
  started_at: number | null
  ended_at: number | null
  headline: string
  lede: string
  wall_seconds: number | null
  usd: number | null
  attention: number
  serious: number
  points: string[]
  issues: RunIssue[]
}

export interface IssueGroup {
  key: string
  title: string
  summary: string
  severity: Severity
  runs: { task_id: string; team: string; run_id: string | null }[]
}

export interface Overview {
  schema: string
  metrics: { projects: number; runs: number; completed: number; need_attention: number; running: number }
  top_issues: IssueGroup[]
  issue_groups: number
  projects: { team_id: string; team: string; runs: RunCard[] }[]
}

export interface ModelCall {
  n: number
  at: string | null
  fn: string | null
  step: string | null
  atom: string | null
  provider: string | null
  model: string | null
  purpose: string | null
  ok: boolean
  tokens_in: number | null
  tokens_out: number | null
  usd: number | null
  seconds: number | null
  detail: string | null
}

export interface Finding {
  fingerprint: string
  rule: string
  component: string
  kind: FindingKind
  severity: Severity
  status: FindingStatus
  title: string
  expected: string
  actual: string
  impact: string
  stage: string
  workflow: string
  calls: number[]
  files: string[]
  evidence: string[]
  github: boolean
}

export interface WorkflowRow {
  id: string
  name: string
  status: string | null
  stage: string | null
  agent: string | null
  purpose: string | null
  cycle: number | null
  planned_model: string | null
  models_used: string[]
  off_plan_models: string[]
  calls: number
  incomplete: number
  tokens_in: number | null
  tokens_out: number | null
  usd: number | null
  calls_used: number | null
  retries: number | null
  outputs: string[]
  dependencies: string[]
  completion_check: string | null
}

export interface StageRow {
  id: string
  label: string
  verify: 'recorded' | 'deviation'
  calls: number
  incomplete: number
  tokens_in: number | null
  tokens_out: number | null
  usd: number | null
  seconds: number | null
  start: string | null
  end: string | null
  turns: number | null
  functions: string[]
  steps: string[]
}

export interface CheckRow {
  id: string | null
  group: string
  check: string
  verdict: string | null
  pass: boolean | null
  note: string | null
  severity: string | null
  confidence: string | null
}

export interface Gap {
  cat: 'notrecorded' | 'notverified'
  area: string
  text: string
  source: string
}

export interface RunDiagnostic {
  schema: string
  run: {
    task_id: string
    run_id: string | null
    team_id: string
    team: string
    title: string
    status: string
    outcome: string
    created_at: number | null
    started_at: number | null
    ended_at: number | null
    started: string | null
    ended: string | null
    headline: string
    lede: string
    folder: boolean
    model: string | null
    provider: string | null
    request: string | null
    settings: Partial<Record<'artifact_library' | 'template_library' | 'run_templates' | 'auto_reuse' | 'memory', boolean>>
  }
  budget: { credits_used: number | null; credits_granted: number | null; usd_used: number | null; usd_limit: number | null; raises: number }
  links: Record<string, number>
  plan: {
    suggested: {
      name: string
      stage: string | null
      goal: string | null
      outcome: 'completed' | 'included' | 'not_started' | 'left_out' | 'not_proposed' | 'not_registered'
      workflow_id: string | null
      status: string | null
    }[]
    rejections: number
    rounds: number | null
    plan_confidence: number | null
    review_counts: Record<string, number>
    review_notes: { agent: string; type: string; detail: string; cycle: number | null }[]
  }
  workflow_times: Record<
    string,
    {
      registered: string | null
      start: string | null
      end: string | null
      last_status: string | null
      waiting_events: number
      model_seconds: number | null
      duration_s: number | null
      wait_before_start_s: number | null
    }
  >
  totals: {
    calls_ok: number
    calls_incomplete: number
    tokens_in: number | null
    tokens_out: number | null
    usd: number | null
    inference_seconds: number | null
    wall_seconds: number | null
    checks_seconds: number | null
    requester_wait_seconds: number | null
  }
  path: { id: string; label: string; tone: Tone; state: string; note: string }[]
  stages: StageRow[]
  model_calls: ModelCall[]
  models: {
    model: string
    family: string
    provider: string | null
    calls: number
    incomplete: number
    tokens_in: number | null
    tokens_out: number | null
    usd: number | null
    share_of_cost_pct: number | null
  }[]
  workflows: WorkflowRow[]
  checks: CheckRow[]
  audit: { cycle: number | null; version: number | null; all_pass: boolean | null } | null
  done_when: { item: unknown; criterion: string; pass: boolean | null }[]
  verification: Record<string, unknown> | null
  artifacts: { name: string; file: string | null; kind: string | null; deliverable: boolean; workflows: string[]; time: string | null; lifecycle: string[] }[]
  missing_artifacts: { name: string; workflow: string }[]
  findings: Finding[]
  finding_counts: Record<FindingKind, number>
  coverage: { dimensions: string[]; rows: { comp: string; cells: ('ok' | 'part' | 'miss' | 'na')[]; note: string }[] }
  gaps: Gap[]
  timeline: { n: number; at: string | null; kind: string; who: string | null; status: string | null; detail: string | null }[]
  timeline_total: number
  timing: { by_step: { name?: string; seconds?: number; calls?: number }[]; by_agent: { name?: string; seconds?: number; calls?: number }[] }
  kpis: {
    wall_seconds: number | null
    tokens_in: number | null
    tokens_out: number | null
    tokens_total: number | null
    cost_usd: number | null
    cost_cap_usd: number | null
    cost_pct_of_cap: number | null
  }
}

export const OVERVIEW_LIMIT = 50

export const fetchOverview = (limit: number = OVERVIEW_LIMIT): Promise<Overview> => api.get<Overview>(`/api/diagnostics/overview?limit=${limit}`)

export const fetchRunDiagnostic = (taskId: string): Promise<RunDiagnostic> => api.get<RunDiagnostic>(`/api/diagnostics/runs/${encodeURIComponent(taskId)}`)
