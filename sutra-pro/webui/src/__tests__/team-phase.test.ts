import { describe, expect, it } from 'vitest'
import fixture from '../test/fixtures/teamState.web-design.json'
import { mapTeamState } from '../api/teamRun'
import type { ChatRow } from '../api/teamRun'
import { chatPlaceholder, isAsking, needsYou } from '../screens/team/phase'

const st = (over: Record<string, unknown> = {}) => mapTeamState({ ...fixture, ...over })
const ASK = { kind: 'fact', msg: '7', questions: [{ question: 'Which colours?', options: [] }], label: 'a fact' }

// a question that only GET /api/needs-you holds: the run's own state (paused, the chat rows) says nothing
const HELD = { messageId: 41, kind: 'question' as const, text: 'Which colours?\nOption 1: Warm\nOption 2: Cool' }

describe('the open questions of a run', () => {
  it('the last message asks: a pause of the Chief of Staff without a `paused` block is still a question', () => {
    const rows: ChatRow[] = [{ id: '9', who: 'identity', text: ' Which   colours? ', toUser: true, pause: true, t: '' }]
    expect(needsYou(st({ status: 'waiting' }), rows)).toEqual([{ msg: '9', line: 'Which colours?' }])
  })
})

describe('a question only the team\'s open items hold (GET /api/needs-you)', () => {
  it('is an open question: its words without the option lines', () => {
    expect(needsYou(st({ status: 'waiting' }), [], [HELD])).toEqual([{ msg: '41', line: 'Which colours?' }])
    expect(isAsking(st({ status: 'waiting' }), [], [HELD])).toBe(true)
  })
  it('without open items the same run asks nothing', () => {
    expect(isAsking(st({ status: 'waiting' }), [], [])).toBe(false)
  })
  it('the run\'s own pause comes first, and a saved run never waits on the live team\'s items', () => {
    expect(needsYou(st({ status: 'waiting', paused: ASK }), [], [HELD])).toEqual([{ msg: '7', line: 'Which colours?' }])
    expect(needsYou(st({ status: 'saved', saved: 'j2-1' }), [], [HELD])).toEqual([])
  })
})

describe('the hint of the chat box', () => {
  it.each([
    ['a question open', { status: 'waiting', paused: ASK }, 'Or type your answer here…'],
    ['ready', { status: 'waiting', step: 8, outcome: 'Done' }, 'Ask for a change…'],
    ['working', { status: 'running', step: 6 }, 'Ask anything, or tell the team a change…'],      // D698: the box stays open while the team works
    ['nothing under way', { status: 'waiting', step: 1 }, 'Write a message…'],
    ['a saved run keeps the chat\'s own hint', { status: 'saved', saved: 'j2-1' }, undefined],
  ])('the hint when %s', (_n, over, words) => {
    expect(chatPlaceholder(st(over), [])).toBe(words)
  })
  it('the hint follows a question only the open items hold', () => {
    expect(chatPlaceholder(st({ status: 'waiting', step: 1 }), [], [HELD])).toBe('Or type your answer here…')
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

  it('the box invites a message whether the team is busy or quiet', () => {
    const running = { status: 'running', step: 6 }
    expect(chatPlaceholder(st({ ...running, ...quiet }), [])).toBe('Ask anything, or tell the team a change…')
    expect(chatPlaceholder(st(running), [])).toBe('Ask anything, or tell the team a change…')
  })
})
