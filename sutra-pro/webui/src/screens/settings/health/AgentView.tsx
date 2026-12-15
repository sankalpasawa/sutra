import type { ReactElement } from 'react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Finding, RunDiagnostic } from '../../../api/diagnostics'
import { systemHealthRoute } from '../../../lib/routes'
import { Badge, KindBadge, LifeCell, NOT_RECORDED, Table, VerifyBadge, fmtDate, list, orNot } from './parts'
import { ArtifactsDive, CallsDive, ChecksDive, CostTimeDive, IssuesDive, TimelineDive } from './Dives'

/** The records a J2 run normally leaves, in plain words, for "Record coverage". */
const RECORDS: [string, string][] = [
  ['events.jsonl', 'run events and model usage'],
  ['trace.jsonl', 'turn-by-turn trace'],
  ['calls.jsonl', 'model-call ledger'],
  ['chat.jsonl', 'agent messages'],
  ['workflows.json', 'planned work items'],
  ['receipts.jsonl', 'build check receipts'],
  ['audits.json', 'audit results'],
  ['conditions.json', 'result conditions'],
  ['artifacts.json', 'artifact register'],
  ['workflow_artifacts.jsonl', 'file writes'],
  ['timing.json', 'timing'],
  ['summary.json', 'run summary and budget'],
]

/** Agent diagnostics (D683): one run's recorded event sequence and the evidence behind every finding. Reads only. */
export function AgentView({ data }: { data: RunDiagnostic }): ReactElement {
  const c = data.counts
  const present = new Set(data.sources.present)
  const have = RECORDS.filter(([f]) => present.has(f))
  const lack = RECORDS.filter(([f]) => !present.has(f))
  const [rawOpen, setRawOpen] = useState(false)

  return (
    <>
      <section className="agent-summary">
        <div>
          <span className="eyebrow">For agents · forensic run inspection</span>
          <h2>Trace what happened, verify what should have happened</h2>
          <p>
            The saved record is broken out into stages, turns, every model call, messages, work items, file receipts, checks, audit results,
            evidence, and gaps. Open a section for detail or download the structured record.
          </p>
          <div className="agent-run-line">
            <b>{data.project}</b>
            <span>·</span>
            <span className="mono">{data.runId}</span>
            <span>·</span>
            <span>{fmtDate(data.startedAt)}</span>
            <Badge tone={data.tone}>{data.statusLabel}</Badge>
          </div>
          {data.outcome && <p className="small">Recorded outcome: {data.outcome}</p>}
        </div>
        <button type="button" className="btn primary" onClick={() => download(data)}>
          Download full diagnostic JSON
        </button>
      </section>

      <div className="an-grid agent-metrics">
        <Card label="Stages / turns" big={`${c.stages ?? 0} / ${c.turns ?? 0}`} note="Recorded run movement" />
        <Card label="Work items" big={String(c.workflows ?? 0)} note={`${c.workflows_done ?? 0} finished · ${c.workflows_not_done ?? 0} not finished`} />
        <Card label="Model calls / messages" big={`${c.calls ?? 0} / ${c.messages ?? 0}`} note={c.calls_failed ? `${c.calls_failed} did not finish` : 'From the saved run record'} />
        <Card label="Checks / record gaps" big={`${c.checks ?? 0} / ${c.gaps ?? 0}`} note="Expected vs observed · missing evidence" />
      </div>

      <section className="an-section" aria-labelledby="an-findings">
        <div className="an-section-head">
          <div>
            <h2 id="an-findings">Detected findings</h2>
            <p className="small">
              Rules compare expected behavior with recorded results. Confirmed findings, recovered attempts and missing evidence are kept separate;
              where the evidence is missing the finding says it could not be confirmed. Each finding has a stable fingerprint, so the same issue in
              other runs is grouped with it.
            </p>
          </div>
        </div>
        <div className="agent-finding-list">
          {data.findings.length ? (
            data.findings.map((f) => <FindingCard key={f.fingerprint} f={f} />)
          ) : (
            <p className="small muted">No findings: the rules found nothing to report in this run’s records.</p>
          )}
        </div>
      </section>

      <section className="an-section" aria-labelledby="an-coverage">
        <div className="an-section-head">
          <div>
            <h2 id="an-coverage">Record coverage</h2>
            <p className="small">These views show only what this run saved on this computer. They do not watch the run live beyond a refresh every 30 seconds.</p>
          </div>
        </div>
        <div className="an-grid two">
          <div className="an-card">
            <span className="small muted">Available in this run</span>
            <b>{have.length ? have.map(([, w]) => w).join(', ') : 'None of the usual records.'}</b>
          </div>
          <div className="an-card">
            <span className="small muted">Not available here</span>
            <b>{lack.length ? lack.map(([, w]) => w).join(', ') : 'Every usual record is present.'}</b>
          </div>
        </div>
      </section>

      <section className="an-section" aria-labelledby="an-stages">
        <div className="an-section-head">
          <div>
            <h2 id="an-stages">Execution path and stage scrutiny</h2>
            <p className="small">Expand any stage to inspect expectation, observation, deviation, source, and evidence.</p>
          </div>
        </div>
        <div className="agent-stage-list">
          {data.stages.map((s) => (
            <details className="agent-stage" key={s.id}>
              <summary>
                <span className="agent-stage-id">{s.id}</span>
                <b>{s.label}</b>
                <VerifyBadge v={s.verify} />
                <small>
                  {s.turns} {s.turns === 1 ? 'turn' : 'turns'}
                </small>
              </summary>
              <div className="agent-stage-body">
                <div>
                  <b>Expected</b>
                  <p>{s.expected}</p>
                </div>
                <div>
                  <b>Observed</b>
                  <p>{orNot(s.observed)}</p>
                </div>
                {s.finding && (
                  <div>
                    <b>Finding</b>
                    <p>{s.finding}</p>
                  </div>
                )}
                <dl className="kv">
                  <dt>Source</dt>
                  <dd>{s.source}</dd>
                  <dt>Functions</dt>
                  <dd>{list(s.functions)}</dd>
                  <dt>Model calls</dt>
                  <dd>{s.calls}</dd>
                  <dt>Evidence</dt>
                  <dd>{list(s.evidence)}</dd>
                  <dt>Start / end</dt>
                  <dd>
                    {fmtDate(s.start)} / {fmtDate(s.end)}
                  </dd>
                </dl>
              </div>
            </details>
          ))}
        </div>
      </section>

      <section className="an-section" aria-labelledby="an-checks">
        <div className="an-section-head">
          <div>
            <h2 id="an-checks">Rule checks</h2>
            <p className="small">Each check keeps expected behavior beside the recorded result: build receipts, result conditions and the last audit.</p>
          </div>
        </div>
        <Table
          wide
          cols={5}
          empty="This run recorded no checks."
          head={
            <tr>
              <th>Component / check</th>
              <th>Result</th>
              <th>Expected</th>
              <th>Observed</th>
              <th>Evidence refs</th>
            </tr>
          }
        >
          {data.checks.map((k, i) => (
            <tr key={i}>
              <td>
                <b>{k.component}</b>
                <div className="small muted">{k.check}</div>
              </td>
              <td>
                <VerifyBadge v={k.result} />
                {k.retried && <div className="small muted">passed after {k.attempts} attempts</div>}
              </td>
              <td>{orNot(k.expected)}</td>
              <td>{orNot(k.observed)}</td>
              <td className="small">{list(k.evidence)}</td>
            </tr>
          ))}
        </Table>
      </section>

      <section className="an-section" aria-labelledby="an-evcov">
        <div className="an-section-head">
          <div>
            <h2 id="an-evcov">Evidence coverage</h2>
            <p className="small">Quickly spot missing or partial telemetry before trusting a conclusion.</p>
          </div>
        </div>
        <Table
          cols={data.coverage.dimensions.length + 2}
          empty="No stages recorded."
          head={
            <tr>
              <th>Component</th>
              {data.coverage.dimensions.map((d) => (
                <th key={d} className="cover">
                  {d}
                </th>
              ))}
              <th>Coverage note</th>
            </tr>
          }
        >
          {data.coverage.rows.map((r) => (
            <tr key={r.component}>
              <td>
                <b>{r.component}</b>
              </td>
              {r.cells.map((v, i) => (
                <td key={i} className="cover">
                  <LifeCell v={v} what={`${r.component} · ${data.coverage.dimensions[i]}`} />
                </td>
              ))}
              <td className="small">{r.note}</td>
            </tr>
          ))}
        </Table>
        <p className="small muted">✓ recorded · ~ partial · ? missing · — not applicable</p>
      </section>

      <section className="an-section" aria-labelledby="an-gaps">
        <div className="an-section-head">
          <div>
            <h2 id="an-gaps">Telemetry gaps</h2>
            <p className="small">These are limits in the record; missing telemetry does not prove that the action did not happen.</p>
          </div>
        </div>
        {data.gaps.length ? (
          <div className="gap-grid">
            {data.gaps.map((g, i) => (
              <details className="gap-card" key={i}>
                <summary>
                  <Badge tone={g.category === 'notverified' ? 'warn' : 'neutral'}>{g.category === 'notverified' ? 'Not verified' : 'Not recorded'}</Badge>
                  <b>{g.area}</b>
                </summary>
                <p>{g.detail}</p>
                <small>Source: {g.evidence}</small>
              </details>
            ))}
          </div>
        ) : (
          <p className="small muted">No gaps were found in this run’s records.</p>
        )}
      </section>

      <section className="an-section">
        <details className="agent-events">
          <summary>Complete recorded turn sequence · {data.turns.length} turns</summary>
          <Table
            wide
            cols={7}
            empty="No turns were recorded."
            head={
              <tr>
                <th>Turn</th>
                <th>Start (UTC)</th>
                <th>Function / step</th>
                <th>Kind</th>
                <th>Result</th>
                <th>Sequence</th>
                <th>Calls</th>
              </tr>
            }
          >
            {data.turns.map((t) => (
              <tr key={t.turn}>
                <td className="mono">{t.turn}</td>
                <td>{fmtDate(t.start)}</td>
                <td>
                  <b>{t.function}</b>
                  <div className="small muted">{t.stepLabel || t.kind}</div>
                </td>
                <td>{t.kind}</td>
                <td>{t.result ?? NOT_RECORDED}</td>
                <td className="mono">
                  {t.seqStart ?? '—'}–{t.seqEnd ?? '—'}
                </td>
                <td>{list(t.calls, '—')}</td>
              </tr>
            ))}
          </Table>
        </details>
      </section>

      <details className="an-section agent-raw" onToggle={(e) => e.currentTarget.open && setRawOpen(true)}>
        <summary>Raw structured record · includes full source records</summary>
        {rawOpen && (
          <div className="agent-panel">
            <div className="small muted">{`${data.raw && typeof data.raw === 'object' ? (data.raw as { schema?: string }).schema ?? '' : ''} · read from this run's files · read only`}</div>
            <pre>{JSON.stringify(data.raw, null, 2)}</pre>
          </div>
        )}
      </details>

      <ChecksDive data={data} />
      <TimelineDive data={data} />
      <CallsDive data={data} />
      <ArtifactsDive data={data} />
      <IssuesDive data={data} />
      <CostTimeDive data={data} />

      {data.sources.stderrTail.length > 0 && (
        <section className="an-section">
          <details className="agent-events">
            <summary>Last lines of the run's error log · run.stderr.log</summary>
            <div className="agent-panel">
              <pre>{data.sources.stderrTail.join('\n')}</pre>
            </div>
          </details>
        </section>
      )}
    </>
  )
}

function Card({ label, big, note }: { label: string; big: string; note: string }): ReactElement {
  return (
    <div className="an-card">
      <span className="small muted">{label}</span>
      <b className="big">{big}</b>
      <span className="small">{note}</span>
    </div>
  )
}

function FindingCard({ f }: { f: Finding }): ReactElement {
  return (
    <details className="agent-finding">
      <summary>
        <span>
          <b>{f.title}</b>
          <small>
            {f.fingerprint} · {f.confidence}
          </small>
        </span>
        <KindBadge kind={f.kind} />
      </summary>
      <div className="agent-finding-body">
        <dl className="kv">
          <dt>Expected</dt>
          <dd>{orNot(f.expected)}</dd>
          <dt>Recorded</dt>
          <dd>{orNot(f.actual)}</dd>
          <dt>Cause</dt>
          <dd>{f.cause || 'The record does not show a cause.'}</dd>
          <dt>Downstream effect</dt>
          <dd>{orNot(f.effect)}</dd>
          <dt>Stage / work</dt>
          <dd>
            {orNot(f.stage)} · {list(f.workflows, 'No work item named')}
          </dd>
          <dt>Turns</dt>
          <dd>{list(f.turns)}</dd>
          <dt>Model calls</dt>
          <dd>{list(f.calls)}</dd>
          <dt>Files</dt>
          <dd>{list(f.files, 'Not identified')}</dd>
          <dt>Evidence refs</dt>
          <dd>{f.evidence.length ? f.evidence.join(' · ') : NOT_RECORDED}</dd>
          {f.related.length > 0 && (
            <>
              <dt>Related findings</dt>
              <dd>{f.related.join(', ')}</dd>
            </>
          )}
          {f.affected.length > 0 && (
            <>
              <dt>Affected ({f.affected.length})</dt>
              <dd>
                <ul className="agent-affected">
                  {f.affected.map((a, i) => (
                    <li key={`${a.id}-${i}`}>
                      <b>{a.label}</b>
                      {a.detail && <small>{a.detail}</small>}
                      {a.downstream.length > 0 && <small>Depends on it: {a.downstream.join(', ')}</small>}
                      <small>Evidence: {list(a.evidence)}</small>
                    </li>
                  ))}
                </ul>
              </dd>
            </>
          )}
          {f.otherRuns.length > 0 && (
            <>
              <dt>Also seen in</dt>
              <dd>
                <ul className="agent-affected">
                  {f.otherRuns.map((r) => (
                    <li key={`${r.deptId}/${r.runId}`}>
                      <Link to={systemHealthRoute({ view: 'agent', dept: r.deptId, run: r.runId })}>
                        {r.project} · {fmtDate(r.startedAt)}
                      </Link>
                      <small>Evidence: {list(r.evidence)}</small>
                    </li>
                  ))}
                </ul>
              </dd>
            </>
          )}
        </dl>
      </div>
    </details>
  )
}

/** The reading as the server sent it, saved as a file in the browser: no endpoint, no write anywhere else. */
function download(data: RunDiagnostic): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data.raw, null, 2)], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `${data.runId || 'run'}-full-diagnostics.json`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

