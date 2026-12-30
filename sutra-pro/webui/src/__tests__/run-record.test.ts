/** What the run page works out from a run's record, without drawing anything: who built what and when, how the run stands, what happened, its plan, its
 *  files and its address. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseRunGraph } from '../api/runGraph'
import { mapOutbox } from '../api/teamDocs'
import type { FileList, MainResult, RunFile, RunRecord } from '../api/teamResult'
import { mapGroups, mapRunRecord } from '../api/teamResult'
import type { MapWorkflow } from '../api/runMap'
import { mapTeamState } from '../api/teamRun'
import type { TeamState } from '../api/teamRun'
import { fileKind, parseTable } from '../lib/files'
import { beganAt } from '../lib/when'
import { charterText } from '../screens/team/files/charter'
import { copiesOf } from '../screens/team/files/copies'
import { around, diffLines } from '../screens/team/files/diff'
import { fileTree, filesOf, firstFile, isFolder } from '../screens/team/files/fileTree'
import { buildNest } from '../screens/team/map/nest'
import type { Nest } from '../screens/team/map/nest'
import { countsOf, firstOpen, rowsOf } from '../screens/team/plan/planRows'
import { sideBySide } from '../screens/team/plan/sideBySide'
import { changeLine, copyKind, mainFile } from '../screens/team/result/record'
import { readView, writeView } from '../screens/team/run/address'
import { eventsOf, lastMoment } from '../screens/team/run/events'
import { dater, goesOn, handsOf, momentsOf } from '../screens/team/run/hands'
import { lately, toolIcon, upNext } from '../screens/team/run/Strip'
import { openOf, promisesOf } from '../screens/team/run/promises'
import { standingOf } from '../screens/team/run/standing'
import type { Facts } from '../screens/team/run/standing'
import { T0, call, file, flow, live, runAt, said } from '../test/runKit'
import fixture from '../test/fixtures/teamState.web-design.json'
import res from '../test/fixtures/teamResult.web-design.json'

const RUN = runAt(T0)
const at = (hhmmss: string): number => T0 + (Number(hhmmss.slice(0, 2)) - 9) * 3600 + Number(hhmmss.slice(3, 5)) * 60 + Number(hhmmss.slice(6, 8))
const st = (over: Record<string, unknown> = {}): TeamState => mapTeamState({ ...fixture, run_id: RUN, chat: [], paused: null, ...over })
const nestOf = (flows: MapWorkflow[], busy: string[] = [], working = true, quiet = false): Nest =>
  buildNest({ groups: [], workflows: flows }, 'Studio', { busy: new Set(busy), asks: new Set(), live: working, quiet })

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 11, 1, 12, 0, 0))
})
afterEach(() => vi.useRealTimers())

describe('when a run began, and the days of its clock times', () => {
  it('reads the moment from the id, which is written in UTC, and nothing from an id of another shape', () => {
    expect(beganAt('j2-20261201-090000-cafe')).toBe(Date.UTC(2026, 11, 1, 9) / 1000)
    expect(beganAt(RUN)).toBe(T0)
    expect(beganAt('r_1')).toBeNull()
  })
  it('a clock that goes back is the next day; a few minutes back is not', () => {
    const t = dater(RUN)
    expect(t('23:50:00')).toBe(at('23:50:00'))
    expect(t('23:48:00')).toBe(at('23:48:00'))
    expect(t('00:10:00')).toBe(at('23:50:00') + 20 * 60)
    expect(t('soon')).toBeNull()
  })
})

describe('the builders', () => {
  it('a workflow goes to the lowest number that is free when it begins, and its calls are added up', () => {
    const hands = handsOf(st({ call_log: [call(1, 'W-1', '09:10:00', 300, 1), call(2, 'W-2', '09:12:00', 300, 2), call(3, 'W-1', '09:14:00', 120, 0.5), call(4, 'W-3', '09:30:00', 300, 1)], live_calls: {} }))
    expect(hands.get('W-1')).toMatchObject({ builder: 1, seconds: 420, usd: 1.5, calls: 2, to: at('09:14:00') })
    expect(hands.get('W-2')!.builder).toBe(2)
    expect(hands.get('W-3')!.builder).toBe(1)
  })
  it('one at work has no end yet, and a function is no builder', () => {
    const hands = handsOf(st({ call_log: [call(1, 'adaptation', '09:03:00', 60)], live: live({ 'W-1': at('09:20:00') }) }))
    expect([...hands.keys()]).toEqual(['W-1'])
    expect(hands.get('W-1')).toMatchObject({ builder: 1, to: null, from: at('09:20:00') })
  })
})

describe('a run that goes on from an earlier one', () => {
  const DAY = 86_400, day0 = runAt(T0 - 7 * DAY), day1 = runAt(T0 - DAY + 60)
  // three parts: a week ago, yesterday, and today; the engine names the part before in the first line of each
  const chat = [
    said(1, 'user', 'Build it', '09:00:05'), said(2, 'system', 'Stopped: stopped on request', '22:05:00'), said(3, 'identity', 'Late.', '00:10:00'),
    said(4, 'system', `Continuing run ${day0}, which stopped before it finished: the team keeps its charter`, '09:01:00'), said(5, 'user', 'Build it', '09:01:01'),
    said(6, 'system', `Continuing from run ${day1}: the team keeps its charter`, '09:00:02'), said(7, 'user', 'And a map', '09:00:03'),
  ]
  it('every row has the day of the part that it was written in', () => {
    expect(momentsOf(RUN, chat)).toEqual([T0 - 7 * DAY + 5, at('22:05:00') - 7 * DAY, at('00:10:00') - 6 * DAY, T0 - DAY + 60, T0 - DAY + 61, T0 + 2, T0 + 3])
    expect(momentsOf(RUN, [said(1, 'user', 'Continuing run j2-20200101-000000-aaaa, please')])).toEqual([T0 + 5]) // only the engine's own line counts
    expect([goesOn(chat), goesOn(chat.slice(0, 3))]).toEqual([true, false])
  })
  it('what happened stands in its order, the oldest part last, and the last sign of life is one of the newest part', () => {
    const state = st({ call_log: [call(1, 'adaptation', '09:03:00', 60)] })
    const events = eventsOf({ state, chat, nest: null, hands: handsOf(state) })
    expect(events.map((e) => [e.before, e.at - T0])).toEqual([
      ['You wrote:', 3], ['The run went on with your request.', 61 - DAY], ['The Chief of Staff wrote:', at('00:10:00') - T0 - 6 * DAY],
      ['You stopped it.', at('22:05:00') - T0 - 7 * DAY], ['You sent the request.', 5 - 7 * DAY],
    ])
    expect(lastMoment(state, chat)).toBe(at('09:03:00'))
  })
  it('a call that it took over has its own moment, so that every workflow has its builder, its time and its cost', () => {
    const then = (hhmmss: string): object => ({ at: new Date((at(hhmmss) - 7 * DAY) * 1000).toISOString() })
    const state = st({ call_log: [{ ...call(1, 'adaptation', '09:03:00', 60), ...then('09:03:00') }, { ...call(2, 'W-1', '23:10:00', 300, 1), ...then('23:10:00') }, call(3, 'W-2', '09:05:00', 60, 2)] })
    const hands = handsOf(state)
    expect(hands.get('W-1')).toEqual({ builder: 1, from: at('23:05:00') - 7 * DAY, to: at('23:10:00') - 7 * DAY, seconds: 300, usd: 1, calls: 1 })
    expect(hands.get('W-2')).toMatchObject({ builder: 1, to: at('09:05:00') })
    const events = eventsOf({ state, chat: [], nest: nestOf([flow('W-1', { later: 'W-2' }), flow('W-2', { cycle: 2 })]), hands })
    expect(events.map((e) => [e.before, e.note, e.at])).toEqual([['Builder 1 finished', '3 checks passed', at('09:05:00')], ['The plan is written.', '1 workflow', at('09:03:00') - 7 * DAY]])
  })
})

describe('what happened', () => {
  it('the newest first: your request, the plan, each workflow that was finished', () => {
    const state = st({ call_log: [call(1, 'adaptation', '09:03:00', 60), call(2, 'W-1', '09:10:00', 300), call(3, 'W-1', '09:12:00', 60)] })
    const nest = nestOf([flow('W-1', { name: 'Fetch', checks: { passed: 2, run: 2 } }), flow('W-2', { status: 'running' })])
    const events = eventsOf({ state, chat: [said(1, 'user', 'Build it'), said(2, 'user', 'And a map', '09:11:00')], nest, hands: handsOf(state) })
    expect(events.map((e) => [e.before, e.flow?.name ?? '', e.after, e.note])).toEqual([
      ['Builder 1 finished', 'Fetch', '.', '2 checks passed, at the second try'],
      ['You wrote:', '', '“And a map”', ''],
      ['The plan is written.', '', '', '2 workflows'],
      ['You sent the request.', '', '', ''],
    ])
    expect(lastMoment(state, [])).toBe(at('09:12:00'))
  })

  it('a failed check and a stop are read from the engine\'s own lines; what the functions write to each other stays inside', () => {
    const rows = [
      said(1, 'user', 'Build it'),
      said(2, 'priority', '@W-1 Builder Envelope check for W-1: within limits.', '09:05:00', false),
      said(3, 'coordination', '@Priority W-1 is ready.', '09:06:00', false),
      said(12, 'system', 'Code ran 8 check(s) for W-1 (attempt 1 of 3): 3 failed: a; b (exited 1); c.', '09:06:30', false),
      said(4, 'system', 'W-1.a1, W-1.a2 failed its checks on all 3 attempts. Code sends the receipts to Adaptation.', '09:07:00', false),
      said(5, 'identity', '@Requester I have what I need.', '09:08:00'),
      { ...said(6, 'identity', '@Requester @Adaptation Which colour?\nOption 1: Red\nOption 2: Blue', '09:09:00'), pause: true },
      said(7, 'user', 'Option 2', '09:10:00'),
      said(8, 'system', 'Stopped: CallCancelledError: stopped', '09:11:00', false),
      said(9, 'system', 'Stopped: stopped on request.', '09:11:02', false),
      said(10, 'user', 'Build it', '09:20:00'),
      said(11, 'system', 'Stopped: budget reached, $5 of $5.', '09:30:00', false),
    ]
    const state = st({ call_log: [call(2, 'W-1', '09:06:00', 30), call(3, 'W-1', '09:06:50', 10), call(1, 'audit', '09:29:00', 30)] })
    const events = eventsOf({ state, chat: rows, nest: nestOf([flow('W-1', { name: 'Fetch', checks: { passed: 0, run: 1 } })]), hands: handsOf(state) })
    const words = (inside: boolean): string[] => events.filter((e) => e.inside === inside).map((e) => `${e.before} ${e.flow?.tag ?? ''}${e.after}`.trim())
    expect(words(false)).toEqual([
      'The run stopped: its budget was reached.',
      'The Reviewer checked the work.',
      'The run went on with your request.',
      'You stopped it.',
      'You answered: “Blue”',
      'The Chief of Staff asked you: “Which colour?”',
      'The Chief of Staff wrote: “I have what I need.”',
      'The Planner decides what comes next for W1: its checks failed.',
      'The Reviewer ran the 8 checks of W1: 5 passed, 3 failed. Builder 1 works on it again.',
      'You sent the request.',
    ])
    expect(words(true)).toEqual(['The Orchestrator wrote to the Budget Manager: “W1 is ready.”', 'The Budget Manager wrote to W1: “Envelope check for W1: within limits.”'])
  })
  it.each([
    ['Stopped: the claude CLI is not signed in', 'The run stopped: the account was signed out.'],
    ['Stopped: ValueError: a path', 'Something went wrong, and the run stopped.'],
  ])('%s', (line, words) => {
    expect(eventsOf({ state: st({}), chat: [said(1, 'system', line, '09:05:00', false)], nest: null, hands: new Map() })[0]!.before).toBe(words)
  })
  it('your Stop is the reason, also when the record names what it broke off; a budget that is used, and an earlier stop, keep theirs', () => {
    const stops = (last: string, chat = [said(1, 'system', 'Stopped: ValueError: cut off', '09:05:00', false), said(2, 'user', 'Go on', '09:08:00'), said(3, 'system', last, '09:20:00', false)]): string[] =>
      eventsOf({ state: st({ status: 'waiting' }), chat, nest: null, hands: new Map(), dept: { last_status: 'stopped' } }).filter((e) => e.sign === 'stop').map((e) => e.before)
    expect(stops('Stopped: CallCancelledError: gone')).toEqual(['You stopped it.', 'Something went wrong, and the run stopped.'])
    expect(stops('Stopped: budget reached, $5 of $5.')[0]).toBe('The run stopped: its budget was reached.')
  })
  describe('your Stop, then an error of the program that was just being closed, then where the files are', () => {
    const chat = [said(1, 'user', 'Build it'), said(2, 'system', 'Stopped: stopped on request.', '09:20:00', false), said(3, 'system', "Stopped: KeyError: 'atom'", '09:20:04', false), said(4, 'system', 'The files of this run are in out/.', '09:20:05', false)]
    const told = (dept: object | undefined, more: object = {}, rows = chat): string[] => eventsOf({ state: st({ status: 'waiting', ...more }), chat: rows, nest: null, hands: new Map(), dept: dept as Facts['dept'] }).filter((e) => e.sign === 'stop').map((e) => e.before)
    it('is one stop, and yours, with the server\'s word or without it', () => {
      expect(told({ last_status: 'stopped' })).toEqual(['You stopped it.'])
      expect(told(undefined, { saved: 'j2-x' })).toEqual(['You stopped it.'])
      expect(told({ last_status: 'stopped' }, {}, chat.filter((_, i) => i !== 1))).toEqual(['You stopped it.'])
    })
    it('is what an earlier run says in its headline too', () => {
      const s = standingOf({ state: st({ status: 'saved', saved: 'j2-x', outcome: "Stopped: KeyError: 'atom'" }), chat, asks: [], dept: { last_status: 'running' } as Facts['dept'], name: 'Studio', nest: null, hands: new Map() })
      expect(s).toMatchObject({ kind: 'stopped', badge: 'stop', h1: 'You stopped it.' })
    })
    it('keeps its own words when the app was closed, and an error before new work stays an error', () => {
      expect(told({ last_status: 'stopped', closed_runs: [RUN] })).toEqual(['The app was closed while it ran.'])
      expect(told({ last_status: 'stopped' }, {}, [said(1, 'system', "Stopped: KeyError: 'atom'", '09:20:04', false), said(2, 'user', 'Go on', '09:21:00')])).toEqual(['Something went wrong, and the run stopped.'])
    })
  })
  it('each stop keeps its own words when the run goes on: the app was closed over one part, and you stopped the other', () => {
    const [first, second] = [runAt(T0 - 2 * 86_400), runAt(T0 - 86_400)]
    const chat = [
      said(1, 'user', 'Build it'), said(2, 'system', 'Stopped: budget reached, $5 of $5.', '09:10:00', false), said(3, 'user', 'Option 1', '09:12:00'),
      said(4, 'system', 'Stopped: ModelError: the model port was closed', '09:20:00', false), said(5, 'system', 'Stopped: stopped on request.', '09:20:00', false),
      said(6, 'system', `Continuing run ${first}, which stopped before it finished`, '09:00:01', false), said(7, 'user', 'Build it', '09:00:01'), said(8, 'system', 'Stopped: stopped on request.', '09:20:00', false),
      said(9, 'system', `Continuing run ${second}, which stopped before it finished`, '09:00:01', false), said(10, 'user', 'Build it', '09:00:01'),
    ]
    const stops = (closed_runs: string[], rows = chat, run = RUN): string[] =>
      eventsOf({ state: st({ status: 'running', run_id: run }), chat: rows, nest: null, hands: new Map(), dept: { last_status: 'running', closed_runs } }).filter((e) => e.sign === 'stop').map((e) => e.before)
    const BUDGET = 'The run stopped: its budget was reached.', CLOSED = 'The app was closed while it ran.', YOURS = 'You stopped it.'
    expect(stops([first], chat.slice(0, 5), first)).toEqual([CLOSED, BUDGET])
    expect(stops([first])).toEqual([YOURS, CLOSED, BUDGET])
    expect(stops([second])).toEqual([CLOSED, YOURS, BUDGET])
  })
  it.each([
    [T0 + 3600 * 3 - 60, 'Just now'], [T0, 'This morning'], [T0 - 86_400, 'Yesterday'], [T0 - 2 * 86_400, 'On Sunday'], [T0 - 7 * 86_400, 'On 24 Nov'],
  ])('when that was: %s, %s', (then, words) => {
    expect(lately(then)).toBe(words)
  })
})

describe('how a run stands', () => {
  const facts = (over: Partial<Facts> & { state: TeamState }): Facts => ({ chat: [], asks: [], dept: { last_status: '' } as Facts['dept'], name: 'Studio', nest: null, hands: handsOf(over.state), ...over })
  const four = (done: number, busy: string[] = []): Nest => nestOf([1, 2, 3, 4].map((n) => flow(`W-${n}`, { status: n <= done ? 'done' : busy.includes(`W-${n}`) ? 'running' : 'registered', checks: { passed: 1, run: 1 } })), busy)

  it.each([
    ['nothing ran yet', { state: st({ status: '' }) }, 'idle', 'Not started', ''],
    ['nothing ran yet, as the server says it', { state: st({ status: 'idle', run_id: null }) }, 'idle', 'Not started', ''],
    ['reading the request', { state: st({ status: 'running', step: 1 }) }, 'working', 'Working', 'Reading your request.'],
    ['planning', { state: st({ status: 'running', step: 3 }), nest: four(0) }, 'working', 'Working', 'The plan has 4 workflows so far.'],
    ['building', { state: st({ status: 'running', step: 6 }), nest: four(2, ['W-3', 'W-4']) }, 'working', 'Working', '2 builders are at work.'],
    ['nobody at work for a while', { state: st({ status: 'running', step: 6, quiet: { seconds: 7440 } }), nest: four(2) }, 'working', 'Waiting', 'Nothing moves at the moment.'],
    ['a question', { state: st({ status: 'waiting', step: 6 }), asks: [{ text: 'Which colour?' }], nest: four(2) }, 'asks', 'Needs you', 'Which colour?'],
    ['you stopped it', { state: st({ status: 'waiting', step: 6 }), dept: { last_status: 'stopped' } as Facts['dept'], nest: four(3) }, 'stopped', 'Stopped', 'You stopped it.'],
    ['the budget is used', { state: st({ status: 'waiting', outcome: 'Stopped: budget reached' }) }, 'budget', 'Stopped', 'The budget is used.'],
    ['it crashed', { state: st({ status: 'waiting', outcome: 'Crashed: boom' }) }, 'crashed', 'Stopped', 'Something went wrong, and it stopped.'],
    ['its record broke off and its team is not read again yet', { state: st({ status: 'waiting', outcome: 'Crashed: the program is gone' }), dept: { last_status: 'running' } as Facts['dept'] }, 'stopped', 'Stopped', 'The work has stopped.'],
    ['the app was closed over it', { state: st({ status: 'waiting', outcome: '' }), dept: { last_status: 'crashed', app_closed: true } as Facts['dept'], nest: four(3) }, 'stopped', 'Stopped', 'The app was closed while it ran.'],
    ['the app asked it to stop when it was closed', { state: st({ status: 'waiting', outcome: 'Stopped: stopped on request' }), dept: { last_status: 'stopped', app_closed: true } as Facts['dept'] }, 'stopped', 'Stopped', 'The app was closed while it ran.'],
    ['Claude was signed out', { state: st({ status: 'waiting', error: 'Claude is not signed in' }) }, 'signed-out', 'Stopped', 'Claude was signed out.'],
    ['ready', { state: st({ status: 'waiting', outcome: 'Done' }), nest: four(4) }, 'ready', 'Ready', 'Studio is ready.'],
    ['ready with something open that nobody named', { state: st({ status: 'waiting', outcome: 'Done with open items' }) }, 'ready', 'Ready', 'Studio is done, with something left open.'],
    ['a saved run', { state: st({ status: 'saved', saved: 'j2-x', outcome: '' }), asks: [{ text: 'Which colour?' }] }, 'idle', 'Earlier run', 'Studio ended here.'],
    ['a question of a run that you stopped', { state: st({ status: 'waiting', paused: { kind: 'fact', questions: ['Which colour?'] }, outcome: 'Paused: waiting' }), dept: { last_status: 'stopped' }, nest: four(2) }, 'stopped', 'Stopped', 'You stopped it.'],
    ['your Stop, while the row of the team still says that it works', { state: st({ status: 'waiting', step: 2, outcome: 'Stopped: stopped on request' }), dept: { last_status: 'running', live_task_id: 'tsk_1' } as Facts['dept'] }, 'stopped', 'Stopped', 'The work has stopped.'],
    ['a question of a run that broke off', { state: st({ status: 'waiting', paused: { kind: 'fact', questions: ['Which colour?'] }, outcome: 'Paused: waiting' }), dept: { last_status: 'crashed' }, nest: four(4) }, 'crashed', 'Stopped', 'Something went wrong, and it stopped.'],
    ['the last word before a stop was a question', { state: st({ status: 'waiting', outcome: 'Stopped: stopped on request' }), chat: [said(1, 'identity', 'Which colour?'), said(2, 'system', 'Stopped')].map((m) => ({ ...m, pause: m.who === 'identity' })), dept: { last_status: 'stopped' } }, 'stopped', 'Stopped', 'You stopped it.'],
  ])('%s', (_name, over, kind, word, h1) => {
    expect(standingOf(facts(over as { state: TeamState }))).toMatchObject({ kind, word, h1 })
  })

  it('a stopped run says what is safe and what waits; the counts are those of the circles', () => {
    expect(standingOf(facts({ state: st({ status: 'waiting', step: 6 }), dept: { last_status: 'stopped' } as Facts['dept'], nest: four(3) })).sub).toBe('3 of 4 workflows are built and safe. The other one waits until you go on.')
    expect(standingOf(facts({ state: st({ status: 'waiting', step: 6 }), dept: { last_status: 'stopped' } as Facts['dept'], nest: four(0) })).sub).toBe('Nothing is built yet.')
  })
  it('a budget is used when nothing is left of it, and else almost', () => {
    const of = (used: number): string => standingOf(facts({ state: { ...st({ status: 'waiting', outcome: 'Stopped: budget reached' }), usd: { used, limit: 60 } } as TeamState })).h1
    expect([of(60.2), of(60), of(59.13)]).toEqual(['The budget of $60 is used.', 'The budget of $60 is used.', 'The budget of $60 is almost used.'])
  })
  it('a plan that needs more than its budget names both sums, and money that is hardly touched is not "almost used"', () => {
    const at = (kind: string, question: string, used: number): object => standingOf(facts({ state: { ...st({ status: 'waiting', step: 2, paused: { kind, questions: [question] } }), usd: { used, limit: 7 } } as TeamState }))
    expect(at('limit', 'The plan needs about $8 in all. How should we go on?', 0.16)).toMatchObject({ kind: 'asks', h1: 'The plan needs about $8, and you gave $7.' })
    expect(at('limit', 'Raise budget by $3 and keep going, or stop here?', 2.5)).toMatchObject({ kind: 'asks', h1: 'The next step needs more than what is left of $7.' })
    expect(at('limit', 'Raise budget by $3 and keep going, or stop here?', 6.4)).toMatchObject({ kind: 'asks', h1: 'The budget of $7 is almost used.' })
  })
  it.each([
    ['The same problem came back twice. Keep going, leave out what is not right, or finish as it is?'],
    ['The team paused after a round of work. Keep going, or finish as it is?'],
  ])('a limit that is not about money has its own question as the headline: %s', (question) => {
    const { h1, sub } = standingOf(facts({ state: { ...st({ status: 'waiting', step: 6, paused: { kind: 'limit', questions: [question] } }), usd: { used: 1.4, limit: 20 } } as TeamState }))
    expect(h1).toBe(question.length <= 90 ? question : 'The team has a question for you.')
    expect(`${h1} ${sub}`).not.toMatch(/budget|\$|left of/)
  })
  it('before a send only the sending is left: the run stands at "Check"', () => {
    const state = st({ status: 'waiting', step: 6, paused: { kind: 'send_approval', questions: ['May I send 14 reminders now?'] } })
    expect(standingOf(facts({ state, nest: four(3) }))).toMatchObject({ kind: 'asks', step: 3, h1: 'The messages are ready to go out.' })
  })
  it.each([
    ['checking with work left to build', 8, 3, 'waiting', 2],
    ['planning again with work built', 4, 3, 'waiting', 2],
    ['planning again while it runs', 4, 3, 'running', 1],
    ['everything built, and stopped', 6, 4, 'waiting', 3],
    ['checking', 7, 4, 'running', 3],
  ])('the step of a run that is %s', (_name, step, done, status, at) => {
    expect(standingOf(facts({ state: st({ status, step }), dept: { last_status: 'stopped' } as Facts['dept'], nest: four(done) })).step).toBe(at)
  })
  describe('an earlier run', () => {
    const LONG_AGO = T0 - 7 * 86_400
    const saved = (over: Record<string, unknown>): object => ({ ...st({ status: 'saved', saved: runAt(LONG_AGO), run_id: runAt(LONG_AGO), wanted: [], ...over }) })
    const of = (over: Record<string, unknown>, done = 4) => standingOf(facts({ state: saved(over) as TeamState, nest: four(done), chat: [said(1, 'system', 'The end', '09:30:00')] }))
    it('says that it is one, how it ended, when, and what it left open; nothing of it goes on', () => {
      expect(of({ outcome: 'Done' })).toMatchObject({ kind: 'ready', badge: 'done', word: 'Earlier run', h1: 'Studio is ready.', sub: '4 of 4 checks passed. Finished on 24 Nov.' })
      expect(of({ outcome: 'Done with open items: shipped. rate_table is not built: it needs a file.' })).toMatchObject({ word: 'Earlier run, 1 open point', h1: 'Studio is done, with 1 open point.' })
      expect(of({ outcome: 'Stopped: stopped on request' }, 2)).toMatchObject({ kind: 'stopped', badge: 'stop', word: 'Earlier run', h1: 'You stopped it.', sub: '2 of 4 workflows built. It ended on 24 Nov.' })
      expect(of({ outcome: 'Crashed: boom' }, 2)).toMatchObject({ kind: 'crashed', badge: 'bad', word: 'Earlier run', h1: 'Something went wrong, and it stopped.', sub: '2 of 4 workflows built. It ended on 24 Nov.' })
    })
  })

  it('the points that a finished run names as open are not met: the headline and the list say the same number', () => {
    const goal = { done_when: ['It opens.', 'It sends (once); never twice.', 'It reads the token.'] }
    const audits = [{ results: goal.done_when.map((criterion) => ({ criterion, pass: true, note: 'Seen.' })) }]
    const outcome = 'Done with open items: not every done-when item is built. Still not workable: done-when item 2: It sends (once); never twice. (not built: the check points at a file (run.py) that is not there.); done-when item 3: It reads the token blocked: needs the token. Send it as a follow-up to finish.; the_rate table is not built: it needs a file; W-4\'s real run did not pass: no receipt.'
    const state = st({ status: 'waiting', outcome, goal, audits })
    expect(promisesOf(state)).toEqual([
      { text: 'It opens.', state: 'done', word: 'met', note: 'Seen.' },
      { text: 'It sends (once); never twice.', state: 'ask', word: 'not met', note: 'The check points at a file (run.py) that is not there.' },
      { text: 'It reads the token.', state: 'ask', word: 'not met', note: 'Needs the token. Send it as a follow-up to finish' },
    ])
    expect(openOf(state).slice(2)).toEqual([
      { text: 'The_rate table is not built.', state: 'ask', word: '', note: 'It needs a file' },
      { text: 'The run of W4 with real data did not pass.', state: 'ask', word: '', note: 'No receipt' },
    ])
    expect(standingOf(facts({ state, nest: four(4) }))).toMatchObject({ h1: 'Studio is done, with 4 open points.', sub: '1 of 3 things you asked for are met. 4 of 4 checks passed.' })
    expect(openOf(st({ status: 'waiting', outcome: 'Done: all of it. x is not built: no', goal, audits }))).toEqual([])
  })

  it('met with a remark is met; what could not be checked is no fault, and still open', () => {
    const goal = { done_when: ['It opens.', 'It is quick.', 'It sends.', 'It looks good.'] }
    const row = (i: number, verdict: string): object => ({ criterion: goal.done_when[i], verdict, pass: verdict.startsWith('PASS'), note: verdict.toLowerCase() })
    const audits = [{ results: [row(0, 'PASS'), row(1, 'PASS_WITH_WARNING'), row(2, 'BLOCKED_BY_EVIDENCE'), row(3, 'NEEDS_REVISION')] }]
    const state = st({ status: 'waiting', outcome: 'Done with open items: shipped. Still not workable: done-when item 3: It sends (blocked: no key)', goal, audits })
    expect(promisesOf(state).map((p) => [p.state, p.word, p.note])).toEqual([
      ['done', 'met', 'pass'], ['done', 'met, with a remark', 'pass_with_warning'], ['off', 'could not be checked', 'blocked_by_evidence'], ['ask', 'not met', 'needs_revision'],
    ])
    expect(openOf(state).map((p) => p.text)).toEqual(['It sends.', 'It looks good.'])
    expect(standingOf(facts({ state, nest: four(4) }))).toMatchObject({ h1: 'Studio is done, with 2 open points.', sub: '2 of 4 things you asked for are met. 4 of 4 checks passed.' })
  })

  it('a workflow that waits for its run with your real data is not counted as built, and a finished run names it as open', () => {
    const nest = nestOf([flow('W-1'), flow('W-2', { awaitsRealRun: true })])
    const stopped = standingOf(facts({ state: st({ status: 'waiting', outcome: 'Stopped: stopped on request' }), nest }))
    expect(stopped.sub).toMatch(/^1 of 2 workflows is built and safe\./)
    expect(stopped.step).toBe(3) // nothing is left to build
    const over = st({ status: 'done', outcome: "Done with open items: W-2's real run has not run" })
    expect(openOf(over).map((p) => p.text)).toEqual(['The run of W2 with real data has not happened.'])
    expect(standingOf(facts({ state: over, nest })).h1).toBe('Studio is done, with 1 open point.')
  })

  it('nobody is at work in a run that does not run, whatever its record says', () => {
    const at_work = { live: live({ audit: T0 }) }
    expect([st({ status: 'running', ...at_work }).live.length, st({ status: 'waiting', ...at_work }).live.length]).toEqual([1, 0])
  })

  it('failed checks of a workflow that is being mended are the headline, and once it is mended they are not', () => {
    const flows = [flow('W-1'), flow('W-2', { name: 'Letter', status: 'running', checks: { passed: 5, run: 8 } })]
    const state = st({ status: 'running', step: 6, live: live({ 'W-2': at('09:20:00') }) })
    expect(standingOf(facts({ state, nest: nestOf(flows, ['W-2']) }))).toMatchObject({ h1: 'The Reviewer found 3 faults in W2 Letter.', sub: 'Builder 1 is fixing them. 1 of 2 workflows built.' })
    expect(standingOf(facts({ state, nest: nestOf([flows[0]!, flow('W-2', { status: 'running' })], ['W-2']) })).h1).toBe('1 builder is at work.')
  })

  it('until the map is read the own list of the team says who is at work, and the page does not say that nobody is', () => {
    const at_work = (who: Record<string, number>): string => standingOf(facts({ state: st({ status: 'running', step: 6, live: live(who) }), nest: null })).h1
    expect([at_work({ 'W-3': T0 }), at_work({ 'W-3': T0, 'W-4': T0 }), at_work({ audit: T0 }), at_work({})]).toEqual(['1 builder is at work.', '2 builders are at work.', 'The team is at work.', 'The team is at work.'])
  })
})

it('the sign of what somebody does is the sign of what they did', () => {
  expect(['Reading price.ts', 'Read price.ts', 'Writing page.html', 'Wrote page.html', 'Changing page.html', 'Changed page.html', 'Running the tests', 'Ran the tests', 'Looking for prices', 'Looked for prices'].map((t) => toolIcon(t)))
    .toEqual(['file', 'file', 'pen', 'pen', 'pen', 'pen', 'term', 'term', 'search', 'search'])
  expect([toolIcon('Thinking'), toolIcon('Thought', 'check')]).toEqual(['work', 'check'])
})

describe('what comes next', () => {
  it('is what reads only work that is built, being built or being fixed', () => {
    const waiting = (id: string, ...reads: string[]): MapWorkflow => flow(id, { status: 'registered', checks: { passed: 0, run: 0 }, reads })
    const nest = nestOf([flow('W-0', { status: 'failed', unbuilt: true, checks: { passed: 0, run: 0 } }), flow('W-1'), flow('W-2', { checks: { passed: 1, run: 3 } }), flow('W-3', { status: 'running' }), waiting('W-4', 'W-1', 'W-2', 'W-3'), waiting('W-5', 'W-4'), waiting('W-6')], ['W-2', 'W-3'])
    expect(upNext(nest).map((n) => n.id)).toEqual(['W-4', 'W-6'])
    // nothing has moved for a while: what can begin after it is the same
    const still = nestOf([flow('W-3', { status: 'running' }), waiting('W-4', 'W-3')], ['W-3'], true, true)
    expect([still.byId.get('W-3')!.state, upNext(still).map((n) => n.id)]).toEqual(['wait', ['W-4']])
    // built is built for the next one, also while it waits for your real data
    expect(upNext(nestOf([flow('W-1', { awaitsRealRun: true }), waiting('W-2', 'W-1')])).map((n) => n.id)).toEqual(['W-2'])
  })
})

describe('the plan as rows', () => {
  const nest = nestOf([flow('W-1'), flow('W-2', { status: 'superseded' }), flow('W-2-1', { revises: 'W-2' }), flow('W-3', { name: 'Send letters', status: 'registered' })], ['W-3'])
  it('counts by state, and finds by word or state', () => {
    const counts = countsOf(nest)
    expect(counts.all).toBe(nest.root.total)
    expect(rowsOf(nest, { open: new Set(), pick: 'all', find: 'letters' }).map((r) => r.node.name)).toEqual(['Send letters'])
    expect(rowsOf(nest, { open: new Set(), pick: 'live', find: '' }).map((r) => r.node.id)).toEqual(['W-3'])
    expect(rowsOf(nest, { open: new Set(), pick: 'all', find: 'no such thing' })).toEqual([])
  })
  it('opens the way to the workflow that is shown at the right', () => {
    const large = nestOf([...Array.from({ length: 14 }, (_, i) => flow(`W-${i + 10}`)), flow('W-1'), flow('W-2', { status: 'superseded' }), flow('W-2-1', { revises: 'W-2' }), flow('W-3', { status: 'registered' })], ['W-3'])
    expect([...firstOpen(large, new Map(), 'W-3')]).toContain('W-3')
    expect(firstOpen(large, new Map()).size).toBe(0) // the one at work lies in no circle: nothing has to be opened
    expect(firstOpen(nest, new Map()).size).toBe(nest.byId.size) // a small plan fits on one screen: all of it stands open
  })
})

describe('what can be built side by side', () => {
  const graph = (over: object = {}) => parseRunGraph({ schema: 'graph/1', nodes: [{ id: 'W-1' }], edges: [{ type: 'conflict', a: 'W-2', b: 'W-3', why: 'run.py' }, { type: 'mystery' }], cap: 3, waves: [{ wave: 1, members: ['W-1'], saved_seconds: 187 }], ...over })
  const nest = nestOf([flow('W-1'), flow('W-2', { status: 'registered' }), flow('W-3', { status: 'registered' })])
  it('says how many at once, who waits for whom, and what it saved', () => {
    expect(sideBySide(graph(), nest, true)).toEqual(['Up to 3 workflows are built at the same time.', 'W2 and W3 write the same file, so one waits for the other.', 'Building side by side saved 3 min so far.'])
  })
  it('says nothing that is over or not recorded', () => {
    expect(sideBySide(graph({ cap: 1, waves: [] }), nestOf([flow('W-2'), flow('W-3')], [], false), false)).toEqual([])
    expect(sideBySide(parseRunGraph({ schema: 'other' }), nest, true)).toEqual([])
  })
})

describe('the files of a run', () => {
  const list: FileList = {
    deliverables: [{ name: 'Site', file: 'site/index.html', form: 'page', type: 'site' }, { name: 'Notes', file: 'notes.md', form: 'doc', type: 'notes', workflows: ['W-1'] }],
    records: [{ name: 'Requirements', file: 'site/prd.md', form: 'doc', type: 'prd' }, { name: 'Charter', file: 'goal.json', form: 'data', type: 'goal' }, { name: 'Audits', file: 'audits.json', form: 'data', type: 'audits' }],
  } as unknown as FileList
  const state = { docsetFiles: [{ kind: 'prd', md: 'site/prd.md', docx: '', label: 'Product requirements' }], folderChanged: { folder: '/p', files: ['site/app.js'] } } as unknown as TeamState
  const nest = nestOf([flow('W-1', { files: [file('site/index.html'), file('site/app.js')] }), flow('W-2', { status: 'running', files: [file('site/index.html')] })], ['W-2'])

  it('each file once, under the workflow that wrote it last; the papers and the records apart', () => {
    const tree = fileTree(nest, list, state)
    expect(filesOf(tree.made).map((f) => [f.path, f.by?.id ?? null, f.yours])).toEqual([['site/app.js', 'W-1', true], ['site/index.html', 'W-2', false], ['notes.md', 'W-1', false]])
    expect(tree.made.some(isFolder)).toBe(false)
    expect(tree.papers.map((f) => f.name)).toEqual(['Product requirements', 'Charter'])
    expect(tree.records.map((f) => f.path)).toEqual(['audits.json'])
  })
  it('opens on what is being written, also when it is written again because a check failed, else on the result', () => {
    const atWork = handsOf(st({ status: 'running', live: live({ 'W-2': at('09:20:00') }) })), notes = [list.deliverables[1]!]
    expect(firstFile(fileTree(nest, list, state), atWork, notes, true)).toBe('site/index.html')
    const again = nestOf([flow('W-1', { files: [file('notes.md')] }), flow('W-2', { files: [file('site/index.html')], checks: { passed: 1, run: 2 } })], ['W-2'])
    expect(firstFile(fileTree(again, list, state), atWork, notes, true)).toBe('site/index.html')
    expect(firstFile(fileTree(nest, list, state), new Map(), notes, true)).toBe('notes.md')
    const done = nestOf([flow('W-1', { files: [file('a.py'), file('notes.md')] })], [], false)
    expect(firstFile(fileTree(done, list, state), new Map(), [list.deliverables[1]!], true)).toBe('notes.md')
    expect(firstFile(fileTree(null, null, state), new Map(), [], false)).toBe('')
    // a run that stopped opens on what was written last
    const wrote = nestOf([flow('W-1', { files: [{ path: 'a.py', size: 1, t: '2026-12-01T10:00:00Z' }, { path: 'b.py', size: 1, t: '2026-12-01T11:00:00Z' }, file('notes.md')] })], [], false)
    expect(firstFile(fileTree(wrote, list, state), new Map(), notes, false)).toBe('b.py')
  })
  it('copies of a document: the newest first, by number, and one copy alone is no history', () => {
    const doc = (over: object): never => ({ id: 'prd', tag: 'PRD', docFile: 'site/prd.md', latestIsCurrent: true, copies: [{ label: 'v9', file: 'v9.md' }, { label: 'v10', file: 'v10.md' }], ...over }) as never
    expect(copiesOf(doc({}))).toEqual([{ label: 'Version 10, now', file: 'site/prd.md' }, { label: 'Version 9', file: 'v9.md' }])
    expect(copiesOf(doc({ latestIsCurrent: false })).map((c) => c.label)).toEqual(['Now', 'Version 10', 'Version 9'])
    expect(copiesOf(doc({ copies: [{ label: 'v1', file: 'v1.md' }] }))).toEqual([])
    expect(copiesOf(undefined)).toEqual([])
  })
  it('the charter as a page: only what it holds, in reading order; another text is no charter', () => {
    expect(charterText('{"done_when":["It opens"," "],"statement":"A site.","audience":""}')).toBe('## What it is for\n\nA site.\n\n## Done when\n\n- It opens')
    expect(charterText('[1]')).toBe('')
    expect(charterText('no json')).toBe('')
  })
})

describe('what changed in a file', () => {
  const said = (before: string, after: string): string[] => diffLines(before, after)!.map((l) => `${{ same: ' ', add: '+', del: '-' }[l.how]}${l.text}`)
  it('lines that were added, taken out and kept, numbered as in the newer text', () => {
    expect(said('a\nb\nc\n', 'a\nx\nc\nd\n')).toEqual([' a', '-b', '+x', ' c', '+d'])
    expect(diffLines('a\nb', 'b')!.map((l) => l.no)).toEqual([null, 1])
    expect(said('a\r\nb', 'a\nb')).toEqual([' a', ' b'])
  })
  it('gives the newer text back when the added and the kept lines are read', () => {
    const before = 'one two three four five six'.split(' ').join('\n'), after = 'zero two four three five seven six'.split(' ').join('\n')
    const lines = diffLines(before, after)!
    expect(lines.filter((l) => l.how !== 'del').map((l) => l.text).join('\n')).toBe(after)
    expect(lines.filter((l) => l.how !== 'add').map((l) => l.text).join('\n')).toBe(before)
  })
  it('keeps a few lines around a change and marks what it leaves out; two texts with nothing in common are too much', () => {
    const many = Array.from({ length: 20 }, (_, i) => `line ${i}`)
    const lines = around(diffLines(many.join('\n'), many.map((l, i) => (i === 10 ? 'new' : l)).join('\n'))!, 1)
    expect(lines.map((l) => l && l.text)).toEqual([null, 'line 9', 'line 10', 'new', 'line 11', null])
    const text = (c: string): string => Array.from({ length: 2100 }, (_, i) => c + i).join('\n')
    expect(diffLines(text('a'), text('b'))).toBeNull()
  })
})

describe('the result, from the record', () => {
  const row = (name: string, type: string) => ({ name, file: name, form: 'doc', type })
  const files = (...rows: ReturnType<typeof row>[]): RunFile[] => rows as unknown as RunFile[]
  const main = (path: string, o: Partial<MainResult> = {}): MainResult => ({ path, size: 10, copied: true, text: true, lines: 1, ...o })
  it('the main file is the one of the run’s own kind, else its page, else the only one', () => {
    expect(mainFile(files(row('a.md', 'a'), row('b.md', 'b')), 'b')?.file).toBe('b.md')
    expect(mainFile(files(row('a.md', 'a')), '')?.file).toBe('a.md')
    expect(mainFile(files(row('a.md', 'x'), row('b.md', 'x')), 'x')).toBeNull()
    expect(mainFile(files(), 'x')).toBeNull()
    expect(mainFile(files(row('shop/data.js', 'folder'), row('shop\\help\\index.html', 'folder'), row('shop\\index.html', 'folder')), 'folder')?.file).toBe('shop\\index.html')
  })
  it('how a copy is shown: a page or a drawing that is too large is text, and what was not copied cannot be shown', () => {
    expect([main('r.md'), main('i.html'), main('i.html', { size: 2_000_000 }), main('d.svg'), main('p.png', { text: false }), main('b.zip', { text: false }), main('r.md', { copied: false }), main('x.log'), null].map(copyKind)).toEqual(['markdown', 'page', 'text', 'drawing', 'picture', 'none', 'none', 'log', 'none'])
  })
  it('what a run changed in the folder, in a sentence', () => {
    const rec = mapRunRecord(res.record) as RunRecord
    expect(changeLine(rec)).toBe('1 file created, nothing else changed.')
    expect(changeLine({ ...rec, created: [] })).toBe('Nothing in the folder changed.')
    expect(changeLine({ ...rec, changed: ['a', 'b'] })).toBe('1 file created, 2 files changed.')
  })
  it('the runs for real come oldest first, and an id that disagrees with its record is never asked for', () => {
    expect(mapGroups(res.groups).runs.map((r) => r.id)).toEqual(['rr-build-1', 'rr-build-2'])
    expect(mapGroups({ groups: [{ rows: [{ real_runs: [{ id: 'rr-x-1', run_output: 'run_output/rr-y-1.json' }, { id: '../x', run_output: 'run_output/../x.json' }] }] }] }).runs).toEqual([])
  })
})

describe('what a run sends', () => {
  const lines = (...rows: object[]): string => rows.map((r) => JSON.stringify(r)).join('\n')
  const PRACTICE = { type: 'real_data_dry_run', id: 'rr-1', workflow: 'W-5', preview: [{ via: 'email', to: 'members', count: 42 }, { via: 'email', to: 'nobody', count: 0 }] }
  const RUN = 'j2-20261201-090000-aaaa'
  it('the practice run says how many go where; nothing has gone out before your yes', () => {
    expect(mapOutbox(lines(PRACTICE), RUN)).toEqual({ workflow: 'W-5', practice: 'rr-1', lines: [{ via: 'email', to: 'members', count: 42 }], total: 42, answer: '', real: null })
    expect(mapOutbox(lines(PRACTICE, { type: 'real_run', workflow: 'W-5', id: 'rr-2', t: 'x', exit: 0 }), RUN)!.real).toBeNull()
  })
  it('after a yes, the run for real; after a no, none; and one that did not run is none', () => {
    const real = { type: 'real_run', workflow: 'W-5', id: 'rr-2', t: '2026-12-01T10:00:00Z', exit: 0 }
    expect(mapOutbox(lines(PRACTICE, { type: 'send_approval', workflow: 'W-5', answer: 'yes' }, real), RUN)).toMatchObject({ answer: 'yes', real: { id: 'rr-2', ok: true } })
    expect(mapOutbox(lines(PRACTICE, { type: 'send_approval', workflow: 'W-5', answer: 'yes' }, { ...real, ran: false }), RUN)!.real).toBeNull()
    expect(mapOutbox(lines(PRACTICE, { type: 'send_approval', workflow: 'W-5', answer: 'no' }), RUN)).toMatchObject({ answer: 'no', real: null })
  })
  it('what the run before sent did not go out again, though its rows are copied into the run that goes on from it', () => {
    const at = (h: number): string => { const d = new Date(Date.UTC(2026, 11, 1, h)); const two = (n: number): string => String(n).padStart(2, '0'); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}:00` } // the engine writes the clock of this computer
    const said = { type: 'send_approval', workflow: 'W-5', answer: 'yes', t: at(8) }, real = { type: 'real_run', workflow: 'W-5', id: 'rr-2', t: at(8), exit: 0 }
    expect(mapOutbox(lines({ ...PRACTICE, t: at(8) }, said, real), RUN)!.real).toBeNull()
    expect(mapOutbox(lines({ ...PRACTICE, t: at(8) }, said, real, { ...real, id: 'rr-3', t: at(10) }), RUN)!.real).toMatchObject({ id: 'rr-3' })
  })
  it('a run that sends nothing has none', () => {
    expect(mapOutbox('not json\n{"type":"check","pass":true}', RUN)).toBeNull()
    expect(mapOutbox(lines({ ...PRACTICE, preview: [] }), RUN)).toBeNull()
  })
})

describe('the address of the page', () => {
  const facts = { tabs: ['result', 'map', 'plan', 'files'] as const, docs: [{ kind: 'hld', md: 'site/hld.md' }], wide: true }
  const read = (q: string, over: object = {}) => readView(new URLSearchParams(q), { ...facts, ...over })
  it('opens on the result when there is one, else on the map, with the chat at the right in a wide window', () => {
    expect(read('')).toMatchObject({ tab: 'result', side: 'chat' })
    expect(read('', { tabs: ['map', 'plan', 'files'], wide: false })).toMatchObject({ tab: 'map', side: '' })
  })
  it.each([
    ['tab=how', { tab: 'plan' }],
    ['tab=digest', { tab: 'result' }],
    ['tab=doc-hld', { tab: 'files', file: 'site/hld.md' }],
    ['tab=files&file=digest.py', { tab: 'files', file: 'digest.py' }],
    ['tab=page', { tab: 'result' }],
    ['chat=1', { side: 'chat' }],
    ['agent=audit', { side: 'agent', of: 'audit' }],
    ['agent=all', { tab: 'plan', side: 'chat' }],
    ['side=workflow&of=W-4', { side: 'workflow', of: 'W-4' }],
    ['side=off', { side: '' }],
    ['agent=../x', { side: 'chat', of: '' }],
  ])('%s still leads to its place', (q, want) => expect(read(q)).toMatchObject(want))
  it('one place has one address, which reads back as the same place; a saved run stays named', () => {
    for (const q of ['tab=map&at=W-3&through=1&side=workflow&of=W-3.1', 'tab=files&side=off&file=a.py', 'tab=plan']) {
      const view = read(q)
      const next = writeView(new URLSearchParams(`run=j2-1&chat=1&${q}`), view, true)
      expect(next.get('run')).toBe('j2-1')
      expect(next.has('chat')).toBe(false)
      expect(readView(next, facts)).toEqual(view)
    }
  })
})

describe('what a file is, from its name', () => {
  it('its kind by its ending: only a page is a frame, and every picture an image', () => {
    expect(['a.md', 'x/i.HTML', 'p.png', 'logo.svg', 'n.txt', 's.py', 'd.csv', 'd.tsv', 'j.json', 'z.zip', 'noext'].map(fileKind)).toEqual(['markdown', 'frame', 'image', 'image', 'text', 'code', 'table', 'table', 'json', 'download', 'download'])
  })
  it('a quoted cell keeps the separator, new lines and doubled quotes; a quote that never ends is no table', () => {
    expect(parseTable('a,b\n"x,1","he said ""hi""\nthere"\n', ',')).toEqual({ head: ['a', 'b'], rows: [['x,1', 'he said "hi"\nthere']] })
    expect(parseTable('a,b\n"oops,1\n', ',')).toBeNull()
  })
})

describe('files that you changed in the project folder', () => {
  it('are read from the state, and there are none without a list', () => {
    const c = { folder: '/p/Orchard Drift', files: ['game.js', 'index.html'] }
    expect(mapTeamState({ folder_changed: c }).folderChanged).toEqual(c)
    expect(mapTeamState({}).folderChanged).toBeNull()
    expect(mapTeamState({ folder_changed: { folder: 'x', files: [] } }).folderChanged).toBeNull()
  })
})

