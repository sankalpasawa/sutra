import type { ReactElement } from 'react'
import type { RunDiagnostic } from '../../../api/diagnostics'
import { saveBlob } from '../../../api/logs'
import {
  Badge,
  Card,
  Fold,
  Section,
  Table,
  cap,
  findingTone,
  findingWord,
  fmtDate,
  fmtDur,
  fmtM,
  fmtN,
  fmtTime,
  fmtUsd,
  githubDraft,
  jsonBlob,
  textBlob,
} from './parts'

/** What each part of a run is for, from the engine's design (one line each); the observed side comes from the record. */
const EXPECTED: Record<string, string> = {
  identity: 'Turns the brief into a charter that passes its checks, or asks the owner what is missing.',
  adaptation: 'Plans the work: proposes work items with their checks, and revises them when the plan check or the judge refuses one.',
  priority: 'Runs each work item only within its envelope (money, model calls, time, retries).',
  coordination: 'Schedules the registered work items in dependency order and hands work between them.',
  builders: 'Each work item builds its outputs and passes its verification checks, with a limited number of attempts.',
  audit: 'Reviews the result against every done-when item and rubric check before delivery.',
}

const COVER_MARK = { ok: '✓', part: '~', miss: '?', na: '—' } as const
const safeName = (s: string): string => s.replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 80)

/** Agent diagnostics for one run: findings and GitHub drafts, Workflow Intelligence, record coverage, stage scrutiny, rule checks, evidence
 *  coverage, telemetry gaps, the event sequence, the raw record and the deep dives. The layout of the Run Monitor prototype's "Agent
 *  diagnostics", filled from GET /api/diagnostics/runs/{taskId}. */
export function AgentDiagnostics({ d }: { d: RunDiagnostic }): ReactElement {
  const held = d.workflows.filter((w) => w.status === 'held').length
  const c = d.finding_counts
  const k = d.kpis
  const root = d.findings.filter((f) => f.kind === 'confirmed').sort((a, b) => rank(a.severity) - rank(b.severity))[0]
  const fileBase = safeName(`${d.run.team}-${d.run.run_id ?? d.run.task_id}`)
  const intelligence = { run: d.run, kpis: k, finding_counts: c, workflow_models: d.workflows, models: d.models }
  const present = d.run.folder
    ? ['events and model calls', 'work items', 'checks', 'artifacts', 'timing'].filter((_, i) =>
        [d.model_calls.length > 0, d.workflows.length > 0, d.checks.length > 0, d.artifacts.length > 0, d.timing.by_step.length > 0][i],
      )
    : []

  return (
    <>
      <section className="dg-people-hero">
        <div className="dg-people-mark" aria-hidden="true">
          {d.run.status === 'done' ? '✓' : '!'}
        </div>
        <div>
          <span className="dg-eyebrow">
            {d.run.team} · {d.run.run_id ?? d.run.task_id}
          </span>
          <h2>{d.run.headline}</h2>
          <p>{d.run.lede}</p>
        </div>
      </section>

      <Section title="What happened" sub="A simple path through the run. Green means recorded and verified, amber means review, and red means stopped or not reached.">
        <div className="dg-flow">
          {d.path.map((s, i) => (
            <div className="dg-step" key={s.id}>
              <div className="dg-step-top">
                <span className="dg-step-number">{i + 1}</span>
                <span className={`dg-state dg-ps-${s.tone}`}>{s.state}</span>
              </div>
              <b>{s.label}</b>
              <small>{s.note}</small>
            </div>
          ))}
        </div>
      </Section>

      <section className="dg-agent-summary">
        <div>
          <span className="dg-eyebrow">For agents · forensic run inspection</span>
          <h2>Trace what happened, verify what should have happened</h2>
          <p>
            The saved record is broken out into stages, every model call, work items, checks, artifacts, evidence and gaps. Open a section for detail or
            download the structured record.
          </p>
        </div>
        <button type="button" className="btn primary" onClick={() => saveBlob(jsonBlob(d), `diagnostic-${fileBase}.json`)}>
          Download full diagnostic JSON
        </button>
      </section>

      <div className="dg-grid dg-agent-metrics">
        <Card label="Stages / events" value={`${d.stages.length} / ${d.timeline_total}`} sub="Recorded run movement" />
        <Card label="Work items" value={d.workflows.length} sub={`${held} held`} />
        <Card label="Model calls / incomplete" value={`${d.model_calls.length} / ${d.totals.calls_incomplete}`} sub="From the saved run record" />
        <Card label="Checks / record gaps" value={`${d.checks.length} / ${d.gaps.length}`} sub="Expected vs observed · missing evidence" />
      </div>

      <Section
        className="dg-wi"
        title="Workflow Intelligence"
        sub="Open findings and what recovered, time, tokens and cost, and the model each work item planned and used."
        actions={
          <button type="button" className="btn primary dg-sm" onClick={() => saveBlob(jsonBlob(intelligence), `workflow-intelligence-${fileBase}.json`)}>
            Download Workflow Intelligence JSON
          </button>
        }
      >
        <div className="dg-grid dg-agent-metrics">
          <Card label="Open → recovered" value={`${c.confirmed} → ${c.recovered}`} sub={`${c.unknown} need evidence`} />
          <Card label="Time" value={fmtDur(k.wall_seconds)} sub={`${fmtDur(d.totals.inference_seconds)} of model time`} />
          <Card label="Tokens" value={fmtM(k.tokens_total)} sub={`${fmtM(k.tokens_in)} in · ${fmtM(k.tokens_out)} out`} />
          <Card label="Cost" value={fmtUsd(k.cost_usd)} sub={k.cost_cap_usd != null ? `${k.cost_pct_of_cap ?? '—'}% of ${fmtUsd(k.cost_cap_usd)} cap` : 'No cap recorded'} />
        </div>
        <p className="dg-small dg-root">
          <b>Root cause:</b> {root ? root.title : 'none confirmed in the record'}
        </p>
        {d.workflows.length > 0 ? (
          <Table
            wide
            head={
              <tr>
                <th>Work item</th>
                <th>Status</th>
                <th>Planned model</th>
                <th>Used</th>
                <th className="n">Calls</th>
                <th className="n">Tokens in / out</th>
                <th className="n">Cost</th>
                <th className="n">Retries</th>
              </tr>
            }
          >
            {d.workflows.map((w) => (
              <tr key={w.id}>
                <td>
                  <b>{w.id}</b> <span className="dg-small dg-muted">{w.name}</span>
                </td>
                <td>{w.status ?? '—'}</td>
                <td>{cap(w.planned_model)}</td>
                <td>
                  {w.models_used.length ? (
                    w.models_used.map((f) => (
                      <Badge key={f} tone={w.off_plan_models.includes(f) ? 'bad' : 'info'}>
                        {w.off_plan_models.includes(f) ? '⚠ ' : ''}
                        {cap(f)}
                      </Badge>
                    ))
                  ) : (
                    <span className="dg-muted">Not run</span>
                  )}
                </td>
                <td className="n">{w.calls}</td>
                <td className="n">
                  {fmtN(w.tokens_in)} / {fmtN(w.tokens_out)}
                </td>
                <td className="n">{fmtUsd(w.usd)}</td>
                <td className="n">{w.retries ?? '—'}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <p className="dg-small dg-muted">No work item is recorded for this run.</p>
        )}
        {d.models.length > 0 && (
          <Table
            head={
              <tr>
                <th>Model</th>
                <th className="n">Calls</th>
                <th className="n">Incomplete</th>
                <th className="n">Tokens in / out</th>
                <th className="n">Cost</th>
                <th className="n">Share of cost</th>
              </tr>
            }
          >
            {d.models.map((m) => (
              <tr key={m.model}>
                <td>
                  <b>{cap(m.family)}</b> <span className="dg-small dg-muted dg-mono">{m.model}</span>
                </td>
                <td className="n">{m.calls}</td>
                <td className="n">{m.incomplete}</td>
                <td className="n">
                  {fmtN(m.tokens_in)} / {fmtN(m.tokens_out)}
                </td>
                <td className="n">{fmtUsd(m.usd)}</td>
                <td className="n">{m.share_of_cost_pct == null ? '—' : `${m.share_of_cost_pct}%`}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>

      <Section
        title="Detected findings and GitHub drafts"
        sub="Rules compare expected behavior with recorded results. Confirmed mismatches are drafted for review; recovered attempts and missing evidence are kept separate. Stable fingerprints let the same problem in later runs match one issue."
      >
        <div className="dg-finding-list">
          {d.findings.length === 0 && <p className="dg-small dg-muted">No rule found a problem in this run’s records.</p>}
          {d.findings.map((f) => (
            <details className="dg-finding" key={f.fingerprint}>
              <summary>
                <span>
                  <b>{f.title}</b>
                  <small>
                    {f.fingerprint} · {f.rule} · {f.severity}
                  </small>
                </span>
                <Badge tone={findingTone(f.kind)}>{findingWord(f.kind)}</Badge>
              </summary>
              <div className="dg-finding-body">
                <dl className="dg-kv">
                  <dt>Expected</dt>
                  <dd>{f.expected}</dd>
                  <dt>Recorded</dt>
                  <dd>{f.actual}</dd>
                  <dt>Impact</dt>
                  <dd>{f.impact}</dd>
                  <dt>Stage / work</dt>
                  <dd>
                    {f.stage} · {f.workflow}
                  </dd>
                  <dt>Model calls</dt>
                  <dd>{f.calls.length ? f.calls.join(', ') : 'Not recorded'}</dd>
                  <dt>Files</dt>
                  <dd>{f.files.length ? f.files.join(', ') : 'Not identified'}</dd>
                  <dt>Evidence refs</dt>
                  <dd>{f.evidence.length ? f.evidence.join(' · ') : 'Not recorded'}</dd>
                </dl>
                {f.github ? (
                  <>
                    <button type="button" className="btn primary dg-sm" onClick={() => saveBlob(textBlob(githubDraft(f, d)), `github-issue-${f.rule}-${f.fingerprint}.md`)}>
                      Download GitHub issue draft
                    </button>
                    <p className="dg-small dg-muted">Draft only. Review it and search GitHub for this fingerprint before creating an issue.</p>
                  </>
                ) : (
                  <p className="dg-small dg-muted">Kept as a run signal; not drafted as a bug because it recovered or the evidence is incomplete.</p>
                )}
              </div>
            </details>
          ))}
        </div>
      </Section>

      <Section title="Record coverage" sub="What this run’s folder holds. Nothing here is watched live; reopen or refresh to read the newest records.">
        <div className="dg-grid dg-two">
          <div className="dg-card">
            <span className="dg-small dg-muted">Available for this run</span>
            <b>{present.length ? cap(present.join(', ')) + '.' : 'No run record could be read.'}</b>
          </div>
          <div className="dg-card">
            <span className="dg-small dg-muted">Not available here</span>
            <b>Prompts and replies (never read here), machine logs other than the run’s own, and anything listed under telemetry gaps.</b>
          </div>
        </div>
      </Section>

      <Section title="Execution path and stage scrutiny" sub="Expand any stage to inspect its expectation, what the record shows, and its evidence.">
        <div className="dg-stage-list">
          {d.stages.length === 0 && <p className="dg-small dg-muted">No stage recorded a model call.</p>}
          {d.stages.map((s) => (
            <details className="dg-stage" key={s.id}>
              <summary>
                <span className="dg-stage-id">{s.id}</span>
                <b>{s.label}</b>
                <Badge tone={s.verify === 'deviation' ? 'warn' : 'info'}>{s.verify === 'deviation' ? 'Incomplete calls' : 'Recorded'}</Badge>
                <small>{s.turns ?? 0} turns</small>
              </summary>
              <div className="dg-stage-body">
                <div>
                  <b>Expected</b>
                  <p>{EXPECTED[s.id] ?? 'Not specified for this component.'}</p>
                </div>
                <div>
                  <b>Observed</b>
                  <p>
                    {s.calls} model call(s), {s.incomplete} incomplete · {fmtN(s.tokens_in)} in / {fmtN(s.tokens_out)} out tokens · {fmtUsd(s.usd)} ·{' '}
                    {fmtDur(s.seconds)} of model time.
                  </p>
                </div>
                <dl className="dg-kv">
                  <dt>Functions</dt>
                  <dd>{s.functions.join(', ') || 'Not recorded'}</dd>
                  <dt>Steps</dt>
                  <dd>{s.steps.join(', ') || 'Not recorded'}</dd>
                  <dt>First / last call</dt>
                  <dd>
                    {fmtDate(s.start)} / {fmtDate(s.end)}
                  </dd>
                </dl>
              </div>
            </details>
          ))}
        </div>
      </Section>

      <Section
        title="Rule checks"
        sub={d.audit ? `The final review, cycle ${d.audit.cycle ?? '—'}. Each check keeps the expected behavior beside the recorded result.` : 'No final review is recorded for this run.'}
      >
        {d.checks.length > 0 && (
          <Table
            wide
            head={
              <tr>
                <th>Check</th>
                <th>Result</th>
                <th>Expected</th>
                <th>Observed</th>
                <th>Evidence refs</th>
              </tr>
            }
          >
            {d.checks.map((x, i) => (
              <tr key={`${x.id}-${i}`}>
                <td>
                  <b>{x.id ?? '—'}</b> <span className="dg-small dg-muted">{x.group}</span>
                </td>
                <td>
                  <Badge tone={x.pass === true ? 'ok' : x.pass === false ? 'bad' : 'info'}>
                    {x.pass === true ? 'Verified' : x.pass === false ? 'Mismatch' : (x.verdict ?? 'No rule recorded')}
                  </Badge>
                </td>
                <td>{x.check}</td>
                <td>{x.note ?? 'Not recorded'}</td>
                <td className="dg-small">{[x.verdict, x.severity, x.confidence].filter(Boolean).join(' · ') || '—'}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>

      <Section title="Evidence coverage" sub="Quickly spot missing or partial telemetry before trusting a conclusion.">
        <Table
          className="dg-coverage"
          head={
            <tr>
              <th>Component</th>
              {d.coverage.dimensions.map((x) => (
                <th key={x} title={x}>
                  {x}
                </th>
              ))}
              <th>Coverage note</th>
            </tr>
          }
        >
          {d.coverage.rows.map((r) => (
            <tr key={r.comp}>
              <td>
                <b>{r.comp}</b>
              </td>
              {r.cells.map((v, i) => (
                <td key={i} className={`dg-cover dg-cover-${v}`} title={`${d.coverage.dimensions[i]}: ${v}`}>
                  {COVER_MARK[v]}
                </td>
              ))}
              <td className="dg-small">{r.note}</td>
            </tr>
          ))}
        </Table>
        <p className="dg-small dg-muted">✓ recorded · ~ partial · ? missing · — not applicable</p>
      </Section>

      <Section title="Telemetry gaps" sub="These are limits in the record; missing telemetry does not prove that the action did not happen.">
        {d.gaps.length === 0 ? (
          <p className="dg-small dg-muted">No gap: every record this view reads is in the run folder.</p>
        ) : (
          <div className="dg-gap-grid">
            {d.gaps.map((g, i) => (
              <details className="dg-gap" key={i}>
                <summary>
                  <Badge tone={g.cat === 'notverified' ? 'warn' : 'neutral'}>{g.cat === 'notverified' ? 'Not verified' : 'Not recorded'}</Badge>
                  <b>{g.area}</b>
                </summary>
                <p>{g.text}</p>
                <small>Source: {g.source}</small>
              </details>
            ))}
          </div>
        )}
      </Section>

      <section className="dg-section">
        <Fold className="dg-events" summary={`Complete recorded event sequence · ${d.timeline_total} events${d.timeline.length < d.timeline_total ? ` (first ${d.timeline.length} shown)` : ''}`}>
          {() => (
            <Table
              wide
              head={
                <tr>
                  <th>#</th>
                  <th>Time (UTC)</th>
                  <th>Who</th>
                  <th>Kind</th>
                  <th>Status</th>
                  <th>Detail</th>
                </tr>
              }
            >
              {d.timeline.map((t) => (
                <tr key={t.n}>
                  <td className="dg-mono">{t.n}</td>
                  <td>{fmtTime(t.at)}</td>
                  <td>
                    <b>{t.who ?? '—'}</b>
                  </td>
                  <td>{t.kind}</td>
                  <td>{t.status ?? '—'}</td>
                  <td className="dg-small">{t.detail ?? ''}</td>
                </tr>
              ))}
            </Table>
          )}
        </Fold>
      </section>

      <Fold className="dg-section dg-raw" summary="Raw structured record · the whole diagnostic record of this run">
        {() => (
          <div className="dg-panel">
            <div className="dg-small dg-muted">{d.schema} · read from the run folder and the tasks table · prompts and replies are never included</div>
            <pre>{JSON.stringify(d, null, 2)}</pre>
          </div>
        )}
      </Fold>

      <Dives d={d} />
    </>
  )
}

const rank = (s: string): number => ({ high: 0, medium: 1, low: 2, info: 3 })[s] ?? 9

function Dive({ title, sub, children }: { title: string; sub: string; children: () => ReactElement }): ReactElement {
  return (
    <Fold
      className="dg-dive"
      summary={
        <>
          <span>
            <b>{title}</b>
            <small>{sub}</small>
          </span>
          <span className="dg-dive-open">Open details</span>
        </>
      }
    >
      {() => <div className="dg-dive-body">{children()}</div>}
    </Fold>
  )
}

function Dives({ d }: { d: RunDiagnostic }): ReactElement {
  return (
    <>
      <Dive title="Checks and component behavior" sub="The done-when items, the verification counts, and expected vs recorded behavior.">
        {() => (
          <>
            {d.verification && (
              <dl className="dg-kv">
                {Object.entries(d.verification).map(([key, v]) => (
                  <div className="dg-kv-row" key={key}>
                    <dt>{key.replace(/_/g, ' ')}</dt>
                    <dd>{String(v)}</dd>
                  </div>
                ))}
              </dl>
            )}
            {d.done_when.length ? (
              <Table head={<tr><th>Item</th><th>Done when</th><th>Result</th></tr>}>
                {d.done_when.map((x, i) => (
                  <tr key={i}>
                    <td className="dg-mono">{String(x.item ?? i + 1)}</td>
                    <td>{x.criterion}</td>
                    <td>
                      <Badge tone={x.pass === true ? 'ok' : x.pass === false ? 'bad' : 'info'}>{x.pass === true ? 'Passed' : x.pass === false ? 'Not passed' : 'Not recorded'}</Badge>
                    </td>
                  </tr>
                ))}
              </Table>
            ) : (
              <p className="dg-small dg-muted">No done-when item is recorded.</p>
            )}
          </>
        )}
      </Dive>
      <Dive title="Every model call" sub="Provider, model, timing, usage, cost and outcome for each call. Prompts and replies are not read.">
        {() => (
          <>
            <p className="dg-small dg-muted">A dash means the saved record did not contain the value.</p>
            <Table
              wide
              head={
                <tr>
                  <th>#</th>
                  <th>Time</th>
                  <th>Function / step</th>
                  <th>Provider / model</th>
                  <th>Outcome</th>
                  <th className="n">Tokens in / out</th>
                  <th className="n">Cost</th>
                  <th className="n">Seconds</th>
                </tr>
              }
            >
              {d.model_calls.map((m) => (
                <tr key={m.n}>
                  <td className="dg-mono">{m.n}</td>
                  <td>{fmtTime(m.at)}</td>
                  <td>
                    <b>{m.fn ?? '—'}</b>
                    <div className="dg-small dg-muted">
                      {m.step ?? '—'} · {m.purpose ?? '—'}
                    </div>
                  </td>
                  <td>
                    {m.provider ?? '—'} · {m.model ?? '—'}
                  </td>
                  <td>{m.ok ? 'Completed' : `Incomplete${m.detail ? ': ' + m.detail : ''}`}</td>
                  <td className="n">
                    {fmtN(m.tokens_in)} / {fmtN(m.tokens_out)}
                  </td>
                  <td className="n">{fmtUsd(m.usd, 4)}</td>
                  <td className="n">{m.seconds == null ? '—' : m.seconds.toFixed(1)}</td>
                </tr>
              ))}
            </Table>
          </>
        )}
      </Dive>
      <Dive title="Artifacts and their lifecycle" sub="Created outputs, which work item made them, delivery, and planned outputs with no recorded file.">
        {() => (
          <>
            {d.artifacts.length ? (
              <Table head={<tr><th>Artifact</th><th>Work items</th><th>Lifecycle</th><th>Time</th></tr>}>
                {d.artifacts.map((a, i) => (
                  <tr key={i}>
                    <td>
                      <b>{a.name}</b>
                      <div className="dg-small dg-muted dg-mono">{a.file ?? '—'}</div>
                    </td>
                    <td>{a.workflows.join(', ') || '—'}</td>
                    <td>{a.lifecycle.join(' → ')}</td>
                    <td>{fmtDate(a.time)}</td>
                  </tr>
                ))}
              </Table>
            ) : (
              <p className="dg-small dg-muted">No artifact is recorded.</p>
            )}
            {d.missing_artifacts.length > 0 && (
              <p className="dg-small">
                <b>Planned but not recorded:</b> {d.missing_artifacts.map((m) => `${m.name} (${m.workflow})`).join(', ')}
              </p>
            )}
          </>
        )}
      </Dive>
      <Dive title="Cost and time breakdown" sub="Recorded time, model calls, tokens and cost by stage and by step.">
        {() => (
          <>
            <Table head={<tr><th>Stage</th><th className="n">Calls</th><th className="n">Model time</th><th className="n">Tokens in / out</th><th className="n">Cost</th></tr>}>
              {d.stages.map((s) => (
                <tr key={s.id}>
                  <td>
                    <b>{s.label}</b>
                  </td>
                  <td className="n">{s.calls}</td>
                  <td className="n">{fmtDur(s.seconds)}</td>
                  <td className="n">
                    {fmtN(s.tokens_in)} / {fmtN(s.tokens_out)}
                  </td>
                  <td className="n">{fmtUsd(s.usd)}</td>
                </tr>
              ))}
            </Table>
            {d.timing.by_step.length > 0 && (
              <Table head={<tr><th>Step (timing record)</th><th className="n">Seconds</th><th className="n">Calls</th></tr>}>
                {d.timing.by_step.map((s, i) => (
                  <tr key={i}>
                    <td>{s.name ?? '—'}</td>
                    <td className="n">{fmtDur(s.seconds ?? null)}</td>
                    <td className="n">{s.calls ?? '—'}</td>
                  </tr>
                ))}
              </Table>
            )}
            <p className="dg-small dg-muted">
              Wall time {fmtDur(d.totals.wall_seconds)} · model time {fmtDur(d.totals.inference_seconds)} · checks {fmtDur(d.totals.checks_seconds)} · waiting for you{' '}
              {fmtDur(d.totals.requester_wait_seconds)}
            </p>
          </>
        )}
      </Dive>
      <Dive title="Work items in detail" sub="Each registered work item: purpose, outputs, dependencies and its completion check.">
        {() => (
          <div className="dg-stage-list">
            {d.workflows.map((w) => (
              <div className="dg-card" key={w.id}>
                <b>
                  {w.id} · {w.name}
                </b>{' '}
                <Badge tone={w.status === 'done' ? 'ok' : w.status === 'failed' ? 'bad' : 'warn'}>{w.status ?? 'not recorded'}</Badge>
                <dl className="dg-kv">
                  <dt>Purpose</dt>
                  <dd>{w.purpose ?? 'Not recorded'}</dd>
                  <dt>Outputs</dt>
                  <dd>{w.outputs.join(', ') || 'None listed'}</dd>
                  <dt>Depends on</dt>
                  <dd>{w.dependencies.join(', ') || 'Nothing'}</dd>
                  <dt>Completion check</dt>
                  <dd>{w.completion_check ?? 'Not recorded'}</dd>
                </dl>
              </div>
            ))}
            {d.workflows.length === 0 && <p className="dg-small dg-muted">No work item is recorded.</p>}
          </div>
        )}
      </Dive>
    </>
  )
}
