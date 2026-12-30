import type { Finding, ModelCall, PointState, RunCard, RunDiagnostic, StoppedBy } from '../../api/diagnostics'
import { money } from '../../api/logs'
import type { State } from '../../components/ui/Mark'
import { JOB, isJob } from '../../lib/faces'
import type { FaceKind } from '../../lib/faces'
import { howLong } from '../../lib/when'

/** A length of time as a report says it: the seconds count while it is short ("4 min 12 s"), and no more after ten minutes. */
export function took(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  const rest = s % 60
  return s >= 60 && s < 600 && rest ? `${Math.floor(s / 60)} min ${rest} s` : howLong(s)
}
/** The same in whole minutes, rounded. */
export const minutes = (seconds: number): string => (seconds < 60 ? took(seconds) : howLong(Math.round(seconds / 60) * 60))
export const usd = (n: number): string => money(n)

/** "1 file", "3 files". */
export const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
/** A small number inside a sentence: "four". */
export const inWords = (n: number): string => WORDS[n] ?? n.toLocaleString('en-US')
/** Tokens in a narrow column: "840", "90k", "1.8M". */
export const short = (n: number): string => (n < 1000 ? String(Math.round(n)) : n < 999_500 ? `${Math.round(n / 1000)}k` : `${(n / 1_000_000).toFixed(1)}M`)
/** "W-3" as the app says it: "W3". */
export const tag = (id: string): string => id.replace('-', '')
export const isFlow = (key: string | null): key is string => key !== null && /^W-\d+$/.test(key)
export const listed = (items: readonly string[]): string => (items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`)
export const capital = (s: string): string => s.replace(/^./, (c) => c.toUpperCase())

/** Whose work a call was: one of the five, a builder ("W-3"), or the app itself. */
export function whose(fn: string | null): string {
  if (fn === 'reviewer') return 'audit'
  if (fn === 'validator' || fn === 'planner' || fn === 'judge') return 'adaptation'
  if (fn === 'requester') return 'you'
  return fn !== null && (isJob(fn) || isFlow(fn)) ? fn : 'app'
}
export interface Who {
  name: string
  face?: FaceKind
  no?: number
}
/** A name and a face for someone of the run. `builders` says which builder had which workflow. */
export function whoIs(key: string, builders: ReadonlyMap<string, number>): Who {
  if (isJob(key)) return { name: JOB[key], face: key }
  if (isFlow(key)) {
    const no = builders.get(key)
    return { name: no ? `Builder ${no}` : 'Builder', face: 'builder', no }
  }
  return { name: key === 'you' ? 'You' : 'The app' }
}

/** What the parts of a run do, by the step the record names. */
export const STEP: Record<string, string> = {
  'J2.a': 'Understanding what you want',
  'J2.b': 'Planning the work',
  'J2.c': 'Agreeing on the budget',
  'J2.d': 'Settling a question',
  'J2.e': 'Checking the plan',
  'J2.f': 'Handing out the work',
  'J2.g': 'Checking the result',
  'J2.h': 'Handing it over',
}
export const stepOf = (c: Pick<ModelCall, 'step' | 'fn'>): string => (c.step && STEP[c.step]) || (isFlow(c.step) ? 'Building' : isFlow(c.fn) ? 'Building' : 'Something else')

export const clip = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most).replace(/\s+\S*$/, '')} …` : text)
/** The name of a file. The app's own records are named after the parts of its engine. */
export const fileName = (a: { name: string }): string => a.name.replace(/\batoms\b/g, 'steps')
/** What sent a workflow back: the test by its name, or what it found when it has no name of its own. */
export function whySentBack(back: { check: string; evidence: string | null }): string {
  const found = (back.evidence ?? '').replace(/[.\s]+$/, '')
  const end = found.endsWith('…') ? '' : '.'
  return /^\w{0,6}$/.test(back.check) ? `A test did not pass${found ? `: ${found}` : ''}${end}` : `The test “${back.check}” did not pass${found ? `: ${found}` : ''}${end}`
}

/** The state of a run as a mark. */
export function markOf(status: string): State {
  if (status === 'waiting_user') return 'ask'
  if (status === 'running' || status === 'starting') return 'live'
  if (status === 'queued' || status === 'blocked') return 'wait'
  if (status === 'done' || status === 'done_with_open_items') return 'done'
  return status === 'crashed' ? 'bad' : 'stop'
}
export const isLive = (status: string): boolean => ['running', 'starting', 'waiting_user', 'queued', 'blocked'].includes(status)
export const ENDING: Record<State, string> = { ask: 'waits for you', live: 'at work', wait: 'waiting', done: 'finished', stop: 'stopped', bad: 'broke off', next: '', split: '', off: '' }
export const WHY: Record<StoppedBy, string> = { budget: 'the budget', you: 'you stopped it', closed: 'the app was closed', signed_out: 'it was signed out', offline: 'no connection', fault: 'it broke off' }

/** What held a run up, in a few words, and whether it is a thing for you. Nothing is null. */
export function heldUpBy(r: RunCard): { text: string; yours: boolean } | null {
  const waited = (r.waited_seconds ?? 0) >= 60 ? r.waited_seconds! : null
  if (r.status === 'waiting_user') return { text: waited ? `your answer, ${minutes(waited)}` : 'your answer', yours: true }
  if (r.stopped_by && !(r.stopped_by === 'you' && waited)) return { text: WHY[r.stopped_by], yours: r.stopped_by === 'budget' }
  if (waited) return { text: `your answer, ${minutes(waited)}`, yours: false }
  return r.failed_checks ? { text: count(r.failed_checks, 'failed test'), yours: false } : null
}

/** What the record found, in the words of the app. `one` is about this run, `all` about several of them. */
export const RULE: Record<string, { one: string; all: string }> = {
  review_failed_checks: { one: 'The last check found something that is not right', all: 'The last check found something that was not right' },
  review_could_not_check: { one: 'The last check could not check some points', all: 'The last check could not check some points' },
  workflow_failed: { one: 'A part of the work did not pass its tests', all: 'A part of the work never passed its tests' },
  expected_output_missing: { one: 'A file that was planned was not made', all: 'A file that was planned was not made' },
  model_off_plan: { one: 'Another model did the work than was planned', all: 'Another model did the work than was planned' },
  limit_reached: { one: 'It reached one of its limits', all: 'A limit was reached' },
  run_process_crash: { one: 'It broke off', all: 'The run broke off' },
  checks_could_not_run: { one: 'Some tests could not run', all: 'Some tests could not run' },
  plan_rejected: { one: 'A part of the first plan was turned down', all: 'A part of the first plan was turned down' },
  plan_autofixed: { one: 'The app put a small fault in the plan right by itself', all: 'The app put a small fault in the plan right' },
  telemetry_incomplete: { one: 'A few things that it did were not written down', all: 'Some things were not written down' },
  model_call_incomplete: { one: 'Some calls did not finish', all: 'Some calls did not finish' },
  planned_work_not_run: { one: 'Some planned work was never done', all: 'Some planned work was never done' },
  run_stopped: { one: 'It was stopped', all: 'The run was stopped' },
}
export const findingTitle = (f: Pick<Finding, 'rule' | 'title'>): string => RULE[f.rule]?.one ?? f.title
/** How a point of the last check stands, in one of four words. */
export const POINT: Record<PointState, { mark: State; word: string }> = {
  wrong: { mark: 'bad', word: 'not right' },
  unchecked: { mark: 'off', word: 'could not be checked' },
  remark: { mark: 'done', word: 'passed, with a remark' },
  passed: { mark: 'done', word: 'passed' },
}
export const FOUND: Record<Finding['status'], { mark: State; word: string }> = {
  'Needs attention': { mark: 'bad', word: 'needs a look' },
  Resolved: { mark: 'done', word: 'put right' },
  'Not verified': { mark: 'off', word: 'the record cannot tell' },
  'Run stopped': { mark: 'stop', word: 'the run was stopped' },
}

/** A report to the makers of Sutra about one fault, ready to read and to send by hand: the app sends nothing. */
export function draftOf(f: Finding, d: RunDiagnostic): string {
  const list = (xs: ReadonlyArray<string | number>, none: string): string => (xs.length ? xs.join(', ') : none)
  return `## Summary
${f.title}.

## Expected behavior
${f.expected}

## Actual behavior
${f.actual}

## Impact
${f.impact}

## Run details
- Project: ${d.run.team}
- Run: ${d.run.run_id ?? 'not recorded'} (task ${d.run.task_id})
- Run status: ${d.run.status}
- Stage: ${f.stage}
- Work item: ${f.workflow}
- Related model calls: ${list(f.calls, 'Not recorded')}
- Related files: ${list(f.files, 'Not identified')}
- Evidence: ${f.evidence.length ? f.evidence.join('; ') : 'Not recorded'}
- Finding fingerprint: ${f.fingerprint}

## Reproduction / investigation
Review the linked run records and repeat the same request to check whether this behavior occurs again.

## Duplicate tracking
Search GitHub for fingerprint \`${f.fingerprint}\` before opening a new issue. Attach later matching run IDs to the existing issue.
`
}
