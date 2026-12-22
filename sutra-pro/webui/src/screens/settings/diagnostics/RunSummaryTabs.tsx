import type { ReactElement, ReactNode } from 'react'
import type { RunDiagnostic } from '../../../api/diagnostics'
import { cap, fmtDate, fmtDur, fmtM, fmtTime, fmtUsd } from './parts'

/** The plain-language tabs of one run's summary: Overview, Work plan, Checks, Activity, Files, Issues, Time & cost. Every sentence is built
 *  from the run's own record; a value it did not record reads "—". */

type Go = (tab: string) => void

export function Metric({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }): ReactElement {
  return (
    <article>
      <small>{label}</small>
      <b>{value}</b>
      {note ? <small>{note}</small> : null}
    </article>
  )
}

export function Intro({ eyebrow, title, children }: { eyebrow: string; title: string; children?: ReactNode }): ReactElement {
  return (
    <section className="dg-rs-intro">
      <small>{eyebrow}</small>
      <h2>{title}</h2>
      {children && <p>{children}</p>}
    </section>
  )
}

const done = (d: RunDiagnostic) => d.workflows.filter((w) => w.status === 'done').length
const heroTone = (status: string): string => (status === 'done' ? 'ok' : status === 'crashed' ? 'bad' : '')
const followWord = (status: string): string =>
  status === 'done'
    ? 'Delivered'
    : status === 'done_with_open_items'
      ? 'Open items'
      : status === 'running' || status === 'starting'
        ? 'In progress'
        : 'Needs follow-up'

/* ------------------------------------------------------------------ Overview */
export function OverviewTab({ d, go }: { d: RunDiagnostic; go: Go }): ReactElement {
  const t = d.totals
  const total = d.workflows.length
  const passed = d.checks.filter((c) => c.pass === true).length
  const failing = d.checks.filter((c) => c.pass === false).length
  const review = d.audit == null ? 'Not reviewed' : d.audit.all_pass ? 'Approved' : 'Not approved'
  const open = d.findings.filter((f) => f.status === 'Needs attention' || f.status === 'Not verified').slice(0, 3)
  const tokens = t.tokens_in != null || t.tokens_out != null ? (t.tokens_in ?? 0) + (t.tokens_out ?? 0) : null
  const pct = t.usd != null && d.budget.usd_limit ? Math.round((t.usd / d.budget.usd_limit) * 100) : null
  return (
    <>
      <section className={`dg-rs-hero ${heroTone(d.run.status)}`}>
        <div>
          <small>Run outcome</small>
          <h2>{d.run.headline}</h2>
          <p>
            {total ? `${done(d)} of ${total} planned tasks were completed. ` : ''}
            {d.run.lede}
          </p>
        </div>
        <b>{followWord(d.run.status)}</b>
      </section>
      <div className="dg-rs-metrics">
        <Metric label="Work completed" value={total ? `${done(d)} of ${total} tasks` : '—'} />
        <Metric label="Review" value={review} note={d.audit ? `${passed} looked good · ${failing} need changes` : 'No final review is recorded'} />
        <Metric label="Time taken" value={fmtDur(t.wall_seconds)} note={`${fmtDur(t.inference_seconds)} of AI working time`} />
        <Metric label="Times AI was asked to help" value={`${t.calls_ok} finished · ${t.calls_incomplete} stopped early`} />
        <Metric label="Tokens used" value={fmtM(tokens)} note={`${fmtM(t.tokens_in)} read · ${fmtM(t.tokens_out)} written`} />
        <Metric
          label="Cost"
          value={
            <>
              {fmtUsd(t.usd)} {d.budget.usd_limit != null && <span className="dg-metric-of">of {fmtUsd(d.budget.usd_limit)}</span>}
            </>
          }
          note={
            [
              pct != null ? `${pct}% of the spending cap` : null,
              d.budget.credits_used != null ? `${d.budget.credits_used}/${d.budget.credits_granted ?? '—'} credits` : null,
            ]
              .filter(Boolean)
              .join(' · ') || undefined
          }
        />
      </div>
      <section className="dg-rs-card">
        <h3>From request to result</h3>
        <div className="dg-rs-flow">
          {d.path.map((s, i) => (
            <span key={s.id} className="dg-rs-flowstep">
              {i > 0 && <i aria-hidden="true">→ </i>}
              <span title={s.note} className={`dg-ps-${s.tone}`}>
                {s.label}: {s.state}
              </span>
            </span>
          ))}
        </div>
      </section>
      <div className="dg-rs-two">
        <section className="dg-rs-card">
          <h3>What this run was asked to do</h3>
          <p>{d.run.request ?? 'The request text is not recorded.'}</p>
          <small>
            {d.run.team} · {fmtDate(d.run.started ?? d.run.started_at ?? d.run.created_at)}
          </small>
        </section>
        <section className="dg-rs-card">
          <h3>Main follow-up</h3>
          {open.length ? (
            <ul>
              {open.map((f) => (
                <li key={f.fingerprint}>
                  <b>{f.title}.</b>
                  <small>{f.impact}</small>
                </li>
              ))}
            </ul>
          ) : (
            <p>Nothing open: no rule found an unresolved problem in this run’s records.</p>
          )}
          <button type="button" className="dg-rs-link" onClick={() => go('issues')}>
            See all issues →
          </button>
        </section>
      </div>
    </>
  )
}

/* ------------------------------------------------------------------ Work plan */
const OUTCOME: Record<string, [string, string]> = {
  completed: ['Completed', 'Included in the plan and finished.'],
  included: ['Included', 'Included in the plan.'],
  not_started: ['Could not start', 'Included, but it did not run (held or waiting for another task).'],
  left_out: ['Left out', 'Left out because it did not pass the plan check.'],
  not_proposed: ['Not proposed', 'In the first plan brief, but the planner did not propose it.'],
  not_registered: ['Not registered', 'Suggested, but no work item of this name was registered.'],
}

export function PlanTab({ d }: { d: RunDiagnostic }): ReactElement {
  const p = d.plan
  const included = p.suggested.filter((s) => s.workflow_id).length
  const left = p.suggested.filter((s) => !s.workflow_id).length
  const models = [...new Set(d.model_calls.map((c) => c.model).filter(Boolean))] as string[]
  const counts = p.review_counts
  return (
    <>
      <Intro eyebrow="Work plan" title="How the work was planned">
        {p.suggested.length} tasks were suggested. {included} made it into the plan, {done(d)} were completed, and {left} were left out or never registered.
      </Intro>
      <div className="dg-rs-metrics compact">
        <Metric label="Suggested" value={p.suggested.length} />
        <Metric label="Included in the plan" value={included} />
        <Metric label="Completed" value={done(d)} />
        <Metric label="Left out" value={left} />
      </div>
      <section className="dg-rs-card">
        <h3>What happened during review</h3>
        <ul>
          <li>
            {counts.refused ?? 0} refusal(s) by the plan check, {counts.auto_fix ?? 0} automatic correction(s), {counts.late_judge ?? 0} late judge review(s).
          </li>
          {(counts.budget_raise ?? 0) > 0 && <li>{counts.budget_raise} budget raise(s) were asked for.</li>}
          {p.rounds != null && (
            <li>
              The plan took {p.rounds} round(s)
              {p.plan_confidence != null ? `, with a plan confidence of ${Math.round(p.plan_confidence * 100)}%` : ''}.
            </li>
          )}
        </ul>
        {p.review_notes.length > 0 && (
          <details>
            <summary className="dg-rs-link">Show the review notes ({p.review_notes.length})</summary>
            <ul>
              {p.review_notes.map((n, i) => (
                <li key={i}>
                  <b>
                    {cap(n.agent)} · {n.type.replace(/_/g, ' ')}
                    {n.cycle != null ? ` · cycle ${n.cycle}` : ''}
                  </b>
                  <small>{n.detail}</small>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
      <section className="dg-rs-card">
        <h3>Suggested tasks and results</h3>
        <div className="dg-rs-list">
          {p.suggested.length === 0 && <p>No plan is recorded for this run.</p>}
          {p.suggested.map((s) => {
            const [word, note] = OUTCOME[s.outcome] ?? ['—', '']
            return (
              <details key={s.name + (s.workflow_id ?? '')}>
                <summary>
                  <span>
                    <b>
                      {s.workflow_id ? `${s.workflow_id} · ` : ''}
                      {s.name}
                    </b>
                    <small>{note}</small>
                  </span>
                  <em>{word}</em>
                </summary>
                <div>
                  {s.goal ?? 'No goal recorded.'}
                  {s.stage ? ` (stage: ${s.stage.replace(/_/g, ' ')})` : ''}
                </div>
              </details>
            )
          })}
        </div>
      </section>
      <section className="dg-rs-card">
        <h3>Saved examples and AI models</h3>
        <p>
          Saved templates were {d.run.settings.template_library ? 'on' : 'off or not recorded'} for this run; reuse from the library was{' '}
          {d.run.settings.auto_reuse ? 'on' : 'off or not recorded'}. AI models used: {models.length ? models.join(' · ') : 'none recorded'}.
        </p>
      </section>
    </>
  )
}

/* ------------------------------------------------------------------ Checks */
export function ChecksTab({ d, go }: { d: RunDiagnostic; go: Go }): ReactElement {
  const word = (p: boolean | null) => (p === true ? 'Looks good' : p === false ? 'Needs attention' : 'Could not confirm')
  return (
    <>
      <Intro eyebrow="Checks" title="What worked and what needs another look">
        “Could not confirm” means there is not enough saved information to tell what happened. It does not mean the step failed.
      </Intro>
      <section className="dg-rs-card">
        <h3>How each part of the team did</h3>
        <div className="dg-rs-list">
          {d.path.map((s) => (
            <details key={s.id}>
              <summary>
                <span>
                  <b>{s.label}</b>
                  <small>{s.note}</small>
                </span>
                <em>{s.tone === 'ok' ? 'Looks good' : s.tone === 'miss' ? 'Not reached' : s.tone === 'info' ? s.state : 'Needs attention'}</em>
              </summary>
              <div>{s.state}</div>
            </details>
          ))}
        </div>
      </section>
      <section className="dg-rs-card">
        <h3>The final review, item by item</h3>
        {d.checks.length ? (
          <div className="dg-rs-list">
            {d.checks.map((c, i) => (
              <details key={`${c.id}-${i}`}>
                <summary>
                  <span>
                    <b>{c.check || c.id}</b>
                    <small>
                      {c.id} · {c.group}
                    </small>
                  </span>
                  <em>{word(c.pass)}</em>
                </summary>
                <div>{c.note ?? 'No reviewer note recorded.'}</div>
              </details>
            ))}
          </div>
        ) : (
          <p>No final review is recorded for this run.</p>
        )}
      </section>
      <p className="dg-small dg-muted">
        The technical check rules and supporting records are in{' '}
        <button type="button" className="dg-link" onClick={() => go('@agent')}>
          Agent diagnostics
        </button>
        .
      </p>
    </>
  )
}

/* ------------------------------------------------------------------ Activity */
const KIND_WORD: Record<string, string> = {
  node: 'Agent',
  step: 'Task',
  say: 'Message',
  'run.started': 'Run',
  'run.ended': 'Run',
}

export function ActivityTab({ d }: { d: RunDiagnostic }): ReactElement {
  const rows = d.timeline.filter((t) => !(t.kind === 'node' && (t.status === 'idle' || !t.who)) && !(t.kind === 'step' && t.status === 'idle'))
  return (
    <>
      <Intro eyebrow="Activity" title="What happened, in order">
        {rows.length} recorded steps
        {d.timeline.length < d.timeline_total ? ` (the first ${d.timeline.length} of ${d.timeline_total} events were read)` : ''}. Open one for its time and
        detail.
      </Intro>
      <div className="dg-rs-list">
        {rows.length === 0 && <p>No activity is recorded.</p>}
        {rows.map((t, i) => {
          const w = t.kind === 'step' ? d.workflows.find((x) => x.id === t.who) : undefined
          return (
            <details key={t.n}>
              <summary>
                <i>{String(i + 1).padStart(2, '0')}</i>
                <span>
                  <b>{w ? `${w.id} · ${w.name}` : t.kind === 'say' ? `${cap(t.who)} said` : cap(t.who ?? t.kind)}</b>
                  <small>{KIND_WORD[t.kind] ?? t.kind}</small>
                </span>
                <em>{(t.status ?? '').replace(/_/g, ' ') || 'Recorded'}</em>
              </summary>
              <div>
                {fmtTime(t.at)}
                {t.detail ? ` · ${t.detail}` : ''}
              </div>
            </details>
          )
        })}
      </div>
    </>
  )
}

/* ------------------------------------------------------------------ Files */
export function FilesTab({ d }: { d: RunDiagnostic }): ReactElement {
  const planned = new Set(d.workflows.flatMap((w) => w.outputs.filter((o) => o.includes('/') || o.includes('.'))))
  const made = d.artifacts.length
  const delivered = d.artifacts.filter((a) => a.lifecycle.includes('Delivered')).length
  const failedNames = new Set(d.checks.filter((c) => c.pass === false).map((c) => c.check.toLowerCase()))
  return (
    <>
      <Intro eyebrow="Files and results" title="What was made and what reached you">
        {made} file(s) were recorded as made
        {planned.size ? ` against ${planned.size} planned output(s)` : ''}; {delivered} reached delivery. Saving files to the shared Sutra library was{' '}
        {d.run.settings.artifact_library ? 'on' : 'off or not recorded'} for this run.
      </Intro>
      <div className="dg-rs-metrics compact">
        <Metric label="Planned outputs" value={planned.size || '—'} />
        <Metric label="Made" value={made} />
        <Metric label="Missing" value={d.missing_artifacts.length} />
        <Metric label="Delivered" value={delivered} />
      </div>
      <div className="dg-rs-two">
        <section className="dg-rs-card">
          <h3>Files made during the run</h3>
          {made ? (
            <ul className="dg-file-list">
              {d.artifacts.map((a, i) => (
                <li key={i}>
                  <b>{a.name}</b>
                  <small>
                    {a.file ?? ''} · {a.lifecycle.join(' → ')}
                    {a.workflows.length ? ` · by ${a.workflows.join(', ')}` : ''}
                    {failedNames.size && a.file && [...failedNames].some((n) => n.includes((a.file ?? '').toLowerCase())) ? ' · named in a failing check' : ''}
                  </small>
                </li>
              ))}
            </ul>
          ) : (
            <p>No file is recorded as made.</p>
          )}
        </section>
        <section className="dg-rs-card">
          <h3>Important items still missing</h3>
          {d.missing_artifacts.length ? (
            <ul className="dg-file-list">
              {d.missing_artifacts.map((m, i) => (
                <li key={i}>
                  <b>{m.name}</b>
                  <small>Planned by {m.workflow}, which finished, but no file of this name is recorded.</small>
                </li>
              ))}
            </ul>
          ) : (
            <p>No planned output of a finished task is missing.</p>
          )}
        </section>
      </div>
    </>
  )
}

/* ------------------------------------------------------------------ Issues */
export function IssuesTab({ d }: { d: RunDiagnostic }): ReactElement {
  const rank = (s: string) => ({ high: 0, medium: 1, low: 2, info: 3 })[s] ?? 9
  const sorted = [...d.findings].sort((a, b) => (a.status === 'Resolved' ? 1 : 0) - (b.status === 'Resolved' ? 1 : 0) || rank(a.severity) - rank(b.severity))
  const root = sorted.find((f) => f.kind === 'confirmed')
  const open = d.findings.filter((f) => f.status === 'Needs attention').length
  const fixed = d.findings.filter((f) => f.status === 'Resolved').length
  return (
    <>
      <Intro eyebrow="Issues and follow-up" title="What needs attention">
        {open} issue(s) need attention and {fixed} were fixed during the run.
      </Intro>
      {root && (
        <section className="dg-rs-card root">
          <h3>{root.title}</h3>
          <p>{root.impact}</p>
        </section>
      )}
      <div className="dg-rs-issues">
        {sorted.length === 0 && <p className="dg-muted">No rule found a problem in this run’s records.</p>}
        {sorted.map((f) => (
          <article key={f.fingerprint}>
            <i className={f.status === 'Resolved' ? 'ok' : ''} aria-hidden="true">
              {f.status === 'Resolved' ? '✓' : '!'}
            </i>
            <div>
              <header>
                <b>{f.title}</b>
                <em>{f.status}</em>
              </header>
              <p>{f.actual}</p>
            </div>
          </article>
        ))}
      </div>
      <section className="dg-rs-card">
        <h3>About missing run details</h3>
        <p>
          {d.gaps.length
            ? `${d.gaps.length} part(s) of the saved record are incomplete or unavailable, so some actions cannot be confirmed: ${d.gaps.map((g) => g.area).join(', ')}.`
            : 'Every record this view reads is in the run folder.'}
        </p>
      </section>
    </>
  )
}

/* ------------------------------------------------------------------ Time & cost */
export function CostTimeTab({ d }: { d: RunDiagnostic }): ReactElement {
  const t = d.totals
  const groups = [...d.stages].sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0))
  const max = Math.max(1e-9, ...groups.map((g) => g.usd ?? 0))
  const retried = d.workflows.filter((w) => (w.retries ?? 0) > 0 || w.calls > 1)
  return (
    <>
      <Intro eyebrow="Time and cost" title="How much time and usage this run took">
        These figures come from the saved run record. The final amount charged by the AI provider may be different.
      </Intro>
      <div className="dg-rs-metrics compact">
        <Metric label="Start to stop" value={fmtDur(t.wall_seconds)} />
        <Metric label="Recorded cost" value={fmtUsd(t.usd)} />
        <Metric label="Times AI was asked to help" value={`${t.calls_ok} finished · ${t.calls_incomplete} stopped early`} />
        <Metric
          label="Usage budget"
          value={d.budget.credits_used != null ? `${d.budget.credits_used} of ${d.budget.credits_granted ?? '—'} credits used` : '—'}
          note={d.budget.raises ? `${d.budget.raises} raise(s)` : undefined}
        />
      </div>
      <section className="dg-rs-card">
        <h3>Recorded cost by type of work</h3>
        {groups.length === 0 && <p>No model call is recorded.</p>}
        {groups.map((g) => (
          <div className="dg-cost-row" key={g.id}>
            <span>{g.label}</span>
            <div>
              <i
                style={{
                  width: `${Math.max(2, Math.round(((g.usd ?? 0) / max) * 100))}%`,
                }}
              />
            </div>
            <b>{fmtUsd(g.usd)}</b>
            <small>{fmtDur(g.seconds)} AI working time</small>
          </div>
        ))}
      </section>
      <div className="dg-rs-two">
        <section className="dg-rs-card">
          <h3>AI text read and created</h3>
          <p>
            {fmtM(t.tokens_in)} read · {fmtM(t.tokens_out)} created
          </p>
          <small>AI services count text in small units (tokens). This is not a word count.</small>
        </section>
        <section className="dg-rs-card">
          <h3>Tasks that needed another try</h3>
          <ul>
            {retried.length ? (
              retried.map((w) => (
                <li key={w.id}>
                  {w.id} · {w.name} · {w.calls} AI call(s)
                  {w.retries ? `, ${w.retries} retr${w.retries === 1 ? 'y' : 'ies'}` : ''}
                </li>
              ))
            ) : (
              <li>No repeated attempts recorded.</li>
            )}
          </ul>
        </section>
      </div>
    </>
  )
}
