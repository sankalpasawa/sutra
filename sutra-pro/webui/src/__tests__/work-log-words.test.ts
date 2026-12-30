/** The words of the work log and of Health: made from the rows the server sent. */
import { mapAtomLogRow } from '../api/atomLog'
import type { AtomLogEntry } from '../api/atomLog'
import { mapDoctor } from '../api/logs'
import type { DoctorCheck } from '../api/logs'
import { checkFound, checkLink, checkName, checkTodo, healthHead } from '../screens/logs/healthWords'
import { byOf, checkSays, checksOf, csvOf, daysOf, EVERYTHING, forOf, isPicked, logWords, pickRows, placeOf, resultOf, stepWords, timeOf } from '../screens/logs/workLog'
import { atomRow } from '../test/fixtures/atomLog'
import type { RowOpts } from '../test/fixtures/atomLog'

// the webui has no @types/node, so this built-in is loaded untyped
const node = (name: string): string => name
const { readFileSync } = (await import(/* @vite-ignore */ node('node:fs'))) as { readFileSync: (path: string, as: string) => string }

const row = (seq: number, o: RowOpts = {}, over: Partial<AtomLogEntry> = {}): AtomLogEntry => ({ ...(mapAtomLogRow(atomRow(seq, o)) as AtomLogEntry), ...over })
const seqs = (rows: AtomLogEntry[]): number[] => rows.map((r) => r.seq)

describe('the work log in words', () => {
  it('reads the run and the workflow out of the number of a step', () => {
    expect(placeOf('j2-20261203-ab:W-3.2.a1')).toEqual({ run: 'j2-20261203-ab', workflow: 'W3.2' })
    expect(placeOf('a-5d0c2a9e11-01')).toEqual({ run: null, workflow: null })
  })
  it('says who did it, how it ended and what its check says', () => {
    expect([byOf('shop.audit', null), byOf('shop.audit', 'W1'), byOf('shop', null)]).toEqual(['Reviewer', 'a builder', 'the team'])
    expect(['closed', 'verify_failed', 'abandoned', 'refused', 'half_done'].map((s) => resultOf(s).word)).toEqual(['passed', 'did not pass', 'left out', 'refused', 'half done'])
    expect([checkSays('named-test: the last day counts'), checkSays('command:')]).toEqual(['the last day counts', 'command:'])
  })
  it('has a plain sentence for every step that the agents take by themselves, and leaves the words of a builder as they are', () => {
    const { specs } = JSON.parse(readFileSync('../sutra_app/library/specs/function_specs.json', 'utf8')) as { specs: Record<string, { atom_templates: Array<{ goal: string }> }> }
    const goals = Object.values(specs).flatMap((s) => s.atom_templates.map((t) => t.goal.replace('{function}', 'audit').replace('{kind}', 'question')))
    expect(goals.length).toBeGreaterThan(10)
    expect(goals.filter((g) => stepWords(g) === g)).toEqual([])
    expect(stepWords('The run envelope of the workflow is checked, it runs only within its limits')).toBe('Is it allowed to run?')
    expect(stepWords('prices.py lists each price')).toBe('prices.py lists each price')
  })
  it('counts the checks, and is red only when one of them failed', () => {
    expect(checksOf({ passed: 8, run: 8, all: 8 })).toEqual({ text: '8 of 8', bad: false, hint: undefined })
    expect(checksOf({ passed: 7, run: 8, all: 8 })).toEqual({ text: '7 of 8', bad: true, hint: undefined })
    expect(checksOf({ passed: 7, run: 7, all: 8 })).toEqual({ text: '7 of 8', bad: false, hint: '1 did not run' })
    expect(checksOf(null)).toBeNull()
  })
  it('names what a step was for: its workflow, or the project when an agent did it', () => {
    expect(forOf(row(1, { id: 'j2-20261203-ab:W-3.3.a1', workflow: 'Passes' }), 'Shop')).toEqual({ tag: 'W3.3', name: 'Passes', whole: 'W3.3 Passes, Shop' })
    expect(forOf(row(1), 'Shop')).toEqual({ tag: undefined, name: 'Shop', whole: 'Shop' })
  })
  it('says the time of a step in one short line', () => {
    const at = (...d: [number, number, number, number, number]) => timeOf(row(1, {}, { at: new Date(...d).getTime() }), new Date(2026, 11, 9, 12))
    expect([at(2026, 11, 9, 8, 5), at(2026, 11, 8, 22, 5), at(2025, 4, 1, 9, 30)]).toEqual(['08:05', '8 Dec 22:05', '1 May 2025 09:30'])
  })

  const rows = [row(1, { goal: 'Prices', node: 'shop.audit' }), row(2, { status: 'verify_failed', reason: 'a price is missing', node: 'web.audit' }), row(3, { attempt: 2 })]
  it('picks by project, result, day and words, the newest first', () => {
    expect(seqs(pickRows(rows, EVERYTHING))).toEqual([3, 2, 1])
    expect(seqs(pickRows(rows, { ...EVERYTHING, project: 'shop' }))).toEqual([3, 1])
    expect(seqs(pickRows(rows, { ...EVERYTHING, result: 'verify_failed' }))).toEqual([2])
    expect(seqs(pickRows(rows, { ...EVERYTHING, find: ' PRICE' }))).toEqual([2, 1])
    expect([isPicked(EVERYTHING), isPicked({ ...EVERYTHING, find: '  ' }), isPicked({ ...EVERYTHING, find: 'x' })]).toEqual([false, false, true])
  })
  it('counts days by the clock of this computer, both ends included, and a step without a time fits none', () => {
    const now = new Date(2026, 11, 9, 12)
    const on = (seq: number, d: number, month = 11): AtomLogEntry => row(seq, {}, { at: new Date(2026, month, d, 9).getTime() })
    const days = [on(1, 30, 10), on(2, 2), on(3, 3), on(4, 9), row(5, {}, { at: null })]
    expect(daysOf({ ...EVERYTHING, when: 'week' }, now)).toEqual({ from: '2026-12-03', to: '' })
    expect(seqs(pickRows(days, { ...EVERYTHING, when: 'today' }, now))).toEqual([4])
    expect(seqs(pickRows(days, { ...EVERYTHING, when: 'week' }, now))).toEqual([4, 3])
    expect(seqs(pickRows(days, { ...EVERYTHING, when: 'month' }, now))).toEqual([4, 3, 2])
    expect(seqs(pickRows(days, { ...EVERYTHING, when: 'between', from: '2026-11-30', to: '2026-12-02' }, now))).toEqual([2, 1])
    expect(seqs(pickRows(days, { ...EVERYTHING, when: 'between' }, now))).toEqual([5, 4, 3, 2, 1])
  })
  it('counts only what is read, and says so when older steps are not', () => {
    expect(logWords(rows, 3, false)).toMatch(/^3 steps since .+\. 1 did not pass, and 1 passed only at a later try\.$/)
    expect(logWords(rows, 2500, true)).toBe('2,500 steps. Of the newest 3, 1 did not pass, and 1 passed only at a later try.')
  })
  it('writes a table file whose cells no spreadsheet runs', () => {
    const csv = csvOf([row(1, { goal: '=HYPERLINK("x")' }), row(2, { goal: 'one, two' })], () => 'Shop').split('\r\n')
    expect(csv).toHaveLength(3)
    expect(csv[1]).toContain(`"'=HYPERLINK(""x"")"`)
    expect(csv[2]).toContain('"one, two",Shop')
  })
})

describe('Health in words', () => {
  const check = (over: Partial<DoctorCheck>): DoctorCheck => ({ id: 'python', title: 'Python', status: 'ok', detail: '', fix: '', ...over })
  const report = (...checks: Partial<DoctorCheck>[]) => healthHead(mapDoctor({ checks: checks.map(check) }))
  it('leads with how many things need a look', () => {
    expect(report({}, {}).h1).toBe('Everything works.')
    expect(report({}, { status: 'warn' }).h1).toBe('One thing to look at. The rest works.')
    expect(report({ status: 'fail' }, { status: 'warn' }).h1).toBe('Two things to put right.')
    expect(healthHead(mapDoctor({})).h1).toBe('Nothing was checked.')
  })
  it('says a good finding in plain words, and a bad one as the app wrote it', () => {
    expect(checkFound(check({ id: 'claude', detail: '2.1.308 signed in, subscription' }))).toBe('signed in, version 2.1.308')
    expect(checkFound(check({ detail: '3.12.7' }))).toBe('version 3.12.7')
    expect(checkFound(check({ id: 'disk', detail: '214.0 GB free' }))).toBe('214 GB free')
    expect(checkFound(check({ id: 'disk', detail: '40.0 GB free' }))).toBe('40.0 GB free')
    expect(checkFound(check({ id: 'recurring', detail: '2 on, next at 2026-12-04T10:15:00Z' }))).toMatch(/^2 on, the next one .+ at \d/)
    expect(checkFound(check({ id: 'claude', status: 'fail', detail: 'not signed in' }))).toBe('not signed in')
  })
  it('leads a maker that is not ready to its set-up, and names a check it does not know by its own title', () => {
    expect(checkLink(check({ id: 'codex' }))).toEqual({ to: '/settings?group=models&install=codex', label: 'Set it up' })
    expect(checkLink(check({ id: 'disk' }))).toBeNull()
    expect([checkName(check({ id: 'odd', title: 'Odd' })), checkTodo(check({ id: 'odd' }))]).toEqual(['Odd', ''])
  })
})
