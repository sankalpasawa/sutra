/** The words of Raw chat: what a call is called, whose it is, and its figures. */
import { mapCallList, mapCallRow } from '../api/rawchat'
import type { RawCall } from '../api/rawchat'
import { callerOf, callerText, facts, figures, headOf, made, runOptions, share, shortClock, tally } from '../screens/raw/words'
import type { Names } from '../screens/raw/useNames'

const NONE: Names = { flows: {}, builders: new Map() }
const NAMES: Names = { flows: { 'W-3': 'Refund rules', 'W-3.2': 'Late refunds' }, builders: new Map([['W-3', 2]]) }
const head = (replyPreview: string, reason: string | null = null): string => headOf({ id: 1, ok: true, replyPreview, reason }, NAMES)
const call = (over: Record<string, unknown> = {}): RawCall => mapCallRow({ id: 1, fn: 'audit', model: 'claude-sonnet-5-6', tokens: { input: 12345, output: 900 }, seconds: 75, usd: 0.0123, ...over })!

describe('what a call is called', () => {
  it('by what the agent says in its answer, also when the preview stops in the middle of it', () => {
    expect(head('{"say": "The menu is \\"ready\\".", "next": "audit"}')).toBe('The menu is "ready".')
    expect(head('```json\n{"say": "Two pages are')).toBe('Two pages are')
  })
  it('without code marks, and with a workflow named as everywhere else', () => expect(head('{"say": "`index.html` of W-7 is ready."}')).toBe('index.html of W7 is ready.'))
  it('by the answer itself when it is plain text', () => expect(head('Fine, I start now.')).toBe('Fine, I start now.'))
  it('by why it answered so when its answer has no words, and else it says that', () => {
    expect(head('{"ok": true}', 'Every check passed.')).toBe('Every check passed.')
    expect(head('{"ok": true}')).toBe('An answer without words')
    expect(head('')).toBe('No answer')
  })
})

describe('whose call it is', () => {
  it('a job of the team by its name', () => {
    expect(callerOf('identity', NAMES)).toMatchObject({ name: 'Chief of Staff', tag: '' })
    expect(callerOf('audit', NAMES).name).toBe('Reviewer')
  })
  it('a workflow by its builder, its number and its name', () => {
    expect(callerText(callerOf('W-3', NAMES))).toBe('Builder 2, W3 Refund rules')
    expect(callerText(callerOf('W-3.2', NAMES))).toBe('Builder, W3.2 Late refunds')
  })
  it('a workflow whose name is not known yet by its number alone', () => expect(callerText(callerOf('W-3', NONE))).toBe('Builder, W3'))
  it('the look back at the whole run after its end is no call of the Reviewer', () => {
    expect(callerText(callerOf('reviewer', NAMES))).toBe('The app, after the run')
    expect(callerOf('reviewer', NAMES).face).toBeUndefined()
  })
  it('anything else is the app itself, never a key of the engine', () => {
    expect(callerText(callerOf('some_inner_key', NAMES))).toBe('The app')
    expect(callerOf('some_inner_key', NAMES).face).toBeUndefined()
  })
})

describe('its figures', () => {
  it('short in the list, in full when it is open', () => {
    expect(figures(call())).toMatch(/^Sonnet 5\.6 12k \$0\.01$/)
    expect(facts(call())).toBe('12,345 tokens read, 900 written, 1 min 15 s')
    expect(made(call())).toBe('Sonnet 5.6, $0.01')
  })
  it('what the record does not say is left out', () => {
    expect(figures(call({ model: null, tokens: null, usd: null }))).toBe('')
    expect(facts(call({ model: null, tokens: { input: null, output: 5 }, usd: null, seconds: null }))).toBe('5 written')
  })
  it('the clock without its seconds', () => {
    expect(shortClock('15:35:12')).toBe('15:35')
    expect(shortClock('')).toBe('')
  })
})

describe('a call whose words were not kept', () => {
  const lost = (over: Record<string, unknown>): RawCall => mapCallRow({ id: null, ref: 'u4', kept: false, ok: true, fn: 'audit', ...over })!
  it('says that, or that it broke off', () => {
    expect(headOf(lost({}), NAMES)).toBe('Not kept word for word')
    expect(headOf(lost({ ok: false }), NAMES)).toBe('It broke off')
  })
  it('is counted with the others, and the sentence says how many there are', () => {
    const says = (total: number, unkept: number): string => tally(mapCallList({ total, unkept, usd: 15.11 }))
    expect(says(93, 8)).toBe('93 calls in this run, $15.11 at API prices. 8 of them were not kept word for word.')
    expect(says(93, 0)).toBe('93 calls in this run, $15.11 at API prices.')
    expect(says(2, 1)).toBe('2 calls in this run, $15.11 at API prices. 1 of them was not kept word for word.')
    expect(says(1, 1)).toBe('1 call in this run, $15.11 at API prices. It was not kept word for word.')
  })
  it('the same for the calls of one agent', () => {
    expect(share({ calls: 23, usd: 0.74, unkept: 2 })).toBe('23 calls, $0.74. 2 of them were not kept word for word')
    expect(share({ calls: 1, usd: 0.2, unkept: 1 })).toBe('1 call, $0.20. It was not kept word for word')
    expect(share({ calls: 3, usd: 0, unkept: 0 })).toBe('3 calls')
  })
})

describe('a run in the menu', () => {
  const menu = (...runs: Array<{ when: string; status?: string }>): string[] => runOptions(runs.map((r, i) => ({ id: `r${i}`, title: 'Launch', status: 'done', request: '', ...r }))).map((o) => o.label)
  it('by its day and its title', () => {
    expect(menu({ when: '2026-05-02T12:00:00' })).toEqual(['2 May, Launch'])
    expect(menu({ when: '2026-05-02T12:00:00', status: 'running' })).toEqual(['Now, Launch'])
    expect(menu({ when: '' })).toEqual(['Launch'])
  })
  it('and by its clock when another one of that day has the same title', () => {
    expect(menu({ when: '2026-05-02T12:00:00' }, { when: '2026-05-02T09:05:00' })).toEqual(['2 May, 12:00, Launch', '2 May, 09:05, Launch'])
  })
})
