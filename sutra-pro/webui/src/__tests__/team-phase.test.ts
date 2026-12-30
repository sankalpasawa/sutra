import { describe, expect, it } from 'vitest'
import fixture from '../test/fixtures/teamState.web-design.json'
import { mapStateRead, mapTeamState } from '../api/teamRun'
import type { ChatRow } from '../api/teamRun'
import { chatPlaceholder, durationWords, isApproval, isAsking, needsYou, phase, quietFor } from '../screens/team/phase'
import { plain } from '../screens/team/persona'

const st = (over: Record<string, unknown> = {}) => mapTeamState({ ...fixture, ...over })
const chatOf = (over: Record<string, unknown> = {}): ChatRow[] => mapStateRead({ ...fixture, ...over }).rows
const part = (over: Record<string, unknown>) => ({ sec: 's', name: 'Part', doc: 'site', kind: 'writer', person: 'mira', st: 'next', fixing: false, fixes: 0, workflows: ['W-1'], ...over })
const withParts = (parts: unknown[], over: Record<string, unknown> = {}) =>
  st({ studio: { parts, stream: [], done: parts.filter((p) => (p as { st: string }).st === 'done').length, total: parts.length }, ...over })
const ASK = { kind: 'fact', msg: '7', questions: [{ question: 'Which colours?', options: [] }], label: 'a fact' }

describe('phase(): one plain sentence for where the run is', () => {
  it.each([
    ['reading the request (step 1, running)', { status: 'running', step: 1 }, 'Reading your request'],
    ['planning (step 3)', { status: 'running', step: 3 }, 'Planning the work'],
    ['building with no part under way', { status: 'running', step: 6 }, 'Building your website'],
    ['checking a page', { status: 'running', step: 7 }, 'Checking it on a phone and a laptop'],
    ['checking a document', { status: 'running', step: 7, doc: true }, 'Checking the document'],
    ['waiting on an answer', { status: 'waiting', step: 4, paused: ASK }, 'Waiting for your answer'],
    ['waiting on an OK', { status: 'waiting', step: 4, paused: { ...ASK, kind: 'approval' } }, 'Waiting for your OK'],
    ['a saved run that waited', { status: 'saved', paused: ASK, saved: 'j2-1' }, 'Saved while it waited for you'],
    ['ready', { status: 'waiting', step: 8, outcome: 'Done' }, 'Your website is ready'],
    ['ready with open items', { status: 'waiting', step: 8, outcome: 'Done with open items: 2' }, 'Your website is ready. Some things were left as they are.'],
    ['ready, three design documents', { status: 'waiting', outcome: 'Done', docset: ['prd', 'hld', 'lld'] }, 'Your design documents are ready'],
    ['crashed', { status: 'waiting', outcome: 'Crashed: boom' }, 'Something went wrong. You can start over.'],
    ['an error', { status: 'waiting', error: 'The process is gone' }, 'Something went wrong. You can start over.'],
    ['stopped by the owner', { status: 'waiting', outcome: 'Stopped by the requester' }, 'The team stopped here. You can start over.'],
    ['D717: stopped at the budget', { status: 'waiting', outcome: 'Stopped: budget reached, $28.45 of $29.95.' }, 'The team used its whole budget and stopped. Continue from where it stopped to give it more.'],
    ['nothing running, not saved', { status: 'waiting', step: 1 }, 'Waiting for your message'],
    ['a saved run', { status: 'saved', saved: 'j2-1' }, 'Saved project'],
  ])('%s', (_name, over, words) => {
    expect(phase(st(over), chatOf())).toBe(words)
  })

  it('building names the part under way, in lower case', () => {
    const s = withParts([part({ sec: 'hero', name: 'Hero copy', st: 'doing' })], { status: 'running', step: 6 })
    expect(phase(s, [])).toBe('Building hero copy')
  })

  it('the first non-system line asks: a pause from Identity with no `paused` block is still a question', () => {
    const rows: ChatRow[] = [{ id: '9', who: 'identity', text: ' Which   colours? ', toUser: true, pause: true, t: '' }]
    expect(needsYou(st({ status: 'waiting' }), rows)).toEqual([{ msg: '9', line: 'Which colours?' }])
    expect(phase(st({ status: 'waiting' }), rows)).toBe('Waiting for your answer')
  })
})

// a question that only GET /api/needs-you holds: the run's own state (paused, the chat rows) says nothing
const HELD = { messageId: 41, kind: 'question' as const, text: 'Which colours?\nOption 1: Warm\nOption 2: Cool' }
const HELD_OK = { messageId: 42, kind: 'approval' as const, text: 'Send the email?' }

describe('a question only the team\'s open items hold (GET /api/needs-you)', () => {
  it('is an open question: its words without the option lines, and the status sentence waits for the answer', () => {
    expect(needsYou(st({ status: 'waiting' }), [], [HELD])).toEqual([{ msg: '41', line: 'Which colours?' }])
    expect(phase(st({ status: 'waiting' }), [], [HELD])).toBe('Waiting for your answer')
    expect(isAsking(st({ status: 'waiting' }), [], [HELD])).toBe(true)
  })
  it('an approval there says Waiting for your OK', () => {
    expect(phase(st({ status: 'waiting' }), [], [HELD_OK])).toBe('Waiting for your OK')
    expect(isApproval(st({ status: 'waiting' }), [HELD_OK])).toBe(true)
    expect(isApproval(st({ status: 'waiting' }), [HELD])).toBe(false)
  })
  it('without open items the same run is "Waiting for your message"', () => {
    expect(phase(st({ status: 'waiting' }), [], [])).toBe('Waiting for your message')
    expect(isAsking(st({ status: 'waiting' }), [], [])).toBe(false)
  })
  it('the run\'s own pause comes first, and a saved run never waits on the live team\'s items', () => {
    expect(needsYou(st({ status: 'waiting', paused: ASK }), [], [HELD])).toEqual([{ msg: '7', line: 'Which colours?' }])
    expect(needsYou(st({ status: 'saved', saved: 'j2-1' }), [], [HELD])).toEqual([])
    expect(phase(st({ status: 'saved', saved: 'j2-1' }), [], [HELD])).toBe('Saved project')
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

describe('plain(): internal words become plain ones', () => {
  it('rewrites the engine words and tidies the sentence', () => {
    expect(plain('Identity asked about the charter workflow')).toBe('The team asked about the plan task')
    expect(plain('over budget')).toBe('More than planned')
    expect(plain('form 2 has no submit button')).toBe('Form 2 has no send button')
  })
})

describe('D611: a live run with nothing active says Waiting, never Working', () => {
  const quiet = { quiet: { seconds: 7380 } }

  it('maps `quiet.seconds`; absent or malformed is null, and the shipped fixture has none', () => {
    expect(st(quiet).quietS).toBe(7380)
    expect(st().quietS).toBeNull()
    for (const bad of [null, 'x', {}, { seconds: 'x' }, { seconds: -5 }, { seconds: null }]) expect(st({ quiet: bad }).quietS).toBeNull()
    expect(st({ quiet: { seconds: 0 } }).quietS).toBe(0) // quiet for under a second (a sub-second silent time): the server calls it quiet, so the page does
  })

  it('says how long, in plain words', () => {
    expect([20, 59, 90, 3600, 7380, -3].map(durationWords)).toEqual(['20 s', '59 s', '1 min', '1 h 0 min', '2 h 3 min', '0 s'])
    expect(quietFor(st(quiet).quietS)).toBe('No agent has been active for 2 h 3 min')
    expect(quietFor(st().quietS)).toBe('')
  })

  it('the sentence says Waiting while running and quiet', () => {
    const running = { status: 'running', step: 6 }
    expect(phase(st({ ...running, ...quiet }), chatOf())).toBe('Waiting. No agent has been active for 2 h 3 min')
    expect(phase(st(running), chatOf())).toBe('Building your website')
    // D698: the box's hint invites a message whether the team is busy or quiet
    expect(chatPlaceholder(st({ ...running, ...quiet }), [])).toBe('Ask anything, or tell the team a change…')
    expect(chatPlaceholder(st(running), [])).toBe('Ask anything, or tell the team a change…')
  })

  it('a run that is not running is not changed by a quiet key', () => {
    expect(phase(st({ status: 'waiting', step: 4, paused: ASK, ...quiet }), chatOf())).toBe('Waiting for your answer')
    expect(phase(st({ status: 'waiting', step: 1, ...quiet }), chatOf())).toBe('Waiting for your message')
    expect(phase(st({ status: 'waiting', step: 8, outcome: 'Done', ...quiet }), chatOf())).toBe('Your website is ready')
  })
})
