import { useState } from 'react'
import type { ReactElement } from 'react'
import type { Finding } from '../../api/diagnostics'
import { ClampText } from '../../components/ui/ClampText'
import { Markdown } from '../../components/chat/markdown'
import { Row, Table, Wf } from '../../components/ui/lists'
import { Mark, Status } from '../../components/ui/Mark'
import type { State } from '../../components/ui/Mark'
import { money, moneyCell, moneyLimit } from '../../lib/money'
import { clock } from '../../lib/when'
import { capital, several } from '../../lib/words'
import { Part } from '../../components/ui/settings'
import { adviceOf } from './advice'
import type { Advice, Proof } from './advice'
import { noteOf, toldOf } from './found'
import { Bars, Fold, Item, percent } from './pieces'
import { firstTry, pointsOf, stateOf, stepTimes, testsOf, timeOf } from './runModel'
import type { Run, StepKey } from './runModel'
import { findingTitle, FOUND, inWords, isLive, minutes, tag, took, WEIGHT, whySentBack } from './words'
import type { Open } from './panels'

/** The five steps of the run page, how each ended and how long it took. */
function Steps({ run }: { run: Run }): ReactElement {
  const { d, flows } = run
  const { status } = d.run
  const live = isLive(status)
  const time = stepTimes(run)
  const done = status === 'done' || status === 'done_with_open_items'
  const tests = testsOf(run)
  const builders = new Set(run.builders.values()).size
  const later: State = live ? 'next' : 'stop'
  // a run that went on from another one can have had nothing left to build
  const nothing = flows.length === 0 && time.checked !== null
  const built = nothing ? 'off' : flows.some((w) => w.status === 'failed') ? 'bad' : flows.length > 0 && flows.every((w) => w.status === 'done') ? 'done' : time.built === null ? 'next' : later
  const ready = flows.filter((w) => w.status === 'done').length
  const asked = d.run.questions ?? null
  // the line of the last check gives the reason of its mark
  const points = (state: 'wrong' | 'unchecked'): number => pointsOf(d, state) || d.checks.filter((c) => stateOf(c) === state).length
  const checked: State = d.audit?.all_pass === false ? (d.checks.some((c) => stateOf(c) === 'wrong') ? 'bad' : 'off') : d.audit?.all_pass || done ? 'done' : 'next'
  const why = checked === 'bad' ? `${several(points('wrong'), 'point')} ${points('wrong') === 1 ? 'is' : 'are'} not right` : checked === 'off' && points('unchecked') ? `${several(points('unchecked'), 'point')} could not be checked` : tests && time.checked !== null ? `${tests.passed} of ${several(tests.ran, 'test')}` : ''
  const steps: Array<{ key: StepKey; name: string; mark: State; says: string }> = [
    { key: 'understood', name: 'Understood', mark: time.understood === null && !flows.length && time.planned === null ? 'next' : 'done', says: asked === null ? '' : asked ? several(asked, 'question') : 'no questions' },
    { key: 'planned', name: 'Planned', mark: flows.length || nothing ? 'done' : time.planned === null ? 'next' : later, says: flows.length ? several(flows.length, 'workflow') : '' },
    { key: 'built', name: 'Built', mark: built, says: nothing ? 'nothing was built' : done && ready < flows.length ? `${ready} of ${several(flows.length, 'workflow')}` : builders ? several(builders, 'builder') : '' },
    { key: 'checked', name: 'Checked', mark: checked, says: why },
    { key: 'handed', name: 'Handed over', mark: done ? 'done' : 'next', says: done ? `at ${clock(run.to)}` : '' },
  ]
  return (
    <ol className="rr-steps" aria-label="The steps of the run">
      {steps.map((s) => (
        <li key={s.key}>
          <span className="rr-step-mark">
            <Mark state={s.mark} size={18} label={s.mark === 'done' ? 'done' : s.mark === 'bad' ? 'something is not right' : s.mark === 'off' ? (s.key === 'built' ? 'not needed' : 'not everything could be checked') : s.mark === 'stop' ? (done ? 'not all of it' : 'stopped here') : 'not reached'} />
            <i />
          </span>
          <span className="k-t14 k-b6">{s.name}</span>
          <span className="k-t13 k-m">{s.mark === 'next' ? 'not reached' : [time[s.key] !== null ? minutes(time[s.key]!) : '', s.says].filter(Boolean).join(', ')}</span>
        </li>
      ))}
    </ol>
  )
}

function Figures({ run }: { run: Run }): ReactElement {
  const { totals, budget, run: r } = run.d
  const first = firstTry(run)
  const tests = testsOf(run)
  const { practice, real } = timeOf(run).by
  const done = r.status === 'done' || r.status === 'done_with_open_items'
  const figures: Array<[string, string] | false> = [
    run.wall !== null && [minutes(run.wall), done ? 'from your words to the result' : isLive(r.status) ? 'so far' : 'until it ended'],
    totals.usd !== null && [money(totals.usd), [budget.usd_limit !== null && `${percent(totals.usd, budget.usd_limit)} of ${moneyLimit(budget.usd_limit)}`, totals.set_aside_usd ? `${money(totals.set_aside_usd)} of it set aside for calls that were cut off` : 'at API prices'].filter(Boolean).join(', ')],
    practice + real >= 60 && [minutes(practice + real), real ? 'the program’s own runs' : 'practice run with your real data'],
    first !== null && [`${first.passed} of ${first.of}`, 'workflows passed at the first try'],
    tests !== null && [`${tests.passed} of ${tests.ran}`, 'tests passed at the end'],
    typeof r.questions === 'number' && [String(r.questions), r.questions === 1 ? 'question to you' : 'questions to you'],
  ]
  return (
    <dl className="rr-figs">
      {figures.map(
        (f) =>
          f && (
            <div key={f[1]}>
              <dd className="k-num">{f[0]}</dd>
              <dt className="k-t13 k-m">{f[1]}</dt>
            </div>
          ),
      )}
    </dl>
  )
}

const SHOWN = 6
interface Said {
  key: string
  mark: State
  title: ReactElement | string
  text?: string
  open?: Open
}
/** What went well and what did not, in the order that matters: the good news, what was sent back, then what the record found. */
function saidOf(run: Run): Said[] {
  const { d } = run
  const out: Said[] = []
  const first = firstTry(run)
  const from = run.flows.filter((w) => w.template && w.tries).length
  if (first && first.passed > 0) out.push({ key: 'first', mark: 'done', title: first.passed === first.of ? (first.of === 1 ? 'The one workflow passed at once' : `All ${inWords(first.of)} workflows passed at once`) : `${capital(inWords(first.passed))} of ${inWords(first.of)} workflows passed at once`, text: from ? `${capital(inWords(from))} ${from === 1 ? 'workflow' : 'workflows'} began from a template.` : undefined })
  const asked = d.run.questions
  const waited = d.totals.requester_wait_seconds ?? 0
  if (asked === 0) out.push({ key: 'asked', mark: 'done', title: 'It asked you nothing' })
  else if (asked) out.push({ key: 'asked', mark: 'ask', title: `It asked you ${several(asked, 'question')}`, text: waited >= 60 ? `It waited ${took(waited)} for your ${asked === 1 ? 'answer' : 'answers'}.` : undefined })
  const [wrong, unseen] = [pointsOf(d, 'wrong'), pointsOf(d, 'unchecked')]
  const told = new Map<string, Finding>()
  const point = (rule: string, mark: State, title: string): void => {
    const f = d.findings.find((x) => x.rule === rule)
    if (f) told.set(rule, f)
    out.push({ key: rule, mark, title, text: 'The last check, on the page Work, says which.', open: f && { kind: 'finding', finding: f } })
  }
  if (wrong) point('review_failed_checks', 'bad', `${several(wrong, 'point')} of what you asked for ${wrong === 1 ? 'is' : 'are'} not right`)
  if (unseen) point('review_could_not_check', 'off', `${several(unseen, 'point')} of what you asked for could not be checked`)
  for (const w of run.flows) {
    const back = w.sent_back?.[0]
    if (!back) continue
    const fix = run.repairs.get(w.id)
    const no = run.builders.get(w.id)
    const right = w.status === 'done' ? `${no ? `Builder ${no}` : 'Its builder'} put it right${fix ? ` in ${took(fix.seconds)}${fix.usd !== null ? `, for ${money(fix.usd)}` : ''}` : ''}.` : 'It was not put right.'
    out.push({ key: w.id, mark: 'bad', title: <Wf tag={tag(w.id)} name={`${w.name} was sent back`} />, text: `${whySentBack({ ...back, evidence: null })} ${right}`, open: { kind: 'flow', id: w.id } })
  }
  const order: Record<Finding['status'], number> = { 'Needs attention': 0, 'Not verified': 1, Resolved: 2, 'Run stopped': 3 }
  // when a fault that was put right was the work of a workflow that was sent back, its own row has said it
  const back = run.flows.filter((w) => w.sent_back?.[0]).map((w) => w.id)
  for (const f of [...d.findings].sort((a, b) => order[a.status] - order[b.status])) {
    if (f.status === 'Run stopped' || told.get(f.rule) === f || (f.status === 'Resolved' && f.workflow.split(', ').every((id) => back.includes(id)))) continue
    for (const t of toldOf(f, run)) out.push({ key: `${f.fingerprint}${f.kind}${t.title}`, ...t, open: { kind: 'finding', finding: f } })
  }
  return out
}

/** The money that went into what the tips are about, where the record names it for more than one of them. */
function TipMoney({ advice }: { advice: Advice[] }): ReactElement | null {
  const rows = advice.filter((a) => (a.usd ?? 0) > 0).sort((a, b) => b.usd! - a.usd!)
  if (rows.length < 2) return null
  return (
    <Part title="The money behind these tips" sub="One call can count for more than one tip.">
      <Bars wide label="The money behind each tip" rows={rows.map((a) => ({ key: a.key, name: a.title, value: a.usd!, text: moneyCell(a.usd!), title: `${a.title}: ${money(a.usd!)}` }))} />
    </Part>
  )
}

const PROBLEMS = [{ name: 'Problem', width: 'minmax(0,1fr)' }, { name: 'How serious', width: '116px' }, { name: 'How it stands', width: '172px' }, { name: 'Found by the rule', width: '172px' }]
const RANK: Record<Finding['severity'], number> = { high: 0, medium: 1, low: 2, info: 3 }
/** Everything that the record found, with how serious it is, how it stands and the rule that found it. */
function Problems({ run, onOpen }: { run: Run; onOpen: (o: Open) => void }): ReactElement | null {
  const { findings, finding_counts: n } = run.d
  if (findings.length === 0) return null
  const rows = [...findings].sort((a, b) => Number(b.kind === 'confirmed') - Number(a.kind === 'confirmed') || RANK[a.severity] - RANK[b.severity])
  const counted = [n.confirmed && `${n.confirmed} open`, n.recovered && `${n.recovered} put right`, n.unknown && `${n.unknown} that the record cannot tell`].filter(Boolean).join(', ')
  return (
    <Fold title="Every problem that was found" meta={counted || undefined}>
      <div className="st-table rr-problems">
        <Table label="Every problem that was found" cols={PROBLEMS}>
          {rows.map((f, i) => (
            <Row
              key={`${f.fingerprint}${i}`}
              onOpen={() => onOpen({ kind: 'finding', finding: f })}
              cells={[
                <span key="n" className="k-wrap">{findingTitle(f)}</span>,
                <span key="s" className="k-t13 k-f2">{WEIGHT[f.severity]}</span>,
                <Status key="h" state={FOUND[f.status].mark} size={15} className="k-t13">{capital(FOUND[f.status].word)}</Status>,
                <span key="r" className="k-t13 k-m k-wrap">{f.rule.replaceAll('_', ' ')}</span>,
              ]}
            />
          ))}
        </Table>
      </div>
    </Fold>
  )
}

export function SummaryTab({ run, onOpen, onProof, recipe }: { run: Run; onOpen: (o: Open) => void; onProof: (p: Proof) => void; recipe?: ReactElement }): ReactElement {
  const [all, setAll] = useState(false)
  const said = saidOf(run)
  const advice = adviceOf(run)
  const note = noteOf(run.d)
  return (
    <>
      <Steps run={run} />
      <Figures run={run} />
      <div className="rr-two">
        <Part title="What went well, and what did not">
          {said.length === 0 && <p className="k-t14 k-m">It ended before there was anything to say about it.</p>}
          <ul className="rr-items">
            {(all ? said : said.slice(0, SHOWN)).map((s) => (
              <Item key={s.key} mark={s.mark} title={s.title} onOpen={s.open && (() => onOpen(s.open!))}>
                {s.text}
              </Item>
            ))}
          </ul>
          {said.length > SHOWN && (
            <button type="button" className="k-lk blue k-t13 rr-more" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? 'Show fewer' : `Show all ${said.length}`}
            </button>
          )}
        </Part>
        <div className="rr-col">
          {note && (
            <Part title="The Reviewer’s note">
              <div className="k-t14 k-f2 rr-note">
                <ClampText text={note} />
              </div>
            </Part>
          )}
          {(advice.length > 0 || recipe) && (
            <Part title="For the next time">
              <ul className="rr-items">
                {advice.map((a) => (
                  <Item key={a.key} mark="next" title={a.title} to={a.to} go={a.go} proof={a.proof && { say: a.proof.say, onPick: () => onProof(a.proof!) }}>
                    {a.why}
                  </Item>
                ))}
                {recipe}
              </ul>
            </Part>
          )}
          <TipMoney advice={advice} />
        </div>
      </div>
      <div className="rr-folds">
        <Problems run={run} onOpen={onOpen} />
        {run.d.run.request && (
          <Fold title="What you asked for">
            <div className="k-t14 k-f2 rr-asked">
              <Markdown text={run.d.run.request} />
            </div>
          </Fold>
        )}
      </div>
    </>
  )
}
