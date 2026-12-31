import { useState } from 'react'
import type { ReactElement } from 'react'
import type { WorkflowRow } from '../../api/diagnostics'
import { Disclosure } from '../../components/ui/Disclosure'
import { Row, Table, Wf } from '../../components/ui/lists'
import { money, moneyCell } from '../../lib/money'
import { clockSeconds } from '../../lib/when'
import { capital, listed, several } from '../../lib/words'
import { Part } from '../../components/ui/settings'
import type { Proof } from './advice'
import { axisOf, lanesOf, PROGRAM, waitedFor } from './lanes'
import type { Axis, Bar } from './lanes'
import { Bars, Fold, Person } from './pieces'
import { at, partsOf, timeOf, total } from './runModel'
import type { Run } from './runModel'
import { minutes, STEP, tag, took } from './words'

/** Where a stretch of time stands on a line. */
function placeOn(axis: Axis, b: { from: number; to: number }): { left: string; width: string } {
  const left = axis.x(b.from)
  return { left: `${left}%`, width: `calc(${Math.max(0.3, axis.x(b.to) - left)}% - 2px)` }
}
const Lines = ({ axis }: { axis: Axis }): ReactElement => (
  <span aria-hidden="true">
    {axis.ticks.slice(1).map((t) => (
      <i key={t.x} className="rr-grid" style={{ left: `${t.x}%` }} />
    ))}
    {axis.cuts.map((c) => (
      <i key={c.x} className="rr-cut" style={{ left: `${c.x}%`, width: `${c.width}%` }} title={c.label} />
    ))}
  </span>
)
const Ticks = ({ axis }: { axis: Axis }): ReactElement => (
  <div className="rr-axis" aria-hidden="true">
    {axis.ticks.map((t, i) => (
      <span key={t.x} className={i ? undefined : 'first'} style={{ left: `${t.x}%` }}>
        {t.label}
      </span>
    ))}
  </div>
)

/** Who worked when, on one time line, and what a builder waited for. */
function TimeLine({ run }: { run: Run }): ReactElement {
  const axis = axisOf(run)
  const { lanes, brief } = lanesOf(run)
  const place = (b: { from: number; to: number }): { left: string; width: string } => placeOn(axis, b)
  const says = (b: Bar): string => `${b.label}: ${clockSeconds(b.from)} to ${clockSeconds(b.to)}, ${took(b.to - b.from)}${b.calls > 1 ? `, ${b.calls} calls` : ''}`
  return (
    <section aria-label="Who worked when">
      <div className="rr-lanes">
        {lanes.map((l) => (
          <div key={l.key} className="rr-lane">
            <Person who={l.who} size={22} />
            <ul aria-label={l.who.name}>
              <Lines axis={axis} />
              {l.idle.map((x) => axis.x(x.to) - axis.x(x.from) > 9 && (
                <li key={`i${x.from}`} className="rr-idle k-ell" style={place(x)} title={`${capital(x.label)}, ${took(x.to - x.from)}`}>
                  {x.label}
                </li>
              ))}
              {l.bars.map((b) => {
                const wide = axis.x(b.to) - axis.x(b.from)
                return (
                  <li key={`${b.from}${b.label}`} className={`rr-bar ${b.kind}`} style={place(b)} title={says(b)}>
                    <span className="sr-only">{says(b)}</span>
                    {wide > 7 && (
                      <span className="k-ell" aria-hidden="true">
                        {b.label}
                      </span>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
        <Ticks axis={axis} />
      </div>
      {(axis.cuts.length > 0 || brief.length > 0) && (
        <p className="k-t13 k-m rr-below">
          {axis.cuts.length > 0 && `Cut out of the line: ${listed(axis.cuts.map((c) => c.label))}. `}
          {brief.length > 0 && `The ${listed(brief)} worked too, for moments that are too short to draw.`}
        </p>
      )}
    </section>
  )
}

const MOST = 10
function Money({ run }: { run: Run }): ReactElement | null {
  const aside = run.d.totals.set_aside_usd ?? 0
  const parts = [...partsOf(run).filter((p) => p.usd !== null), ...(aside > 0 ? [{ key: 'aside', id: undefined, name: 'Set aside for calls that were cut off', calls: run.d.totals.calls_incomplete, usd: aside, seconds: null }] : [])].sort((a, b) => b.usd! - a.usd!)
  const [every, setEvery] = useState(false)
  if (parts.length === 0) return null
  const all = run.d.totals.usd
  return (
    <Part title="Where the money went" end={all !== null && <span className="k-num k-t13 k-m">{money(all)}</span>}>
      <Bars
        wide
        label="Cost by part"
        rows={(every ? parts : parts.slice(0, MOST)).map((p) => ({ key: p.key, name: p.id ? `${tag(p.id)} ${p.name}` : p.name, value: p.usd!, text: moneyCell(p.usd!), title: `${p.name}: ${money(p.usd!)}, ${several(p.calls, 'call')}${p.seconds !== null ? `, ${took(p.seconds)}` : ''}` }))}
      />
      {parts.length > MOST && (
        <button type="button" className="k-lk blue k-t13 rr-more" aria-expanded={every} onClick={() => setEvery(!every)}>
          {every ? 'Show fewer' : `Show all ${parts.length}`}
        </button>
      )}
    </Part>
  )
}

function Hours({ run }: { run: Run }): ReactElement {
  const t = timeOf(run)
  const rows: Array<[string, number]> = [['Building', t.by.build], ['Checking', t.by.check], ['Putting right', t.by.repair], ['Planning', t.by.plan], ['Writing to you', t.by.talk], ['Short summaries', t.by.app], [PROGRAM.practice, t.by.practice], [PROGRAM.real, t.by.real], ['Tests and pauses', t.pause]]
  const shown = rows.filter(([, s]) => s >= 1).sort((a, b) => b[1] - a[1])
  if (t.you !== null) {
    shown.push(['Waiting for you', t.you])
    if (t.you >= 1) shown.sort((a, b) => b[1] - a[1])
  }
  const tests = run.d.totals.checks_seconds
  return (
    <Part title="Where the time went" end={run.wall !== null && <span className="k-num k-t13 k-m">{minutes(run.wall)}</span>}>
      <Bars label="Time by kind" rows={shown.map(([name, s]) => ({ key: name, name, value: s, text: s < 1 ? 'none' : minutes(s) }))} />
      {tests !== null && tests >= 1 && <p className="k-t13 k-m">{`The tests ran for ${took(tests)}.`}</p>}
    </Part>
  )
}

const TIMES = [
  { name: 'Workflow', width: 'minmax(0,1fr)' },
  { name: 'Began', width: '76px', right: true },
  { name: 'Ended', width: '76px', right: true },
  { name: 'Took', width: '84px', right: true },
  { name: 'Tokens read', width: '88px', right: true },
  { name: 'Tokens written', width: '98px', right: true },
  { name: 'Waited before it', width: '204px', right: true },
]
/** What the times of all workflows come to: the longest, the waiting, and from the first begin to the last end. */
function timesWords(run: Run, rows: WorkflowRow[]): string {
  const timed = rows.flatMap((w) => {
    const t = run.d.workflow_times[w.id]
    return t?.start ? [{ w, t }] : []
  })
  const longest = [...timed].sort((a, b) => (b.t.duration_s ?? 0) - (a.t.duration_s ?? 0))[0]
  if (!longest || longest.t.duration_s === null) return ''
  const ends = timed.flatMap(({ t }) => at(t.end) ?? [])
  const waited = total(timed.map(({ t }) => t.wait_before_start_s)) ?? 0
  const span = ends.length ? Math.max(...ends) - Math.min(...timed.map(({ t }) => at(t.start)!)) : 0
  return [`${tag(longest.w.id)} ${longest.w.name} took the longest, ${took(longest.t.duration_s)}.`, waited >= 1 ? `Before they began, all of them together waited ${took(waited)}.` : 'None of them waited.', span > 0 ? `From the first begin to the last end it was ${took(span)}.` : ''].filter(Boolean).join(' ')
}
const exact = (n: number | null): string | false => n !== null && n.toLocaleString('en-US')
function Each({ run, on }: { run: Run; on: boolean }): ReactElement | null {
  const rows = run.d.workflows.filter((w) => run.d.workflow_times[w.id]?.start || w.tokens_in !== null)
  if (rows.length === 0) return null
  return (
    <Fold on={on} title="The times of each workflow" meta={String(rows.length)}>
      {timesWords(run, rows) && <p className="k-t13 k-m">{timesWords(run, rows)}</p>}
      <div className="rr-times">
        <Table label="The times of each workflow" cols={TIMES}>
          {rows.map((w) => {
            const t = run.d.workflow_times[w.id]
            const wait = waitedFor(run, w.id)
            return <Row key={w.id} cells={[<span key="n" className="k-ell rr-block"><Wf tag={tag(w.id)} name={w.name} /></span>, clockSeconds(at(t?.start)), clockSeconds(at(t?.end)), t?.duration_s != null && took(t.duration_s), exact(w.tokens_in), exact(w.tokens_out), t?.start && <span key="w" className="k-m">{wait ? `${took(wait.seconds)}, for ${wait.for}` : 'not at all'}</span>]} />
          })}
        </Table>
      </div>
    </Fold>
  )
}

/** One line for each workflow: when it stood ready and waited, when it was built, and in red the one that was never begun. */
function FlowLines({ run }: { run: Run }): ReactElement | null {
  const axis = axisOf(run)
  const rows = run.flows.map((w) => {
    const t = run.d.workflow_times[w.id]
    const calls = run.spans.filter((s) => s.who === w.id)
    const from = at(t?.start) ?? (calls.length ? Math.min(...calls.map((s) => s.from)) : null)
    const ready = at(t?.registered)
    const to = from === null ? null : (at(t?.end) ?? (calls.length ? Math.max(...calls.map((s) => s.to)) : run.to))
    return { w, ready, from, to }
  })
  if (rows.length === 0) return null
  const never = rows.filter((r) => r.from === null).length
  return (
    <Fold title="A line for each workflow" meta={never ? `${never} never begun` : undefined}>
      <div className="rr-lanes rr-flows">
        {rows.map(({ w, ready, from, to }) => {
          const bar = from === null ? { from: ready ?? run.from, to: run.to } : { from, to: Math.max(from, to!) }
          const says = from === null ? 'Never begun' : `Built: ${clockSeconds(bar.from)} to ${clockSeconds(bar.to)}, ${took(bar.to - bar.from)}`
          const waited = from !== null && ready !== null && from - ready >= 1 ? { from: ready, to: from } : null
          return (
            <div key={w.id} className="rr-lane">
              <span className="k-ell rr-flow-name" title={w.name}>
                <Wf tag={tag(w.id)} name={w.name} />
              </span>
              <ul aria-label={`${tag(w.id)} ${w.name}`}>
                <Lines axis={axis} />
                {waited && (
                  <li className="rr-ready" style={placeOn(axis, waited)} title={`Ready, and waited ${took(waited.to - waited.from)}`}>
                    <span className="sr-only">{`Ready, and waited ${took(waited.to - waited.from)}`}</span>
                  </li>
                )}
                <li className={`rr-bar ${from === null ? 'repair' : 'work'}`} style={placeOn(axis, bar)} title={says}>
                  <span className="sr-only">{says}</span>
                  {axis.x(bar.to) - axis.x(bar.from) > 9 && (
                    <span className="k-ell" aria-hidden="true">
                      {from === null ? 'never begun' : took(bar.to - bar.from)}
                    </span>
                  )}
                </li>
              </ul>
            </div>
          )
        })}
        <Ticks axis={axis} />
      </div>
      <p className="k-t13 k-m">{`The thin line before a bar is the time in which it stood ready and waited.${never ? ' What is red was never begun.' : ''}`}</p>
    </Fold>
  )
}

/** The model's own time by what it did, which counts two agents at the same moment twice. */
function BySteps({ run }: { run: Run }): ReactElement | null {
  const calls = run.d.model_calls
  if (calls.length === 0) return null
  const rows = Object.entries(STEP).map(([key, name]) => ({ key, name, mine: calls.filter((c) => c.step === key) }))
  rows.push({ key: 'W', name: 'Building', mine: calls.filter((c) => !c.step || !STEP[c.step]) })
  return (
    <Disclosure title="The time of the calls, by what they were for" className="rr-fold">
      <Bars wide label="Time of the calls by what they were for" rows={rows.filter((r) => r.mine.length).map((r) => ({ key: r.key, name: r.name, value: total(r.mine.map((c) => c.seconds)) ?? 0, text: took(total(r.mine.map((c) => c.seconds)) ?? 0), title: several(r.mine.length, 'call') }))} />
      <p className="k-t13 k-m">Two agents that worked at the same moment both count here.</p>
    </Disclosure>
  )
}

export function TimeTab({ run, show }: { run: Run; show?: Proof['show'] }): ReactElement | null {
  if (run.spans.length === 0) return null
  return (
    <>
      <TimeLine run={run} />
      <div className="rr-two">
        <Money run={run} />
        <Hours run={run} />
      </div>
      <div className="rr-folds">
        <Each run={run} on={show === 'times'} />
        <FlowLines run={run} />
        <BySteps run={run} />
      </div>
    </>
  )
}
