import '../../../styles/settings-groups.css'
import '../../../styles/diagnostics.css'
import type { ReactElement } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Link } from 'react-router-dom'
import { fetchOverview, fetchRunDiagnostic, OVERVIEW_LIMIT } from '../../../api/diagnostics'
import { GROUPS } from '../parts'
import { AgentDiagnostics } from './AgentDiagnostics'
import { RunSummary } from './RunSummary'
import { SystemOverview } from './SystemOverview'
import { LoadLine, fmtDate, useLoad } from './parts'

export const DIAGNOSTICS_PATH = '/settings/diagnostics'

/** Settings -> System overview · Agent diagnostics (route /settings/diagnostics). The Settings header and index stay; the page holds the
 *  System overview (every project's runs and the top issues) or, with `?view=agent&run=<task id>`, the Agent diagnostics of one run.
 *  It only reads (GET /api/diagnostics/*): nothing here starts, stops or changes a run, a setting or a file. */
export function DiagnosticsScreen(): ReactElement {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const view = params.get('view')
  const agent = view === 'agent'
  const summary = view === 'summary'
  const single = agent || summary
  const overview = useLoad('overview', () => fetchOverview(OVERVIEW_LIMIT))
  const runs = overview.state.status === 'ready' ? overview.state.data.projects.flatMap((p) => p.runs) : []
  const asked = params.get('run')
  const runId = single ? (asked ?? runs[0]?.task_id ?? null) : null
  const run = useLoad(runId, fetchRunDiagnostic)

  const openAgent = (taskId: string): void => setParams({ view: 'agent', run: taskId })
  const openSummary = (taskId: string, tab = 'overview'): void => setParams({ view: 'summary', run: taskId, tab })
  const pick = (taskId: string): void => (summary ? openSummary(taskId, params.get('tab') ?? 'overview') : openAgent(taskId))
  const back = (): void => setParams({})
  const refresh = (): void => {
    overview.reload()
    if (single) run.reload()
  }

  const picker =
    runs.length > 0 ? (
      <label className="dg-run-pick">
        <span className="dg-small dg-muted">Run</span>
        <select value={runId ?? ''} onChange={(e) => pick(e.target.value)}>
          {asked && !runs.some((r) => r.task_id === asked) && <option value={asked}>{asked}</option>}
          {runs.map((r) => (
            <option key={r.task_id} value={r.task_id}>
              {r.team} · {fmtDate(r.started_at ?? r.created_at)} · {r.run_id ?? r.task_id}
            </option>
          ))}
        </select>
      </label>
    ) : null
  const refreshButton = (
    <button type="button" className="btn" onClick={refresh}>
      Refresh
    </button>
  )

  return (
    <div className="set">
      <div className="topbar set-top">
        <div>
          <h1 className="bric">Settings &amp; logs</h1>
          <div className="sub">
            Your connectors and models, what the agents have spent and may spend, their standing work, and how Sutra Pro is set up on this machine.
          </div>
        </div>
        <Link to="/logs" className="btn">
          Logs &amp; diagnostics
        </Link>
      </div>

      <div className="sg-body">
        <nav className="sg-index" aria-label="Settings groups">
          {GROUPS.map((g) => (
            <button key={g.id} type="button" onClick={() => navigate(`/settings?group=${g.id}`)}>
              {g.label}
            </button>
          ))}
          <Link className="sg-index-diag" to={DIAGNOSTICS_PATH} aria-current="page">
            System overview · Agent diagnostics <span aria-hidden="true">→</span>
          </Link>
        </nav>

        <div className="set-scroll sg-scroll">
          <div className={summary ? 'dg dg-page-run' : 'dg'}>
            {!summary && (
              <div className="dg-top">
                <div>
                  <div className="dg-small dg-muted">Settings &amp; logs / System analytics</div>
                  <h1 className="bric">{agent ? 'Agent diagnostics' : summary ? 'Run summary' : 'System overview'}</h1>
                  <p>
                    {agent
                      ? 'Detailed run movement, checks, evidence, and gaps for investigation.'
                      : summary
                        ? 'One run, explained in plain language, with its time, tokens, agents and what to improve.'
                        : 'A quick, visual view of project health and what needs attention.'}
                  </p>
                </div>
                <div className="dg-toolbar">
                  {single && (
                    <button type="button" className="btn" onClick={back}>
                      ← Back to system overview
                    </button>
                  )}
                  {agent && runId && (
                    <button type="button" className="btn" onClick={() => openSummary(runId)}>
                      Run summary
                    </button>
                  )}
                  {single && picker}
                  {refreshButton}
                </div>
              </div>
            )}

            {!single && (
              <>
                <LoadLine state={overview.state} what="the recorded runs" onRetry={overview.reload} />
                {overview.state.status === 'ready' && <SystemOverview data={overview.state.data} onAgent={openAgent} onSummary={openSummary} />}
              </>
            )}
            {single && runId == null && overview.state.status === 'ready' && (
              <div className="dg-empty" role="status">
                No run has been recorded on this computer yet, so there is nothing to inspect.
              </div>
            )}
            {single && runId == null && overview.state.status !== 'ready' && (
              <LoadLine state={overview.state} what="the recorded runs" onRetry={overview.reload} />
            )}
            {agent && runId != null && (
              <>
                <LoadLine state={run.state} what="this run’s record" onRetry={run.reload} />
                {run.state.status === 'ready' && <AgentDiagnostics d={run.state.data} onOpenTab={(t) => openSummary(runId, t)} />}
              </>
            )}
            {summary && runId != null && (
              <>
                {run.state.status !== 'ready' && (
                  <button type="button" className="dg-rr-back" onClick={back}>
                    ← All projects and runs
                  </button>
                )}
                <LoadLine state={run.state} what="this run’s record" onRetry={run.reload} />
                {run.state.status === 'ready' && (
                  <RunSummary
                    d={run.state.data}
                    tab={params.get('tab') ?? 'overview'}
                    runs={runs}
                    compareWith={params.get('with')}
                    onTab={(t) =>
                      setParams({
                        view: 'summary',
                        run: runId,
                        tab: t,
                        ...(params.get('with') ? { with: params.get('with') as string } : {}),
                      })
                    }
                    onBack={back}
                    tools={
                      <>
                        {picker}
                        {refreshButton}
                      </>
                    }
                    onAgent={() => openAgent(runId)}
                    onCompare={(w) =>
                      setParams({
                        view: 'summary',
                        run: runId,
                        tab: 'compare',
                        with: w,
                      })
                    }
                  />
                )}
              </>
            )}

            {!summary && (
              <p className="dg-scope">
                Data scope: the {OVERVIEW_LIMIT} most recent runs recorded on this computer, read from each run’s own folder. This page only reads; it does not
                start, stop or change any run.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
