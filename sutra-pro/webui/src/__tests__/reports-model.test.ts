/** The sums behind a run report: no minute counts twice, no number is made up, and long silences do not hide the work. */
import type { Finding, Overview, RunDiagnostic, StoppedBy } from '../api/diagnostics'
import { adviceOf } from '../screens/reports/advice'
import { againOf } from '../screens/reports/again'
import { compareWords, cutWords, linesOf, middleOf, pairsOf, sideOf } from '../screens/reports/compareRuns'
import { noteOf, toldOf } from '../screens/reports/found'
import { timeHead } from '../screens/reports/heads'
import { agentKeyOf, jobsCount, jobsOf } from '../screens/reports/jobs'
import { axisOf, idleBuilders, lanesOf, together, waitedFor } from '../screens/reports/lanes'
import { holesOf, missingWords, recordOf } from '../screens/reports/recordRows'
import { at, firstTry, partsOf, readRun, stepTimes, testsOf, timeOf } from '../screens/reports/runModel'
import { clip, heldUpBy, minutes, openIssues, resultOf, took, whose, whySentBack } from '../screens/reports/words'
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
    expect(t.by).toEqual({ build: 600, repair: 120, check: 180, plan: 258, talk: 120, app: 0, practice: 0, real: 0 })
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

  it('tells the run of the program itself from a pause, from the last check and from a builder without work', () => {
    const check = Math.min(...readRun(NOW).spans.filter((s) => s.kind === 'check').map((s) => s.from))
    const own = { workflow: 'W-3', from: new Date(check * 1000).toISOString(), to: new Date((check + 2400) * 1000).toISOString() }
    const given = (practice: boolean): ReturnType<typeof readRun> => readRun(paused(2400, (d) => {
      d.totals.wall_seconds = 3700
      d.program_runs = [{ ...own, practice }]
    }))
    const run = given(true)
    expect(timeOf(run)).toMatchObject({ by: { practice: 2400, real: 0 }, pause: timeOf(readRun(NOW)).pause })
    expect(stepTimes(run)).toEqual(stepTimes(readRun(NOW)))
    expect(axisOf(run).cuts).toEqual([])
    expect(lanesOf(run).lanes.find((l) => l.key === 'program')).toMatchObject({ who: { name: 'The program' }, bars: [{ label: 'Practice run', to: run.programs[0]!.to }] })
    expect(idleBuilders(run)).toEqual(idleBuilders(readRun(NOW)))
    expect(timeHead(run)).toEqual({ h1: 'The practice run with your real data took 40 minutes.', sub: 'The other 22 min went into the work itself.' })
    expect(timeOf(given(false)).by).toMatchObject({ practice: 0, real: 2400 })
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
    expect(first('budget')[0]).toMatchObject({ title: 'Give it more money', why: 'It had $20 and ended before the work was done.', go: 'Begin with more money' })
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
const LINES = ['Cost', 'Workflows', 'Passed at the first try', 'Calls', 'Tokens read and written', 'Tried again', 'Points still open', 'Problems still open']
describe('what was found, told about this run', () => {
  const found = (rule: string, more: Partial<Finding> = {}): Finding => ({ ...NOW.findings[0]!, rule, impact: 'words of the engine', actual: '', workflow: 'Not identified', ...more })
  const told = (f: Finding, change: (d: RunDiagnostic) => void = () => undefined): string[] => toldOf(f, readRun(copy(change))).map((t) => `${t.mark}: ${t.title}. ${t.text}`)

  it('names a limit by what it was, and is red for none: the result may lack nothing', () => {
    const lines = ['The same failure came back twice in a row, so another cycle would likely repeat it.', 'The department used its 12 cycles (J2_MAX_CYCLES) and the site is not ready.', 'Dollar limit: this run has used $19.80 of $20 (API price).', 'Identity: the page can’t be finished as asked without your decision.']
    const f = found('limit_reached', { actual: lines.join('\n') })
    expect(told(f, (d) => (d.run.questions = 1))).toEqual(['The same fault came back twice', 'It had used all the rounds that it may make', 'The budget was used up', 'It could not go on without your decision'].map((t) => `ask: ${t}. It stopped there and asked you.`))
    expect(told({ ...f, actual: lines[0]! }, (d) => (d.run.questions = 0))).toEqual(['stop: The same fault came back twice. It did not go on from there.'])
  })

  it('names the workflow, the file and the model', () => {
    expect(told(found('workflow_failed', { workflow: 'W-2' }), (d) => Object.assign(d.workflows.find((w) => w.id === 'W-2')!, { status: 'failed' }))).toEqual([expect.stringMatching(/^bad: A part of the work did not pass its tests\. W2 .+\.$/)])
    expect(told(found('expected_output_missing'))).toEqual(['bad: A file that was planned was not made. thanks.html (W4).'])
    expect(told(found('model_off_plan'), (d) => Object.assign(d.workflows.find((w) => w.id === 'W-3')!, { off_plan_models: ['claude-sonnet-5-5'], planned_model: 'opus' }))).toEqual(['off: Another model did the work than was planned. W2 and W3 ran with Sonnet and Sonnet 5.5, planned was Opus.'])
    expect(told(found('plan_autofixed', { status: 'Resolved', actual: 'W-1 · human_output: it is longer\nW-1 · guess: a\nShop page · guess: b' }))).toEqual(['off: The app put a small fault in the plan right by itself. In W1 and “Shop page”.'])
  })

  it('says whose calls did not finish', () => {
    const calls = NOW.model_calls.filter((c) => c.fn === 'audit' || c.fn === 'W-1').slice(0, 2).map((c) => c.n)
    expect(told(found('model_call_incomplete', { status: 'Not verified', calls }))).toEqual([expect.stringMatching(/^off: Some calls did not finish\. Two calls of .*Builder \d.*\. No later one finished\.$/)])
    expect(told(found('model_call_incomplete', { status: 'Resolved', calls: [calls[0]!] }))).toEqual([expect.stringMatching(/\. One call of .+\. A later one finished\.$/)])
  })

  it('says once what the last check said, and keeps the words of the server for what it does not know', () => {
    const f = found('checks_could_not_run', { status: 'Not verified', actual: 'done-when item 2' })
    expect(told(f, (d) => (d.audit!.all_pass = false))).toEqual([])
    expect(told(f, (d) => (d.audit!.all_pass = true))).toHaveLength(1)
    expect(told(found('new_rule', { title: 'Something new' }))).toEqual(['bad: Something new. words of the engine'])
  })

  it('gives the Reviewer’s note without its address and its count, and with the names of the points', () => {
    const note = (review_note: string | null): string => noteOf(copy((d) => {
      d.review_note = review_note
      d.checks = [{ ...d.checks[0]!, id: 'F-2', item: 2 }, { ...d.checks[0]!, id: 'D-1', group: 'Rubric', item: null, check: 'Every number has its source' }]
    }))
    expect(note('@Identity A-7: Done-when item 1 passes, items 3 to 4 too. F-2 fails, and so does D-1 (see W-3). I read the files (A-9).\nFindings (code tally): 2 PASS; 1 FAIL (F-2). Workable (code): no, 1 problem(s).'))
      .toBe('Point 1 passes, points 3 to 4 too. Point 2 fails, and so does “Every number has its source” (see W3). I read the files.')
    expect(note(null)).toBe('')
  })
})

describe('two runs', () => {
  it('puts what is different first, and leaves out a line that one of them has no number for', () => {
    const [a, b] = [sideOf(readRun(NOW)), sideOf(readRun(BEFORE))]
    expect(compareWords(a, b)).toBe('It cost $0.35 more and took as long.')
    // the difference of what the reader sees: 8.494 and 6.6655 are 1.8285 apart, and written as $8.49 and $6.67
    const [x, y] = [{ ...a, usd: 8.494 }, { ...b, usd: 6.6655 }]
    expect(compareWords(x, y)).toContain('It cost $1.82 more')
    expect(linesOf(x, y).find((l) => l.name === 'Cost')).toMatchObject({ mine: '$8.49', other: '$6.67', diff: '$1.82 more, 27%' })
    const lines = linesOf(a, b)
    expect(lines.filter((l) => l.diff).map((l) => l.name)).toEqual(LINES)
    expect(linesOf({ ...a, tests: null }, b).map((l) => l.name)).not.toContain('Tests')
  })

  it('says better or worse of two runs of one project only, and never better of a run that did not finish because it did less', () => {
    const [a, b] = [sideOf(readRun(NOW)), sideOf(readRun(BEFORE))]
    const of = (x: typeof a, y: typeof a, judge = true): Record<string, string> => Object.fromEntries(linesOf(x, y, judge).map((l) => [l.name, l.verdict]))
    expect(of(a, b)).toMatchObject({ Cost: 'worse', 'Tokens read and written': 'worse', 'Passed at the first try': 'worse', 'Problems still open': 'worse', Took: '', Workflows: '', Calls: '' })
    expect(of(b, a)).toMatchObject({ Cost: 'better', 'Tokens read and written': 'better' })
    expect(Object.values(of(a, b, false)).every((v) => v === '')).toBe(true)
    // it was cut off: less money is no merit of it, and the other one is not worse for having gone to the end
    expect(of({ ...b, finished: false }, a).Cost).toBe('')
    expect(of(a, { ...b, finished: false }).Cost).toBe('')
    expect(of({ ...a, finished: false }, b).Cost).toBe('worse')
    expect(cutWords(a, b)).toBe('')
    expect(cutWords({ ...a, finished: false }, b)).toMatch(/^This run did not finish, so/)
    expect(cutWords(a, { ...b, finished: false })).toBe('The other run did not finish.')
    expect(linesOf({ ...a, wall: 600 }, { ...b, wall: 1200 }).find((l) => l.name === 'Took')!.diff).toBe('10 min less, 50%')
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
  it('reads a length of time at a glance, and clips a text', () => {
    expect([took(252), took(4440), minutes(252), minutes(45)]).toEqual(['4 min 12 s', '74 min', '4 min', '45 s'])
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

describe('whether each agent did its job', () => {
  const said = (change: (d: RunDiagnostic) => void = () => undefined): Record<string, string> => Object.fromEntries(jobsOf(readRun(copy(change))).map((r) => [r.name, `${r.mark}: ${r.did}`]))

  it('says it from the record, and leads to the builder whose work it was', () => {
    expect(said()).toEqual({
      'Chief of Staff': 'done: It asked you 1 question, and a plan could be made.',
      Planner: 'off: It planned 4 workflows. The check turned one down.',
      'Budget Manager': 'done: $5.00 of $20 was used. More budget was given once.',
      Orchestrator: 'bad: 3 of 4 workflows were begun.',
      Builders: 'bad: 3 of 4 were built. 1 planned file was not made.',
      Reviewer: 'done: It checked every point. 1 point is not right.',
    })
    const run = readRun(copy((d) => (d.workflows[1]!.status = 'failed')))
    const rows = jobsOf(run)
    expect(jobsCount(rows)).toBe('3 yes, 2 no, 1 not fully')
    expect(agentKeyOf(rows.find((r) => r.name === 'Builders')!, run)).toBe('builder-2')
    expect(rows.find((r) => r.name === 'Builders')!.did).toBe('2 of 4 were built. W2 did not pass its tests.')
  })

  it('shows no good mark for what a stopped run never came to, and blames nobody for your stop', () => {
    const s = said((d) => {
      Object.assign(d.run, { status: 'stopped', stopped_by: 'you' })
      Object.assign(d, { checks: [], done_when: [], missing_artifacts: [] })
      d.model_calls = d.model_calls.filter((c) => c.fn !== 'audit')
    })
    expect(s.Orchestrator).toBe('off: 3 of 4 workflows were begun. You stopped the run before the rest.')
    expect(s.Builders).toBe('off: 3 of 4 were built.')
    expect(s.Reviewer).toBe('next: You stopped the run before the last check.')
  })

  it('puts a run that broke off before its plan on the one who had it, and the money on no one when nobody wrote it down', () => {
    const early = (who: string[]) => (d: RunDiagnostic): void => {
      Object.assign(d.run, { status: 'crashed', stopped_by: 'fault' })
      Object.assign(d, { workflows: [], checks: [], done_when: [], missing_artifacts: [] })
      d.plan.suggested = []
      d.model_calls = d.model_calls.filter((c) => who.includes(c.fn!))
    }
    expect(said(early(['identity']))).toMatchObject({ 'Chief of Staff': 'bad: The run broke off before there was a plan.', Planner: 'next: The run ended before its turn.', Builders: 'next: No workflow was begun.' })
    expect(said(early(['identity', 'adaptation']))).toMatchObject({ 'Chief of Staff': 'off: The run broke off before there was a plan.', Planner: 'bad: The run broke off before there was a plan.' })
    expect(said((d) => (d.budget.usd_limit = null))['Budget Manager']).toBe('null: Not recorded')
    expect(said((d) => (d.run.stopped_by = 'budget'))['Budget Manager']).toBe('bad: The budget of $20 was used up before the end.')
    expect(said((d) => Object.assign(d, { checks: [] })).Reviewer).toBe('bad: The run finished without a last check.')
  })

  it('gives the Budget Manager no good mark for a run that cost more than its limit, and none at all without a record of the cost', () => {
    expect(said((d) => (d.budget.usd_limit = 4))['Budget Manager']).toBe('bad: $5.00 of $4 was used. More budget was given once.')
    expect(said((d) => (d.totals.usd = null))['Budget Manager']).toBe('null: Not recorded')
  })

  it('says nothing of a run that still goes on', () => {
    expect(jobsOf(readRun(copy((d) => (d.run.status = 'running'))))).toEqual([])
  })
})

describe('the result of a run in the list', () => {
  const card = LIST.projects[0]!.runs[0]!
  it('reads the sentences of the server, and says when there was no check', () => {
    expect(resultOf({ ...card, points: ['Stopped before it finished.', '27 of 30 pieces of work done (1 failed, 2 not finished).', 'Final review: 15 of 35 checks passed.'] })).toBe('27 of 30 workflows were built. The last check passed 15 of 35 points.')
    expect(resultOf({ ...card, points: ['1 of 1 pieces of work done.', 'Final review: every check passed.'] })).toBe('The one workflow was built. The last check passed every point.')
    expect(resultOf({ ...card, points: ['Stopped before it finished.'] })).toBe('No workflow was built. There was no last check.')
  })
  it('names the open problems that matter, the most important first', () => {
    const i = card.issues[0]!
    expect(openIssues({ ...card, issues: [{ ...i, rule: 'a', severity: 'medium' }, { ...i, rule: 'b', severity: 'high' }, { ...i, rule: 'c', severity: 'low' }, { ...i, rule: 'd', status: 'Resolved' }] }).map((x) => x.rule)).toEqual(['b', 'a'])
  })
})
