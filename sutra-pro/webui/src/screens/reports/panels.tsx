import { useState } from 'react'
import type { ReactElement } from 'react'
import type { Finding, ModelCall } from '../../api/diagnostics'
import { saveFile } from '../../lib/saveFile'
import { Button, LinkButton } from '../../components/ui/Button'
import { CopyButton } from '../../components/ui/CopyButton'
import { KeyValue, Wf } from '../../components/ui/lists'
import { Mark } from '../../components/ui/Mark'
import { SidePanel } from '../../components/ui/Page'
import { rawRoute, teamRoute } from '../../lib/routes'
import { Face } from '../../components/ui/Face'
import { modelName } from '../../lib/modelNames'
import { money, tokens } from '../../lib/money'
import { clockSeconds } from '../../lib/when'
import { capital, listed, several } from '../../lib/words'
import { toldOf } from './found'
import { agentsOf } from './agents'
import type { AgentRow } from './agents'
import { waitedFor } from './lanes'
import { PanelPart, percent } from './pieces'
import { CHECKED, SORT } from './recordRows'
import type { RecordRow } from './recordRows'
import { at, total } from './runModel'
import type { Run } from './runModel'
import { draftOf, findingTitle, FOUND, isFlow, minutes, providerName, stepOf, tag, took, WEIGHT, whoIs } from './words'
import { flowMark } from './WorkTab'

/** What stands open at the right of a report: one thing at a time. */
export type Open = { kind: 'finding'; finding: Finding } | { kind: 'makers' } | { kind: 'flow'; id: string } | { kind: 'agent'; key: string } | { kind: 'row'; row: RecordRow }

const raw = (run: Run, fn?: string): string => rawRoute({ team: run.d.run.team_id, run: run.d.run.run_id, fn })
const MOST = 40

/** A report to the makers of Sutra: you read it, and send it yourself if you want to. */
function Draft({ f, run }: { f: Finding; run: Run }): ReactElement {
  const text = draftOf(f, run.d)
  return (
    <PanelPart title="A report to the makers of Sutra">
      <p className="k-t13 k-m">Nothing is sent. Read it, take out what is private, and send it yourself.</p>
      <pre className="k-cd rr-draft" tabIndex={0}>{text}</pre>
      <div className="k-row rr-acts">
        <CopyButton label="report" value={text} className="btn" />
        <Button look="ghost" icon="download" onClick={() => saveFile(new Blob([text], { type: 'text/markdown' }), `sutra-report-${f.fingerprint}.md`)}>
          Save as a file
        </Button>
      </div>
    </PanelPart>
  )
}

function FindingPanel({ f, run, onClose, onCall }: { f: Finding; run: Run; onClose: () => void; onCall: (n: number) => void }): ReactElement {
  const found = FOUND[f.status]
  return (
    <SidePanel label="What was found" title="What was found" sign={<Mark state={found.mark} size={18} label={found.word} />} onClose={onClose}>
      <div>
        <h2 className="k-t16 k-wrap">{findingTitle(f)}</h2>
        <p className="k-t13 k-m">{toldOf(f, run).map((t) => t.text)[0] || f.impact}</p>
      </div>
      <PanelPart title="What was expected">
        <p className="k-t14 k-f2 k-wrap">{f.expected}</p>
      </PanelPart>
      <PanelPart title="What the record says">
        <p className="k-t14 k-f2 rr-pre">{f.actual}</p>
      </PanelPart>
      <PanelPart title="Facts">
        <KeyValue
          width={84}
          rows={[
            ['State', capital(found.word)],
            ['Weight', WEIGHT[f.severity]],
            ['Rule', f.rule.replaceAll('_', ' ')],
            isFlow(f.workflow) && ['Workflow', tag(f.workflow)],
            f.calls.length > 0 && [
              f.calls.length === 1 ? 'Call' : 'Calls',
              <span key="c" className="rr-nos">
                {f.calls.slice(0, 12).map((n) => (
                  <button key={n} type="button" className="k-lk blue" onClick={() => onCall(n)}>
                    {`no. ${n}`}
                  </button>
                ))}
                {f.calls.length > 12 && `and ${f.calls.length - 12} more`}
              </span>,
            ],
            f.files.length > 0 && ['Files', f.files.join(', ')],
            f.evidence.length > 0 && ['Read in', f.evidence.join('; ')],
          ]}
        />
      </PanelPart>
      {f.github && <Draft f={f} run={run} />}
    </SidePanel>
  )
}

function MakersPanel({ run, onClose }: { run: Run; onClose: () => void }): ReactElement {
  const all = run.d.findings.filter((f) => f.github)
  const [on, setOn] = useState(0)
  const f = all[on] ?? all[0]!
  return (
    <SidePanel label="For the makers of Sutra" title="For the makers of Sutra" onClose={onClose}>
      <ul className="rr-pick">
        {all.map((x, i) => (
          <li key={`${x.fingerprint}${i}`}>
            <button type="button" className={`k-mi${i === on ? ' on' : ''}`} aria-pressed={i === on} onClick={() => setOn(i)}>
              {findingTitle(x)}
            </button>
          </li>
        ))}
      </ul>
      <Draft f={f} run={run} />
    </SidePanel>
  )
}

function FlowPanel({ id, run, onClose }: { id: string; run: Run; onClose: () => void }): ReactElement | null {
  const w = run.d.workflows.find((x) => x.id === id)
  if (!w) return null
  const mine = run.d.model_calls.filter((c) => c.fn === id)
  const t = run.d.workflow_times[id]
  const wait = waitedFor(run, id)
  const m = flowMark(w, run.d.run.status)
  const seconds = total(mine.map((c) => c.seconds))
  const failed = (run.d.check_runs ?? []).filter((c) => c.workflow === id && c.pass === false)
  const files = run.d.artifacts.filter((a) => a.workflows.includes(id)).map((a) => a.name)
  const missing = run.d.missing_artifacts.filter((a) => a.workflow === id).map((a) => a.name)
  return (
    <SidePanel label={`${tag(id)} ${w.name}`} title={<Wf tag={tag(id)} name={w.name} />} sign={<Mark state={m.mark} size={18} label={m.word} />} onClose={onClose}>
      {w.purpose && <p className="k-t14 k-f2 k-wrap">{w.purpose}</p>}
      <PanelPart title="Facts">
        <KeyValue
          width={96}
          rows={[
            ['State', capital(m.word)],
            mine.length > 0 && ['Built by', whoIs(id, run.builders).name],
            w.models_used.length > 0 && ['Model', `${listed(w.models_used.map(modelName))}${w.off_plan_models.length && w.planned_model ? `, planned was ${modelName(w.planned_model)}` : ''}`],
            w.models_used.length === 0 && w.planned_model !== null && ['Model', `${modelName(w.planned_model)}, as planned`],
            t?.start != null && ['When', `${clockSeconds(at(t.start))}${t.end ? ` to ${clockSeconds(at(t.end))}` : ''}`],
            wait !== null && ['Waited', `${took(wait.seconds)}, for ${wait.for}`],
            mine.length > 0 && ['Calls', [several(mine.length, 'call'), seconds !== null ? took(seconds) : '', w.usd !== null ? money(w.usd) : ''].filter(Boolean).join(', ')],
            !w.taken_over && !!w.tries && ['Tries', w.tries],
            !w.taken_over && w.tests != null && ['Tests', `${w.tests.passed} of ${w.tests.passed + w.tests.failed} passed${w.tests.not_run ? `, ${w.tests.not_run} did not run` : ''}`],
            w.dependencies.length > 0 && ['Needed', listed(w.dependencies.map(tag))],
            !!w.template && ['Template', w.template],
            files.length > 0 && ['Made', files.join(', ')],
            missing.length > 0 && ['Not made', missing.join(', ')],
            w.completion_check !== null && ['Done when', w.completion_check],
          ]}
        />
      </PanelPart>
      {failed.length > 0 && (
        <PanelPart title="Tests that did not pass" end={String(failed.length)}>
          <ul className="rr-tests">
            {failed.slice(0, MOST).map((c, i) => (
              <li key={i}>
                <Mark state="bad" size={15} />
                <span className="k-gr k-wrap">
                  {c.check || 'A test without a name'}
                  <span className="k-t13 k-m rr-block">{[c.attempt ? `Try ${c.attempt}` : '', c.corrected ? 'The test itself was put right' : '', capital(c.evidence ?? '')].filter(Boolean).join('. ')}</span>
                </span>
              </li>
            ))}
          </ul>
        </PanelPart>
      )}
      <div className="k-row rr-acts">
        {!run.d.run.team_gone && <LinkButton to={teamRoute(run.d.run.team_id, { run: run.d.run.run_id ?? undefined, side: 'workflow', of: id })}>Open it in the run</LinkButton>}
        {mine.length > 0 && (
          <LinkButton look="ghost" icon="code" to={raw(run, id)}>
            What was said
          </LinkButton>
        )}
      </div>
    </SidePanel>
  )
}

const callLine = (c: ModelCall): string => [c.tokens_in !== null ? `read ${tokens(c.tokens_in)}` : '', c.tokens_out !== null ? `wrote ${tokens(c.tokens_out)}` : '', c.seconds !== null ? took(c.seconds) : '', c.usd !== null ? money(c.usd) : '', c.ok ? '' : 'did not finish'].filter(Boolean).join(', ')

function AgentPanel({ row, run, onClose }: { row: AgentRow; run: Run; onClose: () => void }): ReactElement {
  const names = new Map(run.d.workflows.map((w) => [w.id, w.name]))
  const said = (c: ModelCall): string => (isFlow(c.fn) ? `${tag(c.fn)} ${names.get(c.fn) ?? ''}`.trim() : stepOf(c))
  const mine = run.spans.filter((s) => row.calls.includes(s.call))
  const steps = [...new Set(row.calls.map((c) => (isFlow(c.fn) ? tag(c.fn) : stepOf(c))))]
  // the record counts the turns of the five, and none of a builder
  const turns = run.d.stages.find((s) => s.id === row.key)?.turns ?? null
  const { tokens_in, tokens_out, usd } = run.d.totals
  const share = [percent(total([row.read, row.wrote]), total([tokens_in, tokens_out])), percent(row.usd, usd)]
  return (
    <SidePanel label={row.who.name} title={row.who.name} sign={row.who.face && <Face kind={row.who.face} no={row.who.no} size={22} />} onClose={onClose}>
      <PanelPart title="What was said, word for word">
        {row.flows.length > 1 ? (
          <ul className="rr-pick">
            {row.flows.map((id) => (
              <li key={id}>
                <LinkButton look="ghost" icon="code" to={raw(run, id)}>
                  <span className="k-ell">{`${tag(id)} ${names.get(id) ?? ''}`}</span>
                </LinkButton>
              </li>
            ))}
          </ul>
        ) : (
          <div>
            <LinkButton icon="code" to={raw(run, row.flows[0] ?? (row.key === 'app' ? undefined : row.key))}>
              Read it
            </LinkButton>
          </div>
        )}
      </PanelPart>
      <PanelPart title="Facts">
        <KeyValue
          width={96}
          rows={[
            [row.flows.length ? 'Built' : 'Steps', steps.join(', ')],
            turns !== null && ['Turns', turns],
            mine.length > 0 && ['First call', clockSeconds(Math.min(...mine.map((s) => s.from)))],
            mine.length > 0 && ['Last call', `ended ${clockSeconds(Math.max(...mine.map((s) => s.to)))}`],
            share[0] !== '' && ['Of the tokens', share[0]],
            share[1] !== '' && ['Of the cost', share[1]],
            row.waited !== null && ['Waited', row.waited >= 60 ? minutes(row.waited) : 'not at all'],
          ]}
        />
      </PanelPart>
      <PanelPart title="Calls" end={String(row.calls.length)}>
        <ol className="rr-calls">
          {row.calls.slice(0, MOST).map((c) => (
            <li key={c.n}>
              <span className="k-num k-m">{clockSeconds(at(c.at))}</span>
              <span className="k-gr k-wrap">
                {said(c)}
                <span className={`k-t13 rr-block ${c.ok ? 'k-m' : 'k-bad'}`}>{callLine(c)}</span>
              </span>
            </li>
          ))}
        </ol>
        {row.calls.length > MOST && <p className="k-t13 k-m">{`${row.calls.length - MOST} more are in the full record.`}</p>}
      </PanelPart>
    </SidePanel>
  )
}

function RecordPanel({ row, run, onClose }: { row: RecordRow; run: Run; onClose: () => void }): ReactElement {
  const who = whoIs(row.who, run.builders)
  const { call, check } = row
  const speaks = row.who !== 'app' && row.who !== 'you'
  return (
    <SidePanel label={`Record ${row.no}`} title={`Record ${row.no}`} onClose={onClose}>
      <div>
        <h2 className="k-t16 k-wrap">{row.whole ? `${who.name} wrote` : row.text}</h2>
        <p className="k-t13 k-m">{[who.name, clockSeconds(row.at), SORT[row.sort].word].filter(Boolean).join(', ')}</p>
      </div>
      {row.whole && <p className="k-t14 k-f2 rr-pre">{row.whole}</p>}
      {check && (
        <PanelPart title="The test">
          <KeyValue
            width={84}
            rows={[
              ['Result', capital(CHECKED(check.pass).word)],
              ['Workflow', tag(check.workflow)],
              check.attempt !== null && ['Try', check.attempt],
              check.evidence !== null && ['It found', check.evidence],
              check.corrected && ['Note', 'The test itself was put right, and ran again.'],
            ]}
          />
        </PanelPart>
      )}
      {call && (
        <PanelPart title="The call">
          <KeyValue
            width={84}
            rows={[
              ['Call', `no. ${call.n}`],
              ['For', stepOf(call)],
              call.model !== null && ['Model', modelName(call.model)],
              call.provider !== null && ['From', providerName(call.provider)],
              call.tokens_in !== null && ['Read', `${call.tokens_in.toLocaleString('en-US')} tokens`],
              call.tokens_out !== null && ['Wrote', `${call.tokens_out.toLocaleString('en-US')} tokens`],
              call.seconds !== null && ['Took', took(call.seconds)],
              call.usd !== null && ['Cost', money(call.usd)],
              ['Ended', call.ok ? 'It finished' : 'It did not finish'],
            ]}
          />
        </PanelPart>
      )}
      {speaks && (
        <div className="k-row rr-acts">
          <LinkButton icon="code" to={raw(run, row.who)}>
            What was said
          </LinkButton>
        </div>
      )}
    </SidePanel>
  )
}

export function ReportPanel({ open, run, onClose, onCall }: { open: Open; run: Run; onClose: () => void; onCall: (n: number) => void }): ReactElement | null {
  if (open.kind === 'finding') return <FindingPanel f={open.finding} run={run} onClose={onClose} onCall={onCall} />
  if (open.kind === 'makers') return <MakersPanel run={run} onClose={onClose} />
  if (open.kind === 'flow') return <FlowPanel id={open.id} run={run} onClose={onClose} />
  if (open.kind === 'row') return <RecordPanel row={open.row} run={run} onClose={onClose} />
  const row = agentsOf(run).find((a) => a.key === open.key)
  return row ? <AgentPanel row={row} run={run} onClose={onClose} /> : null
}
