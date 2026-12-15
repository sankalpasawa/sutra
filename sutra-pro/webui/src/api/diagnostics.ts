/** Run health for Settings > System overview and Agent diagnostics (D683). Reads only: nothing here starts, stops or changes Sutra work.
 *
 *    GET /api/diagnostics/overview               sutra_app/orchestrator/api/diagnostics.py -> orchestrator/run_health.py
 *        {projects: [{id, name, runs: [RunRow]}], totals, top_issues: [IssueGroup <= 3], issue_groups}
 *    GET /api/diagnostics/run?dept=&run=         the full reading of one run (RunDiagnostic)
 *
 *  Every value comes from the run's own files; a value the files do not hold is null and the screens say "Not recorded" for it. The mappers
 *  keep the server's shape (snake_case fields are read once, here) and replace anything malformed with an empty value, never sample data. */
import { api } from './client'

const enc = encodeURIComponent
const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const strOrNull = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const strs = (v: unknown): string[] => arr(v).filter((x): x is string => typeof x === 'string')
const nums = (v: unknown): number[] => arr(v).filter((x): x is number => typeof x === 'number')

export type FindingKind = 'confirmed' | 'recovered' | 'unknown'
export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'neutral'
export type Verify = 'verified' | 'deviation' | 'evidence' | 'na' | 'notreached'
export type Life = 'ok' | 'warn' | 'bad' | 'miss' | 'na'

const kind = (v: unknown): FindingKind => (v === 'recovered' || v === 'unknown' ? v : 'confirmed')
const tone = (v: unknown): Tone => (v === 'ok' || v === 'warn' || v === 'bad' || v === 'info' ? v : 'neutral')
const verify = (v: unknown): Verify => (v === 'verified' || v === 'deviation' || v === 'evidence' || v === 'na' || v === 'notreached' ? v : 'evidence')
const life = (v: unknown): Life => (v === 'ok' || v === 'warn' || v === 'bad' || v === 'na' ? v : 'miss')

export interface RunIssue {
  fingerprint: string
  kind: FindingKind
  severity: number
  title: string
  summary: string
  statusLabel: string
}

export interface RunRow {
  runId: string
  deptId: string
  project: string
  status: string | null
  statusLabel: string
  tone: Tone
  live: boolean
  startedAt: string | null
  endedAt: string | null
  wallSeconds: number | null
  summary: string
  issues: RunIssue[]
  openIssues: number
}

export interface IssueGroup extends RunIssue {
  runs: { deptId: string; project: string; runId: string; startedAt: string | null; summary: string }[]
}

export interface Overview {
  generatedAt: string | null
  projects: { id: string; name: string; runs: RunRow[]; attentionRuns: number; openIssues: number }[]
  totals: { projects: number; projectsWithRuns: number; runs: number; completed: number; attention: number; running: number }
  topIssues: IssueGroup[]
  issueGroups: number
}

function mapIssue(raw: unknown): RunIssue {
  const r = isObj(raw) ? raw : {}
  return {
    fingerprint: str(r.fingerprint),
    kind: kind(r.kind),
    severity: num(r.severity) ?? 0,
    title: str(r.title),
    summary: str(r.summary),
    statusLabel: str(r.status_label),
  }
}

export function mapRunRow(raw: unknown): RunRow {
  const r = isObj(raw) ? raw : {}
  return {
    runId: str(r.run_id),
    deptId: str(r.dept_id),
    project: str(r.project),
    status: strOrNull(r.status),
    statusLabel: str(r.status_label) || 'Status not recorded',
    tone: tone(r.tone),
    live: r.live === true,
    startedAt: strOrNull(r.started_at),
    endedAt: strOrNull(r.ended_at),
    wallSeconds: num(r.wall_seconds),
    summary: str(r.summary),
    issues: arr(r.issues).map(mapIssue),
    openIssues: num(r.open_issues) ?? 0,
  }
}

/** The overview body, typed. Pure. */
export function mapOverview(raw: unknown): Overview {
  const r = isObj(raw) ? raw : {}
  const t = isObj(r.totals) ? r.totals : {}
  return {
    generatedAt: strOrNull(r.generated_at),
    projects: arr(r.projects).map((p) => {
      const o = isObj(p) ? p : {}
      return { id: str(o.id), name: str(o.name) || str(o.id), runs: arr(o.runs).map(mapRunRow), attentionRuns: num(o.attention_runs) ?? 0, openIssues: num(o.open_issues) ?? 0 }
    }),
    totals: {
      projects: num(t.projects) ?? 0,
      projectsWithRuns: num(t.projects_with_runs) ?? 0,
      runs: num(t.runs) ?? 0,
      completed: num(t.completed) ?? 0,
      attention: num(t.attention) ?? 0,
      running: num(t.running) ?? 0,
    },
    topIssues: arr(r.top_issues).map((g) => {
      const o = isObj(g) ? g : {}
      return {
        ...mapIssue(o),
        runs: arr(o.runs).map((x) => {
          const y = isObj(x) ? x : {}
          return { deptId: str(y.dept_id), project: str(y.project), runId: str(y.run_id), startedAt: strOrNull(y.started_at), summary: str(y.summary) }
        }),
      }
    }),
    issueGroups: num(r.issue_groups) ?? 0,
  }
}

export async function fetchOverview(): Promise<Overview> {
  return mapOverview(await api.get<unknown>('/api/diagnostics/overview'))
}

// ---- one run ---------------------------------------------------------------------------------------------------------------------

export interface Affected {
  id: string
  label: string
  detail: string
  evidence: string[]
  downstream: string[]
}

export interface Finding {
  fingerprint: string
  rule: string
  kind: FindingKind
  severity: number
  title: string
  plainTitle: string
  plainSummary: string
  statusLabel: string
  confidence: string
  stage: string
  expected: string
  actual: string
  cause: string
  effect: string
  affected: Affected[]
  workflows: string[]
  turns: number[]
  calls: number[]
  files: string[]
  evidence: string[]
  related: string[]
  at: string | null
  otherRuns: { deptId: string; project: string; runId: string; startedAt: string | null; evidence: string[] }[]
}

export interface Stage {
  id: string
  label: string
  expected: string
  source: string
  observed: string
  finding: string
  verify: Verify
  turns: number
  calls: number
  start: string | null
  end: string | null
  functions: string[]
  evidence: string[]
}

export interface Turn {
  turn: number
  function: string
  kind: string
  stepLabel: string
  stage: string | null
  cycle: number | null
  start: string | null
  end: string | null
  result: string | null
  next: string | null
  calls: number[]
  seqStart: number | null
  seqEnd: number | null
}

export interface TraceEvent {
  seq: number | null
  at: string | null
  type: string
  summary: string
}

export interface ModelCall {
  n: number
  at: string | null
  function: string
  step: string
  purpose: string
  provider: string | null
  model: string | null
  ok: boolean
  seconds: number | null
  usd: number | null
  tokensIn: number | null
  tokensOut: number | null
  ref: string | null
  evidence: string
  detail: string | null
}

export interface Workflow {
  id: string
  name: string
  purpose: string
  status: string | null
  stepStatus: string | null
  cycle: number | null
  dependencies: string[]
  dependents: string[]
  outputs: string[]
  callsUsed: number | null
  retriesUsed: number | null
  completionCheck: string
  evidence: string
}

export interface Artifact {
  name: string
  file: string
  workflows: string[]
  deliverable: boolean
  versions: number
  size: number | null
  life: Record<'planned' | 'made' | 'checked' | 'used' | 'delivered', Life>
  usedBy: string[]
  evidence: string
}

export interface Check {
  component: string
  check: string
  source: string
  result: Verify
  retried: boolean
  attempts: number
  expected: string
  observed: string
  evidence: string[]
}

export interface Gap {
  category: 'notrecorded' | 'notverified'
  area: string
  detail: string
  evidence: string
}

export interface TimingRow {
  name: string
  seconds: number | null
  calls: number | null
}

export interface RunDiagnostic {
  runId: string
  deptId: string
  project: string
  status: string | null
  statusLabel: string
  tone: Tone
  live: boolean
  startedAt: string | null
  endedAt: string | null
  wallSeconds: number | null
  outcome: string | null
  summary: string
  counts: Record<string, number>
  cost: { usd: number | null; tokensIn: number | null; tokensOut: number | null; aiSeconds: number | null }
  models: { assigned: string | null; assignedSource: string | null; byFunction: { function: string; models: { model: string; calls: number }[]; matchesAssigned: boolean | null }[] }
  stages: Stage[]
  turns: Turn[]
  events: TraceEvent[]
  calls: ModelCall[]
  workflows: Workflow[]
  artifacts: Artifact[]
  deliverables: { types: string[]; plan: string | null; planFaults: string[] } | null
  checks: Check[]
  timing: {
    wallSeconds: number | null
    aiSeconds: number | null
    aiCalls: number | null
    checksSeconds: number | null
    requesterWaitSeconds: number | null
    byStep: TimingRow[]
    byAgent: TimingRow[]
  } | null
  findings: Finding[]
  gaps: Gap[]
  coverage: { dimensions: string[]; rows: { component: string; cells: Life[]; note: string }[] }
  sources: { present: string[]; stderrTail: string[] }
  /** The body as the server sent it, for the "Download full diagnostic JSON" button and the raw record panel. */
  raw: unknown
}

const timingRows = (v: unknown): TimingRow[] =>
  arr(v).map((x) => {
    const o = isObj(x) ? x : {}
    return { name: str(o.name), seconds: num(o.seconds), calls: num(o.calls) }
  })

/** One run's reading, typed. Pure. */
export function mapRunDiagnostic(raw: unknown): RunDiagnostic {
  const r = isObj(raw) ? raw : {}
  const cost = isObj(r.cost) ? r.cost : {}
  const models = isObj(r.models) ? r.models : {}
  const timing = isObj(r.timing) ? r.timing : null
  const cov = isObj(r.coverage) ? r.coverage : {}
  const src = isObj(r.sources) ? r.sources : {}
  const dl = isObj(r.deliverables) ? r.deliverables : null
  const counts: Record<string, number> = {}
  if (isObj(r.counts)) for (const [k, v] of Object.entries(r.counts)) if (typeof v === 'number') counts[k] = v
  return {
    runId: str(r.run_id),
    deptId: str(r.dept_id),
    project: str(r.project),
    status: strOrNull(r.status),
    statusLabel: str(r.status_label) || 'Status not recorded',
    tone: tone(r.tone),
    live: r.live === true,
    startedAt: strOrNull(r.started_at),
    endedAt: strOrNull(r.ended_at),
    wallSeconds: num(r.wall_seconds),
    outcome: strOrNull(r.outcome),
    summary: str(r.summary),
    counts,
    cost: { usd: num(cost.usd), tokensIn: num(cost.tokens_in), tokensOut: num(cost.tokens_out), aiSeconds: num(cost.ai_seconds) },
    models: {
      assigned: strOrNull(models.assigned),
      assignedSource: strOrNull(models.assigned_source),
      byFunction: arr(models.by_function).map((x) => {
        const o = isObj(x) ? x : {}
        return {
          function: str(o.function),
          models: arr(o.models).map((m) => (isObj(m) ? { model: str(m.model), calls: num(m.calls) ?? 0 } : { model: '', calls: 0 })),
          matchesAssigned: typeof o.matches_assigned === 'boolean' ? o.matches_assigned : null,
        }
      }),
    },
    stages: arr(r.stages).map((x) => {
      const o = isObj(x) ? x : {}
      return {
        id: str(o.id),
        label: str(o.label),
        expected: str(o.expected),
        source: str(o.source),
        observed: str(o.observed),
        finding: str(o.finding),
        verify: verify(o.verify),
        turns: num(o.turns) ?? 0,
        calls: num(o.calls) ?? 0,
        start: strOrNull(o.start),
        end: strOrNull(o.end),
        functions: strs(o.functions),
        evidence: strs(o.evidence),
      }
    }),
    turns: arr(r.turns).map((x) => {
      const o = isObj(x) ? x : {}
      return {
        turn: num(o.turn) ?? 0,
        function: str(o.function),
        kind: str(o.kind),
        stepLabel: str(o.step_label),
        stage: strOrNull(o.stage),
        cycle: num(o.cycle),
        start: strOrNull(o.start),
        end: strOrNull(o.end),
        result: strOrNull(o.result),
        next: strOrNull(o.next),
        calls: nums(o.calls),
        seqStart: num(o.seq_start),
        seqEnd: num(o.seq_end),
      }
    }),
    events: arr(r.events).map((x) => {
      const o = isObj(x) ? x : {}
      return { seq: num(o.seq), at: strOrNull(o.at), type: str(o.type), summary: str(o.summary) }
    }),
    calls: arr(r.calls).map((x) => {
      const o = isObj(x) ? x : {}
      return {
        n: num(o.n) ?? 0,
        at: strOrNull(o.at),
        function: str(o.function),
        step: str(o.step),
        purpose: str(o.purpose),
        provider: strOrNull(o.provider),
        model: strOrNull(o.model),
        ok: o.ok !== false,
        seconds: num(o.seconds),
        usd: num(o.usd),
        tokensIn: num(o.tokens_in),
        tokensOut: num(o.tokens_out),
        ref: strOrNull(o.ref),
        evidence: str(o.evidence),
        detail: strOrNull(o.detail),
      }
    }),
    workflows: arr(r.workflows).map((x) => {
      const o = isObj(x) ? x : {}
      return {
        id: str(o.id),
        name: str(o.name),
        purpose: str(o.purpose),
        status: strOrNull(o.status),
        stepStatus: strOrNull(o.step_status),
        cycle: num(o.cycle),
        dependencies: strs(o.dependencies),
        dependents: strs(o.dependents),
        outputs: strs(o.outputs),
        callsUsed: num(o.calls_used),
        retriesUsed: num(o.retries_used),
        completionCheck: str(o.completion_check),
        evidence: str(o.evidence),
      }
    }),
    artifacts: arr(r.artifacts).map((x) => {
      const o = isObj(x) ? x : {}
      const l = isObj(o.life) ? o.life : {}
      return {
        name: str(o.name),
        file: str(o.file),
        workflows: strs(o.workflows),
        deliverable: o.deliverable === true,
        versions: num(o.versions) ?? 0,
        size: num(o.size),
        life: { planned: life(l.planned), made: life(l.made), checked: life(l.checked), used: life(l.used), delivered: life(l.delivered) },
        usedBy: strs(o.used_by),
        evidence: str(o.evidence),
      }
    }),
    deliverables: dl ? { types: strs(dl.types), plan: strOrNull(dl.plan), planFaults: strs(dl.plan_faults) } : null,
    checks: arr(r.checks).map((x) => {
      const o = isObj(x) ? x : {}
      return {
        component: str(o.component),
        check: str(o.check),
        source: str(o.source),
        result: verify(o.result),
        retried: o.retried === true,
        attempts: num(o.attempts) ?? 1,
        expected: str(o.expected),
        observed: str(o.observed),
        evidence: strs(o.evidence),
      }
    }),
    timing: timing
      ? {
          wallSeconds: num(timing.wall_seconds),
          aiSeconds: num(timing.ai_seconds),
          aiCalls: num(timing.ai_calls),
          checksSeconds: num(timing.checks_seconds),
          requesterWaitSeconds: num(timing.requester_wait_seconds),
          byStep: timingRows(timing.by_step),
          byAgent: timingRows(timing.by_agent),
        }
      : null,
    findings: arr(r.findings).map((x) => {
      const o = isObj(x) ? x : {}
      return {
        fingerprint: str(o.fingerprint),
        rule: str(o.rule),
        kind: kind(o.kind),
        severity: num(o.severity) ?? 0,
        title: str(o.title),
        plainTitle: str(o.plain_title),
        plainSummary: str(o.plain_summary),
        statusLabel: str(o.status_label),
        confidence: str(o.confidence),
        stage: str(o.stage),
        expected: str(o.expected),
        actual: str(o.actual),
        cause: str(o.cause),
        effect: str(o.effect),
        affected: arr(o.affected).map((a) => {
          const y = isObj(a) ? a : {}
          return { id: str(y.id), label: str(y.label), detail: str(y.detail), evidence: strs(y.evidence), downstream: strs(y.downstream) }
        }),
        workflows: strs(o.workflows),
        turns: nums(o.turns),
        calls: nums(o.calls),
        files: strs(o.files),
        evidence: strs(o.evidence),
        related: strs(o.related),
        at: strOrNull(o.at),
        otherRuns: arr(o.other_runs).map((a) => {
          const y = isObj(a) ? a : {}
          return { deptId: str(y.dept_id), project: str(y.project), runId: str(y.run_id), startedAt: strOrNull(y.started_at), evidence: strs(y.evidence) }
        }),
      }
    }),
    gaps: arr(r.gaps).map((x) => {
      const o = isObj(x) ? x : {}
      return { category: o.category === 'notverified' ? 'notverified' : 'notrecorded', area: str(o.area), detail: str(o.detail), evidence: str(o.evidence) }
    }),
    coverage: {
      dimensions: strs(cov.dimensions),
      rows: arr(cov.rows).map((x) => {
        const o = isObj(x) ? x : {}
        return { component: str(o.component), cells: arr(o.cells).map(life), note: str(o.note) }
      }),
    },
    sources: { present: strs(src.present), stderrTail: strs(src.stderr_tail) },
    raw,
  }
}

export async function fetchRunDiagnostic(dept: string, run: string): Promise<RunDiagnostic> {
  return mapRunDiagnostic(await api.get<unknown>(`/api/diagnostics/run?dept=${enc(dept)}&run=${enc(run)}`))
}
