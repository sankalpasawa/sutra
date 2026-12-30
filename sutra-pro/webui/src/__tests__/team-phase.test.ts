import { describe, expect, it } from 'vitest'
import fixture from '../test/fixtures/teamState.web-design.json'
import { mapChatRow, mapTeamState } from '../api/teamRun'
import type { ChatRow } from '../api/teamRun'
import { isAsking, questionOf, settled } from '../screens/team/phase'

const st = (over: Record<string, unknown> = {}) => mapTeamState({ ...fixture, ...over })
const ASK = { kind: 'fact', msg: '7', questions: [{ question: 'Which colours?', options: [] }], label: 'a fact' }

const said = (over: Partial<ChatRow> = {}): ChatRow => ({ id: '9', who: 'identity', text: 'Which colours?', toUser: true, pause: true, t: '', ...over })
/** A question that only GET /api/needs-you holds: the run's own state (paused, the chat rows) says nothing. */
const HELD = [{ text: 'Which shape?\nOption 1: Round\nOption 2: Square' }]

it('a row of the chat says what it asks about, and one that asks nothing does not', () => {
  expect([mapChatRow({ who: 'identity', pause: 'info' })?.asks, mapChatRow({ who: 'identity', pause: null })?.asks]).toEqual(['info', undefined])
})

describe('the question that waits for you', () => {
  const ask = (state: Record<string, unknown>, rows: ChatRow[] = [], held: typeof HELD = []): string => questionOf(st({ status: 'waiting', ...state }), rows, held)
  it("is the run's own, else what the Chief of Staff said last, else what the server lists for the team, without the lines of its options", () => {
    expect(ask({ paused: ASK }, [said()], HELD)).toBe('Which colours?')
    expect(ask({}, [said(), said({ id: '10', who: 'system', text: 'The run waits for your answer.' })], HELD)).toBe('Which colours?')
    expect(ask({}, [said(), said({ id: '10', who: 'user', text: 'Blue' })], HELD)).toBe('Which shape?')
    expect([ask({}), isAsking(st({ status: 'waiting' }), [])]).toEqual(['', false])
  })
  it('a run that has ended waits for nobody, whatever was said last; what the server still lists waits', () => {
    for (const over of [{ outcome: 'Stopped: stopped on request' }, { outcome: 'Crashed: boom' }, { outcome: 'Done' }, { error: 'boom' }]) expect(ask(over, [said()])).toBe('')
    expect(ask({ outcome: 'Stopped: stopped on request' }, [said()], HELD)).toBe('Which shape?')
    expect(ask({ paused: ASK, saved: 'j2-1' }, [said()], HELD)).toBe('')
    expect(ask({ paused: ASK, status: 'running' }, [said()], HELD)).toBe('')
  })
})

describe('a record that was written before its task ended', () => {
  const asks = st({ status: 'waiting', paused: ASK, outcome: 'Paused: the Chief of Staff is waiting' })
  it('has no open question any more when the task was stopped or broke off', () => {
    expect(settled(asks, { last_status: 'stopped' })).toMatchObject({ paused: null, outcome: 'Stopped' })
    expect(settled(asks, { last_status: 'crashed', live_task_id: null })).toMatchObject({ paused: null, outcome: 'Crashed' })
    expect(settled(st({ ...fixture, status: 'waiting', paused: ASK, outcome: 'Stopped: budget reached' }), { last_status: 'stopped' }).outcome).toBe('Stopped: budget reached')
  })
  it('is left as it is while a task is open, and when the last one ended well', () => {
    for (const dept of [{ last_status: 'stopped', live_task_id: 'tsk_0123456789ab' }, { last_status: 'done' }, {}]) expect(settled(asks, dept)).toBe(asks)
    const done = st({ status: 'waiting', outcome: 'Done' }), saved = st({ status: 'saved', saved: 'j2-1', paused: ASK })
    expect([settled(done, { last_status: 'stopped' }) === done, settled(saved, { last_status: 'stopped' }) === saved]).toEqual([true, true])
  })
})

describe('D611: a live run with nothing active is quiet', () => {
  const quiet = { quiet: { seconds: 7380 } }

  it('maps `quiet.seconds`; absent or malformed is null, and the shipped fixture has none', () => {
    expect(st(quiet).quietS).toBe(7380)
    expect(st().quietS).toBeNull()
    for (const bad of [null, 'x', {}, { seconds: 'x' }, { seconds: -5 }, { seconds: null }]) expect(st({ quiet: bad }).quietS).toBeNull()
    expect(st({ quiet: { seconds: 0 } }).quietS).toBe(0) // quiet for under a second (a sub-second silent time): the server calls it quiet, so the page does
  })
})
