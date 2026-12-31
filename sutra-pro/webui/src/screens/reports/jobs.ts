import type { StoppedBy } from '../../api/diagnostics'
import type { State } from '../../components/ui/Mark'
import { DOES, JOB, JOBS } from '../../lib/faces'
import type { FaceKind } from '../../lib/faces'
import { money, moneyLimit } from '../../lib/money'
import { listed, several } from '../../lib/words'
import { pointsOf } from './runModel'
import type { Run } from './runModel'
import { isLive, tag, whose } from './words'

/** Whether someone of the run did what it is there for. `mark` is null when the record does not say it, and 'next' when the run never came to it. */
export interface JobRow {
  key: FaceKind
  name: string
  does: string
  mark: State | null
  did: string
}
const BUILD = 'Build each workflow and pass its tests'
const ENDED: Record<StoppedBy, string> = { budget: 'The budget was used up', you: 'You stopped the run', closed: 'The app was closed', signed_out: 'The model was signed out', offline: 'The connection was lost', fault: 'The run broke off' }
type Said = readonly [mark: State | null, did: string]
const was = (n: number): string => (n === 1 ? 'was' : 'were')
const some = (ids: string[]): string => (ids.length > 4 ? `${ids.slice(0, 3).map(tag).join(', ')} and ${ids.length - 3} more` : listed(ids.map(tag)))

/** What each of the five and the builders was there for, and what the record says it did. A run that ended early shows no good mark for work
 *  that never took place. Nothing is said of a run that still goes on, or that had nothing left to do. */
export function jobsOf(run: Run): JobRow[] {
  const { d, flows } = run
  const { status, stopped_by: by } = d.run
  if (isLive(status) || (flows.length === 0 && d.run.goes_on_from)) return []
  const finished = status === 'done' || status === 'done_with_open_items'
  const fault = by === 'fault' || (!by && status === 'crashed')
  const ended = by ? ENDED[by] : fault ? ENDED.fault : 'The run was stopped'
  const called = new Set(d.model_calls.map((c) => c.fn))
  const spoke = (who: string): boolean => [...called].some((fn) => fn !== 'reviewer' && whose(fn) === who)
  const planned = flows.length > 0
  const noPlan = finished ? 'The run finished without a plan.' : `${ended} before there was a plan.`

  const chief = (): Said => {
    const asked = d.run.questions
    if (planned) return ['done', asked ? `It asked you ${several(asked, 'question')}, and a plan could be made.` : asked === 0 ? 'It asked you nothing, and a plan could be made.' : 'A plan could be made.']
    // once the Planner is at work the request is in its hands: what breaks there is no fault of the one before it
    if (spoke('adaptation')) return ['off', noPlan]
    return fault ? ['bad', noPlan] : spoke('identity') ? ['off', noPlan] : ['next', noPlan]
  }
  const planner = (): Said => {
    if (!planned) return !spoke('adaptation') ? ['next', 'The run ended before its turn.'] : d.plan.suggested.length ? ['off', `It thought of ${several(d.plan.suggested.length, 'workflow')}. ${noPlan}`] : [fault || finished ? 'bad' : 'off', noPlan]
    const plan = `It planned ${several(flows.length, 'workflow')}.`
    const down = d.plan.rejections
    if (!down) return ['done', `${plan} The check turned nothing down.`]
    const turned = `The check turned ${down === 1 ? 'one' : down} down`
    const lost = d.findings.some((f) => f.rule === 'plan_rejected' && f.status !== 'Resolved') || d.plan.suggested.some((s) => s.outcome === 'left_out')
    return lost ? ['off', `${plan} ${turned}.`] : ['done', `${plan} ${turned}, and a better one took its place.`]
  }
  const budget = (): Said => {
    const { usd_limit: limit, raises } = d.budget
    const used = d.totals.usd
    if (by === 'budget') return ['bad', `The budget${limit !== null ? ` of ${moneyLimit(limit)}` : ''} was used up before the end.`]
    if (!planned && !spoke('priority')) return ['next', 'The run ended before its turn.']
    if (limit === null || used === null) return [null, 'Not recorded']
    const more = raises > 0 ? ` More budget was given ${raises === 1 ? 'once' : `${raises} times`}.` : ''
    return [used <= limit + 0.005 ? 'done' : 'bad', `${money(used)} of ${moneyLimit(limit)} was used.${more}`]
  }
  const begun = flows.filter((w) => w.calls > 0 || w.tries || d.workflow_times[w.id]?.start || w.status === 'done' || w.status === 'running' || w.status === 'stopped')
  const orchestrator = (): Said => {
    if (!planned) return ['next', 'The run ended before its turn.']
    if (d.findings.some((f) => f.rule === 'conflicts_open' && f.status !== 'Resolved')) return ['bad', 'A question between the agents was still open at the end.']
    const all = flows.length
    if (begun.length === all) return ['done', all === 1 ? 'The one workflow was begun.' : all === 2 ? 'Both workflows were begun.' : `All ${all} workflows were begun.`]
    const part = `${begun.length} of ${several(all, 'workflow')} ${was(begun.length)} begun`
    return finished ? ['bad', `${part}.`] : ['off', `${part}. ${ended} before the rest.`]
  }
  const builders = (): Said => {
    if (begun.length === 0) return ['next', 'No workflow was begun.']
    const done = flows.filter((w) => w.status === 'done')
    const failed = begun.filter((w) => w.status === 'failed')
    const missing = d.missing_artifacts.length
    const part = done.length === flows.length ? (flows.length === 1 ? 'The one workflow was built.' : flows.length === 2 ? 'Both were built.' : `All ${flows.length} were built.`) : `${done.length} of ${flows.length} ${was(done.length)} built.`
    if (failed.length) return ['bad', `${part} ${some(failed.map((w) => w.id))} did not pass ${failed.length === 1 ? 'its' : 'their'} tests.`]
    if (missing) return ['bad', `${part} ${several(missing, 'planned file')} ${was(missing)} not made.`]
    const middle = begun.filter((w) => w.status !== 'done')
    if (middle.length) return ['off', `${part} ${some(middle.map((w) => w.id))} stopped in the middle.`]
    return done.length === flows.length ? ['done', part] : ['off', part]
  }
  const reviewer = (): Said => {
    const points = d.checks.filter((c) => c.state || c.pass !== null)
    if (points.length === 0) return finished ? ['bad', 'The run finished without a last check.'] : [spoke('audit') ? 'off' : 'next', `${ended} before the last check.`]
    const count = (state: 'wrong' | 'unchecked'): number => pointsOf(d, state) || d.checks.filter((c) => (c.state ?? (c.pass === false ? 'wrong' : '')) === state).length
    const [wrong, unseen] = [count('wrong'), count('unchecked')]
    const wrongs = wrong ? `${several(wrong, 'point')} ${wrong === 1 ? 'is' : 'are'} not right.` : ''
    if (unseen) return ['off', [wrongs, `${wrong ? unseen : several(unseen, 'point')} could not be checked.`].filter(Boolean).join(' ')]
    return ['done', `It checked every point. ${wrongs || 'All of them are right.'}`]
  }
  const SAID: Record<FaceKind, () => Said> = { identity: chief, adaptation: planner, priority: budget, coordination: orchestrator, builder: builders, audit: reviewer }
  const order: FaceKind[] = [...JOBS.filter((k) => k !== 'audit'), 'builder', 'audit']
  return order.map((key) => {
    const [mark, did] = SAID[key]()
    return { key, name: key === 'builder' ? 'Builders' : JOB[key], does: key === 'builder' ? BUILD : DOES[key], mark, did }
  })
}

/** "3 yes, 1 no, 2 not fully": those whom the run never came to, and those of whom nothing is recorded, are not counted. */
export function jobsCount(rows: readonly JobRow[]): string {
  const n = (mark: State): number => rows.filter((r) => r.mark === mark).length
  return [n('done') && `${n('done')} yes`, n('bad') && `${n('bad')} no`, n('off') && `${n('off')} not fully`].filter(Boolean).join(', ')
}

/** The line of the table of the agents that a row leads to: for the builders the one whose work did not pass, else the first. */
export function agentKeyOf(row: JobRow, run: Run): string | null {
  const calls = run.d.model_calls
  if (row.key !== 'builder') return calls.some((c) => whose(c.fn) === row.key) ? row.key : null
  const mine = run.flows.filter((w) => calls.some((c) => c.fn === w.id))
  const flow = mine.find((w) => w.status === 'failed') ?? mine[0]
  return flow ? `builder-${run.builders.get(flow.id) ?? 0}` : null
}
