import '../styles/settings-groups.css'
import '../styles/settings-extras.css'
import '../styles/system-health.css'
import type { ReactElement } from 'react'
import { useEffect } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useRunDiagnostic, useSystemOverview } from '../hooks/useDiagnostics'
import { systemHealthRoute } from '../lib/routes'
import { GROUPS, HealthIndexLink, LoadState, SettingsTop } from './settings/parts'
import { AgentView } from './settings/health/AgentView'
import { OverviewView } from './settings/health/OverviewView'
import { fmtDate } from './settings/health/parts'
import type { Overview } from '../api/diagnostics'

/** Settings & logs > System overview and Agent diagnostics (D684): run health across every project, and one run's recorded evidence.
 *  It shows and explains; it never starts, stops or changes Sutra work (both routes it reads are GETs). `/settings/analytics` is the
 *  overview; `?view=agent&dept=&run=` is Agent diagnostics for one run (the newest run with an open issue when none is named). */
export function SystemHealthScreen(): ReactElement {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const agent = params.get('view') === 'agent'
  const dept = params.get('dept') ?? ''
  const run = params.get('run') ?? ''
  const overview = useSystemOverview()
  const runData = useRunDiagnostic(agent ? dept : '', agent ? run : '')

  // Agent diagnostics with no run named opens on the newest run that needs attention, else the newest run.
  useEffect(() => {
    if (!agent || (dept && run) || overview.state.status !== 'ready') return
    const rows = overview.state.data.projects.flatMap((p) => p.runs)
    const pick = [...rows].sort((a, b) => (b.startedAt ?? '').localeCompare(a.startedAt ?? '')).find((r) => r.openIssues) ?? rows[0]
    if (pick) navigate(systemHealthRoute({ view: 'agent', dept: pick.deptId, run: pick.runId }), { replace: true })
  }, [agent, dept, run, overview.state, navigate])

  return (
    <div className="set">
      <SettingsTop />
      <div className="sg-body">
        <nav className="sg-index" aria-label="Settings groups">
          {GROUPS.map((g) => (
            <Link key={g.id} to={`/settings?group=${g.id}`} className="sg-index-link">
              {g.label}
            </Link>
          ))}
          <HealthIndexLink current />
        </nav>
        <div className="set-scroll sg-scroll">
          <div className="an-page">
            <div className="an-top">
              <div>
                <div className="small muted">Settings &amp; logs / System analytics</div>
                <h1>{agent ? 'Agent diagnostics' : 'System overview'}</h1>
                <p>
                  {agent ? 'Detailed run movement, checks, evidence, and gaps for investigation.' : 'A quick, visual view of project health and what needs attention.'}
                </p>
              </div>
              <div className="an-toolbar">
                {agent && overview.state.status === 'ready' && <RunPicker data={overview.state.data} dept={dept} run={run} />}
                {agent ? (
                  <Link className="btn" to={systemHealthRoute()}>
                    ← Back to system overview
                  </Link>
                ) : (
                  <Link className="btn" to={systemHealthRoute({ view: 'agent' })}>
                    Agent diagnostics →
                  </Link>
                )}
              </div>
            </div>

            {!agent && (
              <div className="an-state">
                <LoadState state={overview.state} what="the run records" onRetry={() => void overview.reload()} />
                {overview.state.status === 'ready' && <OverviewView data={overview.state.data} />}
              </div>
            )}
            {agent && (
              <div className="an-state">
                {dept && run ? (
                  <>
                    <LoadState state={runData.state} what="this run's records" onRetry={() => void runData.reload()} />
                    {runData.state.status === 'ready' && <AgentView data={runData.state.data} />}
                  </>
                ) : overview.state.status === 'ready' && !overview.state.data.totals.runs ? (
                  <p className="small muted">No runs have been recorded yet, so there is nothing to diagnose.</p>
                ) : (
                  <LoadState state={overview.state.status === 'error' ? overview.state : { status: 'loading' }} what="the run records" onRetry={() => void overview.reload()} />
                )}
              </div>
            )}

            <p className="scope-note muted">
              Data scope: every run of every project on this computer, read from each run’s own records. These screens only read: they do not start,
              stop or change any work.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Choose the run Agent diagnostics shows: every run, grouped by project, newest first. */
function RunPicker({ data, dept, run }: { data: Overview; dept: string; run: string }): ReactElement {
  const navigate = useNavigate()
  const value = dept && run ? `${dept}\n${run}` : ''
  return (
    <select
      aria-label="Run"
      value={value}
      onChange={(e) => {
        const [d, r] = e.target.value.split('\n')
        if (d && r) navigate(systemHealthRoute({ view: 'agent', dept: d, run: r }))
      }}
    >
      {!value && <option value="">Choose a run…</option>}
      {data.projects
        .filter((p) => p.runs.length)
        .map((p) => (
          <optgroup key={p.id} label={p.name}>
            {p.runs.map((r) => (
              <option key={r.runId} value={`${p.id}\n${r.runId}`}>
                {fmtDate(r.startedAt)} · {r.statusLabel}
                {r.openIssues ? ` · ${r.openIssues} open` : ''}
              </option>
            ))}
          </optgroup>
        ))}
    </select>
  )
}
