import type { ReactElement } from 'react'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Overview, RunRow } from '../../../api/diagnostics'
import { systemHealthRoute, teamRoute } from '../../../lib/routes'
import { Badge, IssueBadge, fmtDate, fmtDur } from './parts'

/** System overview (D684): run health across every project in plain words. The three most important open issues first, then each
 *  project with its runs and each run's own issues. Technical detail is one click away, in Agent diagnostics. Reads only. */
export function OverviewView({ data }: { data: Overview }): ReactElement {
  const projectsRef = useRef<HTMLElement>(null)
  const projects = data.projects.filter((p) => p.runs.length)
  const t = data.totals

  const [opened, setOpened] = useState<Set<string>>(() => new Set(projects.slice(0, 1).map((p) => p.id)))
  const [issuesOpen, setIssuesOpen] = useState(false)
  const toggle = (id: string, on: boolean): void =>
    setOpened((prev) => {
      if (prev.has(id) === on) return prev
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  /** Opens every project and every run's issue list, then scrolls to them. */
  const seeAll = (): void => {
    setOpened(new Set(projects.map((p) => p.id)))
    setIssuesOpen(true)
    projectsRef.current?.scrollIntoView?.({ block: 'start' })
  }

  return (
    <>
      <section className="all-runs-hero">
        <div>
          <span className="eyebrow">System overview · all available runs</span>
          <h2>See how your projects and runs are doing</h2>
          <p>A quick summary across projects, with each run grouped under its project.</p>
        </div>
        <div className={`all-runs-mark${t.attention ? ' warn' : ''}`} aria-hidden="true">
          {t.attention ? '!' : '↗'}
        </div>
      </section>

      <div className="an-grid all-runs-metrics">
        <Metric label="Projects with run data" value={t.projectsWithRuns} />
        <Metric label="Runs reviewed" value={t.runs} note={t.running ? `${t.running} still running` : undefined} />
        <Metric label="Completed" value={t.completed} />
        <Metric label="Need attention" value={t.attention} />
      </div>

      <section className="an-section human-top-issues" aria-labelledby="an-top3">
        <div className="an-section-head">
          <div>
            <h2 id="an-top3">Top 3 issues across projects</h2>
            <p className="small">The highest-priority open issues across available runs. Each run’s full issue list appears below.</p>
          </div>
          {projects.length > 0 && (
            <button type="button" className="btn sm" onClick={seeAll}>
              See all issues →
            </button>
          )}
        </div>
        {data.topIssues.length ? (
          data.topIssues.map((x, i) => (
            <article className="human-top-issue" key={x.fingerprint}>
              <span className="human-issue-rank">{i + 1}</span>
              <div>
                <b>{x.title}</b>
                <p>{x.summary}</p>
                <span className="seen">
                  {x.runs.length === 1
                    ? `Seen in 1 run · ${x.runs[0].project}`
                    : `Seen in ${x.runs.length} runs · ${[...new Set(x.runs.map((r) => r.project))].slice(0, 3).join(', ')}`}
                  {x.runs[0] && (
                    <>
                      {' · '}
                      <Link to={systemHealthRoute({ view: 'agent', dept: x.runs[0].deptId, run: x.runs[0].runId })}>Latest run’s diagnostics</Link>
                    </>
                  )}
                </span>
              </div>
              <IssueBadge kind={x.kind} label={x.statusLabel} />
            </article>
          ))
        ) : (
          <p className="small muted">No open issues were found in the available run records.</p>
        )}
      </section>

      <section className="an-section aggregate-projects" ref={projectsRef} aria-labelledby="an-projects">
        <div className="an-section-head">
          <div>
            <h2 id="an-projects">Projects and their runs</h2>
            <p className="small">Open a project to see its individual runs and plain-language summaries.</p>
          </div>
        </div>
        {projects.length ? (
          projects.map((p) => (
            <details className="aggregate-project" key={p.id} open={opened.has(p.id)} onToggle={(e) => toggle(p.id, e.currentTarget.open)}>
              <summary>
                <span className="project-avatar" aria-hidden="true">
                  {(p.name || p.id).slice(0, 1).toUpperCase()}
                </span>
                <span className="aggregate-project-name">
                  <b>{p.name}</b>
                  <small>
                    {p.runs.length} {p.runs.length === 1 ? 'run' : 'runs'} · {p.attentionRuns ? 'Needs attention' : 'Looking good'}
                  </small>
                </span>
                <span className="project-open">
                  Show runs <i aria-hidden="true">⌄</i>
                </span>
              </summary>
              <div className="aggregate-run-list">
                {p.runs.map((run) => (
                  <RunCard key={run.runId} run={run} issuesOpen={issuesOpen} />
                ))}
              </div>
            </details>
          ))
        ) : (
          <p className="small muted">No runs have been recorded yet. Runs appear here once a project has run.</p>
        )}
      </section>
    </>
  )
}

function Metric({ label, value, note }: { label: string; value: number; note?: string }): ReactElement {
  return (
    <div className="an-card">
      <span className="small muted">{label}</span>
      <b className="big">{value}</b>
      {note && <span className="small muted">{note}</span>}
    </div>
  )
}

function RunCard({ run, issuesOpen }: { run: RunRow; issuesOpen: boolean }): ReactElement {
  const open = run.issues.filter((i) => i.kind !== 'recovered').length
  return (
    <article className="aggregate-run" aria-label={`Run ${fmtDate(run.startedAt)}`}>
      <div className="aggregate-run-head">
        <div>
          <b>Run · {fmtDate(run.startedAt)}</b>
          <Badge tone={run.tone}>{run.statusLabel}</Badge>
        </div>
        <span className="small muted">{run.live ? 'In progress' : fmtDur(run.wallSeconds)}</span>
      </div>
      <p>{run.summary}</p>
      <details className="aggregate-run-issues" open={issuesOpen || undefined}>
        <summary>
          <b>Issues in this run</b>
          <span>
            {run.issues.length} recorded{open !== run.issues.length ? ` · ${open} open` : ''} · Show issues
          </span>
        </summary>
        <div className="aggregate-run-issue-list">
          {run.issues.length ? (
            run.issues.map((x) => (
              <div className="aggregate-run-issue" key={x.fingerprint}>
                <div>
                  <b>{x.title}</b>
                  <small>{x.summary}</small>
                </div>
                <IssueBadge kind={x.kind} label={x.statusLabel} />
              </div>
            ))
          ) : (
            <div className="aggregate-run-issue">
              <div>
                <small>No issues were found in this run’s records.</small>
              </div>
            </div>
          )}
        </div>
      </details>
      <div className="aggregate-run-actions">
        <Link className="btn sm" to={teamRoute(run.deptId, { run: run.runId })}>
          Open project →
        </Link>
        <Link className="btn sm primary" to={systemHealthRoute({ view: 'agent', dept: run.deptId, run: run.runId })}>
          Agent diagnostics →
        </Link>
      </div>
    </article>
  )
}
