import type { ReactElement } from 'react'
import type { RunDiagnostic } from '../../api/diagnostics'
import type { WorkSummary } from '../../api/work'
import { Mark } from '../../components/ui/Mark'
import type { State } from '../../components/ui/Mark'
import { clock } from '../../lib/when'
import { pointsOf, readRun, stepTimes, testsOf } from '../reports/runModel'
import { isLive, minutes } from '../reports/words'
import { several } from '../../lib/words'

const Step = ({ mark, says, end }: { mark: State; says: string; end: string }): ReactElement => (
  <li>
    <Mark state={mark} size={15} label={mark === 'done' ? 'done' : mark === 'next' ? 'not reached' : mark === 'bad' ? 'something did not pass' : mark === 'off' ? 'not everything could be checked' : 'stopped here'} />
    <span className="k-gr k-wrap">{says}</span>
    <span className="k-num k-t12 k-m">{end}</span>
  </li>
)

/** The five steps of a run, in the words of its record: what each came to and how long it took. A step that was not reached has no words of its own. */
export function RunSteps({ d }: { d: RunDiagnostic }): ReactElement {
  const run = readRun(d)
  const time = stepTimes(run)
  const { status, questions } = d.run
  const ended = status === 'done' || status === 'done_with_open_items'
  const halfway: State = isLive(status) ? 'live' : 'stop'
  const flows = run.flows.length
  const built = run.flows.filter((w) => w.status === 'done').length
  const builders = new Set(run.builders.values()).size
  const tests = testsOf(run)
  const [wrong, unseen] = [pointsOf(d, 'wrong'), pointsOf(d, 'unchecked')]
  const found = [wrong > 0 && `${several(wrong, 'point')} not right`, unseen > 0 && `${several(unseen, 'point')} could not be checked`].filter(Boolean).join(', ')
  const long = (s: number | null): string => (s === null ? '' : minutes(s))
  const steps: Array<{ mark: State; says: string; end: string }> = [
    { mark: time.understood === null && flows === 0 ? 'next' : 'done', says: `Understood${questions === 0 ? ', no questions' : questions ? `, ${several(questions, 'question')}` : ''}`, end: long(time.understood) },
    { mark: flows > 0 ? 'done' : time.planned === null ? 'next' : halfway, says: flows > 0 ? `Planned: ${several(flows, 'workflow')}` : 'Planned', end: long(time.planned) },
    { mark: flows > 0 && built === flows ? 'done' : time.built === null ? 'next' : halfway, says: flows > 0 && built < flows ? `Built: ${built} of ${flows}` : builders > 0 ? `Built by ${several(builders, 'builder')}` : 'Built', end: long(time.built) },
    { mark: wrong > 0 ? 'bad' : unseen > 0 ? 'off' : ended ? 'done' : time.checked === null ? 'next' : halfway, says: found ? `Checked: ${found}` : tests && ended ? `Checked: ${tests.passed} of ${tests.ran}` : 'Checked', end: long(time.checked) },
    { mark: ended ? 'done' : 'next', says: 'Handed to you', end: ended ? clock(run.to) : '' },
  ]
  return (
    <ol className="wk-steps" aria-label="The steps">
      {steps.map((s, i) => (
        <Step key={i} {...s} />
      ))}
    </ol>
  )
}

const NODE: Record<string, State> = { done: 'done', failed: 'bad', cancelled: 'stop', expired: 'stop', running: 'live' }

/** A project of several teams: the server's sentences, then each step with what the record holds about it. */
export function ProjectSteps({ summary }: { summary: WorkSummary }): ReactElement {
  return (
    <>
      {summary.lines.map((l, i) => (
        <p key={i} className="k-t14 k-f2 k-wrap">
          {l}
        </p>
      ))}
      {summary.steps.length > 0 && (
        <ul className="wk-steps" aria-label="The steps">
          {summary.steps.map((s, i) => (
            <li key={i}>
              <Mark state={NODE[s.state] ?? 'next'} size={15} label={s.stateWord || undefined} />
              <span className="k-gr k-wrap">{s.name}</span>
              <span className="k-num k-t12 k-m">{s.facts.join(', ')}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
