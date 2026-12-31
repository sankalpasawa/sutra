import type { RunCard } from '../../api/diagnostics'
import { firstTry, openItems, partsOf, testsOf, total } from './runModel'
import type { Run } from './runModel'
import { money, tokens } from '../../lib/money'
import { several } from '../../lib/words'
import { isOpen, minutes, took } from './words'

/** What two runs are set beside each other by. A number the record does not hold is null. */
export interface Side {
  wall: number | null
  usd: number | null
  workflows: number | null
  first: { passed: number; of: number } | null
  tests: number | null
  failed: number | null
  calls: number | null
  waited: number | null
  questions: number | null
  tokens: number | null
  cut: number | null
  again: number | null
  open: number | null
  /** What the record found and nobody put right. */
  problems: number | null
  /** It came to its end. A run that was cut off took and cost less because it did less. */
  finished: boolean
}
export function sideOf(run: Run): Side {
  const tests = testsOf(run)
  return {
    wall: run.wall,
    usd: run.d.totals.usd,
    workflows: run.flows.length,
    first: firstTry(run),
    tests: tests?.ran ?? null,
    failed: tests ? tests.ran - tests.passed : null,
    calls: run.d.model_calls.length,
    waited: run.d.totals.requester_wait_seconds,
    questions: run.d.run.questions ?? null,
    tokens: total([run.d.totals.tokens_in, run.d.totals.tokens_out]),
    cut: run.d.totals.calls_incomplete,
    again: total(run.flows.map((w) => (w.tries ? w.tries - 1 : null))),
    open: run.d.done_when.some((p) => p.pass !== null) ? openItems(run.d) : null,
    problems: run.d.findings.filter(isOpen).length,
    finished: run.d.run.status === 'done' || run.d.run.status === 'done_with_open_items',
  }
}

const middle = (values: Array<number | null | undefined>): number | null => {
  const v = values.filter((x): x is number => typeof x === 'number').sort((a, b) => a - b)
  if (v.length === 0) return null
  const half = Math.floor(v.length / 2)
  return v.length % 2 ? v[half]! : (v[half - 1]! + v[half]!) / 2
}
/** The run in the middle of all: half of them took more, half took less. The list of the runs holds no tests and no calls. */
export function middleOf(cards: readonly RunCard[]): Side {
  const whole = (n: number | null): number | null => (n === null ? null : Math.round(n))
  return {
    wall: middle(cards.map((c) => c.wall_seconds)),
    usd: middle(cards.map((c) => c.usd)),
    workflows: whole(middle(cards.map((c) => c.workflows))),
    first: null,
    tests: null,
    failed: whole(middle(cards.map((c) => c.failed_checks))),
    calls: null,
    waited: middle(cards.map((c) => c.waited_seconds)),
    questions: null,
    tokens: null,
    cut: null,
    again: null,
    open: null,
    problems: null,
    finished: true,
  }
}

export interface Line {
  name: string
  mine: string
  other: string
  /** What is different; empty when it is the same. */
  diff: string
  /** How the open run stands beside the other one; empty where neither is better, or where it can not be said. */
  verdict: 'better' | 'worse' | ''
}
/** An amount as the page writes it: a difference is taken from what the reader sees, else $8.49 and $6.67 are $1.83 apart. */
const cents = (n: number | null): number | null => (n === null ? null : Math.round(n * 100) / 100)
const more = (d: number): string => (d > 0 ? 'more' : 'less')
const near = (d: number, a: number): boolean => Math.abs(d) < Math.max(0.5, a * 0.01)
/** ", 51%": how much of the other run's amount that is. */
const share = (d: number, of: number): string => (of > 0 && Math.round(Math.abs(100 * d) / of) >= 1 ? `, ${Math.round(Math.abs(100 * d) / of)}%` : '')
/** Every line that both runs have a number for: what is different first, what is the same last. `judge` is for two runs of one project: only then
 *  does a difference say that one is better. */
export function linesOf(a: Side, b: Side, judge = false): Line[] {
  const out: Line[] = []
  /** Less is better, but not of a run that never came to its end: it took less because it did less. */
  const less = (d: number): Line['verdict'] => (!judge || d === 0 || !(d < 0 ? a : b).finished ? '' : d < 0 ? 'better' : 'worse')
  const put = (name: string, x: number | null, y: number | null, say: (n: number) => string, diff: (d: number) => string, same: (d: number) => boolean = (d) => d === 0, verdict = less): void => {
    if (x !== null && y !== null) out.push({ name, mine: say(x), other: say(y), diff: same(x - y) ? '' : diff(x - y), verdict: same(x - y) ? '' : verdict(x - y) })
  }
  const none = (): '' => ''
  const zero = (d: number): boolean => d === 0
  const by = (d: number): string => `${Math.abs(d).toLocaleString('en-US')} ${d > 0 ? 'more' : 'fewer'}`
  const plain = (n: number): string => n.toLocaleString('en-US')
  put('Took', a.wall, b.wall, minutes, (d) => `${took(Math.abs(d))} ${more(d)}${share(d, b.wall!)}`, (d) => near(d, a.wall ?? 0))
  put('Cost', cents(a.usd), cents(b.usd), money, (d) => `${money(Math.abs(d))} ${more(d)}${share(d, b.usd!)}`, (d) => Math.abs(d) < 0.005)
  put('Workflows', a.workflows, b.workflows, plain, by, zero, none)
  if (a.first && b.first) {
    const again = a.first.of - a.first.passed - (b.first.of - b.first.passed)
    out.push({ name: 'Passed at the first try', mine: `${a.first.passed} of ${a.first.of}`, other: `${b.first.passed} of ${b.first.of}`, diff: again === 0 ? '' : `${several(Math.abs(again), 'repair')} ${again > 0 ? 'more' : 'fewer'}`, verdict: less(again) })
  }
  put('Tests', a.tests, b.tests, plain, by, zero, none)
  put('Failed tests at the end', a.failed, b.failed, plain, by)
  put('Calls', a.calls, b.calls, plain, by, zero, none)
  put('Calls that did not finish', a.cut, b.cut, plain, by)
  put('Tokens read and written', a.tokens, b.tokens, tokens, (d) => `${tokens(Math.abs(d))} ${more(d)}${share(d, b.tokens!)}`, (d) => Math.abs(d) < 500)
  put('Tried again', a.again, b.again, plain, by)
  put('Points still open', a.open, b.open, plain, by)
  put('Problems still open', a.problems, b.problems, plain, by)
  put('Waited for you', a.waited, b.waited, (n) => (n < 1 ? 'not at all' : minutes(n)), (d) => `${took(Math.abs(d))} ${more(d)}`, (d) => Math.abs(d) < 1)
  put('Questions to you', a.questions, b.questions, plain, by, zero, none)
  return [...out.filter((l) => l.diff), ...out.filter((l) => !l.diff)]
}

/** Which of the two did not come to its end, said under the title. */
export const cutWords = (a: Side, b: Side): string =>
  a.finished ? (b.finished ? '' : 'The other run did not finish.') : `${b.finished ? 'This run did not finish' : 'Neither run finished'}, so taking or costing less does not count as better.`

/** The first sentence of the comparison. */
export function compareWords(a: Side, b: Side): string {
  const said: string[] = []
  const mine = cents(a.usd), other = cents(b.usd)
  if (mine !== null && other !== null) said.push(Math.abs(mine - other) < 0.005 ? 'It cost the same' : `It cost ${money(Math.abs(mine - other))} ${more(mine - other)}`)
  if (a.wall !== null && b.wall !== null) {
    const d = a.wall - b.wall
    const words = near(d, a.wall) ? 'took as long' : `took ${took(Math.abs(d))} ${d > 0 ? 'longer' : 'less'}`
    said.push(said.length ? words : `It ${words}`)
  }
  return said.length ? `${said.join(' and ')}.` : 'Two runs beside each other.'
}

export interface Pair {
  name: string
  mine: number | null
  other: number | null
}
const key = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
/** The cost of each part in both runs. A workflow is the same part when it has the same name. */
export function pairsOf(a: Run, b: Run): Pair[] {
  const theirs = partsOf(b)
  const left = new Set(theirs)
  const pairs = partsOf(a).map((p): Pair => {
    const same = theirs.find((q) => left.has(q) && (p.id ? q.id && key(q.name) === key(p.name) : q.key === p.key))
    if (same) left.delete(same)
    return { name: p.name, mine: p.usd, other: same?.usd ?? null }
  })
  return [...pairs, ...[...left].map((p) => ({ name: p.name, mine: null, other: p.usd }))]
}
