import { questionBody } from '../../../api/attention'
import type { DepartmentWire } from '../../../api/orgTeams'
import type { ChatRow, TeamState } from '../../../api/teamRun'
import type { State } from '../../../components/ui/Mark'
import { day, howLong } from '../../../lib/when'
import type { NestNode, Nest } from '../map/nest'
import { flowsIn } from '../map/nest'
import { SIGNED_OUT, lastMoment } from './events'
import { atIt } from './hands'
import type { Hand } from './hands'

/** How a run stands, in one word: what the badge says, which button the bar has, and whether there is a result to look at. */
export type Kind = 'working' | 'asks' | 'ready' | 'stopped' | 'signed-out' | 'budget' | 'crashed' | 'idle'

export interface Standing {
  kind: Kind
  badge: State
  word: string
  h1: string
  sub: string
  /** Which of the five steps is under way: 0 Your idea, 1 Plan, 2 Build, 3 Check; 5 when all are behind it. */
  step: number
}

export interface Facts {
  state: TeamState
  chat: readonly ChatRow[]
  asks: ReadonlyArray<{ kind: string; text: string }>
  dept: Pick<DepartmentWire, 'last_status'>
  name: string
  nest: Nest | null
  hands: ReadonlyMap<string, Hand>
}

const SEND: readonly string[] = ['send_confirm', 'send_approval']
const MONEY: readonly string[] = ['ruling_budget', 'limit']

export const isReady = (s: TeamState): boolean => /^Done/.test(s.outcome) && !s.paused && s.status !== 'running'
export const isSend = (s: TeamState): boolean => s.paused !== null && SEND.includes(s.paused.kind)
export const isRunning = (s: TeamState): boolean => s.status === 'running'
const signedOut = (s: TeamState): boolean => SIGNED_OUT.test(`${s.error} ${s.outcome}`)

const several = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`
const builders = (n: number): string => `${several(n, 'builder')} ${n === 1 ? 'is' : 'are'} at work.`
const money = (n: number): string => `$${Number.isInteger(n) ? n : n.toFixed(2)}`
/** "claude" as the program is called. */
const providerOf = (text: string): string => (/codex/i.test(text) ? 'Codex' : 'Claude')

/** The question that waits, in its own words: the run's, else the one that the list of questions holds for this team. A saved run never waits. */
export function questionOf({ state, chat, asks }: Pick<Facts, 'state' | 'chat' | 'asks'>): string {
  if (state.saved || isRunning(state)) return ''
  const p = state.paused
  if (p) return questionBody(p.questions[0] || p.msg || p.label)
  const last = [...chat].reverse().find((m) => m.who !== 'system')
  if (last?.pause && last.who === 'identity') return questionBody(last.text)
  return asks[0] ? questionBody(asks[0].text) : ''
}

/** The workflow whose checks failed and that a builder is fixing now: the one worth a sentence. */
export const mending = (nest: Nest | null, hands: ReadonlyMap<string, Hand>): NestNode | null =>
  (nest && flowsIn(nest.root).find((n) => n.state === 'bad' && atIt(hands, n.id) && n.flow !== null && n.flow.checks.run > n.flow.checks.passed)) ?? null

/** How the run stands, from its record alone. The counts are those of the tree of circles, so the map and the plan say the same. */
export function standingOf(f: Facts): Standing {
  const { state, nest, hands, name } = f
  if (!state.status && !f.chat.length) return { kind: 'idle', badge: 'next', word: 'Not started', h1: '', sub: '', step: 0 }
  const total = nest?.root.total ?? 0, done = nest?.root.done ?? 0
  const built = total ? `${done} of ${several(total, 'workflow')} built.` : ''
  const safe = total ? `${done} of ${several(total, 'workflow')} ${done === 1 ? 'is' : 'are'} built and safe.` : 'Nothing is lost.'
  const doing = state.step <= 1 ? 0 : state.step <= 5 ? 1 : state.step === 6 ? 2 : 3
  // Build is behind the run only when every workflow that counts is built; a run that stands still stands at the first step that is not done
  const step = total === 0 ? (nest ? doing : Math.min(doing, 2)) : done < total ? (doing < 2 && (isRunning(state) || done === 0) ? doing : 2) : isRunning(state) ? doing : 3
  const at = (kind: Kind, badge: State, word: string, h1: string, sub: string, now = step): Standing => ({ kind, badge, word, h1, sub, step: now })

  if (isReady(state)) {
    const open = state.verdicts.filter((v) => !v.met).length, asked = state.verdicts.length, checks = nest ? checksIn(nest) : null
    const sure = [asked ? (open ? `${asked - open} of ${asked} things you asked for are met.` : `All ${several(asked, 'thing')} you asked for ${asked === 1 ? 'is' : 'are'} checked.`) : '', checks?.run ? `${checks.passed} of ${checks.run} checks passed.` : ''].filter(Boolean).join(' ')
    const left = open > 0 || /^Done with open items/.test(state.outcome)
    return at('ready', 'done', 'Ready', left ? `${name} is done, with something left open.` : `${name} is ready.`, sure || built, 5)
  }
  if (isRunning(state)) {
    const crew = nest ? flowsIn(nest.root).filter((n) => n.state === 'live' || (n.state === 'bad' && atIt(hands, n.id))) : [], bad = mending(nest, hands)
    const working = (h1: string, sub: string): Standing => at('working', state.quietS === null ? 'live' : 'wait', state.quietS === null ? 'Working' : 'Waiting', h1, sub)
    if (state.quietS !== null) return working('Nothing moves at the moment.', `No one has been at work for ${howLong(state.quietS)}. ${built}`.trim())
    if (bad) {
      const n = bad.flow!.checks.run - bad.flow!.checks.passed, who = hands.get(bad.id)?.builder
      return working(n === 1 ? `A check failed in ${bad.tag} ${bad.name}.` : `The Reviewer found ${n} faults in ${bad.tag} ${bad.name}.`, `${who ? `Builder ${who}` : 'A builder'} is fixing ${n === 1 ? 'it' : 'them'}. ${built}`.trim())
    }
    if (doing === 0) return working('Reading your request.', 'The Chief of Staff makes sure that it is clear.')
    if (doing === 1) return working(total > 1 ? `The plan has ${total} workflows so far.` : 'Planning the work.', 'The Planner splits your request into workflows.')
    if (doing === 3) return working('The work is being checked.', built)
    return working(crew.length ? builders(crew.length) : 'The next work is being handed out.', built)
  }
  if (signedOut(state)) return at('signed-out', 'stop', 'Stopped', stoppedOn(state, f.chat, `${providerOf(state.error || state.outcome)} was signed out.`), `${safe} It goes on from there.`)
  if (/^Stopped: budget reached/.test(state.outcome)) return at('budget', 'stop', 'Stopped', budgetLine(state), safe)
  const question = questionOf(f)
  if (question) {
    if (state.paused && MONEY.includes(state.paused.kind) && state.usd?.limit) return at('asks', 'ask', 'Needs you', budgetLine(state), `${built} Nothing goes on until you answer.`.trim())
    return at('asks', 'ask', 'Needs you', question.length <= 90 && !question.includes('\n') ? question : 'The team has a question for you.', isSend(state) ? 'The practice run sent nothing. This is what goes out.' : `${built} It goes on when you have answered.`.trim(), step)
  }
  // the program of the run is gone: the task knows whether you stopped it
  if (f.dept.last_status === 'stopped' && !state.saved) return at('stopped', 'stop', 'Stopped', 'You stopped it.', total ? `${safe} ${total > done ? `${total - done === 1 ? 'The other one waits' : `The other ${total - done} wait`} until you go on.` : ''}`.trim() : 'It waits until you go on.')
  if (state.error || /^(Crashed|Stopped)/.test(state.outcome)) return at('crashed', 'bad', 'Stopped', 'Something went wrong, and it stopped.', `${safe} You can go on from there.`)
  return at('idle', 'next', state.saved ? 'Earlier run' : 'Not at work', state.saved ? `${name} ended here.` : 'Nothing is running.', built)
}

/** The reason, with the day in front when that was not today. */
function stoppedOn(state: TeamState, chat: readonly ChatRow[], why: string): string {
  const d = day(lastMoment(state, chat))
  return d === '' || d === 'today' ? why : `It stopped ${d === 'yesterday' ? d : `on ${d}`}: ${why}`
}

const budgetLine = (s: TeamState): string => (s.usd?.limit ? `The budget of ${money(s.usd.limit)} is used.` : 'The budget is used.')

/** The checks of every workflow that still counts, added up. */
export function checksIn(nest: Nest, node: NestNode = nest.root): { passed: number; run: number } {
  return flowsIn(node).reduce((a, n) => (n.state === 'off' || !n.flow ? a : { passed: a.passed + n.flow.checks.passed, run: a.run + n.flow.checks.run }), { passed: 0, run: 0 })
}
