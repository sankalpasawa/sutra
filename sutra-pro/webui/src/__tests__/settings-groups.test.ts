import { ApiError } from '../api/client'
import { continueGuard, guardWords, mapLimits, parseLimit, saveGuard, saveMonthlyLimit } from '../api/limits'
import { groupModels, modelRows, policyBody, policyEffort, policyProblem, savePolicy } from '../api/models'
import { addNote, editNote, forgetNote, mapNotes, noteProblem } from '../api/notes'
import { mapAttentionPrefs, noticesBody, saveAttentionPrefs } from '../api/notices'
import { createRecurring, fetchRecurringRuns, mapRecurring, removeRecurring, runRecurringNow, scheduleBody, setRecurringEnabled } from '../api/recurring'
import { Refused, failureWords } from '../api/settings'
import { clearWorkdir, mapWorkdir, saveWorkdir, saveWorkdirAccess } from '../api/workdir'
import type { LivePolicy } from '../api/models'
import type { NotesData } from '../api/notes'
import { engineBody, engineFile, enginePath, formProblems, kindOf, parseValue, saveEngineSettings } from '../api/engineSettings'
import type { EngineSettings } from '../api/engineSettings'

/* ------------------------------------------------------------------ a fake server for the request shapes */
interface Call {
  method: string
  url: string
  body: unknown
}
function stubFetch(answers: Array<{ status?: number; json?: unknown }> = [{}]): Call[] {
  const calls: Call[] = []
  let i = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ method: init.method ?? 'GET', url, body: init.body ? JSON.parse(String(init.body)) : undefined })
      const a = answers[Math.min(i++, answers.length - 1)]
      const status = a.status ?? 200
      return { ok: status < 300, status, json: async () => a.json ?? {} }
    }),
  )
  return calls
}
afterEach(() => vi.unstubAllGlobals())

/* ------------------------------------------------------------------ Models */
/** connectors/policy.default.json as GET /api/connectors/policy answers it. */
const policy: LivePolicy = {
  version: 1,
  providers: {
    claude: { enabled: true, model: 'sonnet', max_concurrency: 4, sandbox: null },
    codex: { enabled: true, model: 'gpt-5.6-luna', max_concurrency: 2, sandbox: 'read-only' },
  },
  defaults: { order: ['claude', 'codex'], effort_json: 'low', effort_text: 'high', timeout_s: 900 },
  rules: [{ match: { purpose: 'summary' }, effort: 'low', timeout_s: 300 }],
  rates: { codex: { 'gpt-5.6-luna': { in_per_mtok: null } } },
}
const models = groupModels([
  { provider: 'claude', slug: 'sonnet', label: 'Sonnet', note: 'balanced default for most work', group: 'main', efforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
  { provider: 'claude', slug: 'claude-opus-4-8', label: 'Opus 4.8', note: 'pinned snapshot', group: 'more', efforts: [] },
  { provider: 'codex', slug: 'gpt-5.6-luna', label: 'gpt-5.6-luna', group: 'main', efforts: ['low', 'high', 'bogus'] },
  { provider: '', slug: 'nobody' },
])


describe('the Models group', () => {
  it('groups the models by provider, keeping only real efforts (all five when a model lists none)', () => {
    expect(Object.keys(models)).toEqual(['claude', 'codex'])
    expect(models.claude.map((m) => [m.slug, m.group])).toEqual([
      ['sonnet', 'main'],
      ['claude-opus-4-8', 'more'],
    ])
    expect(models.claude[1].efforts).toEqual(['low', 'medium', 'high', 'xhigh', 'max'])
    expect(models.codex[0].efforts).toEqual(['low', 'high'])
  })

  it('draws a row per provider in the order they are tried, never the stub, and keeps an unlisted saved model', () => {
    const p: LivePolicy = {
      ...policy,
      providers: { ...policy.providers, codex: { enabled: false, model: 'gpt-old' }, stub: { enabled: true, model: 'demo' } },
      defaults: { ...policy.defaults, order: ['codex', 'claude'] },
    }
    const rows = modelRows(p, models)
    expect(rows.map((r) => [r.provider, r.enabled, r.rank])).toEqual([
      ['codex', false, -1],
      ['claude', true, 0],
    ])
    expect(rows[0].main[0]).toMatchObject({ slug: 'gpt-old', label: 'gpt-old' }) // the select never lies about what is stored
    expect(rows[1]).toMatchObject({ name: 'Claude', model: 'sonnet', note: 'balanced default for most work', listed: true })
    expect(rows[1].more.map((m) => m.slug)).toEqual(['claude-opus-4-8'])
    expect(modelRows(policy, {})[0]).toMatchObject({ listed: false, main: [{ slug: 'sonnet' }] })
  })

  it('changes only the order, the switches, the models and the default effort; everything else is copied', () => {
    const body = policyBody(policy, { first: 'codex', enabled: { claude: false }, model: { codex: ' gpt-5.7 ' }, effort: 'max' })
    expect(body.defaults?.order).toEqual(['codex', 'claude'])
    expect(body.providers?.claude).toEqual({ enabled: false, model: 'sonnet', max_concurrency: 4, sandbox: null })
    expect(body.providers?.codex).toMatchObject({ enabled: true, model: 'gpt-5.7', sandbox: 'read-only' })
    expect(body.defaults?.effort_text).toBe('max')
    expect(body.defaults?.effort_json).toBe('low')
    expect(body.rules).toEqual(policy.rules)
    expect(body.rates).toEqual(policy.rates)
    expect(policy.defaults?.order).toEqual(['claude', 'codex']) // the loaded copy is not touched
  })

  it('refuses before sending: no model left on, a first model that is off, an empty model, an unknown effort', () => {
    expect(policyProblem(policy, { enabled: { claude: false, codex: false } })).toBe('At least one model must stay on, or nothing could answer.')
    expect(policyProblem(policyBody(policy, { enabled: { codex: false } }), { first: 'codex' })).toBe('Turn Codex on before making it first.')
    expect(policyProblem(policy, { model: { claude: '  ' } })).toBe('Choose a model for Claude.')
    expect(policyProblem(policy, { effort: 'turbo' })).toMatch(/Choose an effort/)
    expect(policyProblem(null, {})).toMatch(/not loaded/)
    expect(policyProblem(policy, { first: 'codex', effort: 'low' })).toBe('')
  })

  it('reads the default effort, high when the policy holds none', () => {
    expect(policyEffort(policy)).toBe('high')
    expect(policyEffort({ ...policy, defaults: { order: ['claude'] } })).toBe('high')
    expect(policyEffort(policyBody(policy, { effort: 'low' }))).toBe('low')
  })

  it('saves by reading the stored policy again and putting the edit on top of THAT copy', async () => {
    const newer = { ...policy, rules: [{ match: { function: 'audit' }, order: ['codex'] }] } // another window saved meanwhile
    const calls = stubFetch([{ json: newer }, { json: { ...newer, defaults: { ...newer.defaults, effort_text: 'low' } } }])
    const stored = await savePolicy({ effort: 'low' })
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(['GET /api/connectors/policy', 'PUT /api/connectors/policy'])
    const sent = calls[1].body as LivePolicy
    expect(sent.rules).toEqual(newer.rules)
    expect(sent.defaults?.effort_text).toBe('low')
    expect(stored.defaults?.effort_text).toBe('low')
  })

  it('sends nothing when the fresh copy refuses the edit', async () => {
    const calls = stubFetch([{ json: policyBody(policy, { enabled: { codex: false } }) }])
    await expect(savePolicy({ enabled: { claude: false } })).rejects.toBeInstanceOf(Refused)
    expect(calls.map((c) => c.method)).toEqual(['GET'])
  })
})

/* ------------------------------------------------------------------ Working folder */
describe('the Working folder group', () => {
  const live = {
    path: '~/Work/atlas',
    usable: true,
    problem: null,
    access: 'read',
    preview: { entries: [{ name: 'src', kind: 'dir' }, { name: 'README.md', kind: 'file' }], total: 75, shown: 2, capped: false, readable: true },
    instructions: { file: 'AGENTS.md', chars: 300 },
  }

  it('maps the setting, its preview and its instructions file', () => {
    const w = mapWorkdir(live)
    expect(w).toMatchObject({ path: '~/Work/atlas', usable: true, access: 'read', instructions: 'AGENTS.md' })
    expect(w.preview?.entries).toEqual([
      { name: 'src', dir: true },
      { name: 'README.md', dir: false },
    ])
  })

  it('puts the path, puts the access alone, and deletes to clear', async () => {
    const calls = stubFetch([{ json: live }])
    await saveWorkdir('  ~/Work/atlas ')
    await saveWorkdirAccess('edit')
    await clearWorkdir()
    expect(calls).toEqual([
      { method: 'PUT', url: '/api/connectors/workdir', body: { path: '~/Work/atlas' } },
      { method: 'PUT', url: '/api/connectors/workdir', body: { access: 'edit' } },
      { method: 'DELETE', url: '/api/connectors/workdir', body: undefined },
    ])
    await expect(saveWorkdir('   ')).rejects.toBeInstanceOf(Refused)
  })
})

/* ------------------------------------------------------------------ Limits + Notifications */
describe('the Limits group', () => {
  it('maps the spend and the guard as the server reads them', () => {
    const l = mapLimits({
      spend: { limit: 80, spent: 70.5, pct: 0.8812, level: 'warn', line: 'About $70.50 of your $80 monthly limit', unpriced_calls: 2, month: '2026-12' },
      guard: { enabled: true, level: 'hold', holding: true, top: { continued: false }, line: 'Claude 5-hour window is at 84%, resets 14:05' },
    })
    expect(l.spend).toMatchObject({ limit: 80, level: 'warn', unpricedCalls: 2, month: '2026-12' })
    expect(l.guard).toMatchObject({ enabled: true, level: 'hold', holding: true, continued: false })
    expect(mapLimits({}).spend).toMatchObject({ limit: null, level: 'none', spent: 0 })
  })

  it('reads a typed limit like the old page: empty is none, dollars with cents, never 0 or past $100,000', () => {
    expect(parseLimit('')).toEqual({ ok: true, value: null, error: '' })
    expect(parseLimit('0').ok).toBe(false)
    expect(parseLimit('$1,250')).toEqual({ ok: true, value: 1250, error: '' })
    expect(parseLimit('12.50').value).toBe(12.5)
    expect(parseLimit('12.505').ok).toBe(false)
    expect(parseLimit('ten').ok).toBe(false)
    expect(parseLimit('100001').error).toBe('The most is $100,000.')
  })

  it('tells the guard in words', () => {
    const g = { enabled: true, hold: 80, level: 'hold' as const, holding: true, line: 'Codex weekly window is at 91%', continued: false }
    expect(guardWords(g)).toBe('Codex weekly window is at 91%. New team runs wait. Press Continue to let them proceed until it resets.')
    expect(guardWords({ ...g, holding: false, continued: true })).toMatch(/Continuing/)
    expect(guardWords({ ...g, holding: false, enabled: false })).toMatch(/The guard is off/)
    expect(guardWords({ ...g, level: 'none' })).toMatch(/No plan window figure yet/)
    expect(guardWords({ ...g, level: 'ok' })).toBe('The plan windows have room.')
  })

  it('puts the limit (null clears it) or the switch, and posts Continue', async () => {
    const calls = stubFetch()
    await saveMonthlyLimit(25)
    await saveMonthlyLimit(null)
    await saveGuard(true)
    await continueGuard()
    expect(calls).toEqual([
      { method: 'PUT', url: '/api/limits', body: { monthly_usd: 25 } },
      { method: 'PUT', url: '/api/limits', body: { monthly_usd: null } },
      { method: 'PUT', url: '/api/limits', body: { guard_enabled: true } },
      { method: 'POST', url: '/api/limits/continue', body: undefined },
    ])
  })
})

describe('the Notifications group', () => {
  it('maps the stored prefs; a junk window is no window', () => {
    expect(mapAttentionPrefs({ quiet_hours: { start: '21:00', end: '08:00' }, nudges_per_hour: 0, max_nudges_per_hour: 10 })).toEqual({
      quietHours: { start: '21:00', end: '08:00' },
      nudgesPerHour: 0,
      maxNudges: 10,
    })
    expect(mapAttentionPrefs({ quiet_hours: { start: '9pm', end: '08:00' }, default_nudges_per_hour: 3 }).quietHours).toBeNull()
  })

  it('builds the PUT body with the server’s own rules', () => {
    expect(noticesBody({ start: '21:00', end: '08:00', nudges: '3' })).toEqual({ ok: true, body: { quiet_hours: { start: '21:00', end: '08:00' }, nudges_per_hour: 3 }, error: '' })
    expect(noticesBody({ start: '', end: '', nudges: '0' }).body).toEqual({ quiet_hours: null, nudges_per_hour: 0 })
    expect(noticesBody({ start: '21:00', end: '', nudges: '3' }).error).toBe('Write both times for the quiet hours, or neither.')
    expect(noticesBody({ start: '09:00', end: '09:00', nudges: '3' }).error).toMatch(/choose different times/)
    expect(noticesBody({ start: '', end: '', nudges: '11' })).toMatchObject({ field: 'nudges', error: 'How much finished work is told in an hour is a whole number from 0 to 10.' })
    expect(noticesBody({ start: '9:30', end: '9', nudges: '3' }).body?.quiet_hours).toEqual({ start: '09:30', end: '09:00' })
    expect(noticesBody({ start: '25', end: '9', nudges: '3' })).toMatchObject({ field: 'quiet', error: 'Write the quiet hours like 21:00.' })
    expect(noticesBody({ start: '', end: '', nudges: '2.5' }).ok).toBe(false)
  })

  it('puts only what changes', async () => {
    const calls = stubFetch()
    await saveAttentionPrefs({ quiet_hours: null })
    expect(calls).toEqual([{ method: 'PUT', url: '/api/ops/attention', body: { quiet_hours: null } }])
  })
})

/* ------------------------------------------------------------------ Recurring work */
describe('the Recurring work group', () => {
  it('keeps only rows with a real id and maps the server’s words', () => {
    const rows = mapRecurring([
      {
        id: 'rec_00112233aabb',
        dept_id: 'atlas',
        dept_name: 'Atlas',
        text: 'Send the invoices',
        human: 'Every weekday at 9:00 AM (local)',
        enabled: false,
        paused_reason: 'Paused after 3 runs in a row ended with a problem.',
        next_due_at: null,
        last_run: { id: 3, due_at: '2026-11-30T09:00:00Z', at: '2026-11-30T09:00:01Z', trigger: 'catch_up', result: 'crashed' },
        never_fired_on_schedule: true,
      },
      { id: 'not-a-schedule', dept_id: 'x' },
    ])
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ teamName: 'Atlas', enabled: false, nextDueAt: '', neverFiredOnSchedule: true })
    expect(rows[0].lastRun).toMatchObject({ trigger: 'catch_up', result: 'crashed' })
  })

  it('builds the schedule the server accepts, and refuses what it would', () => {
    const base = { teamId: 'atlas', text: '  Send the invoices ', every: 'week' as const, time: '09:30', minute: '0', weekday: '4', day: '1' }
    expect(scheduleBody(base).body).toEqual({ dept_id: 'atlas', text: 'Send the invoices', schedule: { every: 'week', hour: 9, minute: 30, weekday: 4 } })
    expect(scheduleBody({ ...base, every: 'hour', minute: '15' }).body?.schedule).toEqual({ every: 'hour', minute: 15 })
    expect(scheduleBody({ ...base, every: 'weekdays' }).body?.schedule).toEqual({ every: 'weekdays', hour: 9, minute: 30 })
    expect(scheduleBody({ ...base, teamId: '' }).error).toBe('Choose the team.')
    expect(scheduleBody({ ...base, text: ' ' }).error).toBe('Write what the team should do each time.')
    expect(scheduleBody({ ...base, every: 'hour', minute: '60' }).error).toMatch(/0 to 59/)
    expect(scheduleBody({ ...base, time: '9am' }).error).toMatch(/time of day/)
    expect(scheduleBody({ ...base, text: 'x'.repeat(4001) }).error).toMatch(/under 4000/)
  })

  it('posts, puts, runs, deletes and reads history on the schedule’s own path', async () => {
    const calls = stubFetch([{ status: 201, json: { id: 'rec_00112233aabb', dept_id: 'atlas', enabled: true } }, {}])
    await createRecurring({ dept_id: 'atlas', text: 'Send the invoices', schedule: { every: 'day', hour: 9, minute: 0 } })
    await expect(setRecurringEnabled('rec_00112233aabb', false)).rejects.toBeInstanceOf(Refused) // an answer without a row is not a row
    await runRecurringNow('rec_00112233aabb')
    await removeRecurring('rec_00112233aabb')
    await fetchRecurringRuns('rec_00112233aabb')
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'POST /api/recurring',
      'PUT /api/recurring/rec_00112233aabb',
      'POST /api/recurring/rec_00112233aabb/run',
      'DELETE /api/recurring/rec_00112233aabb',
      'GET /api/recurring/rec_00112233aabb/runs?limit=5',
    ])
    expect(calls[1].body).toEqual({ enabled: false })
    await expect(removeRecurring('../../etc')).rejects.toBeInstanceOf(Refused) // never a path of our own making
  })
})

/* ------------------------------------------------------------------ Notes */
describe('the Notes group', () => {
  const data: NotesData = mapNotes({
    notes: [
      { id: 4, group: 'work', text: 'Invoices go out on the first Monday.', expires: null, expired: false },
      { id: 5, group: 'preferences', text: 'Short replies.', expires: '2026-10-01', expired: true },
      { id: 6, group: 'nonsense', text: 'dropped' },
    ],
    groups: [
      { id: 'about-you', label: 'About you' },
      { id: 'work', label: 'Your work' },
      { id: 'preferences', label: 'How you like things done' },
    ],
    per_group: 2,
    max_chars: 40,
  })

  it('maps the notes, their groups and the limits; an expired note is shown, not dropped', () => {
    expect(data.notes.map((n) => n.id)).toEqual([4, 5])
    expect(data).toMatchObject({ perGroup: 2, maxChars: 40 })
  })

  it('refuses what the server would, before sending', () => {
    const today = '2026-12-04'
    expect(noteProblem(data, { group: 'work', text: '  ', expires: '' }, today)).toBe('Write the note first.')
    expect(noteProblem(data, { group: 'work', text: 'x'.repeat(41), expires: '' }, today)).toMatch(/41 characters long; the most is 40/)
    expect(noteProblem(data, { group: 'work', text: 'ok', expires: '2027-02-30' }, today)).toMatch(/year-month-day/)
    expect(noteProblem(data, { group: 'work', text: 'ok', expires: '2026-12-03' }, today)).toMatch(/already passed/)
    expect(noteProblem(data, { group: 'work', text: 'ok', expires: '2026-12-04' }, today)).toBe('') // binds through its date
    const full = { ...data, notes: [...data.notes, { id: 9, group: 'work' as const, text: 'b', expires: null, expired: false }] }
    expect(noteProblem(full, { group: 'work', text: 'ok', expires: '' }, today)).toMatch(/already holds 2 notes/)
    expect(noteProblem(full, { group: 'work', text: 'ok', expires: '' }, today, 4)).toBe('') // an edit is not a new line
  })

  it('posts, puts (an empty date makes it undated) and deletes', async () => {
    const calls = stubFetch()
    await addNote({ group: 'about-you', text: ' I work from Lisbon. ', expires: '' })
    await editNote(4, { text: 'Invoices go out on the first Tuesday.', expires: '2027-01-31' })
    await forgetNote(4)
    expect(calls).toEqual([
      { method: 'POST', url: '/api/notes', body: { group: 'about-you', text: 'I work from Lisbon.', expires: null } },
      { method: 'PUT', url: '/api/notes/4', body: { text: 'Invoices go out on the first Tuesday.', expires: '2027-01-31' } },
      { method: 'DELETE', url: '/api/notes/4', body: undefined },
    ])
  })
})

/* ------------------------------------------------------------------ Engine */
describe('the Engine group', () => {
  const defaults = {
    output: 'auto',
    fixes: 0,
    budget: 100,
    usd_budget: 20,
    usd_cap: null,
    max_cycles: 6,
    rates: true,
    template_library: false,
    auto_reuse: true,
    reviewer: true,
    reviewer_wait: 120,
    workspace: 'auto',
    send_mode: 'dry-run',
  }
  const settings: EngineSettings = {
    defaults,
    global: { usd_budget: 30 },
    department: { max_cycles: 4 },
    effective: { ...defaults, usd_budget: 30, max_cycles: 4, auto_reuse: false },
    editable: ['output', 'fixes', 'budget', 'budget_cap', 'limit_add', 'usd_budget', 'usd_cap', 'max_cycles', 'rates', 'template_library', 'auto_reuse', 'reviewer', 'reviewer_wait', 'workspace'],
    locked: ['send_mode'],
    effective_flags: { template_library: true, auto_reuse: false },
    output_types: [
      { name: 'website', label: 'Website', pin: true },
      { name: 'business_report', label: 'Report', pin: false },
    ],
  }

  it('picks each control from the default, like the old page', () => {
    expect(['output', 'fixes', 'usd_budget', 'usd_cap', 'max_cycles', 'rates', 'workspace', 'send_mode'].map((f) => kindOf(f, defaults))).toEqual([
      'choice',
      'flag',
      'float',
      'nullfloat',
      'int',
      'toggle',
      'choice',
      'text',
    ])
  })

  it('reads values strictly: whole numbers, numbers, the engine’s own output types', () => {
    expect(parseValue('int', '4', 'max_cycles', settings)).toEqual({ ok: true, value: 4 })
    expect(parseValue('int', '4.5', 'max_cycles', settings).ok).toBe(false)
    expect(parseValue('float', '12.5', 'usd_budget', settings)).toEqual({ ok: true, value: 12.5 })
    expect(parseValue('nullfloat', ' ', 'usd_cap', settings)).toEqual({ ok: true, value: null })
    expect(parseValue('flag', true, 'fixes', settings)).toEqual({ ok: true, value: 1 })
    expect(parseValue('choice', 'website', 'output', settings).ok).toBe(true)
    expect(parseValue('choice', 'business_report', 'output', settings).ok).toBe(false) // not one the owner may pin
  })

  it('sends only what changed, and unsets a value that goes back to the layer below', () => {
    expect(engineBody(settings, { usd_budget: '30', max_cycles: '6', rates: false, fixes: true })).toEqual({
      set: { rates: false, fixes: 1 },
      unset: ['max_cycles'],
    })
    expect(engineBody(settings, { max_cycles: 'many' })).toEqual({ set: {}, unset: [] })
    expect(formProblems(settings, { max_cycles: 'many', usd_cap: 'x' })).toEqual({ max_cycles: 'Write a whole number.', usd_cap: 'Write a number.' })
  })

  it('names the file of the locked fields, and the scope in the query', async () => {
    expect(engineFile('~/.sutra-pro/')).toBe('~/.sutra-pro/engine.json')
    expect(enginePath('')).toBe('/api/engine/settings')
    expect(enginePath('atlas')).toBe('/api/engine/settings?dept=atlas')
    const calls = stubFetch()
    await saveEngineSettings('atlas', { set: { rates: false }, unset: [] })
    expect(calls).toEqual([{ method: 'PUT', url: '/api/engine/settings?dept=atlas', body: { set: { rates: false }, unset: [] } }])
  })
})

/* ------------------------------------------------------------------ refusals */
describe('failureWords', () => {
  it('says our own refusal, the call’s sentence for a status, the token problem, or that nothing answered', () => {
    expect(failureWords(new Refused('Choose the team.'), 'fallback')).toBe('Choose the team.')
    expect(failureWords(new ApiError(409, 'POST x -> 409'), 'fallback', { 409: 'The team is busy.' })).toBe('The team is busy.')
    expect(failureWords(new ApiError(500, 'GET x -> 500'), 'fallback')).toBe('fallback')
    expect(failureWords(new ApiError(401, 'PUT x -> 401'), 'fallback')).toMatch(/access key/)
    expect(failureWords(new TypeError('Failed to fetch'), 'fallback')).toMatch(/did not answer/)
  })
})
