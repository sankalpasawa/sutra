import type { DepartmentWire } from '../../../api/orgTeams'
import type { ChatRow, TeamState } from '../../../api/teamRun'
import type { State } from '../../../components/ui/Mark'
import { moneyLimit } from '../../../lib/money'
import { SIGNED_OUT } from '../../../lib/projectText'
import { day, howLong } from '../../../lib/when'
import { several } from '../../../lib/words'
import type { NestNode, Nest } from '../map/nest'
import { awaits, flowsIn, isPlanned } from '../map/nest'
import { isOpen, isReady, isRunning, questionOf, settled, takenAlong } from '../phase'
import type { TeamAsks } from '../phase'
import { APP_CLOSED, endsWithYourStop, lastMoment } from './events'
import { atIt, atWorkIn } from './hands'
import type { Hand } from './hands'
import { openOf, promisesOf } from './promises'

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
  asks: TeamAsks
  dept: Pick<DepartmentWire, 'last_status' | 'live_task_id' | 'app_closed'>
  name: string
  nest: Nest | null
  hands: ReadonlyMap<string, Hand>
}

const SEND: readonly string[] = ['send_confirm', 'send_approval']
/** The questions about money, as the engine's code begins them. A pause of the kind "limit" alone does not say it: the same failure twice, or too many rounds, is one too. */
const MONEY = /^(This run has used \$|The plan needs about \$|Raise budget by \$|The budget can't be raised)/
const asksMoney = (s: TeamState, question: string): boolean => !!s.usd?.limit && (s.paused?.kind === 'ruling_budget' || (s.paused?.kind === 'limit' && MONEY.test(question)))

export const isSend = (s: TeamState): boolean => s.paused !== null && SEND.includes(s.paused.kind)
const signedOut = (s: TeamState): boolean => SIGNED_OUT.test(`${s.error} ${s.outcome}`)

const builders = (n: number): string => `${several(n, 'builder')} ${n === 1 ? 'is' : 'are'} at work.`
/** "claude" as the program is called. */
const providerOf = (text: string): string => (/codex/i.test(text) ? 'Codex' : 'Claude')

/** The workflow whose checks failed and that a builder is fixing now: the one worth a sentence. */
export const mending = (nest: Nest | null, hands: ReadonlyMap<string, Hand>): NestNode | null =>
  (nest && flowsIn(nest.root).find((n) => n.state === 'bad' && atIt(hands, n.id) && n.flow !== null && n.flow.checks.run > n.flow.checks.passed)) ?? null

/** How the run stands, from its record alone. The counts are those of the tree of circles, so the map and the plan say the same. An earlier run is told as it
 *  ended: nothing of it goes on, and nobody waits. */
export function standingOf(f: Facts): Standing {
  const state = settled(f.state, f.dept), { nest, chat, asks, hands, name } = f
  if ((!state.status || (state.status === 'idle' && !state.runId)) && !chat.length) return { kind: 'idle', badge: 'next', word: 'Not started', h1: '', sub: '', step: 0 }
  const total = nest?.root.total ?? 0, done = nest?.root.done ?? 0
  const built = total ? `${done} of ${several(total, 'workflow')} built.` : ''
  const ended = state.saved ? day(lastMoment(state, chat)) : '', on = ended === 'today' || ended === 'yesterday' ? ended : `on ${ended}`
  const unplanned = !state.saved && !isPlanned(nest)
  const safe = unplanned ? 'The plan was not finished.' : state.saved ? `${built}${ended ? ` It ended ${on}.` : ''}`.trim() : !total ? 'Nothing is lost.' : done === 0 ? 'Nothing is built yet.' : `${done} of ${several(total, 'workflow')} ${done === 1 || total === 1 ? 'is' : 'are'} built and safe.`
  const further = (words: string): string => (state.saved ? safe : `${safe} ${unplanned ? `It can be made again, from ${takenAlong(chat)}.` : words}`)
  const doing = state.step <= 1 ? 0 : state.step <= 5 ? 1 : state.step === 6 ? 2 : 3
  // one that waits for its run with your real data has nothing left to build
  const made = done + (nest ? flowsIn(nest.root).filter(awaits).length : 0)
  // Build is behind the run only when every workflow that counts is built; a run that stands still stands at the first step that is not done
  // the question before a send comes when all of it was tried and checked: only the sending is left
  const step = isSend(state) ? 3 : total === 0 ? (nest ? doing : Math.min(doing, 2)) : made < total ? (doing < 2 && (isRunning(state) || made === 0) ? doing : 2) : isRunning(state) ? doing : 3
  const at = (kind: Kind, badge: State, word: string, h1: string, sub: string, now = step): Standing => ({ kind, badge, word: state.saved ? 'Earlier run' : word, h1, sub, step: now })

  if (isReady(state)) {
    const all = promisesOf(state).filter((p) => p.word !== ''), met = all.filter((p) => p.state === 'done').length, open = openOf(state).length, checks = nest ? checksIn(nest) : null
    const asked = all.length ? (met < all.length ? `${met} of ${all.length} things you asked for are met.` : `All ${several(met, 'thing')} you asked for ${met === 1 ? 'is' : 'are'} checked.`) : ''
    const sure = [asked, checks?.run ? `${checks.passed} of ${checks.run} checks passed.` : ''].filter(Boolean).join(' ') || built
    const left = open ? `, with ${several(open, 'open point')}` : /^Done with open items/.test(state.outcome) ? ', with something left open' : ''
    const now = at('ready', 'done', 'Ready', left ? `${name} is done${left}.` : `${name} is ready.`, `${sure}${ended ? ` Finished ${on}.` : ''}`.trim(), 5)
    return state.saved && open ? { ...now, word: `Earlier run, ${several(open, 'open point')}` } : now
  }
  if (isRunning(state)) {
    // until the map is read, the team's own list says who is at work
    const crew = nest ? atWorkIn(nest, hands).length : state.live.filter((l) => /^W-/.test(l.key)).length, bad = mending(nest, hands)
    const working = (h1: string, sub: string): Standing => at('working', state.quietS === null ? 'live' : 'wait', state.quietS === null ? 'Working' : 'Waiting', h1, sub)
    if (state.quietS !== null) return working('Nothing moves at the moment.', `No one has been at work for ${howLong(state.quietS)}. ${built}`.trim())
    if (bad) {
      const n = bad.flow!.checks.run - bad.flow!.checks.passed, who = hands.get(bad.id)?.builder
      return working(n === 1 ? `A check failed in ${bad.tag} ${bad.name}.` : `The Reviewer found ${n} faults in ${bad.tag} ${bad.name}.`, `${who ? `Builder ${who}` : 'A builder'} is fixing ${n === 1 ? 'it' : 'them'}. ${built}`.trim())
    }
    if (doing === 0) return working('Reading your request.', 'The Chief of Staff makes sure that it is clear.')
    if (doing === 1) return working(total > 1 ? `The plan has ${total} workflows so far.` : 'Planning the work.', 'The Planner splits your request into workflows.')
    if (doing === 3) return working('The work is being checked.', built)
    return working(crew ? builders(crew) : nest ? 'The next work is being handed out.' : 'The team is at work.', built)
  }
  if (signedOut(state)) return at('signed-out', 'stop', 'Stopped', stoppedOn(state, chat, `${providerOf(state.error || state.outcome)} was signed out.`), further('It goes on from there.'))
  if (/^Stopped: budget reached/.test(state.outcome)) return at('budget', 'stop', 'Stopped', budgetLine(state), safe)
  const question = questionOf(state, chat, asks)
  if (question) {
    if (asksMoney(state, question)) return at('asks', 'ask', 'Needs you', budgetLine(state, question), `${built || (nest ? 'Nothing is built yet.' : '')} Nothing goes on until you answer.`.trim())
    if (isSend(state)) return at('asks', 'ask', 'Needs you', 'The messages are ready to go out.', 'The practice run sent nothing. Nothing goes out until you answer.')
    return at('asks', 'ask', 'Needs you', question.length <= 90 && !question.includes('\n') ? question : 'The team has a question for you.', `${built} It goes on when you have answered.`.trim())
  }
  if (!state.saved && f.dept.app_closed) return at('stopped', 'stop', 'Stopped', stoppedOn(state, chat, APP_CLOSED), further('You can go on from there.'))
  // the program of the run is gone: its task knows whether you stopped it, and of a saved run its last words do
  if (state.saved ? /^Stopped: stopped on request/.test(state.outcome) || endsWithYourStop(chat) : f.dept.last_status === 'stopped') return at('stopped', 'stop', 'Stopped', 'You stopped it.', total || unplanned ? further(total > done && done > 0 ? `${total - done === 1 ? 'The other one waits' : `The other ${total - done} wait`} until you go on.` : '').trim() : state.saved ? safe : 'It waits until you go on.')
  // for a moment after it ended, by your Stop too, and after the app was opened again, its team's row still says that it works: why it ended is not known yet
  if (!state.saved && isOpen(f.dept) && (state.error || /^(Crashed|Stopped)/.test(state.outcome))) return at('stopped', 'stop', 'Stopped', 'The work has stopped.', further('You can go on from there.'))
  if (state.error || /^(Crashed|Stopped)/.test(state.outcome)) return at('crashed', 'bad', 'Stopped', 'Something went wrong, and it stopped.', further('You can go on from there.'))
  return at('idle', 'next', 'Not at work', state.saved ? `${name} ended here.` : 'Nothing is running.', state.saved ? safe : built)
}

/** The reason, with the day in front when that was not today. An earlier run says its day after it. */
function stoppedOn(state: TeamState, chat: readonly ChatRow[], why: string): string {
  const d = state.saved ? '' : day(lastMoment(state, chat))
  return d === '' || d === 'today' ? why : `It stopped ${d === 'yesterday' ? d : `on ${d}`}: ${why}`
}

/** From this share of its budget on, a run has "almost used" it. */
const ALMOST = 0.8
/** The engine also stops when what is left does not pay for the next step, and it asks before anything is built when the plan needs more than there is
 *  ("The plan needs about $8 in all. ...", `_ask_money` in the engine's j2.py): then the sum of the plan is the news. */
function budgetLine({ usd }: TeamState, question = ''): string {
  if (!usd?.limit) return 'The budget is used.'
  const plan = /The plan needs about (\$[\d,]+(?:\.\d+)?)/.exec(question)?.[1], limit = moneyLimit(usd.limit)
  if (plan) return `The plan needs about ${plan}, and you gave ${limit}.`
  if (usd.limit - usd.used < 0.01) return `The budget of ${limit} is used.`
  return usd.used >= usd.limit * ALMOST ? `The budget of ${limit} is almost used.` : `The next step needs more than what is left of ${limit}.`
}

/** The checks of every workflow that still counts, added up. */
export function checksIn(nest: Nest, node: NestNode = nest.root): { passed: number; run: number } {
  return flowsIn(node).reduce((a, n) => (n.state === 'off' || !n.flow ? a : { passed: a.passed + n.flow.checks.passed, run: a.run + n.flow.checks.run }), { passed: 0, run: 0 })
}
