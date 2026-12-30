/** The words of Raw chat: what a call is called, whose it is, and its figures. */
import { mapCallRow } from '../api/rawchat'
import type { RawCall } from '../api/rawchat'
import { callerOf, callerText, facts, figures, headOf, made, runName, shortClock } from '../screens/raw/words'
import type { Names } from '../screens/raw/useNames'

const NONE: Names = { flows: {}, builders: new Map() }
const NAMES: Names = { flows: { 'W-3': 'Refund rules', 'W-3.2': 'Late refunds' }, builders: new Map([['W-3', 2]]) }
const head = (replyPreview: string, reason: string | null = null): string => headOf({ replyPreview, reason }, NAMES)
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

describe('a run in the menu', () => {
  it('by its day and its title', () => {
    expect(runName({ id: 'r', title: 'Launch', status: 'done', when: '2026-05-02T12:00:00' })).toBe('2 May, Launch')
    expect(runName({ id: 'r', title: 'Launch', status: 'running', when: '2026-05-02T12:00:00' })).toBe('Now, Launch')
    expect(runName({ id: 'r', title: 'Launch', status: 'done', when: '' })).toBe('Launch')
  })
})
