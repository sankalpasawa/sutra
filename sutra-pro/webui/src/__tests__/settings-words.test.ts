/** The sentences of the Settings pages: each one is made from what the server said, and says nothing it did not. */
import type { UsageReport } from '../api/logs'
import type { LimitsState } from '../api/limits'
import type { RecurringTask } from '../api/recurring'
import type { SetupJob, SetupProviderInfo } from '../api/cliSetup'
import { changeWords, belowOf, ENGINE_GROUPS, lockedRows, safetyWords, shownIn, storedFrom, strangers } from '../screens/settings/engine/engineGroups'
import type { FieldWords } from '../screens/settings/engine/engineGroups'
import { againWords, makersOf, makerState, modelsHead, percentOf, stepAt } from '../screens/settings/models/modelWords'
import type { Maker } from '../screens/settings/models/modelWords'
import { changedWords } from '../screens/settings/NoticesPage'
import { dayWords } from '../screens/settings/NotesPage'
import { comingWords, dateWords, dayOfMonth, firstTime, oftenWords, recurringHead, runLine, taskWords } from '../screens/settings/recurring/recurringWords'
import { agentName, columnsOf, dollars, modelName, paceWords, scaleOf, sharesOf, tokenWords, usageHead, versionName } from '../screens/settings/usage/usageWords'
import { wireEngineSettings } from '../test/fixtures/settings'

const NOW = new Date(2026, 11, 4, 10, 0) // a Friday

describe('Usage and limits in words', () => {
  const limits = (spend: Partial<LimitsState['spend']>, holding = false): LimitsState => ({ spend: { limit: 400, spent: 131.7, pct: 0.33, level: 'ok', line: '', unpricedCalls: 0, month: '2026-12', day: 4, days: 31, ...spend }, guard: { enabled: true, hold: 80, level: 'ok', holding, line: '', continued: false } })

  it('says the month against its limit, and what waits', () => {
    expect(usageHead(limits({})).h1).toBe('$131.70 of $400 this month.')
    expect(usageHead(limits({ limit: null })).h1).toBe('$131.70 this month.')
    expect(usageHead(limits({ level: 'over' })).sub).toMatch(/limit is reached/)
    expect(usageHead(limits({ level: 'over' }, true)).sub).toMatch(/plan is nearly used up/)
  })

  it('says a pace from the second day on, and none on the last day', () => {
    const at = (spent: number, day: number): string => paceWords({ spent, day, days: 31 })
    expect(at(40, 4)).toBe('Today is day 4 of 31. At this pace the month ends at about $310.')
    expect(at(40, 1)).toBe('Today is day 1 of 31.')
    expect(at(0, 4)).toBe('Today is day 4 of 31.')
    expect(at(40, 31)).toBe('Today is day 31 of 31.')
  })

  it('writes money and tokens the way a sentence does', () => {
    expect([400, 131.7, 1234.5].map(dollars)).toEqual(['$400', '$131.70', '$1,234.50'])
    expect([null, 812, 640_000, 38_240_000].map(tokenWords)).toEqual(['not known', '812 tokens', '640 thousand tokens', '38.2 million tokens'])
  })

  const sums = (usd: number | null, calls = 1) => ({ usd, calls, tokensIn: 0, tokensOut: 0 })
  it('draws a column for each day of the period, also for a day with nothing', () => {
    const cols = columnsOf({ fromDay: '2026-12-01', toDay: '2026-12-04', days: [{ key: '2026-12-02', ...sums(1.5, 3) }] })
    expect(cols.map((c) => [c.label, c.usd, c.calls])).toEqual([['1', null, 0], ['2', 1.5, 3], ['3', null, 0], ['4', null, 0]])
    expect(cols[1].name).toBe('2 December')
    expect(columnsOf({ fromDay: '2026-11-28', toDay: '2026-12-04', days: [] })).toHaveLength(7)
    expect(columnsOf({ fromDay: '2026-12-04', toDay: '2026-12-04', days: [] })).toHaveLength(1)
  })
  it('draws months when there are more than 31 days', () => {
    const cols = columnsOf({ fromDay: '2026-10-05', toDay: '2026-12-04', days: [{ key: '2026-10-05', ...sums(1) }, { key: '2026-12-01', ...sums(2) }, { key: '2026-12-02', ...sums(null, 4) }] })
    expect(cols.map((c) => [c.label, c.name, c.usd, c.calls])).toEqual([['Oct', 'October 2026', 1, 1], ['Nov', 'November 2026', null, 0], ['Dec', 'December 2026', 2, 5]])
  })
  it('has lines in equal steps, the last one not below the highest column', () => {
    expect(scaleOf(0)).toEqual([0, 1])
    expect(scaleOf(7)).toEqual([0, 2, 4, 6, 8])
    expect(scaleOf(0.3)).toEqual([0, 0.1, 0.2, 0.3])
  })

  it('names the dearest first and keeps what is past the fifth in one line; no price is never $0', () => {
    const report = { teams: [], functions: [], models: [], purposes: ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((key, i) => ({ key, ...sums(i === 6 ? null : i, 2) })) } as unknown as UsageReport
    const rows = sharesOf(report, 'work')
    expect(rows.map((r) => r.usd)).toEqual([5, 4, 3, 2, 1, 0])
    expect(rows[5]).toMatchObject({ name: '2 others', calls: 4, also: 'a, g' })
    expect(sharesOf({ ...report, purposes: [{ key: 'x', ...sums(null) }] }, 'work')[0].usd).toBeNull()
  })
  it('names a model and an agent, and keeps an id it does not know', () => {
    expect(['claude-opus-5-6', 'claude-haiku-4-5-20251001', 'haiku', 'gpt-5.6-luna', ''].map(modelName)).toEqual(['Opus 5.6', 'Haiku 4.5', 'Haiku', 'gpt-5.6-luna', 'not said'])
    expect(['audit', 'builder', null, '(none)', 'odd_one'].map(agentName)).toEqual(['Reviewer', 'Builders', 'No agent of a team', 'No agent of a team', 'Odd one'])
  })
  it('counts every builder to one row and the two words of the server for the Reviewer to another', () => {
    const fn = (name: string, usd: number) => ({ fn: name, dept: 'a', name: 'A', ...sums(usd) })
    const report = { teams: [], purposes: [], models: [], functions: [fn('W-1', 3), fn('W-12', 4), fn('adaptation', 5), fn('audit', 1), fn('reviewer', 1)] } as unknown as UsageReport
    expect(sharesOf(report, 'agent').map((r) => [r.name, r.usd, r.calls])).toEqual([['Builders', 7, 2], ['Planner', 5, 1], ['Reviewer', 2, 2]])
  })
  it('has no word of the engine in its groups', () => {
    expect(['opus', 'claude-opus-5-6', ''].map(versionName)).toEqual(['Opus, version not known', 'Opus 5.6', 'Model not known'])
    const report = { functions: [], models: [], teams: [{ key: '(none)', name: '(none)', ...sums(1) }], purposes: [{ key: 'aside', ...sums(1) }] } as unknown as UsageReport
    expect([...sharesOf(report, 'project'), ...sharesOf(report, 'work')].map((r) => r.name)).toEqual(['No project', 'Questions on the side'])
  })
})

describe('Models in words', () => {
  const info = (over: Partial<SetupProviderInfo>): SetupProviderInfo => ({ name: 'claude', label: 'Claude Code', installed: true, signedIn: true, path: '', canInstall: true, how: '', blocker: '', job: null, ...over })
  const job = (over: Partial<SetupJob> = {}): SetupJob => ({
    id: 'j1', provider: 'codex', label: 'Codex', state: 'running', reason: '', log: [],
    steps: [{ id: 'a', label: 'Download', state: 'done', detail: '', url: '', code: '' }, { id: 'sign_in', label: 'Sign in', state: 'waiting', detail: '', url: '', code: '' }, { id: 'c', label: 'Try', state: 'pending', detail: '', url: '', code: '' }],
    ...over,
  })
  const makers = (claude: Partial<SetupProviderInfo>, codex: Partial<SetupProviderInfo>): Maker[] => makersOf([info(claude), info({ name: 'codex', label: 'Codex', ...codex })], null)

  it('leads with who does the work, or with what is missing', () => {
    expect(modelsHead(makers({}, {}), 'claude')).toEqual({ h1: 'Claude and Codex are ready.', sub: 'Claude does the work. Codex steps in when it cannot.' })
    expect(modelsHead(makers({}, {}), 'codex').h1).toBe('Codex and Claude are ready.')
    expect(modelsHead(makers({}, { installed: false, signedIn: false }), 'claude').sub).toMatch(/not set up, and you do not need one/)
    expect(modelsHead(makers({}, { signedIn: false }), 'claude').sub).toMatch(/on this computer and not signed in/)
    expect(modelsHead(makers({}, { signedIn: false }), 'codex')).toEqual({ h1: 'Claude does the work now.', sub: 'Codex comes first and cannot answer: it is not signed in.' })
    expect(modelsHead(makers({ installed: false, signedIn: false }, { installed: false, signedIn: false }), 'claude').h1).toBe('No model is ready yet.')
  })
  it('says the step a set-up is at', () => {
    expect(stepAt(job())).toBe(2)
    expect(stepAt(job({ steps: job().steps.map((s) => ({ ...s, state: 'done' })) }))).toBe(3)
    expect(modelsHead(makers({}, { installed: false, signedIn: false, job: job() }), 'claude')).toEqual({ h1: 'Setting up Codex, step 2 of 3.', sub: 'Claude goes on working while this happens.' })
  })
  it('marks each maker by what it needs', () => {
    const [claude, codex] = makers({}, { signedIn: false })
    expect(makerState(claude)).toEqual({ mark: 'done', text: 'Signed in.' })
    expect(makerState(codex).mark).toBe('ask')
    expect(makersOf(null, null)).toEqual([])
  })
  it('never reads a figure that is not there as 0, and says when a plan starts again', () => {
    expect([percentOf(null), percentOf(0), percentOf(0.42)]).toEqual([null, 0, 42])
    const at = (d: Date): number => d.getTime() / 1000
    expect(againWords(null, NOW)).toBe('')
    expect(againWords(at(new Date(2026, 11, 4, 18, 0)), NOW)).toBe('starts again today at 18:00')
    expect(againWords(at(new Date(2026, 11, 7, 9, 0)), NOW)).toBe('starts again on Monday at 09:00')
    expect(againWords(at(new Date(2026, 11, 24, 9, 0)), NOW)).toBe('starts again on 24 December at 09:00')
    expect(againWords(at(new Date(2026, 11, 4, 9, 0)), NOW)).toBe('has started again')
  })
})

describe('Recurring work in words', () => {
  const task = (over: Partial<RecurringTask> = {}): RecurringTask => ({
    id: 'rec_1', teamId: 'atlas', teamName: 'Atlas', text: 'Send the invoices', human: 'Every weekday at 9:00 AM (local)', schedule: { every: 'weekdays', hour: 9, minute: 0 }, enabled: true, pausedReason: '',
    nextDueAt: new Date(2026, 11, 7, 9, 0).toISOString(), lastRun: null, neverFiredOnSchedule: true, waitsForYou: false, ...over,
  })
  const run = { id: 7, dueAt: '2026-11-30T09:00:00', at: '2026-11-30T09:00:04', trigger: 'schedule', result: 'done', folded: 0, reason: '' } as const

  it('says how often, from the schedule or in the words of the server', () => {
    expect(oftenWords({ every: 'week', hour: 8, minute: 5, weekday: 0 }, '')).toBe('every Monday at 08:05')
    expect(oftenWords({ every: 'hour', minute: 20 }, '')).toBe('every hour, 20 minutes past')
    expect(oftenWords({ every: 'month', hour: 7, minute: 0, day: 1 }, '')).toBe('every month on the 1st at 07:00')
    expect(oftenWords(null, 'Every weekday at 9:00 AM (local)')).toBe('every weekday at 9:00 AM')
  })
  it('says the next time relative to now', () => {
    expect(comingWords(new Date(2026, 11, 4, 17, 30), NOW)).toBe('today, 17:30')
    expect(comingWords(new Date(2026, 11, 5, 9, 0), NOW)).toBe('tomorrow, 09:00')
    expect(comingWords(new Date(2026, 11, 7, 9, 0), NOW)).toBe('Monday, 09:00')
    expect(comingWords(new Date(2026, 11, 11, 9, 0), NOW)).toBe('11 December, 09:00')
  })
  it('marks a task by its last run, and a pause by its reason', () => {
    expect(taskWords(task(), NOW)).toEqual({ mark: 'next', next: 'Monday, 09:00', last: 'the first time by itself' })
    expect(taskWords(task({ waitsForYou: true, lastRun: { ...run, result: 'waiting' } }), NOW)).toEqual({ mark: 'ask', next: 'Monday, 09:00, after your answer', last: 'waits for your answer' })
    expect(taskWords(task({ lastRun: { ...run, result: 'crashed' } }), NOW).mark).toBe('bad')
    expect(taskWords(task({ lastRun: { ...run, result: 'skipped', reason: 'the team was still working' } }), NOW).last).toBe('left out the last time: the team was still working')
    expect(taskWords(task({ enabled: false, pausedReason: 'It had a problem three times.' }), NOW)).toEqual({ mark: 'stop', next: 'paused', last: 'It had a problem three times.' })
  })
  it('leads with what starts next', () => {
    expect(recurringHead([], NOW).h1).toBe('Nothing starts by itself.')
    expect(recurringHead([task()], NOW).h1).toBe('The next work starts by itself on Monday at 09:00.')
    expect(recurringHead([task({ enabled: false })], NOW)).toEqual({ h1: 'Everything is paused.', sub: 'Nothing starts until you switch one on.' })
    expect(recurringHead([task(), task({ enabled: false }), task({ waitsForYou: true })], NOW).sub).toBe('Sutra Pro must be open then. If it is closed, the work runs once when you open it again. One waits for your answer, and one is paused.')
  })
  it('never leads with a time that is left out because the team waits for an answer', () => {
    const soon = task({ nextDueAt: '2026-12-04T18:00:00', waitsForYou: true })
    expect(recurringHead([soon, task()], NOW).h1).toBe('The next work starts by itself on Monday at 09:00.')
    expect(recurringHead([soon], NOW)).toEqual({ h1: 'Nothing starts before you answer.', sub: 'A time that comes before that is left out. One waits for your answer.' })
  })
  it('tells an earlier run: what started it, how it ended, and the times it stands for', () => {
    expect(runLine(run)).toBe('started by itself, done')
    expect(runLine({ ...run, result: 'skipped', reason: 'the team was still working' })).toBe('left out: the team was still working')
    expect(runLine({ ...run, trigger: 'manual', result: 'held' })).toBe('started by you, waits for a limit')
    expect(runLine({ ...run, trigger: 'catch_up', folded: 2 })).toBe('started later, because Sutra Pro was closed, for 3 times at once, done')
    expect(runLine({ ...run, folded: 1999 })).toMatch(/for many times at once/)
  })
  it('finds the first time a schedule starts', () => {
    expect(firstTime(null, NOW)).toBeNull()
    expect(firstTime({ every: 'day', hour: 9, minute: 0 } as never, NOW)).toEqual(new Date(2026, 11, 5, 9, 0))
    expect(firstTime({ every: 'weekdays', hour: 9, minute: 0 } as never, NOW)).toEqual(new Date(2026, 11, 7, 9, 0))
    expect(firstTime({ every: 'week', hour: 11, minute: 0, weekday: 4 } as never, NOW)).toEqual(new Date(2026, 11, 4, 11, 0))
    expect(firstTime({ every: 'hour', minute: 0 } as never, NOW)).toEqual(new Date(2026, 11, 4, 11, 0))
    expect(firstTime({ every: 'month', hour: 7, minute: 0, day: 1 } as never, NOW)).toEqual(new Date(2027, 0, 1, 7, 0))
    expect(firstTime({ every: 'month', hour: 7, minute: 0, day: 31 } as never, new Date(2027, 1, 3))).toEqual(new Date(2027, 1, 28, 7, 0))
    expect(dateWords(new Date(2026, 11, 7, 8, 0))).toBe('Monday, 7 December, 08:00')
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(dayOfMonth).join(' ').replace(/the /g, '')).toBe('1st 2nd 3rd 4th 11th 12th 13th 21st 22nd 23rd 31st')
  })
})

describe('Notices and notes in words', () => {
  it('says in one line what is changed and not saved', () => {
    const stored = { start: '21:00', end: '08:00', nudges: '3' }
    expect(changedWords(stored, stored)).toBe('')
    expect(changedWords({ ...stored, end: '07:00' }, stored)).toBe('Quiet until 07:00 instead of 08:00')
    expect(changedWords({ start: '', end: '', nudges: '5' }, stored)).toBe('No quiet hours; 5 finished in an hour instead of 3')
    expect(changedWords({ start: '22:00', end: '', nudges: '3' }, { start: '', end: '', nudges: '3' })).toBe('Quiet from 22:00 to …')
  })
  it('names the last day of a note, with the year when it is another one', () => {
    expect(dayWords('2026-12-31', '2026-12-04')).toBe('31 December')
    expect(dayWords('2027-01-31', '2026-12-04')).toBe('31 January 2027')
  })
})

describe('Engine in words', () => {
  const minutes: FieldWords = { field: 'builder_timeout', label: 'Time', unit: 'minutes', factor: 60 }
  it('shows a value in its own unit and stores what was typed as the engine does', () => {
    expect(shownIn(minutes, '600')).toBe('10')
    expect(storedFrom(minutes, '12')).toBe('720')
    expect(shownIn({ field: 'f', label: 'F' }, '10000')).toBe('10,000')
    expect(storedFrom({ field: 'f', label: 'F' }, '10,000')).toBe('10000')
    expect(storedFrom(minutes, 'soon')).toBe('soon')
  })
  it('knows what a setting falls back to: the value for every team, else the one it came with', () => {
    expect(belowOf(wireEngineSettings('pulse'), 'usd_budget')).toBe(30)
    expect(belowOf(wireEngineSettings(''), 'usd_budget')).toBe(20)
  })
  it('says one change in full and more of them as a count', () => {
    const s = wireEngineSettings('')
    expect(changeWords(s, { set: { builder_timeout: 720 }, unset: [] })).toBe('Time for one builder: 12 minutes, instead of 10 minutes')
    expect(changeWords(s, { set: {}, unset: ['usd_budget'] })).toBe('Budget of a run: $20, instead of $30')
    expect(changeWords(s, { set: { rates: false, slim: false }, unset: [] })).toBe('2 settings are changed')
  })
  it('never drops a setting it has no words for', () => {
    expect(strangers([{ field: 'brand_new', source: 'default' }, { field: 'rates', source: 'default' }] as never).map((w) => w.label)).toEqual(['Brand new'])
    const fields = ENGINE_GROUPS.flatMap((g) => g.fields.map((f) => f.field))
    expect(new Set(fields).size).toBe(fields.length)
    const s = wireEngineSettings('')
    expect(lockedRows({ ...s, locked: [...s.locked, 'odd_lock'] }).at(-1)).toEqual(['odd_lock', 'not set'])
    expect(lockedRows(s).map(([name]) => name)).not.toContain('sandbox')
  })
  it('says of the safety what is true now', () => {
    const s = wireEngineSettings('')
    expect(safetyWords(null, s)).toBe('the closed room is not read yet, a run sends no mail by itself')
    expect(safetyWords({ state: 'ready', bypass: { on: true } } as never, { ...s, effective: { ...s.effective, send_mode: 'live' } })).toBe('real runs are not in the closed room, mail goes out after your yes')
  })
})
