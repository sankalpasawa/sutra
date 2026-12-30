/** The sums behind a run report: no minute counts twice, no number is made up, and long silences do not hide the work. */
import type { Overview, RunDiagnostic, StoppedBy } from '../api/diagnostics'
import { adviceOf } from '../screens/reports/advice'
import { againOf } from '../screens/reports/again'
import { compareWords, linesOf, middleOf, pairsOf, sideOf } from '../screens/reports/compareRuns'
import { axisOf, idleBuilders, lanesOf, together, waitedFor } from '../screens/reports/lanes'
import { holesOf, missingWords, recordOf } from '../screens/reports/recordRows'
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
    const waited = paused(3600, (d) => {
      Object.assign(d.totals, { wall_seconds: 4900, requester_wait_seconds: 3600 })
      d.waits = [{ from: later(NOW.run.ended, -200), to: later(NOW.run.ended, 3400) }]
    })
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

  it('draws a wait that nobody ended, to the end of the run, and counts it to no step', () => {
    const run = readRun(copy((d) => {
      d.waits = [{ from: d.run.ended!, to: later(d.run.ended, 7200) }]
      d.run.ended = later(d.run.ended, 7200)
      Object.assign(d.totals, { wall_seconds: 8500, requester_wait_seconds: 7200 })
    }))
    expect(timeOf(run).you).toBe(7200)
    expect(lanesOf(run).lanes[0]).toMatchObject({ who: { name: 'You' }, bars: [{ from: run.to - 7200, to: run.to }] })
    expect(axisOf(run).cuts.map((c) => c.label)).toEqual(['2 h in which it waited for you'])
    expect(Object.values(stepTimes(run)).reduce<number>((a, b) => a + (b ?? 0), 0)).toBe(1300)
    expect(idleBuilders(run)).toEqual(idleBuilders(readRun(NOW)))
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

  it('counts nothing that an earlier run had finished', () => {
    const run = readRun(copy((d) => (d.workflows[0]!.taken_over = true)))
    expect(run.flows.map((w) => w.id)).not.toContain('W-1')
    expect(testsOf(run)).toMatchObject({ ran: 6 })
    expect(firstTry(run)).toEqual({ passed: 1, of: 2 })
    expect(sideOf(run).workflows).toBe(3)
    expect(recordOf(run).map((r) => r.text)).not.toContain('Began W1 Shop window')
  })

  it('puts the reason why the run ended before every other advice, and blames the plan for no lost connection', () => {
    const first = (stopped_by: StoppedBy) => adviceOf(readRun(copy((d) => (d.run.stopped_by = stopped_by))))
    expect(first('budget')[0]).toMatchObject({ title: 'Give it more money', why: 'It had $20.00 and ended before the work was done.', go: 'Begin with more money' })
    expect(first('offline')[0]!.title).toBe('Look at your connection')
    expect(first('signed_out')[0]!.title).toBe('Sign in to the model again')
    for (const end of ['offline', 'signed_out', 'closed', 'budget'] as const) expect(first(end).map((a) => a.key)).not.toContain('cut')
    expect(first('you')[0]!.key).toBe('again')
    expect(first('fault').map((a) => a.why).join(' ')).not.toMatch(/right at once/)
  })

  it('gives advice that comes from the record', () => {
    expect(adviceOf(readRun(NOW)).map((a) => a.key)).toEqual(['again', 'waits', 'model', 'cut', 'large', 'never'])
    expect(adviceOf(readRun(BEFORE)).map((a) => a.key)).not.toContain('again')
  })
})

/** What is different between the two, in the order of the page. */
const LINES = ['Cost', 'Workflows', 'Passed at the first try', 'Calls', 'Tokens read and written', 'Tried again', 'Points still open']
describe('two runs', () => {
  it('puts what is different first, and leaves out a line that one of them has no number for', () => {
    const [a, b] = [sideOf(readRun(NOW)), sideOf(readRun(BEFORE))]
    expect(compareWords(a, b)).toBe('It cost $0.35 more and took as long.')
    // the difference of what the reader sees: 8.4851 and 6.6699 are 1.8152 apart and written as $8.49 and $6.67
    const [x, y] = [{ ...a, usd: 8.4851 }, { ...b, usd: 6.6699 }]
    expect(compareWords(x, y)).toContain('It cost $1.82 more')
    expect(linesOf(x, y).find((l) => l.name === 'Cost')).toMatchObject({ mine: '$8.49', other: '$6.67', diff: '$1.82 more' })
    const lines = linesOf(a, b)
    expect(lines.filter((l) => l.diff).map((l) => l.name)).toEqual(LINES)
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
    const card = LIST.projects[0]!.runs[0]!
    expect(heldUpBy({ ...card, stopped_by: 'you', waited_seconds: 11_580 })!.text).toBe('your answer, 3 h 13 min')
    expect(heldUpBy({ ...card, stopped_by: 'you', waited_seconds: 0 })!.text).toBe('you stopped it')
  })

  it('says that something is missing only when this run has not what every run has', () => {
    const DIMS = ['Turn events', 'Model-call usage', 'Start / end time', 'Token split', 'Cost', 'Decision rationale', 'Hand-off target', 'Stable IDs']
    const gap = (area: string, source: string) => ({ cat: 'notrecorded' as const, area, text: 'missing telemetry does not prove the action did not happen.', source })
    const run = (status: string, gaps: RunDiagnostic['gaps'], ...rows: Array<[string, ...Array<'ok' | 'part' | 'miss' | 'na'>]>): RunDiagnostic =>
      copy((d) => Object.assign(d, { run: { ...d.run, status }, gaps, coverage: { dimensions: DIMS, rows: rows.map(([comp, ...cells]) => ({ comp, cells, note: '' })) } }))
    // no reason, no turn and no hand-over is written of every agent, and one that made no call has nothing to write
    const usual = run('done', [], ['Priority', 'ok', 'ok', 'ok', 'ok', 'ok', 'miss', 'miss', 'ok'], ['Builders (W-*)', 'miss', 'ok', 'ok', 'ok', 'ok', 'miss', 'ok', 'ok'], ['Audit', 'ok', 'miss', 'na', 'na', 'na', 'miss', 'miss', 'na'])
    expect([holesOf(usual), missingWords(usual)]).toEqual([[], 'None is missing.'])
    const thin = run('done', [], ['Priority', 'ok', 'ok', 'ok', 'part', 'part', 'miss', 'ok', 'ok'], ['Builders (W-*)', 'miss', 'ok', 'ok', 'miss', 'ok', 'miss', 'ok', 'ok'])
    expect(holesOf(thin)).toEqual([
      { what: 'Budget Manager', text: 'Of some of its calls it is not written down how much was read and written and what they cost.' },
      { what: 'Builders', text: 'Of its calls it is not written down how much was read and written.' },
    ])
    expect(missingWords(thin)).toBe('2 things are not in the record.')
    // a stopped run did not come to its check; a finished one without it lost something
    const files = [gap('Final review', 'audits.json'), gap('Timing', 'timing.json')]
    expect(holesOf(run('stopped', files)).map((h) => h.what)).toEqual(['How long the steps took'])
    expect(holesOf(run('done_with_open_items', files))).toEqual([
      { what: 'The last check', text: 'It is not written down, so nobody can say that the result was checked.' },
      { what: 'How long the steps took', text: 'Its file, timing.json, is not in the folder of the run.' },
    ])
    // the list of workflows is missed as soon as one was built
    const early = run('stopped', [gap('Work items', 'workflows.json')])
    expect(missingWords(early)).toBe('1 thing is not in the record.')
    expect(missingWords({ ...early, model_calls: early.model_calls.filter((c) => !c.fn?.startsWith('W-')) })).toBe('None is missing.')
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
