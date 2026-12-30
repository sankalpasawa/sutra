import type { Finding, RunDiagnostic } from '../../api/diagnostics'
import type { State } from '../../components/ui/Mark'
import { addressed, plainMessage } from '../../lib/addressed'
import { modelName } from '../../lib/modelNames'
import { capital, listed } from '../../lib/words'
import { flowCalled, flowNames, missingWords } from './recordRows'
import type { Run } from './runModel'
import { clip, fileName, findingTitle, inWords, isFlow, tag, whoIs, whose } from './words'

/** What was found in a run, told about this run: a title, one line made from its record, and red only where something is missing in the result. */
export interface Told {
  mark: State
  title: string
  text: string
}

/** "a, b, c and 4 more". */
const few = (all: readonly string[]): string => (all.length > 4 ? `${all.slice(0, 3).join(', ')} and ${all.length - 3} more` : listed(all))
const each = (all: readonly string[]): string[] => [...new Set(all)]

/** The limits, by what the engine writes when it stops at one. It stops there also when only you can decide something. */
const LIMITS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(?:Dollar limit|Out of budget)|can't be funded/, 'The budget was used up'],
  [/^The same failure came back twice/, 'The same fault came back twice'],
  [/used (?:its )?\d+ (?:cycles|turns)/, 'It had used all the rounds that it may make'],
]

export function toldOf(f: Finding, run: Run): Told[] {
  const { d } = run
  const right = f.status === 'Resolved'
  const ids = f.workflow.split(', ').filter(isFlow)
  const lines = f.actual.split('\n').filter(Boolean)
  const flows = few(ids.map((id) => flowCalled(id, flowNames(d))))
  const one = (mark: State, text: string, title = findingTitle(f)): Told[] => [{ mark, title, text }]
  switch (f.rule) {
    case 'workflow_failed': {
      const left = run.flows.filter((w) => w.status !== 'done' && !ids.includes(w.id) && w.dependencies.some((id) => ids.includes(id))).map((w) => tag(w.id))
      return one('bad', `${flows}.${left.length ? ` ${few(left)} needed ${ids.length === 1 ? 'it' : 'them'}.` : ''}`)
    }
    case 'planned_work_not_run':
      return one(f.status === 'Needs attention' ? 'bad' : 'stop', `${flows}.`)
    case 'expected_output_missing':
      return one('bad', `${few(d.missing_artifacts.map((m) => `${fileName(m)} (${tag(m.workflow)})`))}.`)
    case 'model_off_plan': {
      const off = run.flows.filter((w) => w.off_plan_models.length > 0)
      const planned = each(off.flatMap((w) => (w.planned_model ? [modelName(w.planned_model)] : [])))
      return one('off', `${few(off.map((w) => tag(w.id)))} ran with ${listed(each(off.flatMap((w) => w.off_plan_models.map(modelName))))}${planned.length ? `, planned was ${listed(planned)}` : ''}.`)
    }
    case 'limit_reached': {
      const asked = (d.run.questions ?? 0) > 0
      const text = asked ? 'It stopped there and asked you.' : 'It did not go on from there.'
      return each(lines.map((l) => LIMITS.find(([words]) => words.test(l))?.[1] ?? 'It could not go on without your decision')).map((title) => ({ mark: asked ? 'ask' : 'stop', title, text }))
    }
    // the list holds the points of the last check that kept the result from being ready, and those have their own rows
    case 'checks_could_not_run':
      return d.audit?.all_pass === false ? [] : one('off', `Nobody knows what ${lines.length === 1 ? 'it' : `these ${inWords(lines.length)}`} would have shown.`)
    case 'model_call_incomplete': {
      const who = each(d.model_calls.filter((c) => f.calls.includes(c.n)).map((c) => whoIs(whose(c.fn), run.builders).name)).map((name) => (name.startsWith('Builder') ? name : `the ${name.replace(/^The /, '')}`))
      return one('off', `${capital(inWords(f.calls.length))} ${f.calls.length === 1 ? 'call' : 'calls'}${who.length ? ` of ${listed(who)}` : ''}. ${right ? 'A later one finished.' : 'No later one finished.'}`)
    }
    case 'plan_rejected':
      return one('off', right ? 'A better one took its place.' : 'Nothing came back under the same name. It may have another name now.')
    case 'plan_autofixed': {
      const where = few(each(lines.flatMap((l) => l.split(' · ').slice(0, -1))).map((x) => (isFlow(x) ? tag(x) : `“${clip(x, 40)}”`)))
      return one('off', where ? `In ${where}.` : '')
    }
    case 'build_retries':
      return one('off', `${few(ids.map(tag))}. ${right ? 'All of it passed in the end.' : 'Not all of it passed in the end.'}`, 'Some of the work needed more than one try')
    case 'conflicts_open':
      return one('off', lines[0]?.replace(/^(\d+) of (\d+) conflict.*$/, '$1 of $2 questions between them are still open.') ?? '', 'The agents did not agree on everything')
    case 'telemetry_incomplete': {
      const missing = missingWords(d)
      return missing === 'None is missing.' ? [] : one('off', `${missing} The page Full record says which.`)
    }
    case 'run_error_logged':
      return one('off', 'The work went on after it.', 'The app wrote down an error of its own')
    case 'run_process_crash':
      return one('bad', 'What was left to do then was not done.')
    case 'review_failed_checks':
      return one('bad', 'On these points the result is not what you asked for.')
    default:
      return one(right ? 'off' : f.status === 'Needs attention' ? 'bad' : f.status === 'Run stopped' ? 'stop' : 'off', f.impact)
  }
}

/** The Reviewer's last words about the result. It wrote them to the Chief of Staff: the address goes, the app's own count at the end goes (the page has these numbers),
 *  and a point has the number or the words that it has in the list of the last check, on the page Work. A number that the list does not know goes too. */
export function noteOf(d: RunDiagnostic): string {
  const named = new Map(d.checks.map((c) => [c.id, typeof c.item === 'number' ? `point ${c.item}` : `“${clip(c.check, 60)}”`]))
  const words = addressed(d.review_note ?? '')
    .text.replace(/\s*Findings \(code tally\):[\s\S]*$/, '')
    .replace(/\b[A-Z]-\d+\b/g, (id) => named.get(id) ?? id)
    .replace(/\s*\([A-VX-Z]-\d+\)|\b[A-VX-Z]-\d+: /g, '')
    .replace(/\b(?:done-when )?item(s?)(?= \d)/gi, 'point$1')
    .replace(/(^|[.!?]\s+)p(?=oints? \d)/g, '$1P')
  return plainMessage(words, flowNames(d)).trim()
}
