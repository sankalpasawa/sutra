import '../../../styles/diagnostics-run.css'
import type { ReactElement, ReactNode } from 'react'
import type { RunCard, RunDiagnostic } from '../../../api/diagnostics'
import { fmtDate } from './parts'
import { AgentsTab, CompareTab, OptimiseTab, TimeTab, TokensTab } from './RunProfileTabs'
import { ActivityTab, ChecksTab, CostTimeTab, FilesTab, IssuesTab, OverviewTab, PlanTab } from './RunSummaryTabs'
import { WorkflowIntelligence } from './WorkflowIntelligence'

/** One run's summary ("Open run summary →" in the System overview): the prototype's individual run report. A header with the tab's name,
 *  what it answers and the run's state; 13 tabs; a footer. Everything is read from GET /api/diagnostics/runs/{id}; nothing here changes a run. */

export const RUN_TABS: [id: string, label: string, desc: string][] = [
  ['overview', 'Overview', 'A plain-English account of what happened in this run.'],
  ['intelligence', 'Workflow Intelligence', 'What went wrong, which model did each task, and where the tokens and time went.'],
  ['plan', 'Work plan', 'Which tasks were suggested, accepted or left out.'],
  ['checks', 'Checks', 'Whether each part of the team followed its rules.'],
  ['activity', 'Activity', 'Every step of the run, in order.'],
  ['files', 'Files', 'What was made, checked and delivered.'],
  ['issues', 'Issues', 'What went wrong and what still needs follow-up.'],
  ['cost-time', 'Time & cost', 'Where the money and time went.'],
  ['time', 'Time profile', 'How long it took and where the time went.'],
  ['tokens', 'Tokens & calls', 'Where the tokens and money went.'],
  ['agents', 'Agents & parallelism', 'Who worked when, and what could run in parallel.'],
  ['compare', 'Compare runs', 'Before and after, side by side.'],
  ['optimise', 'Optimisation', 'What to fix to make runs faster or cheaper.'],
]

const STATE: Record<string, [string, string]> = {
  done: ['ok', 'Delivered'],
  done_with_open_items: ['', 'Delivered with open items'],
  stopped: ['', 'Stopped before delivery'],
  cancelled: ['', 'Cancelled before delivery'],
  crashed: ['bad', 'Ended unexpectedly'],
  failed: ['bad', 'Failed'],
  running: ['info', 'Still running'],
  starting: ['info', 'Starting'],
  queued: ['info', 'Waiting to start'],
}

export function RunSummary({
  d,
  tab,
  runs,
  compareWith,
  onTab,
  onBack,
  tools,
  onAgent,
  onCompare,
}: {
  d: RunDiagnostic
  tab: string
  runs: RunCard[]
  compareWith: string | null
  onTab: (tab: string) => void
  onBack: () => void
  tools?: ReactNode
  onAgent: () => void
  onCompare: (taskId: string) => void
}): ReactElement {
  const cur = RUN_TABS.find((t) => t[0] === tab) ?? RUN_TABS[0]
  const [tone, word] = STATE[d.run.status] ?? ['', d.run.status.replace(/_/g, ' ')]
  const go = (t: string): void => (t === '@agent' ? onAgent() : onTab(t))
  const fileBase = d.run.run_id ?? d.run.task_id
  return (
    <div className="dg-rr">
      <div className="dg-rr-bar">
        <button type="button" className="dg-rr-back" onClick={onBack}>
          ← All projects and runs
        </button>
        {tools && <div className="dg-rr-tools">{tools}</div>}
      </div>
      <header className="dg-rr-head">
        <div>
          <small>
            {d.run.team} · individual run · {d.run.run_id ?? d.run.task_id}
          </small>
          <h1>{cur[1]}</h1>
          <p>{cur[2]}</p>
        </div>
        <b className={`dg-run-state ${tone}`}>{word}</b>
      </header>
      <nav className="dg-rr-nav" aria-label="Run summary sections">
        {RUN_TABS.map(([id, label]) => (
          <button key={id} type="button" aria-current={id === cur[0] ? 'page' : undefined} onClick={() => onTab(id)}>
            {label}
          </button>
        ))}
      </nav>
      <main>
        {cur[0] === 'overview' && <OverviewTab d={d} go={go} />}
        {cur[0] === 'intelligence' && <WorkflowIntelligence d={d} fileBase={fileBase} />}
        {cur[0] === 'plan' && <PlanTab d={d} />}
        {cur[0] === 'checks' && <ChecksTab d={d} go={go} />}
        {cur[0] === 'activity' && <ActivityTab d={d} />}
        {cur[0] === 'files' && <FilesTab d={d} />}
        {cur[0] === 'issues' && <IssuesTab d={d} />}
        {cur[0] === 'cost-time' && <CostTimeTab d={d} />}
        {cur[0] === 'time' && <TimeTab d={d} />}
        {cur[0] === 'tokens' && <TokensTab d={d} />}
        {cur[0] === 'agents' && <AgentsTab d={d} />}
        {cur[0] === 'compare' && <CompareTab d={d} runs={runs} other={compareWith} setOther={onCompare} />}
        {cur[0] === 'optimise' && <OptimiseTab d={d} go={go} />}
      </main>
      <footer className="dg-rr-foot">
        <span>Started {fmtDate(d.run.started ?? d.run.started_at ?? d.run.created_at)} · read from the run’s own folder · this page changes nothing</span>
        <button type="button" onClick={onAgent}>
          Technical details: Agent diagnostics →
        </button>
      </footer>
    </div>
  )
}
