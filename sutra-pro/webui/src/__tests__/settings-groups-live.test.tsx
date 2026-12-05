import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { SettingsScreen } from '../screens/SettingsScreen'

// The served app: every group reads and writes the (fake) backend below. No real server is ever called.
vi.mock('../api/config', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/config')>()), LIVE: true }))

/* eslint-disable @typescript-eslint/no-explicit-any */
type Handler = (body: any) => [number, unknown]
interface Call {
  method: string
  url: string
  body: any
}

const REC = 'rec_00112233aabb'

/** A backend shaped like the real routes (see api/settings.ts for each one's file:line), holding its own state. */
function fakeServer(over: Record<string, Handler> = {}) {
  const state: Record<string, any> = {
    policy: {
      version: 1,
      providers: { claude: { enabled: true, model: 'sonnet', max_concurrency: 4, sandbox: null }, codex: { enabled: true, model: 'gpt-5.6-luna', max_concurrency: 2, sandbox: 'read-only' } },
      defaults: { order: ['claude', 'codex'], effort_json: 'low', effort_text: 'high', timeout_s: 900 },
      rules: [],
      rates: {},
    },
    workdir: {
      path: '~/Work/atlas',
      usable: true,
      problem: null,
      access: 'edit',
      preview: { entries: [{ name: 'ledger', kind: 'dir' }], total: 1, shown: 1, capped: false, readable: true },
      instructions: null,
    },
    limits: {
      spend: { limit: 80, spent: 20, pct: 0.25, level: 'ok', line: 'About $20 of your $80 monthly limit', unpriced_calls: 0, month: '2026-12' },
      guard: { enabled: false, level: 'none', holding: false, top: null, line: '', windows: [] },
    },
    attention: { quiet_hours: null, nudges_per_hour: 2, default_nudges_per_hour: 3, max_nudges_per_hour: 10, quiet_now: false },
    recurring: [
      {
        id: REC,
        dept_id: 'atlas',
        dept_name: 'Atlas',
        text: 'Send the invoices',
        human: 'Every weekday at 9:00 AM (local)',
        enabled: true,
        paused_reason: '',
        next_due_at: '2026-12-07T09:00:00Z',
        created_at: '2026-11-01T09:00:00Z',
        last_run: null,
        never_fired_on_schedule: true,
      },
    ],
    notes: {
      notes: [{ id: 4, group: 'work', text: 'Invoices go out on the first Monday.', expires: null, expired: false }],
      groups: [
        { id: 'about-you', label: 'About you' },
        { id: 'work', label: 'Your work' },
        { id: 'preferences', label: 'How you like things done' },
      ],
      per_group: 10,
      max_chars: 300,
    },
    engine: {
      defaults: { output: 'auto', usd_budget: 20, slim: true, reviewer: true, send_mode: 'dry-run' },
      global: { usd_budget: 30 },
      effective: { output: 'auto', usd_budget: 30, slim: true, reviewer: true, send_mode: 'dry-run' },
      editable: ['output', 'usd_budget', 'slim', 'reviewer'],
      locked: ['send_mode'],
      effective_flags: {},
      output_types: [{ name: 'website', label: 'Website', pin: true }],
    },
  }
  const routes: Record<string, Handler> = {
    'GET /api/connectors/status': () => [
      200,
      { mode: 'live', providers: [{ name: 'claude', installed: true, version: '2.2.0', signed_in: true, detail: 'Signed in', health: { state: 'ok' }, today: { calls: 1, tokens: 10, usd: 0.1 } }] },
    ],
    'GET /api/usage?include_stub=0&newest=true&limit=50': () => [200, { rows: [], totals: { calls: 0 } }],
    'GET /api/health': () => [200, { version: '0.7.0', schema: 12 }],
    'GET /api/config': () => [200, { data_dir: '~/.sutra-pro', connector: 'auto', engine: 'process', offline: false }],
    'GET /api/departments': () => [200, [{ id: 'atlas', name: 'Atlas', node_status: 'idle' }]],
    'GET /api/connectors/policy': () => [200, state.policy],
    'PUT /api/connectors/policy': (b) => {
      state.policy = b
      return [200, b]
    },
    'GET /api/connectors/models': () => [
      200,
      {
        models: [
          { provider: 'claude', slug: 'sonnet', label: 'Sonnet', note: 'balanced default for most work', group: 'main', efforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
          { provider: 'claude', slug: 'opus', label: 'Opus', note: 'most capable, slowest, highest cost', group: 'main', efforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
        ],
      },
    ],
    'GET /api/connectors/workdir': () => [200, state.workdir],
    'DELETE /api/connectors/workdir': () => {
      state.workdir = { path: null, usable: false, problem: null, access: null, preview: null, instructions: null }
      return [200, state.workdir]
    },
    'GET /api/limits': () => [200, state.limits],
    'PUT /api/limits': (b) => {
      state.limits = { ...state.limits, spend: { ...state.limits.spend, limit: b.monthly_usd, line: `About $20 of your $${b.monthly_usd} monthly limit` } }
      return [200, state.limits]
    },
    'GET /api/ops/attention': () => [200, state.attention],
    'GET /api/recurring': () => [200, state.recurring],
    [`PUT /api/recurring/${REC}`]: (b) => {
      state.recurring[0] = { ...state.recurring[0], enabled: b.enabled, next_due_at: b.enabled ? state.recurring[0].next_due_at : null }
      return [200, state.recurring[0]]
    },
    [`POST /api/recurring/${REC}/run`]: () => [409, { error: { code: 'busy', message: 'The team is working. Try again when it is free' } }],
    'GET /api/notes': () => [200, state.notes],
    'POST /api/notes': (b) => {
      const note = { id: 11, group: b.group, text: b.text, expires: b.expires, expired: false }
      state.notes = { ...state.notes, notes: [...state.notes.notes, note] }
      return [201, note]
    },
    'GET /api/engine/settings': () => [200, state.engine],
    'PUT /api/engine/settings': (b) => {
      state.engine = { ...state.engine, global: { ...state.engine.global, ...b.set }, effective: { ...state.engine.effective, ...b.set } }
      return [200, state.engine]
    },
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

/** Sample-data sentences that must never reach the served app. */
const SAMPLES = ['Write the pipeline summary for the week', 'Plain words, no jargon.', 'In use: ~/Documents/my-project', 'About $12.40 of your $50 monthly limit']

afterEach(() => vi.unstubAllGlobals())

describe('Settings groups in the served app', () => {
  it('shows what the server holds in every group, and never sample data', async () => {
    fakeServer()
    renderScreen()
    expect(await screen.findByText('In use: ~/Work/atlas')).toBeInTheDocument()
    expect(await screen.findByText('About $20 of your $80 monthly limit')).toBeInTheDocument()
    expect(await screen.findByText('Send the invoices')).toBeInTheDocument()
    expect(await screen.findByText('Invoices go out on the first Monday.')).toBeInTheDocument()
    expect(await within(group('engine')).findByText('set for all teams')).toBeInTheDocument()
    expect(((await screen.findByLabelText('Model', { selector: '#sg-model-claude' })) as HTMLSelectElement).value).toBe('sonnet')
    expect(((await screen.findByLabelText('Finished-work notices per hour')) as HTMLInputElement).value).toBe('2')
    for (const s of SAMPLES) expect(screen.queryByText(s)).toBeNull()
  })

  it('says a group could not be read, offers to read again, and never fills in sample data', async () => {
    const server = fakeServer({
      'GET /api/connectors/policy': () => [500, {}],
      'GET /api/connectors/workdir': () => [500, {}],
      'GET /api/limits': () => [500, {}],
      'GET /api/ops/attention': () => [500, {}],
      'GET /api/recurring': () => [500, {}],
      'GET /api/notes': () => [500, {}],
      'GET /api/engine/settings': () => [500, {}],
    })
    renderScreen()
    for (const what of [
      'The model settings',
      'The working folder',
      'The limits',
      'The notification settings',
      'The standing tasks',
      'Your notes',
      'The engine settings',
    ]) {
      expect(await screen.findByText(new RegExp(`^${what} could not be read right now`))).toBeInTheDocument()
    }
    for (const s of SAMPLES) expect(screen.queryByText(s)).toBeNull()
    // Try again reads again
    server.routes['GET /api/limits'] = () => [200, server.state.limits]
    fireEvent.click(within(group('limits')).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('About $20 of your $80 monthly limit')).toBeInTheDocument()
  })

  it('a new model is saved on top of the policy as stored NOW, changing only that model', async () => {
    const server = fakeServer()
    renderScreen()
    const select = (await screen.findByLabelText('Model', { selector: '#sg-model-claude' })) as HTMLSelectElement
    server.state.policy = { ...server.state.policy, rules: [{ match: { function: 'audit' }, order: ['codex'] }] } // another window saved meanwhile
    fireEvent.change(select, { target: { value: 'opus' } })
    expect(await screen.findByText('Saved. Claude uses Opus from the next call.')).toBeInTheDocument()
    const [put] = server.sent('PUT', '/api/connectors/policy')
    expect(put.body.providers.claude.model).toBe('opus')
    expect(put.body.providers.codex).toEqual({ enabled: true, model: 'gpt-5.6-luna', max_concurrency: 2, sandbox: 'read-only' })
    expect(put.body.rules).toEqual([{ match: { function: 'audit' }, order: ['codex'] }])
  })

  it('the default effort and the provider switch are saved; turning the last model off is refused before sending', async () => {
    const server = fakeServer()
    renderScreen()
    fireEvent.change(await screen.findByLabelText('Effort for new chats'), { target: { value: 'max' } })
    expect(await screen.findByText('Saved. New chats start with this effort.')).toBeInTheDocument()
    expect(server.sent('PUT', '/api/connectors/policy')[0].body.defaults.effort_text).toBe('max')
    fireEvent.click(screen.getByRole('switch', { name: 'Codex on' }))
    expect(await screen.findByText('Saved. Codex is off.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('switch', { name: 'Claude on' }))
    expect(await screen.findByText('At least one model must stay on, or nothing could answer.')).toBeInTheDocument()
    expect(server.sent('PUT', '/api/connectors/policy')).toHaveLength(2)
  })

  it('the monthly limit is saved, and an amount that does not read sends nothing', async () => {
    const server = fakeServer()
    renderScreen()
    const field = await screen.findByLabelText('Limit in dollars')
    fireEvent.change(field, { target: { value: 'lots' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save limit' }))
    expect(await screen.findByText('Type a dollar amount like 10 or 12.50, or leave it empty for no limit.')).toBeInTheDocument()
    expect(server.sent('PUT', '/api/limits')).toHaveLength(0)
    fireEvent.change(field, { target: { value: '25' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save limit' }))
    expect(await screen.findByText('About $20 of your $25 monthly limit')).toBeInTheDocument()
    expect(server.sent('PUT', '/api/limits').map((c) => c.body)).toEqual([{ monthly_usd: 25 }])
  })

  it('a note is added and the list is read again from the server', async () => {
    const server = fakeServer()
    renderScreen()
    await screen.findByText('Invoices go out on the first Monday.')
    const notes = group('notes')
    fireEvent.change(within(notes).getByPlaceholderText(/For example: My brand voice/), { target: { value: 'Atlas closes its books on the 5th.' } })
    fireEvent.click(within(notes).getByRole('button', { name: 'Add' }))
    expect(await within(notes).findByText('Atlas closes its books on the 5th.')).toBeInTheDocument()
    expect(server.sent('POST', '/api/notes').map((c) => c.body)).toEqual([{ group: 'work', text: 'Atlas closes its books on the 5th.', expires: null }])
    expect(server.sent('GET', '/api/notes').length).toBeGreaterThanOrEqual(2)
  })

  it('a standing task is paused on its own path; a busy team’s Run now is told, not hidden', async () => {
    const server = fakeServer()
    renderScreen()
    await screen.findByText('Send the invoices')
    const rec = group('recurring')
    fireEvent.click(within(rec).getByRole('button', { name: 'Pause' }))
    expect(await within(rec).findByRole('button', { name: 'Switch on' })).toBeInTheDocument()
    expect(within(rec).getByText('Paused', { selector: '.pill' })).toBeInTheDocument()
    expect(server.sent('PUT', `/api/recurring/${REC}`).map((c) => c.body)).toEqual([{ enabled: false }])
    fireEvent.click(within(rec).getByRole('button', { name: 'Run now' }))
    expect(await within(rec).findByText('The team is busy: it is still working or waiting for you. Try again when it is free.')).toBeInTheDocument()
  })

  it('the working folder is cleared, and the page says chats go back to a private folder', async () => {
    const server = fakeServer()
    renderScreen()
    await screen.findByText('In use: ~/Work/atlas')
    fireEvent.click(within(group('workdir')).getByRole('button', { name: 'Clear' }))
    expect(await screen.findByText('No folder is set. Chats run in a private empty folder and cannot see your files.')).toBeInTheDocument()
    expect(server.sent('DELETE', '/api/connectors/workdir')).toHaveLength(1)
  })

  it('an engine switch is saved for the next run with only that field', async () => {
    const server = fakeServer()
    renderScreen()
    const engine = group('engine')
    fireEvent.click(await within(engine).findByRole('switch', { name: 'Shorter prompts' }))
    fireEvent.click(within(engine).getByRole('button', { name: 'Save' }))
    expect(await within(engine).findByText('Saved. Changes apply to the next run.')).toBeInTheDocument()
    expect(server.sent('PUT', '/api/engine/settings').map((c) => c.body)).toEqual([{ set: { slim: false }, unset: [] }])
  })
})
