import type { ReactElement } from 'react'
import type { RunDiagnostic } from '../../../api/diagnostics'
import { Badge, Dive, KindBadge, LifeCell, NOT_RECORDED, Table, VerifyBadge, fmtDate, fmtDur, fmtK, fmtN, fmtTime, fmtUsd, list, orNot } from './parts'

/** The six "Open details" sections at the foot of Agent diagnostics (D683), each drawn only once opened. Every value is the run's own. */

const LIFE_COLS = [
  ['planned', 'Planned', 'The plan or a workflow lists it'],
  ['made', 'Made', 'A recorded write created it'],
  ['checked', 'Checked', "Its workflow's build checks passed"],
  ['used', 'Used', 'A workflow that depends on it finished'],
  ['delivered', 'Delivered', 'A deliverable, and the run ended done'],
] as const

/** Checks and component behavior: model assignment, the plan's workflows and their dependencies, the audit. */
export function ChecksDive({ data }: { data: RunDiagnostic }): ReactElement {
  return (
    <Dive title="Checks and component behavior" description="Expected vs recorded behavior, model assignment, and plan decisions.">
      {() => (
        <>
          <div>
            <h3>Model assignment</h3>
            <p className="small muted">
              Assigned for the run: <b>{data.models.assigned ?? NOT_RECORDED}</b>
              {data.models.assignedSource ? ` (from ${data.models.assignedSource})` : ''}. No per-agent assignment is recorded, so a model that
              differs is shown, not judged.
            </p>
            <Table
              cols={3}
              empty="No model calls were recorded."
              head={
                <tr>
                  <th>Agent</th>
                  <th>Models called</th>
                  <th>Against the run's model</th>
                </tr>
              }
            >
              {data.models.byFunction.map((m) => (
                <tr key={m.function}>
                  <td>
                    <b>{m.function}</b>
                  </td>
                  <td>{m.models.map((x) => `${x.model} (${x.calls})`).join(', ')}</td>
                  <td>{m.matchesAssigned == null ? <Badge tone="neutral">Cannot compare</Badge> : m.matchesAssigned ? <Badge tone="ok">Same</Badge> : <Badge tone="info">Differs</Badge>}</td>
                </tr>
              ))}
            </Table>
          </div>
          <div>
            <h3>Workflows and their dependencies</h3>
            {data.deliverables?.plan && <p className="small muted">Plan: {data.deliverables.plan}</p>}
            {data.deliverables && data.deliverables.planFaults.length > 0 && <p className="small">Plan faults: {data.deliverables.planFaults.join('; ')}</p>}
            <Table
              wide
              cols={7}
              empty="No workflows were registered in this run."
              head={
                <tr>
                  <th>Workflow</th>
                  <th>Status</th>
                  <th>Depends on</th>
                  <th>Needed by</th>
                  <th>Outputs</th>
                  <th className="n">Calls / retries</th>
                  <th>Completion check</th>
                </tr>
              }
            >
              {data.workflows.map((w) => (
                <tr key={w.id}>
                  <td>
                    <b>
                      {w.id} {w.name}
                    </b>
                    {w.purpose && <div className="small muted">{w.purpose}</div>}
                  </td>
                  <td>
                    <Badge tone={w.status === 'done' ? 'ok' : w.status === 'failed' ? 'bad' : w.status ? 'warn' : 'neutral'}>{w.status ?? w.stepStatus ?? NOT_RECORDED}</Badge>
                  </td>
                  <td>{list(w.dependencies, '—')}</td>
                  <td>{list(w.dependents, '—')}</td>
                  <td className="small">{list(w.outputs, '—')}</td>
                  <td className="n">
                    {w.callsUsed ?? '—'} / {w.retriesUsed ?? '—'}
                  </td>
                  <td className="small">{orNot(w.completionCheck)}</td>
                </tr>
              ))}
            </Table>
          </div>
          <div>
            <h3>Stage behavior</h3>
            <Table
              cols={4}
              empty="No stages."
              head={
                <tr>
                  <th>Stage</th>
                  <th>Result</th>
                  <th>Expected</th>
                  <th>Observed</th>
                </tr>
              }
            >
              {data.stages.map((s) => (
                <tr key={s.id}>
                  <td>
                    <b>
                      {s.id} {s.label}
                    </b>
                  </td>
                  <td>
                    <VerifyBadge v={s.verify} />
                  </td>
                  <td className="small">{s.expected}</td>
                  <td className="small">
                    {s.observed}
                    {s.finding ? ` ${s.finding}` : ''}
                  </td>
                </tr>
              ))}
            </Table>
          </div>
        </>
      )}
    </Dive>
  )
}

/** Timeline and handoffs: every recorded trace event in order, then each turn and who it passed to. */
export function TimelineDive({ data }: { data: RunDiagnostic }): ReactElement {
  return (
    <Dive title="Timeline and handoffs" description="Recorded events, turns, ordering, and transitions between stages.">
      {() => (
        <>
          <div>
            <h3>Turns and handoffs</h3>
            <Table
              wide
              cols={6}
              empty="No turns were recorded."
              head={
                <tr>
                  <th>#</th>
                  <th>What happened</th>
                  <th>When (UTC)</th>
                  <th>Took</th>
                  <th>Result</th>
                  <th>Then</th>
                </tr>
              }
            >
              {data.turns.map((t) => {
                const took = t.start && t.end ? (Date.parse(t.end) - Date.parse(t.start)) / 1000 : null
                return (
                  <tr key={t.turn}>
                    <td className="mono">{t.turn}</td>
                    <td>
                      <b>{t.stepLabel || t.kind}</b>
                      <div className="small muted">
                        {t.function}
                        {t.cycle != null ? ` · cycle ${t.cycle}` : ''}
                      </div>
                    </td>
                    <td>{fmtTime(t.start)}</td>
                    <td>{fmtDur(took)}</td>
                    <td>
                      <Badge tone={t.result === 'ok' ? 'ok' : t.result === 'error' ? 'bad' : t.result ? 'warn' : 'neutral'}>{t.result ?? NOT_RECORDED}</Badge>
                    </td>
                    <td className="small">{t.next ? `Passed to ${t.next}` : t.end ? '—' : 'No end recorded'}</td>
                  </tr>
                )
              })}
            </Table>
          </div>
          <div>
            <h3>Recorded event sequence · {data.events.length} events</h3>
            <Table
              wide
              cols={4}
              empty="No trace events were recorded."
              head={
                <tr>
                  <th className="n">Seq</th>
                  <th>When (UTC)</th>
                  <th>Event</th>
                  <th>Detail</th>
                </tr>
              }
            >
              {data.events.map((e, i) => (
                <tr key={`${e.seq ?? 'x'}-${i}`}>
                  <td className="n mono">{e.seq ?? '—'}</td>
                  <td>{fmtTime(e.at)}</td>
                  <td className="mono small">{e.type}</td>
                  <td className="small">{e.summary}</td>
                </tr>
              ))}
            </Table>
            {data.counts.records_saved ? <p className="small muted">{data.counts.records_saved} “record saved” events are counted, not listed.</p> : null}
          </div>
        </>
      )}
    </Dive>
  )
}

export function CallsDive({ data }: { data: RunDiagnostic }): ReactElement {
  return (
    <Dive title="Every model call" description="Provider, assigned model, timing, usage, cost, outcome, and available source references for each call.">
      {() => (
        <>
          <p className="small muted">Text usage is shown as input / output tokens. A missing value means the saved record did not contain it. Prompts and replies are not shown here.</p>
          <Table
            wide
            cols={8}
            empty="No model calls were recorded."
            head={
              <tr>
                <th>#</th>
                <th>When (UTC)</th>
                <th>Function / step</th>
                <th>Provider / model</th>
                <th>Outcome</th>
                <th className="n">Input / output</th>
                <th className="n">Time · cost</th>
                <th>Source reference</th>
              </tr>
            }
          >
            {data.calls.map((c) => (
              <tr key={c.n}>
                <td className="mono">{c.n}</td>
                <td>{fmtTime(c.at)}</td>
                <td>
                  <b>{orNot(c.function)}</b>
                  <div className="small muted">
                    {c.step || '—'} · {c.purpose || '—'}
                  </div>
                </td>
                <td>
                  {c.provider ?? '—'} · {c.model ?? NOT_RECORDED}
                </td>
                <td>
                  {c.ok ? <Badge tone="ok">Completed</Badge> : <Badge tone="warn">Did not finish</Badge>}
                  {c.detail && <div className="small muted">{c.detail}</div>}
                </td>
                <td className="n">
                  {fmtN(c.tokensIn)} / {fmtN(c.tokensOut)}
                </td>
                <td className="n">
                  {fmtDur(c.seconds)} · {fmtUsd(c.usd, 4)}
                </td>
                <td className="mono small">
                  {c.ref ?? 'No call reference'}
                  <div className="muted">{c.evidence}</div>
                </td>
              </tr>
            ))}
          </Table>
        </>
      )}
    </Dive>
  )
}

export function ArtifactsDive({ data }: { data: RunDiagnostic }): ReactElement {
  return (
    <Dive title="Artifacts and their lifecycle" description="Expected files, created outputs, validation, handoff, and delivery status.">
      {() => (
        <>
          {data.deliverables && <p className="small muted">Deliverables planned: {list(data.deliverables.types, 'none recorded')}.</p>}
          <Table
            wide
            cols={4 + LIFE_COLS.length}
            empty="No artifacts or planned outputs were recorded."
            head={
              <tr>
                <th>File</th>
                <th>Made by</th>
                {LIFE_COLS.map(([k, l, tip]) => (
                  <th key={k} className="cover" title={tip}>
                    {l}
                  </th>
                ))}
                <th className="n">Versions · size</th>
                <th>Source</th>
              </tr>
            }
          >
            {data.artifacts.map((a, i) => (
              <tr key={`${a.file}-${i}`}>
                <td>
                  <b>{a.name}</b>
                  {a.deliverable && <span className="small muted"> · deliverable</span>}
                  {a.file && a.file !== a.name && <div className="small muted mono">{a.file}</div>}
                </td>
                <td className="small">{list(a.workflows, NOT_RECORDED)}</td>
                {LIFE_COLS.map(([k, l]) => (
                  <td key={k} className="cover">
                    <LifeCell v={a.life[k]} what={l} />
                  </td>
                ))}
                <td className="n small">
                  {a.versions} · {a.size != null ? `${(a.size / 1024).toFixed(1)} KB` : '—'}
                </td>
                <td className="small">{a.evidence}</td>
              </tr>
            ))}
          </Table>
          <p className="small muted">✓ yes · ~ yes, with a warning · ✗ no · ? no record either way · — not applicable</p>
        </>
      )}
    </Dive>
  )
}

export function IssuesDive({ data }: { data: RunDiagnostic }): ReactElement {
  return (
    <Dive title="Issues and missing evidence" description="Findings, impact, source references, and limits in the available record.">
      {() => (
        <>
          <Table
            wide
            cols={5}
            empty="No findings in this run."
            head={
              <tr>
                <th>Type</th>
                <th>What happened</th>
                <th>Cause</th>
                <th>What it affected</th>
                <th>Source</th>
              </tr>
            }
          >
            {data.findings.map((f) => (
              <tr key={f.fingerprint}>
                <td>
                  <KindBadge kind={f.kind} />
                </td>
                <td>
                  <b>{f.title}</b>
                  <div className="small muted">Where: {orNot(f.stage)}</div>
                </td>
                <td className="small">{f.cause || 'Not shown by the record'}</td>
                <td className="small">{orNot(f.effect)}</td>
                <td className="small">{list(f.evidence.slice(0, 6))}</td>
              </tr>
            ))}
          </Table>
          <Table
            cols={3}
            empty="No gaps in this run's records."
            head={
              <tr>
                <th>Not in the record</th>
                <th>What it means</th>
                <th>Source</th>
              </tr>
            }
          >
            {data.gaps.map((g, i) => (
              <tr key={i}>
                <td>
                  <b>{g.area}</b>
                </td>
                <td className="small">{g.detail}</td>
                <td className="small">{g.evidence}</td>
              </tr>
            ))}
          </Table>
        </>
      )}
    </Dive>
  )
}

export function CostTimeDive({ data }: { data: RunDiagnostic }): ReactElement {
  const t = data.timing
  const byFn = new Map<string, { calls: number; usd: number; tin: number; tout: number; s: number }>()
  for (const c of data.calls) {
    if (!c.ok) continue
    const k = c.function.startsWith('W-') ? 'builders' : c.function || NOT_RECORDED
    const v = byFn.get(k) ?? { calls: 0, usd: 0, tin: 0, tout: 0, s: 0 }
    v.calls += 1
    v.usd += c.usd ?? 0
    v.tin += c.tokensIn ?? 0
    v.tout += c.tokensOut ?? 0
    v.s += c.seconds ?? 0
    byFn.set(k, v)
  }
  const rows = [...byFn.entries()].sort((a, b) => b[1].usd - a[1].usd)
  return (
    <Dive title="Cost and time breakdown" description="Recorded time, model calls, tokens, and cost by stage or workflow.">
      {() => (
        <>
          <div className="an-grid">
            <div className="an-card">
              <span className="small muted">Total time</span>
              <b className="big">{fmtDur(data.wallSeconds)}</b>
              <span className="small">run start → end</span>
            </div>
            <div className="an-card">
              <span className="small muted">AI time</span>
              <b className="big">{fmtDur(data.cost.aiSeconds)}</b>
              <span className="small">sum over finished calls</span>
            </div>
            <div className="an-card">
              <span className="small muted">Tokens in / out</span>
              <b className="big">
                {fmtK(data.cost.tokensIn)} / {fmtK(data.cost.tokensOut)}
              </b>
              <span className="small">finished calls</span>
            </div>
            <div className="an-card">
              <span className="small muted">Recorded cost</span>
              <b className="big">{fmtUsd(data.cost.usd)}</b>
              <span className="small">{data.cost.usd == null ? 'no prices in the record' : 'from the usage events'}</span>
            </div>
          </div>
          <div>
            <h3>By agent</h3>
            <Table
              cols={5}
              empty="No finished model calls."
              head={
                <tr>
                  <th>Agent</th>
                  <th className="n">Calls</th>
                  <th className="n">AI time</th>
                  <th className="n">Tokens in / out</th>
                  <th className="n">Cost</th>
                </tr>
              }
            >
              {rows.map(([k, v]) => (
                <tr key={k}>
                  <td>
                    <b>{k}</b>
                  </td>
                  <td className="n">{v.calls}</td>
                  <td className="n">{fmtDur(v.s)}</td>
                  <td className="n">
                    {fmtK(v.tin)} / {fmtK(v.tout)}
                  </td>
                  <td className="n">{fmtUsd(v.usd)}</td>
                </tr>
              ))}
            </Table>
          </div>
          <div>
            <h3>Time by stage (timing.json)</h3>
            {t ? (
              <Table
                cols={3}
                empty="timing.json lists no stages."
                head={
                  <tr>
                    <th>Stage</th>
                    <th className="n">Time</th>
                    <th className="n">Calls</th>
                  </tr>
                }
              >
                {t.byStep.map((r) => (
                  <tr key={r.name}>
                    <td>{r.name}</td>
                    <td className="n">{fmtDur(r.seconds)}</td>
                    <td className="n">{r.calls ?? '—'}</td>
                  </tr>
                ))}
              </Table>
            ) : (
              <p className="small muted">This run has no timing.json, so time by stage was not recorded.</p>
            )}
            {t && (
              <p className="small muted">
                Automatic checks {fmtDur(t.checksSeconds)} · waiting for the person who asked {fmtDur(t.requesterWaitSeconds)} · run start {fmtDate(data.startedAt)}
              </p>
            )}
          </div>
        </>
      )}
    </Dive>
  )
}
