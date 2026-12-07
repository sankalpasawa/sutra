/** Settings, served app: the parts of three groups that had no test of their own.
 *
 *    Models         Make first (PUT /api/connectors/policy with defaults.order reordered) and the line under a first model
 *                   that cannot answer now (api/settings.ts firstModelNote, ModelsGroup.tsx)
 *    Usage & cost   GET /api/usage?include_stub=0&newest=true&limit=50 -> four tiles and the table of the newest calls (api/live.ts fetchUsage, UsageGroup.tsx)
 *    Engine         the locked fields and the "Applies to" scope, each as the page draws it
 *                   (GET/PUT /api/engine/settings[?dept=], api/engineSettings.ts)
 *
 *  fetch is stubbed: every call is answered here and recorded, with its exact method, URL and body. No server is reached.
 *  Same approach as settings-groups-live.test.tsx (each file keeps its own small fake server).
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { SettingsScreen } from '../screens/SettingsScreen'

/* eslint-disable @typescript-eslint/no-explicit-any */
type Handler = (body: any) => [number, unknown]
interface Call {
  method: string
  url: string
  body: any
}

const POLICY = {
  version: 1,
  providers: {
    claude: { enabled: true, model: 'sonnet', max_concurrency: 4, sandbox: null },
    codex: { enabled: true, model: 'gpt-5.6-luna', max_concurrency: 2, sandbox: 'read-only' },
  },
  defaults: { order: ['claude', 'codex'], effort_json: 'low', effort_text: 'high', timeout_s: 900 },
  rules: [],
  rates: {},
}

const provider = (name: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  name,
  installed: true,
  version: '1.0.0',
  signed_in: true,
  detail: 'Signed in',
  health: { state: 'ok' },
  today: { calls: 0, tokens: 0, usd: 0 },
  ...over,
})

const ENGINE = {
  defaults: { output: 'auto', usd_budget: 20, slim: true, reviewer: true, send_mode: 'dry-run', chrome: '' },
  global: { usd_budget: 30 },
  effective: { output: 'auto', usd_budget: 30, slim: true, reviewer: true, send_mode: 'dry-run', chrome: '' },
  editable: ['output', 'usd_budget', 'slim', 'reviewer'],
  locked: ['send_mode', 'chrome'],
  effective_flags: {},
  output_types: [{ name: 'website', label: 'Website', pin: true }],
}

/** A backend shaped like the real routes, answering only the exact method + URL it is given. */
function fakeServer(over: Record<string, Handler> = {}) {
  const state: { policy: any } = { policy: JSON.parse(JSON.stringify(POLICY)) }
  const routes: Record<string, Handler> = {
    'GET /api/connectors/status': () => [200, { mode: 'live', providers: [provider('claude'), provider('codex')] }],
    'GET /api/usage?include_stub=0&newest=true&limit=50': () => [200, { rows: [], totals: { calls: 0 } }],
    'GET /api/health': () => [200, { version: '0.13.0', schema: 12 }],
    'GET /api/config': () => [200, { data_dir: '~/.sutra-pro', connector: 'auto', engine: 'process', offline: false }],
    'GET /api/departments': () => [200, [{ id: 'atlas', name: 'Atlas', node_status: 'idle' }]],
    'GET /api/connectors/policy': () => [200, state.policy],
    'PUT /api/connectors/policy': (b) => {
      state.policy = b
      return [200, b]
    },
    'GET /api/connectors/models': () => [200, { models: [] }],
    'GET /api/engine/settings': () => [200, ENGINE],
    ...over,
  }
  const calls: Call[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = (init.method ?? 'GET').toUpperCase()
      const body = init.body ? JSON.parse(String(init.body)) : undefined
      calls.push({ method, url, body })
      const route = routes[`${method} ${url}`]
      const [status, json] = route ? route(body) : [404, { error: { code: 'not_found', message: 'no such route' } }]
      return { ok: status >= 200 && status < 300, status, json: async () => json }
    }),
  )
  const sent = (method: string, url: string): Call[] => calls.filter((c) => c.method === method && c.url === url)
  return { state, calls, sent, routes }
}

const renderScreen = () =>
  render(
    <MemoryRouter>
      <SettingsScreen />
    </MemoryRouter>,
  )
const group = (id: string): HTMLElement => document.getElementById(`set-${id}`) as HTMLElement
const card = (provider: string): HTMLElement => group('models').querySelector(`[data-provider="${provider}"]`) as HTMLElement

afterEach(() => vi.unstubAllGlobals())

/* ------------------------------------------------------------------ Models */

describe('Models: Make first', () => {
  // mutation: policyBody's `d.order = [edits.first, ...order.filter(...)]` -> `d.order = [...order, edits.first]` (the provider goes last)
  it('PUTs the policy with defaults.order reordered and nothing else changed, and the cards say who is first', async () => {
    const server = fakeServer()
    renderScreen()
    await within(group('models')).findByText('Codex')
    expect(within(card('claude')).getByText('First')).toBeInTheDocument()
    expect(within(card('codex')).getByText('Second')).toBeInTheDocument()

    fireEvent.click(within(card('codex')).getByRole('button', { name: 'Make first' }))

    expect(await screen.findByText('Saved. Codex is tried first.')).toBeInTheDocument()
    expect(server.sent('PUT', '/api/connectors/policy').map((c) => c.body)).toEqual([
      { ...POLICY, defaults: { ...POLICY.defaults, order: ['codex', 'claude'] } },
    ])
    expect(within(card('codex')).getByText('First')).toBeInTheDocument()
    expect(within(card('claude')).getByText('Second')).toBeInTheDocument()
  })

  // mutation: ModelsGroup's `disabled={w.busy || !row.enabled || row.rank === 0}` -> `disabled={w.busy}` (a first or an off provider can be made first)
  it('is not offered on the first model, nor on one that is off', async () => {
    const server = fakeServer()
    server.state.policy.providers.codex.enabled = false
    renderScreen()
    await within(group('models')).findByText('Codex')
    expect(within(card('claude')).getByRole('button', { name: 'Make first' })).toBeDisabled()
    expect(within(card('codex')).getByRole('button', { name: 'Make first' })).toBeDisabled()
    expect(within(card('codex')).getByText('Off')).toBeInTheDocument()
    expect(server.sent('PUT', '/api/connectors/policy')).toHaveLength(0)
  })
})

describe('Models: equal-height cards keep the On / Make first row on one line', () => {
  // mutation: ModelsGroup's `sg-row sg-model-acts card-foot` -> `sg-row sg-model-acts` (the row sits right under the note, so a longer note pushes it down: R10)
  it('gives every model card the card class and pins its On / Make first row as the card footer, a direct child of the card', async () => {
    fakeServer()
    renderScreen()
    await within(group('models')).findByText('Codex')
    for (const name of ['claude', 'codex']) {
      const c = card(name)
      expect(c).toHaveClass('card')
      const foot = c.querySelector(':scope > .card-foot') as HTMLElement
      expect(foot).not.toBeNull()
      expect(foot).toHaveClass('sg-model-acts')
      expect(within(foot).getByRole('button', { name: 'Make first' })).toBeInTheDocument()
      expect(within(foot).getByRole('switch', { name: `${name === 'claude' ? 'Claude' : 'Codex'} on` })).toBeInTheDocument()
    }
  })
})

describe('Models: the line under a first model that cannot answer now', () => {
  // mutation: firstModelNote's `providerReady(of(first.provider)) !== false` -> `=== true` (a model the connectors did not report is called unable)
  it('says nothing when the first model is ready, or when the connectors did not report it at all', async () => {
    fakeServer()
    renderScreen()
    await within(group('models')).findByText('Codex')
    expect(screen.queryByText(/cannot answer now/)).toBeNull()
    cleanup()
    vi.unstubAllGlobals()

    fakeServer({ 'GET /api/connectors/status': () => [200, { mode: 'live', providers: [provider('codex')] }] })
    renderScreen()
    await within(group('models')).findByText('Codex')
    await within(group('connectors')).findByText('Codex')
    expect(screen.queryByText(/cannot answer now/)).toBeNull()
  })

  // mutation: the next-ready lookup `r.rank > 0 && providerReady(...) === true` -> `r.rank > 5 && ...` (nobody answers instead)
  it('names why it cannot answer and who answers instead, on the first model only', async () => {
    fakeServer({ 'GET /api/connectors/status': () => [200, { mode: 'live', providers: [provider('claude', { signed_in: false }), provider('codex')] }] })
    renderScreen()
    await within(group('models')).findByText('Codex')
    expect(await within(card('claude')).findByText('Claude cannot answer now (not signed in); Codex answers instead.')).toBeInTheDocument()
    expect(within(card('codex')).queryByText(/cannot answer now/)).toBeNull()
  })

  // mutation: the closing sentence 'no other model is ready either.' -> 'x'
  it('says no other model is ready either when none can answer', async () => {
    fakeServer({
      'GET /api/connectors/status': () => [
        200,
        { mode: 'live', providers: [provider('claude', { health: { state: 'quota' } }), provider('codex', { installed: false, signed_in: false })] },
      ],
    })
    renderScreen()
    await within(group('models')).findByText('Codex')
    expect(await within(card('claude')).findByText('Claude cannot answer now (out of quota); no other model is ready either.')).toBeInTheDocument()
  })
})

/* ------------------------------------------------------------------ Usage & cost */

describe('Usage & cost: GET /api/usage?include_stub=0&newest=true&limit=50', () => {
  const tile = (label: string): string => {
    const l = within(group('usage')).getByText(label, { selector: '.set-tile-l' })
    return l.previousElementSibling?.textContent ?? ''
  }

  // mutations: live.ts USAGE_PATH without `&newest=true` (the route then returns the OLDEST 50 calls ever made), without `&limit=`, or without include_stub:
  // each asks a URL that is unrouted here, so the read fails and the exact-URL expectation is red
  it('reads the exact URL: the newest 50 calls, no offline demo (include_stub=0)', async () => {
    const server = fakeServer()
    renderScreen()
    expect(await within(group('usage')).findByText('No calls yet. Usage appears here once your agents start working.')).toBeInTheDocument()
    expect(server.calls.filter((c) => c.url.startsWith('/api/usage')).map((c) => `${c.method} ${c.url}`)).toEqual(['GET /api/usage?include_stub=0&newest=true&limit=50'])
  })

  // mutation: UsageGroup's spent tile `money(usage?.totals.usd)` -> `num(usage?.totals.tokensIn)`
  it('shows the four tiles from the totals', async () => {
    fakeServer({
      'GET /api/usage?include_stub=0&newest=true&limit=50': () => [200, { rows: [], totals: { calls: 1234, usd: 12.5, tokens_in: 150200, tokens_out: 42800 } }],
    })
    renderScreen()
    await within(group('usage')).findByText('No calls yet. Usage appears here once your agents start working.')
    expect(tile('calls')).toBe('1,234')
    expect(tile('spent')).toBe('$12.50')
    expect(tile('tokens in')).toBe('150,200')
    expect(tile('tokens out')).toBe('42,800')
  })

  // mutation: money()'s `if (usd == null) return '—'` -> `return '$0.00'` (an unpriced call shows as free)
  it('shows a dash, not zero, for a total or a call with no price', async () => {
    fakeServer({ 'GET /api/usage?include_stub=0&newest=true&limit=50': () => [200, { rows: [], totals: { calls: 3, usd: null, tokens_in: null, tokens_out: null } }] })
    renderScreen()
    await within(group('usage')).findByText('No calls yet. Usage appears here once your agents start working.')
    expect(tile('calls')).toBe('3')
    expect(tile('spent')).toBe('—')
    expect(tile('tokens in')).toBe('—')
    expect(tile('tokens out')).toBe('—')
  })

  // mutations: the Tokens cell `num((r.tokensIn ?? 0) + (r.tokensOut ?? 0))` -> `num(r.tokensIn)`; fetchUsage's `.reverse()` removed (the oldest call would head the list)
  it('draws one row per call, the newest first: provider, model, cost, tokens in plus out, and seconds', async () => {
    fakeServer({
      'GET /api/usage?include_stub=0&newest=true&limit=50': () => [
        200,
        {
          rows: [
            { provider: 'claude', model: 'sonnet', usd: 0.21, tokens_in: 12400, tokens_out: 3200, seconds: 8.44 },
            { provider: 'codex', model: 'gpt-5.6-luna', usd: null, tokens_in: 2100, tokens_out: 540, seconds: null },
          ],
          totals: { calls: 2, usd: 0.21, tokens_in: 14500, tokens_out: 3740 },
        },
      ],
    })
    renderScreen()
    const table = await within(group('usage')).findByRole('table')
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Provider', 'Model', 'Cost', 'Tokens', 'Time'])
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows.map((r) => within(r).getAllByRole('cell').map((c) => c.textContent))).toEqual([
      ['codex', 'gpt-5.6-luna', '—', '2,640', '—'], // the route sends oldest first: the last row is the newest call
      ['claude', 'sonnet', '$0.21', '15,600', '8.4s'],
    ])
  })

  // mutation: fetchUsage's `.slice(-USAGE_LIST_LIMIT)` -> `.slice(0, USAGE_LIST_LIMIT)` (a server that sent more than it was asked for would hide the newest calls)
  it('draws at most fifty rows, keeping the newest if the server sent more', async () => {
    const rows = Array.from({ length: 60 }, (_, i) => ({ provider: 'claude', model: `m${i}`, usd: 0.01, tokens_in: 1, tokens_out: 1, seconds: 1 }))
    fakeServer({ 'GET /api/usage?include_stub=0&newest=true&limit=50': () => [200, { rows, totals: { calls: 60, usd: 0.6, tokens_in: 60, tokens_out: 60 } }] })
    renderScreen()
    const table = await within(group('usage')).findByRole('table')
    const bodyRows = within(table).getAllByRole('row').slice(1)
    expect(bodyRows).toHaveLength(50)
    expect(within(bodyRows[0]).getAllByRole('cell')[1].textContent).toBe('m59') // the newest call heads the list
    expect(within(bodyRows[49]).getAllByRole('cell')[1].textContent).toBe('m10') // m0 to m9 are the ten oldest and are dropped
    expect(tile('calls')).toBe('60') // the totals still cover every call
  })

  // mutation: UsageGroup's `usage.totals.calls > usage.rows.length &&` line removed (the list would look complete while the tile says 1,234)
  it('says "Showing the newest N of TOTAL" when there are more calls than rows, and says nothing when the list is whole', async () => {
    const rows = Array.from({ length: 50 }, (_, i) => ({ provider: 'claude', model: `m${i}`, usd: 0.01, tokens_in: 1, tokens_out: 1, seconds: 1 }))
    const answer = (calls: number): Record<string, Handler> => ({
      'GET /api/usage?include_stub=0&newest=true&limit=50': () => [200, { rows, totals: { calls, usd: 1, tokens_in: 1, tokens_out: 1 } }],
    })
    fakeServer(answer(1234))
    renderScreen()
    expect(await within(group('usage')).findByText('Showing the newest 50 of 1,234 calls.')).toBeInTheDocument()
    cleanup()
    fakeServer(answer(50))
    renderScreen()
    await within(group('usage')).findByRole('table')
    expect(within(group('usage')).queryByText(/Showing the newest/)).toBeNull()
  })

  // mutation: UsageGroup's `failed ?` branch -> `false ?` (a failed read says "No calls yet")
  it('says the read failed, with dashes in the tiles, and never an empty or sample table', async () => {
    fakeServer({ 'GET /api/usage?include_stub=0&newest=true&limit=50': () => [500, {}] })
    renderScreen()
    expect(await within(group('usage')).findByText('Usage could not be read right now.')).toBeInTheDocument()
    expect(tile('calls')).toBe('—')
    expect(tile('spent')).toBe('—')
    expect(within(group('usage')).queryByRole('table')).toBeNull()
    expect(within(group('usage')).queryByText(/No calls yet/)).toBeNull()
  })
})

/* ------------------------------------------------------------------ Engine */

describe('Engine: the locked fields', () => {
  // mutation: EngineGroup's `view.locked.length > 0 &&` block -> `false &&` (the section is not drawn)
  it('lists each locked field with the value it runs with, and no control to change one', async () => {
    fakeServer()
    renderScreen()
    const engine = group('engine')
    await within(engine).findByRole('heading', { name: 'Locked' })
    const locked = engine.querySelector('.sg-locked') as HTMLElement
    expect(within(locked).getAllByRole('term').map((t) => t.textContent)).toEqual(['Email sending', 'Chrome path'])
    expect(within(locked).getAllByRole('definition').map((d) => d.textContent)).toEqual(['dry-run', '(empty)'])
    // a locked field is read only: it has no switch, input or select of its own
    expect(engine.querySelector('[data-field="send_mode"]')).toBeNull()
    expect(engine.querySelector('[data-field="chrome"]')).toBeNull()
    // the editable ones do
    expect(engine.querySelector('[data-field="usd_budget"]')).not.toBeNull()
  })

  // mutation: lockedNote's `const dir = dataDir.trim()` -> `const dir = ''` (the "About shows where it is" sentence)
  it('names the file to edit by hand, in the data folder the server reported', async () => {
    fakeServer()
    renderScreen()
    expect(await within(group('engine')).findByText(/Edit ~\/\.sutra-pro\/engine\.json by hand\.$/)).toBeInTheDocument()
  })

  // mutation: engineView's `locked: listOf(settings.locked)` -> `listOf(settings.editable)` (editable fields listed as locked)
  it('draws no Locked section when the server locks nothing', async () => {
    fakeServer({ 'GET /api/engine/settings': () => [200, { ...ENGINE, locked: [] }] })
    renderScreen()
    await within(group('engine')).findByText('Budget (API price, $)')
    expect(within(group('engine')).queryByRole('heading', { name: 'Locked' })).toBeNull()
  })
})

describe('Engine: the "Applies to" scope', () => {
  const TEAM_ENGINE = {
    ...ENGINE,
    department: { slim: false },
    effective: { ...ENGINE.effective, slim: false },
  }
  const teamRoutes = (): Record<string, Handler> => ({
    'GET /api/engine/settings?dept=atlas': () => [200, TEAM_ENGINE],
    'PUT /api/engine/settings?dept=atlas': () => [200, { ...TEAM_ENGINE, department: {}, effective: { ...TEAM_ENGINE.effective, slim: true } }],
  })

  // mutation: enginePath's `scope.trim() ? ...?dept=... : ENGINE_PATH` -> `false ? ...` (a team's values are read from the all-teams URL)
  it('lists All teams and each team, and choosing a team reads that team’s layer from ?dept=<id>', async () => {
    const server = fakeServer(teamRoutes())
    renderScreen()
    const engine = group('engine')
    const scope = (await within(engine).findByLabelText('Applies to')) as HTMLSelectElement
    expect(Array.from(scope.options).map((o) => [o.value, o.textContent])).toEqual([
      ['', 'All teams'],
      ['atlas', 'Atlas'],
    ])
    expect(within(engine).getByText('These values are for every team.')).toBeInTheDocument()
    expect(await within(engine).findByText('set for all teams')).toBeInTheDocument()

    fireEvent.change(scope, { target: { value: 'atlas' } })

    expect(await within(engine).findByText('These values are for this team only.')).toBeInTheDocument()
    expect(server.calls.filter((c) => c.url.startsWith('/api/engine/settings')).map((c) => `${c.method} ${c.url}`)).toEqual([
      'GET /api/engine/settings',
      'GET /api/engine/settings?dept=atlas',
    ])
    // the team's own file holds slim=false, so that row says so
    await within(engine).findByText('set for this team')
    const slim = engine.querySelector('[data-field="slim"]') as HTMLElement
    expect(within(slim).getByRole('switch', { name: 'Shorter prompts' })).not.toBeChecked()
  })

  // mutation: saveEngineSettings `api.put(enginePath(scope), body)` -> `api.put(ENGINE_PATH, body)` (the team's change lands on all teams)
  it('saves a team’s change to that team’s URL, and going back to the layer below removes the override (unset)', async () => {
    const server = fakeServer(teamRoutes())
    renderScreen()
    const engine = group('engine')
    fireEvent.change(await within(engine).findByLabelText('Applies to'), { target: { value: 'atlas' } })
    await within(engine).findByText('set for this team')
    const slim = engine.querySelector('[data-field="slim"]') as HTMLElement

    fireEvent.click(within(slim).getByRole('switch', { name: 'Shorter prompts' })) // back to on: the value of the layer below
    fireEvent.click(within(engine).getByRole('button', { name: 'Save' }))

    expect(await within(engine).findByText('Saved. Changes apply to the next run.')).toBeInTheDocument()
    expect(server.sent('PUT', '/api/engine/settings?dept=atlas').map((c) => c.body)).toEqual([{ set: {}, unset: ['slim'] }])
    expect(server.sent('PUT', '/api/engine/settings')).toHaveLength(0)
  })

  // mutation: pickScope loses its `setForm({})` (the all-teams edit is carried to the team and Save stays enabled)
  it('an unsaved edit is dropped when the scope changes', async () => {
    fakeServer(teamRoutes())
    renderScreen()
    const engine = group('engine')
    fireEvent.click(await within(engine).findByRole('switch', { name: 'Reviewer notes' }))
    expect(within(engine).getByRole('button', { name: 'Save' })).toBeEnabled()

    fireEvent.change(within(engine).getByLabelText('Applies to'), { target: { value: 'atlas' } })
    await within(engine).findByText('These values are for this team only.')
    expect(within(engine).getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(within(engine).getByRole('switch', { name: 'Reviewer notes' })).toBeChecked()
  })
})

/** D565: the engine switch that keeps the function agents', the planner's and the judge's Claude session. The engine lists it as an ordinary editable boolean; the page gives it its words
 *  and its own sub-group, and saves it like any other (PUT /api/engine/settings {set: {keep_sessions: true}}). */
describe('Engine: keeping each agent’s Claude session (D565)', () => {
  const KEEP = {
    ...ENGINE,
    defaults: { ...ENGINE.defaults, keep_sessions: false },
    effective: { ...ENGINE.effective, keep_sessions: false },
    editable: [...ENGINE.editable, 'keep_sessions'],
  }
  const HINT =
    'The five function agents, the planner and the judge keep their Claude session, as the builders do, so the Session panel can show their tool results and thinking. It writes one file for each call under ~/.claude/projects, which Sutra does not clean up. Claude only: a call that works in your working folder keeps none. Off by default.'

  // mutation: engineSettings.ts' `keep_sessions` entry of FIELD_TEXT deleted (the row is named keep sessions and has no hint); or its sub-group deleted (the row falls among the plain rows, with no heading)
  it('is a switch in its own sub-group, off, with the words that say what it writes and where', async () => {
    fakeServer({ 'GET /api/engine/settings': () => [200, KEEP] })
    renderScreen()
    const engine = group('engine')
    const sw = await within(engine).findByRole('switch', { name: 'Keep each agent’s Claude session' })
    expect(sw).not.toBeChecked()
    const row = engine.querySelector('[data-field="keep_sessions"]') as HTMLElement
    expect(row).toHaveTextContent(HINT)
    expect(within(engine).getByRole('heading', { name: 'Agent records' })).toBeInTheDocument()
    expect(within(engine).getByText('What is kept of each agent’s work, beyond the run’s own files.')).toBeInTheDocument()
    expect(row.closest('div.sg-fields')?.previousElementSibling).toHaveTextContent('What is kept of each agent’s work')
  })

  // mutation: engineBody drops a boolean `true` (nothing is sent), or the field is sent under another name
  it('turning it on and saving sends exactly that one field', async () => {
    const server = fakeServer({
      'GET /api/engine/settings': () => [200, KEEP],
      'PUT /api/engine/settings': () => [200, { ...KEEP, global: { ...KEEP.global, keep_sessions: true }, effective: { ...KEEP.effective, keep_sessions: true } }],
    })
    renderScreen()
    const engine = group('engine')
    fireEvent.click(await within(engine).findByRole('switch', { name: 'Keep each agent’s Claude session' }))
    fireEvent.click(within(engine).getByRole('button', { name: 'Save' }))

    expect(await within(engine).findByText('Saved. Changes apply to the next run.')).toBeInTheDocument()
    expect(server.sent('PUT', '/api/engine/settings').map((c) => c.body)).toEqual([{ set: { keep_sessions: true }, unset: [] }])
    expect(within(engine).getByRole('switch', { name: 'Keep each agent’s Claude session' })).toBeChecked()
  })

  it('an engine that does not list it (an older one) draws no row and no sub-group', async () => {
    fakeServer()
    renderScreen()
    const engine = group('engine')
    await within(engine).findByRole('switch', { name: 'Reviewer notes' })
    expect(engine.querySelector('[data-field="keep_sessions"]')).toBeNull()
    expect(within(engine).queryByRole('heading', { name: 'Agent records' })).toBeNull()
  })
})

describe('Engine: unsaved changes', () => {
  // mutation: the Undo changes button's onClick `setForm({})` -> `void 0` (the edit stays and Save stays enabled)
  it('Undo changes puts the values back and sends nothing', async () => {
    const server = fakeServer()
    renderScreen()
    const engine = group('engine')
    const reviewer = await within(engine).findByRole('switch', { name: 'Reviewer notes' })
    expect(reviewer).toBeChecked()
    expect(within(engine).queryByRole('button', { name: 'Undo changes' })).toBeNull()

    fireEvent.click(reviewer)
    expect(reviewer).not.toBeChecked()
    fireEvent.click(within(engine).getByRole('button', { name: 'Undo changes' }))

    expect(within(engine).getByRole('switch', { name: 'Reviewer notes' })).toBeChecked()
    expect(within(engine).getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(within(engine).queryByRole('button', { name: 'Undo changes' })).toBeNull()
    expect(server.sent('PUT', '/api/engine/settings')).toHaveLength(0)
  })

  // mutation: formProblems' `if (!parseValue(...).ok) {` -> `if (false) {` (no 'Write a number.' and no marked field)
  it('a number that does not read is marked and nothing is sent', async () => {
    const server = fakeServer()
    renderScreen()
    const engine = group('engine')
    const budget = await within(engine).findByLabelText('Budget (API price, $)')
    fireEvent.change(budget, { target: { value: 'lots' } })
    fireEvent.click(within(engine).getByRole('button', { name: 'Save' }))

    expect(await within(engine).findByText('Write a number.')).toBeInTheDocument()
    expect(within(engine).getByText('Some values cannot be read: see the marked fields.')).toBeInTheDocument()
    expect(budget).toHaveAttribute('aria-invalid', 'true')
    expect(server.sent('PUT', '/api/engine/settings')).toHaveLength(0)
  })
})
