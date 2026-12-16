import { describe, expect, it } from 'vitest'
import fixture from '../test/fixtures/teamState.web-design.json'
import { mapStateRead, mapTeamState } from '../api/teamRun'
import type { ChatRow } from '../api/teamRun'
import {
  addressText,
  ashaProgress,
  chatPlaceholder,
  chipLabel,
  durationWords,
  finishedLine,
  freshlyDone,
  isApproval,
  isAsking,
  needsYou,
  partNote,
  phase,
  planGroups,
  quietWords,
  talk,
  titleOf,
  workedWords,
} from '../screens/team/phase'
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
    const rows: ChatRow[] = [{ id: '9', who: 'identity', text: ' Which   colours? ', toUser: true, pause: true }]
    expect(needsYou(st({ status: 'waiting' }), rows)).toEqual([{ msg: '9', line: 'Which colours?' }])
    expect(phase(st({ status: 'waiting' }), rows)).toBe('Waiting for your answer')
  })
})

describe('titleOf(): the page title', () => {
  it('is the goal site name when there is one', () => {
    expect(titleOf(st({ goal: { site_name: 'Rosa Bakery' } }), chatOf())).toBe('Rosa Bakery')
  })
  it('is the first sentence of the first request (the captured payload)', () => {
    expect(titleOf(st(), chatOf())).toBe('Take the decisions for me')
  })
  it('is a quoted name with what the run makes', () => {
    const rows: ChatRow[] = [{ id: '1', who: 'user', text: 'Make a site for "Rosa Bakery" please', toUser: false, pause: false }]
    expect(titleOf(st(), rows)).toBe('Rosa Bakery website')
  })
  it('cuts a long request at a word, 48 characters at most', () => {
    const text = 'Build me a really quite long and winding description of an online shop for rare garden tools and seeds'
    const title = titleOf(st(), [{ id: '1', who: 'user', text, toUser: false, pause: false }])
    expect(title.length).toBeLessThanOrEqual(48)
    expect(title.endsWith('…')).toBe(true)
  })
  it('the cut is at the LAST space within the first 46 characters, so a title is 47 characters at most with its ellipsis', () => {
    const a = 'a'.repeat(20)
    const b = 'b'.repeat(29)
    // spaces at 20 and 50: the one at 50 is too far out to cut at (a limit of 51 would cut there and give a 51-character title)
    const far = `${a} ${b} ${'c'.repeat(10)}`
    expect(far[50]).toBe(' ')
    expect(chipLabel(far)).toBe(`${a}…`)
    // a space at 46 is the last place that may be cut at
    const at46 = `${'d'.repeat(46)} ${'e'.repeat(10)}`
    expect(at46[46]).toBe(' ')
    expect(chipLabel(at46)).toBe(`${'d'.repeat(46)}…`)
    expect(chipLabel(at46)).toHaveLength(47)
    // a space at 47 is one too far: the cut falls back to the space before it
    const at47 = `${'f'.repeat(10)} ${'g'.repeat(36)} ${'h'.repeat(10)}`
    expect(at47[47]).toBe(' ')
    expect(chipLabel(at47)).toBe(`${'f'.repeat(10)}…`)
  })
  it('a request of exactly 48 characters is kept whole, and one of 49 is cut', () => {
    const w48 = `${'x'.repeat(23)} ${'y'.repeat(24)}`
    expect(w48).toHaveLength(48)
    expect(chipLabel(w48)).toBe(w48)
    const w49 = `${'x'.repeat(23)} ${'y'.repeat(25)}`
    expect(w49).toHaveLength(49)
    expect(chipLabel(w49)).toBe(`${'x'.repeat(23)}…`)
  })
  it('a first word longer than the limit is cut hard at 47 characters, never left whole or with its last letter dropped', () => {
    const word = 'p'.repeat(60)
    const out = chipLabel(word)
    expect(out).toBe(`${'p'.repeat(47)}…`)
    expect(out).toHaveLength(48)
  })
  it('only the first sentence is used', () => {
    expect(chipLabel('Make a shop. Then add a blog.')).toBe('Make a shop')
    expect(chipLabel('Goal: a shop for seeds')).toBe('Goal')
  })
  it('is "Your project" before anyone has spoken', () => {
    expect(titleOf(st(), [])).toBe('Your project')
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

describe('the chat column under Asha: progress, the box\'s hint, the address text', () => {
  it('the progress is the sentence, the parts built and the track (8 + 84 * done / total, 100 when ready, 4 while reading)', () => {
    const parts = [part({ sec: 'a', st: 'done' }), part({ sec: 'b', name: 'Hero copy', st: 'doing' }), part({ sec: 'c' }), part({ sec: 'd' })]
    expect(ashaProgress(withParts(parts, { status: 'running', step: 6 }), [])).toEqual({ sentence: 'Building hero copy', built: '1 of 4 parts built', pct: 29 })
    expect(ashaProgress(st({ status: 'running', step: 1 }), [])).toEqual({ sentence: 'Reading your request', built: '', pct: 4 })
    expect(ashaProgress(st({ status: 'running', step: 3 }), [])).toEqual({ sentence: 'Planning the work', built: '', pct: 8 })
    expect(ashaProgress(st({ status: 'waiting', step: 8, outcome: 'Done' }), [])).toEqual({ sentence: 'Your website is ready', built: '', pct: 100 })
  })
  it.each([
    ['a question open', { status: 'waiting', paused: ASK }, 'Or type your answer here…'],
    ['ready', { status: 'waiting', step: 8, outcome: 'Done' }, 'Ask for a change…'],
    ['working', { status: 'running', step: 6 }, 'Ask Asha anything, or tell the team a change…'],      // D698: the box stays open while the team works
    ['nothing under way', { status: 'waiting', step: 1 }, 'Write a message…'],
    ['a saved run keeps the chat\'s own hint', { status: 'saved', saved: 'j2-1' }, undefined],
  ])('the hint when %s', (_n, over, words) => {
    expect(chatPlaceholder(st(over), [])).toBe(words)
  })
  it('the hint follows a question only the open items hold', () => {
    expect(chatPlaceholder(st({ status: 'waiting', step: 1 }), [], [HELD])).toBe('Or type your answer here…')
  })
  it('the address text: your team, live, until the run is ready or saved', () => {
    expect(addressText(st({ status: 'running' }))).toBe('your team, live')
    expect(addressText(st({ status: 'waiting', outcome: 'Done' }))).toBe('how your project was made')
    expect(addressText(st({ status: 'saved', saved: 'j2-1' }))).toBe('how your project was made')
  })
})

describe('the plan', () => {
  it('has no groups for no parts, and one headingless group for a plain page', () => {
    expect(planGroups(st())).toEqual([])
    const g = planGroups(withParts([part({ sec: 'a', name: 'Hero' }), part({ sec: 'b', name: 'Menu' })]))
    expect(g).toHaveLength(1)
    expect(g[0].key).toBeNull()
    expect(g[0].parts.map((p) => p.name)).toEqual(['Hero', 'Menu'])
  })

  it('groups design documents in PRD, HLD, LLD order and leaves empty groups out', () => {
    const s = withParts([part({ sec: 'l', doc: 'lld' }), part({ sec: 'p', doc: 'prd' })], { docset: ['prd', 'hld', 'lld'] })
    expect(planGroups(s).map((g) => [g.key, g.label, g.parts.map((p) => p.sec)])).toEqual([
      ['prd', 'Product requirements', ['p']],
      ['lld', 'Low-level design', ['l']],
    ])
  })

  it('notes: in progress, being fixed, a fix coming, could not be made, fixed once / n times', () => {
    const p = (o: Record<string, unknown>) => withParts([part(o)]).parts[0]
    expect(partNote(p({ st: 'doing' }))).toBe('in progress')
    expect(partNote(p({ st: 'doing', fixing: true }))).toBe('being fixed')
    expect(partNote(p({ st: 'fix' }))).toBe('a fix is coming')
    expect(partNote(p({ st: 'bad' }))).toBe("couldn't be made")
    expect(partNote(p({ st: 'done', fixes: 1 }))).toBe('fixed once')
    expect(partNote(p({ st: 'done', fixes: 3 }))).toBe('fixed 3 times')
    expect(partNote(p({ st: 'done' }))).toBe('')
  })

  it('a part that just turned done is named: who finished what, and how many more', () => {
    const before = new Set(['a'])
    const s = withParts([part({ sec: 'a', st: 'done' }), part({ sec: 'b', name: 'Hero copy', st: 'done', person: 'mira' }), part({ sec: 'c', name: 'Menu', st: 'done', person: 'dev' })])
    expect(freshlyDone(null, s.parts)).toEqual([])
    const fresh = freshlyDone(before, s.parts)
    expect(fresh.map((p) => p.sec)).toEqual(['b', 'c'])
    expect(finishedLine(fresh)).toBe('Dev finished menu and 1 more')
    expect(finishedLine(fresh.slice(0, 1))).toBe('Mira finished hero copy')
  })
})

describe('the team stream', () => {
  const stream = [
    { id: 1, t: '09:00', role: 'Planner', text: 'proposed the parts to make.' },
    { id: 2, t: '09:02', who: 'mira', text: 'finished hero copy.' },
    { id: 3, t: '09:14', who: 'nora', text: 'checked the result.' },
  ]
  it('keeps the five people only, as plain lines, and times the work from the first line to the last', () => {
    const s = st({ studio: { parts: [], stream, done: 0, total: 0 } })
    const lines = talk(s)
    expect(lines.map((l) => [l.by, l.text])).toEqual([
      ['Mira', 'finished hero copy.'],
      ['Nora', 'checked the result.'],
    ])
    expect(workedWords(lines, true)).toBe('Working')
    expect(workedWords(lines, false)).toBe('Worked for 12m')
  })

  it('counts across midnight', () => {
    const night = [
      { id: 1, t: '23:55', who: 'mira', text: 'finished a.' },
      { id: 2, t: '00:05', who: 'dev', text: 'finished b.' },
    ]
    expect(workedWords(talk(st({ studio: { parts: [], stream: night, done: 0, total: 0 } })), false)).toBe('Worked for 10m')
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
    expect(quietWords(st(quiet))).toBe('No agent has been active for 2 h 3 min')
    expect(quietWords(st())).toBe('')
  })

  it('the sentence, the log head and the chat box say Waiting while running and quiet', () => {
    const running = { status: 'running', step: 6 }
    expect(phase(st({ ...running, ...quiet }), chatOf())).toBe('Waiting. No agent has been active for 2 h 3 min')
    expect(phase(st(running), chatOf())).toBe('Building your website')
    expect(workedWords([], true, 7380)).toBe('Waiting')
    expect(workedWords([], true)).toBe('Working')
    // D698: the box's hint invites a message whether the team is busy or quiet; the sentence and the log head still say Waiting
    expect(chatPlaceholder(st({ ...running, ...quiet }), [])).toBe('Ask Asha anything, or tell the team a change…')
    expect(chatPlaceholder(st(running), [])).toBe('Ask Asha anything, or tell the team a change…')
  })

  it('a run that is not running is not changed by a quiet key', () => {
    expect(phase(st({ status: 'waiting', step: 4, paused: ASK, ...quiet }), chatOf())).toBe('Waiting for your answer')
    expect(phase(st({ status: 'waiting', step: 1, ...quiet }), chatOf())).toBe('Waiting for your message')
    expect(phase(st({ status: 'waiting', step: 8, outcome: 'Done', ...quiet }), chatOf())).toBe('Your website is ready')
  })
})
