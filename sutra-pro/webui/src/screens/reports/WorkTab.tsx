import type { ReactElement } from 'react'
import type { PointState, RunDiagnostic, WorkflowRow } from '../../api/diagnostics'
import { Disclosure } from '../../components/ui/Disclosure'
import { KeyValue, Row, Table, Wf } from '../../components/ui/lists'
import { Mark } from '../../components/ui/Mark'
import type { State } from '../../components/ui/Mark'
import { money, moneyCell } from '../../lib/money'
import { capital, listed, several } from '../../lib/words'
import { Part } from '../../components/ui/settings'
import type { Open } from './panels'
import { Item } from './pieces'
import { stateOf, total } from './runModel'
import type { Run } from './runModel'
import { clip, fileName, isLive, minutes, POINT, tag, took, whoIs, whySentBack } from './words'

const COLS = [
  { name: 'Workflow', width: 'minmax(0,1fr)' },
  { name: 'Built by', width: '128px' },
  { name: 'Took', width: '64px', right: true },
  { name: 'Calls', width: '52px', right: true },
  { name: 'Cost', width: '64px', right: true },
  { name: 'Tries', width: '48px', right: true },
  { name: 'Tests', width: '76px', right: true },
]
export function flowMark(w: WorkflowRow, status: string): { mark: State; word: string } {
  if (w.taken_over) return { mark: 'off', word: 'taken over from the run before' }
  if (w.status === 'done') return { mark: 'done', word: 'built' }
  if (w.status === 'failed' && !w.tries && w.calls === 0) return { mark: 'off', word: 'given up before a builder had it' }
  if (w.status === 'failed') return { mark: 'bad', word: 'did not pass its tests' }
  if (w.status === 'running') return isLive(status) ? { mark: 'live', word: 'at work' } : { mark: 'stop', word: 'stopped in the middle' }
  if (w.status === 'stopped') return { mark: 'stop', word: 'stopped in the middle' }
  if (w.status === 'superseded') return { mark: 'off', word: 'another workflow took its place' }
  return { mark: 'next', word: 'never begun' }
}

function Left({ d }: { d: RunDiagnostic }): ReactElement {
  const out = d.plan.suggested.filter((s) => ['left_out', 'not_started', 'not_proposed', 'not_registered'].includes(s.outcome))
  return (
    <Part title="What was planned, and left out">
      <ul className="rr-items">
        {out.map((s, i) => (
          <Item key={i} mark="off" title={s.workflow_id ? <Wf tag={tag(s.workflow_id)} name={s.name} /> : s.name}>
            {s.outcome === 'not_started' ? 'It was in the plan and never begun.' : 'The Planner thought of it and left it out of the plan.'}
            {s.goal && ` ${s.goal}`}
          </Item>
        ))}
        {d.plan.suggested.length === 0 && !d.run.goes_on_from && (
          <Item mark="off" title="There was no plan yet">
            The run ended before the Planner was done.
          </Item>
        )}
        {out.length === 0 && (d.plan.suggested.length > 0 || d.run.goes_on_from) && (
          <Item mark="done" title="Nothing was left out">
            Everything the Planner thought of is in the plan.
          </Item>
        )}
      </ul>
    </Part>
  )
}

const FEW = 6
const names = (all: string[]): string => (all.length > FEW ? `${all.slice(0, FEW).join(', ')} and ${all.length - FEW} more` : all.join(', '))
function Files({ d }: { d: RunDiagnostic }): ReactElement {
  const results = d.artifacts.filter((a) => a.deliverable)
  const made = d.artifacts.length
  return (
    <Part title="Files">
      <ul className="rr-items">
        <Item mark={made ? 'done' : 'off'} title={made ? `${several(made, 'file')} made` : 'No file was made'}>
          {results.length > 0 ? `Results: ${names(results.map(fileName))}` : names(d.artifacts.map(fileName))}
        </Item>
        {d.missing_artifacts.length > 0 ? (
          <Item mark="bad" title={`${several(d.missing_artifacts.length, 'file')} ${d.missing_artifacts.length === 1 ? 'is' : 'are'} missing`}>
            {names(d.missing_artifacts.map((m) => `${m.name} (${tag(m.workflow)})`))}
          </Item>
        ) : (
          d.workflows.length > 0 && <Item mark="done" title="Nothing is missing" />
        )}
      </ul>
      {made > 1 && (
        <Disclosure title={`All ${made} files`} className="rr-fold">
          <ul className="rr-files">
            {d.artifacts.map((a) => (
              <li key={`${a.name}${a.workflows.join()}`}>
                <span className="k-wrap">{fileName(a)}</span>
                <span className="k-t13 k-m">{[a.workflows.map(tag).join(', '), a.deliverable ? 'a result' : ''].filter(Boolean).join(', ')}</span>
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
    </Part>
  )
}

const ORDER: readonly PointState[] = ['wrong', 'unchecked', 'remark', 'passed']
/** The last check, point by point: what is not right first. */
function LastCheck({ d }: { d: RunDiagnostic }): ReactElement | null {
  if (d.checks.length === 0) return null
  const rows = ORDER.flatMap((state) => d.checks.filter((c) => stateOf(c) === state))
  const counted = ORDER.flatMap((state) => {
    const n = rows.filter((c) => stateOf(c) === state).length
    return n ? [`${n} ${POINT[state].word}`] : []
  })
  return (
    <Disclosure title="The last check, point by point" meta={counted.join('; ')} className="rr-fold">
      <ul className="rr-items">
        {rows.map((c, i) => (
          <Item key={i} mark={POINT[stateOf(c)].mark} title={typeof c.item === 'number' ? `${c.item}. ${c.check}` : c.check}>
            {[capital(POINT[stateOf(c)].word), c.note].filter(Boolean).join('. ')}
          </Item>
        ))}
      </ul>
    </Disclosure>
  )
}

const SWITCHES: ReadonlyArray<[keyof RunDiagnostic['run']['settings'], string]> = [
  ['template_library', 'your templates'],
  ['run_templates', 'templates of this run'],
  ['artifact_library', 'files of earlier runs'],
  ['auto_reuse', 'reuse without asking'],
  ['memory', 'what earlier runs learned'],
]
/** How the plan came about: what the check of the plan turned down, corrected or let through. */
function ThePlan({ d }: { d: RunDiagnostic }): ReactElement {
  const { plan, budget } = d
  const n = plan.review_counts
  const on = SWITCHES.filter(([k]) => d.run.settings[k] === true).map(([, w]) => w)
  const off = SWITCHES.filter(([k]) => d.run.settings[k] === false).map(([, w]) => w)
  return (
    <Disclosure title="How the plan was checked" className="rr-fold">
      <KeyValue
        width={190}
        rows={[
          plan.rounds !== null && ['Rounds of planning', plan.rounds],
          ['Turned down by the check', plan.rejections || 'nothing'],
          ['Put right by the app', n.auto_fix ? several(n.auto_fix, 'small fault') : 'nothing'],
          plan.plan_confidence !== null && ['How sure the Planner was', `${Math.round(plan.plan_confidence * 100)}%`],
          budget.raises > 0 && ['More budget given', several(budget.raises, 'time')],
          budget.credits_used !== null && ['Work points used', `${budget.credits_used.toLocaleString('en-US')}${budget.credits_granted !== null ? ` of ${budget.credits_granted.toLocaleString('en-US')}` : ''}`],
          on.length > 0 && ['It could use', listed(on)],
          off.length > 0 && ['It could not use', listed(off)],
        ]}
      />
      {plan.review_notes.length > 0 && (
        <ul className="rr-files">
          {plan.review_notes.map((x, i) => (
            <li key={i}>
              <span className="k-wrap k-t13 k-f2">{x.detail}</span>
              <span className="k-t13 k-m">{whoIs(x.agent, new Map()).name}</span>
            </li>
          ))}
        </ul>
      )}
    </Disclosure>
  )
}

export function WorkTab({ run, on, onOpen }: { run: Run; on?: string; onOpen: (o: Open) => void }): ReactElement {
  const { d } = run
  const calls = (id: string): typeof d.model_calls => d.model_calls.filter((c) => c.fn === id)
  const why = (w: WorkflowRow): string => {
    const back = w.sent_back?.[0]
    if (!back || w.taken_over) return ''
    const fix = run.repairs.get(w.id)
    const right = w.status !== 'done' ? '' : fix ? ` Put right in ${took(fix.seconds)}${fix.usd !== null ? `, for ${money(fix.usd)}` : ''}.` : ' Put right after that.'
    return `${whySentBack({ ...back, evidence: back.evidence && clip(back.evidence, 140) })}${right}`
  }
  return (
    <>
      {d.workflows.length > 0 && (
        <div className="st-table rr-work">
          <Table label="Workflows" cols={COLS}>
            {[...d.workflows].sort((a, b) => Number(a.taken_over ?? false) - Number(b.taken_over ?? false)).map((w) => {
              const mine = calls(w.id)
              const seconds = total(mine.map((c) => c.seconds))
              const cost = total(mine.map((c) => c.usd))
              const m = flowMark(w, d.run.status)
              const reason = why(w)
              return (
                <div key={w.id} role="rowgroup">
                  <Row
                    on={on === w.id}
                    onOpen={() => onOpen({ kind: 'flow', id: w.id })}
                    cells={[
                      <span key="n" className="rr-person">
                        <Mark state={m.mark} size={16} label={m.word} />
                        <span className="k-ell">
                          <Wf tag={tag(w.id)} name={w.name} />
                        </span>
                      </span>,
                      w.taken_over ? <span className="k-m">taken over</span> : mine.length > 0 && whoIs(w.id, run.builders).name,
                      seconds !== null && <span className="k-m">{minutes(seconds)}</span>,
                      mine.length > 0 && <span className="k-m">{mine.length}</span>,
                      cost !== null && moneyCell(cost),
                      !w.taken_over && w.tries && <span className={w.tries > 1 ? 'k-ask' : 'k-m'}>{w.tries}</span>,
                      !w.taken_over && w.tests && <span className={w.tests.failed ? '' : 'k-m'}>{`${w.tests.passed} of ${w.tests.passed + w.tests.failed}`}</span>,
                    ]}
                  />
                  {reason && (
                    <div role="row" className="rr-why">
                      <div role="cell" className="k-t13 k-f2 k-wrap">
                        {reason}
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </Table>
        </div>
      )}
      <div className="rr-two">
        <Left d={d} />
        <Files d={d} />
      </div>
      <div className="rr-folds">
        <LastCheck d={d} />
        <ThePlan d={d} />
      </div>
    </>
  )
}
