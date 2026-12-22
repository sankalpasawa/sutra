import type { ReactElement } from 'react'
import { Link } from 'react-router-dom'
import { teamRoute } from '../../../lib/routes'
import type { Overview, RunCard } from '../../../api/diagnostics'
import { Badge, Card, Section, fmtDate, fmtDur, issueTone, runStatus } from './parts'

/** System overview: how every project's recent runs went, the top three issues across them, and each project's runs with their issues.
 *  The layout of the Run Monitor prototype's "System overview", filled from GET /api/diagnostics/overview. */
export function SystemOverview({
  data,
  onAgent,
  onSummary,
}: {
  data: Overview
  onAgent: (taskId: string) => void
  onSummary: (taskId: string, tab?: string) => void
}): ReactElement {
  const m = data.metrics
  return (
    <>
      <section className="dg-hero">
        <div>
          <span className="dg-eyebrow">System overview · recorded runs</span>
          <h2>See how your projects and runs are doing</h2>
          <p>
            Issues are grouped across the runs recorded on this computer. Every number is read from the runs’ own records; a value a run did not record shows as
            “—”, never as zero.
          </p>
        </div>
        <div className="dg-hero-mark" aria-hidden="true">
          ↗
        </div>
      </section>

      <div className="dg-grid dg-metrics">
        <Card label="Projects with run data" value={m.projects} />
        <Card label="Runs reviewed" value={m.runs} sub={m.running ? `${m.running} still running` : undefined} />
        <Card label="Completed" value={m.completed} />
        <Card label="Need attention" value={m.need_attention} sub="Runs with an open high or medium issue" />
      </div>

      <Section
        className="dg-top-issues"
        title="Top 3 issues across projects"
        sub="Similar open issues are grouped together. Each group links to the runs where its evidence was recorded."
      >
        {data.top_issues.length ? (
          data.top_issues.map((g, i) => (
            <article className="dg-top-issue" key={g.key}>
              <span className="dg-rank">{i + 1}</span>
              <div>
                <b>{g.title}</b>
                <p>{g.summary}</p>
                <div className="dg-issue-runs">
                  {g.runs.map((r) => (
                    <button type="button" className="btn dg-sm" key={r.task_id} onClick={() => onSummary(r.task_id, 'issues')}>
                      {r.team} · {r.run_id ?? r.task_id}
                    </button>
                  ))}
                </div>
              </div>
              <Badge tone="warn">Needs attention</Badge>
            </article>
          ))
        ) : (
          <p className="dg-small dg-muted">No open issue groups were found in the recorded runs.</p>
        )}
      </Section>

      <Section className="dg-projects" title="Projects and their runs" sub="Open a project to see its individual runs and plain-language summaries.">
        {data.projects.length === 0 && (
          <p className="dg-small dg-muted">No run has been recorded on this computer yet. Start a project and its runs show here.</p>
        )}
        {data.projects.map((p, pi) => {
          const attention = p.runs.filter((r) => r.serious > 0).length
          return (
            <details className="dg-project" key={p.team_id} open={pi === 0}>
              <summary>
                <span className="dg-avatar" aria-hidden="true">
                  {(p.team || '?').slice(0, 1).toUpperCase()}
                </span>
                <span className="dg-project-name">
                  <b>{p.team}</b>
                  <small>
                    {p.runs.length} {p.runs.length === 1 ? 'run' : 'runs'} · {attention ? 'Needs attention' : 'Looking good'}
                  </small>
                </span>
                <span className="dg-project-open">
                  Show runs <i aria-hidden="true">⌄</i>
                </span>
              </summary>
              <div className="dg-run-list">
                {p.runs.map((r) => (
                  <RunArticle key={r.task_id} run={r} onAgent={onAgent} onSummary={onSummary} />
                ))}
              </div>
            </details>
          )
        })}
      </Section>
    </>
  )
}

function RunArticle({
  run,
  onAgent,
  onSummary,
}: {
  run: RunCard
  onAgent: (taskId: string) => void
  onSummary: (taskId: string, tab?: string) => void
}): ReactElement {
  const [tone, word] = runStatus(run.status)
  const open = run.issues.filter((x) => x.status === 'Needs attention' && (x.severity === 'high' || x.severity === 'medium'))
  const rest = run.issues.length - open.length
  return (
    <article className="dg-run">
      <div className="dg-run-head">
        <div>
          <b>
            {run.title || 'Run'} · {fmtDate(run.started_at ?? run.created_at)}
          </b>
          <Badge tone={tone}>{word}</Badge>
        </div>
        <span className="dg-small dg-muted">{fmtDur(run.wall_seconds)}</span>
      </div>
      <ul className="dg-run-points">
        {run.points.map((pt) => (
          <li key={pt}>{pt}</li>
        ))}
      </ul>
      <details className="dg-run-issues">
        <summary>
          <b>What needs a look</b>
          <span>{open.length ? `${open.length} · Show` : 'Nothing'}</span>
        </summary>
        <div className="dg-run-issue-list">
          {open.length === 0 && <p className="dg-small dg-muted">Nothing in this run needs a look.</p>}
          {open.map((x) => (
            <div className="dg-run-issue" key={x.fingerprint}>
              <b>{x.title}</b>
              <Badge tone={issueTone(x.status)}>{x.severity === 'high' ? 'Important' : 'Worth checking'}</Badge>
            </div>
          ))}
          {rest > 0 && (
            <p className="dg-small dg-muted">
              {rest} other {rest === 1 ? 'note was' : 'notes were'} fixed on their own or are for information. The run summary has the details.
            </p>
          )}
        </div>
      </details>
      <div className="dg-run-actions">
        <Link className="btn dg-sm" to={teamRoute(run.team_id)}>
          Open project →
        </Link>
        <button type="button" className="btn primary dg-sm" onClick={() => onSummary(run.task_id)}>
          Open run summary →
        </button>
        <button type="button" className="btn dg-sm" onClick={() => onAgent(run.task_id)}>
          Agent diagnostics →
        </button>
      </div>
    </article>
  )
}
