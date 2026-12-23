import { useState } from 'react'
import type { ReactElement } from 'react'
import type { RunDiagnostic } from '../../../api/diagnostics'
import { saveBlob } from '../../../api/logs'
import { Badge, Card, Section, Table, cap, fmtDur, fmtM, fmtUsd, jsonBlob } from './parts'

const rank = (s: string): number => ({ high: 0, medium: 1, low: 2, info: 3 })[s] ?? 9

/** Workflow Intelligence of one run: open findings and what recovered, time, tokens and cost against the cap, the root cause, the model
 *  each work item planned and used (an off-plan model is flagged), and the cost per model. Shown in Agent diagnostics and as a tab of the
 *  run summary. */
export function WorkflowIntelligence({ d, fileBase, onOpenTab }: { d: RunDiagnostic; fileBase: string; onOpenTab?: (tab: string) => void }): ReactElement {
  const [all, setAll] = useState(false)
  const shown = all ? d.workflows : d.workflows.slice(0, 12)
  const c = d.finding_counts
  const k = d.kpis
  const root = d.findings.filter((f) => f.kind === 'confirmed').sort((a, b) => rank(a.severity) - rank(b.severity))[0]
  const intelligence = {
    run: d.run,
    kpis: k,
    finding_counts: c,
    workflow_models: d.workflows,
    models: d.models,
  }
  return (
    <Section
      className="dg-wi"
      title="Workflow Intelligence"
      sub="Open findings and what recovered, time, tokens and cost, and the model each work item planned and used."
      actions={
        <>
          <button type="button" className="btn primary dg-sm" onClick={() => saveBlob(jsonBlob(intelligence), `workflow-intelligence-${fileBase}.json`)}>
            Download Workflow Intelligence JSON
          </button>
          {onOpenTab && (
            <button type="button" className="btn dg-sm" onClick={() => onOpenTab('intelligence')}>
              Open the tab →
            </button>
          )}
        </>
      }
    >
      <div className="dg-grid dg-agent-metrics">
        <Card label="Open → recovered" value={`${c.confirmed} → ${c.recovered}`} sub={`${c.unknown} need evidence`} />
        <Card label="Time" value={fmtDur(k.wall_seconds)} sub={`${fmtDur(d.totals.inference_seconds)} of model time`} />
        <Card label="Tokens" value={fmtM(k.tokens_total)} sub={`${fmtM(k.tokens_in)} in · ${fmtM(k.tokens_out)} out`} />
        <Card
          label="Cost"
          value={fmtUsd(k.cost_usd)}
          sub={k.cost_cap_usd != null ? `${k.cost_pct_of_cap ?? '—'}% of ${fmtUsd(k.cost_cap_usd)} cap` : 'No cap recorded'}
        />
      </div>
      <p className="dg-small dg-root">
        <b>Root cause:</b> {root ? root.title : 'none confirmed in the record'}
      </p>
      {d.workflows.length > 0 ? (
        <Table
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
          {shown.map((w) => (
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
                {fmtM(w.tokens_in)} / {fmtM(w.tokens_out)}
              </td>
              <td className="n">{fmtUsd(w.usd)}</td>
              <td className="n">{w.retries ?? '—'}</td>
            </tr>
          ))}
        </Table>
      ) : null}
      {d.workflows.length > 12 && (
        <button type="button" className="dg-rs-link" onClick={() => setAll(!all)}>
          {all ? 'Show the first 12 work items' : `Show all ${d.workflows.length} work items`}
        </button>
      )}
      {d.workflows.length === 0 && <p className="dg-small dg-muted">No work item is recorded for this run.</p>}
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
                {fmtM(m.tokens_in)} / {fmtM(m.tokens_out)}
              </td>
              <td className="n">{fmtUsd(m.usd)}</td>
              <td className="n">{m.share_of_cost_pct == null ? '—' : `${m.share_of_cost_pct}%`}</td>
            </tr>
          ))}
        </Table>
      )}
    </Section>
  )
}
