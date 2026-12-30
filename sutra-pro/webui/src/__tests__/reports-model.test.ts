/** The sums behind a run report: no minute counts twice, no number is made up, and long silences do not hide the work. */
import type { Overview, RunDiagnostic } from '../api/diagnostics'
import { adviceOf } from '../screens/reports/advice'
import { againOf } from '../screens/reports/again'
import { compareWords, linesOf, middleOf, pairsOf, sideOf } from '../screens/reports/compareRuns'
import { axisOf, idleBuilders, lanesOf, together, waitedFor } from '../screens/reports/lanes'
import { recordOf } from '../screens/reports/recordRows'
import { at, firstTry, partsOf, readRun, stepTimes, testsOf, timeOf } from '../screens/reports/runModel'
import { clip, heldUpBy, minutes, short, took, whose, whySentBack } from '../screens/reports/words'
import live from '../test/fixtures/live/reports.json'

const NOW = live['/api/diagnostics/runs/tsk_00000000b002'] as unknown as RunDiagnostic
const BEFORE = live['/api/diagnostics/runs/tsk_00000000b001'] as unknown as RunDiagnostic
const LIST = live['/api/diagnostics/overview?limit=50'] as unknown as Overview
const copy = (change: (d: RunDiagnostic) => void): RunDiagnostic => {
  const d = structuredClone(NOW)
  change(d)
  return d
}
const later = (iso: string | null, seconds: number): string => new Date((at(iso)! + seconds) * 1000).toISOString()
/** The same run, with a silence of `seconds` before the last check. */
const paused = (seconds: number, change: (d: RunDiagnostic) => void = () => undefined): RunDiagnostic =>
  copy((d) => {
    for (const c of d.model_calls) if (c.step === 'J2.g' || c.step === 'J2.h') c.at = later(c.at, seconds)
    d.run.ended = later(d.run.ended, seconds)
    change(d)
  })

describe('time', () => {
  it('adds up to the length of the run, though two builders work at once', () => {
    const run = readRun(NOW)
    const t = timeOf(run)
    expect(t.by).toEqual({ build: 600, repair: 120, check: 180, plan: 258, talk: 120, app: 0 })
    expect(Object.values(t.by).reduce((a, b) => a + b, 0) + (t.you ?? 0) + t.pause).toBe(1300)
    expect(Object.values(stepTimes(run)).reduce<number>((a, b) => a + (b ?? 0), 0)).toBe(1300)
  })

  it('tells the wait for you from a pause, and says nothing of a wait that is not in the record', () => {
    const waited = paused(3600, (d) => Object.assign(d.totals, { wall_seconds: 4900, requester_wait_seconds: 3600 }))
    expect(timeOf(readRun(waited))).toMatchObject({ you: 3600, pause: 22 })
    expect(timeOf(readRun(copy((d) => (d.totals.requester_wait_seconds = null)))).you).toBeNull()
  })

  it('cuts a long silence out of the line and names it', () => {
    expect(axisOf(readRun(NOW)).cuts).toEqual([])
    const axis = axisOf(readRun(paused(7200)))
    expect(axis.cuts.map((c) => c.label)).toEqual(['2 h without work'])
    expect(axis.x(at(NOW.run.started)!)).toBe(0)
    expect(axis.x(at(later(NOW.run.ended, 7200))!)).toBeCloseTo(100)
  })

  it('gives each builder a lane, with what it waited for', () => {
    const run = readRun(NOW)
    const { lanes, brief } = lanesOf(run)
    expect(lanes.map((l) => l.who.name)).toEqual(['Chief of Staff', 'Planner', 'Builder 1', 'Builder 2', 'Reviewer'])
    expect(brief).toEqual(['Budget Manager', 'Orchestrator'])
    expect(lanes[2]!.bars.map((b) => b.kind)).toEqual(['work', 'work', 'repair'])
    expect(waitedFor(run, 'W-3')).toEqual({ seconds: 310, for: 'W1' })
    expect(waitedFor(run, 'W-1')).toBeNull()
    expect(together(run)).toMatchObject({ most: 2 })
    expect(idleBuilders(run).map((b) => b.no)).toEqual([1, 2])
  })
})

describe('work and money', () => {
  it('counts the tests, the first tries and what each part cost', () => {
    const run = readRun(NOW)
    expect(testsOf(run)).toEqual({ passed: 9, ran: 9, notRun: 0 })
    expect(firstTry(run)).toEqual({ passed: 2, of: 3 })
    expect(run.repairs.get('W-3')).toEqual({ seconds: 120, usd: 0.35 })
    const parts = partsOf(run)
    expect(parts[0]).toMatchObject({ key: 'W-3', calls: 2 })
    expect(parts.reduce((n, p) => n + (p.usd ?? 0), 0)).toBeCloseTo(NOW.totals.usd!)
  })

  it('names a repair only when the record tells the calls of a workflow apart', () => {
    expect(readRun(copy((d) => (d.workflows[2]!.tries = 3))).repairs.size).toBe(0)
  })

  it('holds no test and no try that an older record never wrote down', () => {
    const run = readRun(copy((d) => d.workflows.forEach((w) => { w.tries = null; w.tests = null })))
    expect(testsOf(run)).toBeNull()
    expect(firstTry(run)).toBeNull()
  })

  it('gives advice that comes from the record', () => {
    expect(adviceOf(readRun(NOW)).map((a) => a.key)).toEqual(['again', 'waits', 'model', 'cut', 'large', 'never'])
    expect(adviceOf(readRun(BEFORE)).map((a) => a.key)).not.toContain('again')
  })
})

describe('two runs', () => {
  it('puts what is different first, and leaves out a line that one of them has no number for', () => {
    const [a, b] = [sideOf(readRun(NOW)), sideOf(readRun(BEFORE))]
    expect(compareWords(a, b)).toBe('It cost $0.35 more and took as long.')
    const lines = linesOf(a, b)
    expect(lines.filter((l) => l.diff).map((l) => l.name)).toEqual(['Cost', 'Workflows', 'Passed at the first try', 'Calls'])
    expect(linesOf({ ...a, tests: null }, b).map((l) => l.name)).not.toContain('Tests')
  })

  it('finds the same workflow by its name', () => {
    const pairs = pairsOf(readRun(NOW), readRun(BEFORE))
    expect(pairs.find((p) => p.name === 'Order form')).toMatchObject({ mine: expect.closeTo(1.65), other: 1.3 })
    const other = structuredClone(BEFORE)
    other.workflows[2]!.name = 'Something else'
    expect(pairsOf(readRun(NOW), readRun(other)).find((p) => p.name === 'Order form')!.other).toBeNull()
  })

  it('takes the middle of the runs that have the number', () => {
    expect(middleOf(LIST.projects.flatMap((p) => p.runs))).toMatchObject({ wall: 1300, usd: expect.closeTo(5), tests: null, calls: null })
  })
})

describe('the list and the record', () => {
  it('counts what came up again, the most frequent first', () => {
    const again = againOf(LIST)
    expect(again[0]).toMatchObject({ key: 'waited', lost: 3960 })
    expect(again.map((a) => a.key).slice(1).sort()).toEqual(['budget', 'fault', 'review_failed_checks'])
  })

  it('says what held a run up', () => {
    const of = (title: string) => heldUpBy(LIST.projects.flatMap((p) => p.runs).find((r) => r.title === title)!)
    expect(of('The rules of the house')).toEqual({ text: 'your answer, 36 min', yours: true })
    expect(of('A guide for new people')).toEqual({ text: 'the budget', yours: true })
    expect(of('A page for the bakery')).toBeNull()
  })

  it('writes the record in the words of the app, the newest first, each with its number', () => {
    const rows = recordOf(readRun(NOW))
    expect(rows.map((r) => r.no)).toEqual(rows.map((_, i) => rows.length - i))
    const text = rows.map((r) => r.text).join('\n')
    expect(text).toContain('Began W3 Order form')
    expect(text).toContain('W3 Order form did not pass')
    expect(text).not.toMatch(/J2\.|\bW-\d|filed|Adaptation|Identity/)
  })
})

describe('words', () => {
  it('reads a length of time and a count at a glance', () => {
    expect([took(252), took(4440), minutes(252), minutes(45)]).toEqual(['4 min 12 s', '1 h 14 min', '4 min', '45 s'])
    expect([short(840), short(90_000), short(1_800_000)]).toEqual(['840', '90k', '1.8M'])
    expect(clip('one two three', 8)).toBe('one two …')
  })
  it('knows whose work a call was', () => {
    expect(['reviewer', 'validator', 'requester', 'W-3', 'compress', null].map(whose)).toEqual(['audit', 'adaptation', 'you', 'W-3', 'app', 'app'])
  })
  it('says what sent a workflow back, also when the test has no name', () => {
    expect(whySentBack({ check: 'the total is right', evidence: 'it was 3.' })).toBe('The test “the total is right” did not pass: it was 3.')
    expect(whySentBack({ check: 'the total is right', evidence: 'it was 3 and …' })).toBe('The test “the total is right” did not pass: it was 3 and …')
    expect(whySentBack({ check: 'C-2', evidence: null })).toMatch(/did not pass\.$/)
  })
})
