/** The Settings WRITE paths in the served app: a click in a group → the exact request the backend route expects →
 *  the state the page then shows.
 *
 *  settings-groups.test.ts proves the api/settings.ts functions in isolation and settings-groups-live.test.tsx
 *  proves a handful of groups end to end (a model, the monthly limit, adding a note, pausing a schedule, clearing
 *  the folder). The writes below had no end-to-end test at all, so a button wired to the wrong call — or to
 *  nothing — would ship silently. Each route's backend file:line is in the header of api/settings.ts.
 *
 *    workdir     PUT    /api/connectors/workdir {path} | {access}      connectors/api.py:312
 *    limits      PUT    /api/limits {guard_enabled}                    orchestrator/api/limits.py:69
 *                POST   /api/limits/continue                           orchestrator/api/limits.py:78
 *    notices     PUT    /api/ops/attention {quiet_hours, nudges_per_hour}   ops/attention_api.py:69
 *    recurring   POST   /api/recurring                                 orchestrator/api/recurring.py:78
 *                DELETE /api/recurring/{id}                            orchestrator/api/recurring.py:
 *                GET    /api/recurring/{id}/runs?limit=5               orchestrator/api/recurring.py:111
 *    notes       PUT    /api/notes/{id}, DELETE /api/notes/{id}        orchestrator/api/rules_notes.py:70-85
 *    connectors  POST   /api/connectors/{provider}/test                connectors/api.py:268
 *                PUT    /api/connectors/{provider}/path {path}         connectors/api.py:300
 *    appearance  PUT    /api/appearance {avatars}                      orchestrator/api/appearance.py
 *
 *  Nothing reaches a real server: fetch is stubbed for every test, so the one-call connector test and the standing
 *  task spend no model quota. */
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { SettingsScreen } from '../screens/SettingsScreen'

// The served app: LIVE on, so every group reads and writes the fake backend below instead of showing sample data.
vi.mock('../api/config', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/config')>()), LIVE: true }))

/* eslint-disable @typescript-eslint/no-explicit-any */
type Handler = (body: any) => [number, unknown]
interface Call {
  method: string
  url: string
  body: any
}

const REC = 'rec_00112233aabb'
const NEW_REC = 'rec_ffeeddccbbaa'

const workdirAt = (path: string | null, access: string | null) => ({
  path,
  usable: path !== null,
  problem: null,
  access,
  preview: path === null ? null : { entries: [{ name: 'ledger', kind: 'dir' }], total: 1, shown: 1, capped: false, readable: true },
  instructions: null,
})

const recRow = (over: Record<string, unknown> = {}) => ({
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
  ...over,
})

/** A backend shaped like the real routes, holding its own state, so a write is seen in what the page shows next. */
function fakeServer(over: Record<string, Handler> = {}) {
  const state: Record<string, any> = {
    workdir: workdirAt('~/Work/atlas', 'edit'),
    // a plan window already at 84 %, the guard off: switching it on makes the server hold, which is what Continue needs
    limits: {
      spend: { limit: null, spent: 20, pct: null, level: 'none', line: '', unpriced_calls: 0, month: '2026-12' },
      guard: { enabled: false, level: 'hold', holding: false, top: null, line: 'Claude 5-hour window is at 84%, resets 14:05', windows: [] },
    },
    attention: { quiet_hours: null, nudges_per_hour: 2, default_nudges_per_hour: 3, max_nudges_per_hour: 10, quiet_now: false },
    recurring: [recRow()],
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
    appearance: { version: 1, avatars: 'classic' },
    cliPath: null as string | null,
  }
  const routes: Record<string, Handler> = {
    /* ---- reads the page needs to come up ---- */
    'GET /api/connectors/status': () => [
      200,
      {
        mode: 'live',
        providers: [
          { name: 'claude', installed: true, version: '2.2.0', signed_in: true, detail: 'Signed in', health: { state: 'ok' }, today: { calls: 1, tokens: 10, usd: 0.1 } },
        ],
      },
    ],
    'GET /api/usage?include_stub=0&newest=true&limit=50': () => [200, { rows: [], totals: { calls: 0 } }],
    'GET /api/health': () => [200, { version: '0.12.0', schema: 12 }],
    'GET /api/config': () => [200, { data_dir: '~/.sutra-pro', connector: 'auto', engine: 'process', offline: false }],
    'GET /api/ops/update-setting': () => [200, { auto: false, last_check: null }],
    'GET /api/departments': () => [200, [{ id: 'atlas', name: 'Atlas', node_status: 'idle' }]],
    'GET /api/connectors/policy': () => [
      200,
      { version: 1, providers: { claude: { enabled: true, model: 'sonnet' } }, defaults: { order: ['claude'], effort_text: 'high' }, rules: [], rates: {} },
    ],
    'GET /api/connectors/models': () => [200, { models: [{ provider: 'claude', slug: 'sonnet', label: 'Sonnet', group: 'main' }] }],
    'GET /api/engine/settings': () => [
      200,
      {
        defaults: { output: 'auto', usd_budget: 20 },
        global: { usd_budget: 30 },
        effective: { output: 'auto', usd_budget: 30 },
        editable: ['output', 'usd_budget'],
        locked: [],
        effective_flags: {},
        output_types: [],
      },
    ],

    /* ---- working folder ---- */
    'GET /api/connectors/workdir': () => [200, state.workdir],
    'PUT /api/connectors/workdir': (b) => {
      if (typeof b.path === 'string') state.workdir = workdirAt(b.path, state.workdir.access)
      if (typeof b.access === 'string') state.workdir = { ...state.workdir, access: b.access }
      return [200, state.workdir]
    },

    /* ---- limits ---- */
    'GET /api/limits': () => [200, state.limits],
    'PUT /api/limits': (b) => {
      if (typeof b.guard_enabled === 'boolean') {
        // the real guard holds as soon as it is switched on while a window is past 80 % (orchestrator/limits.py)
        state.limits = { ...state.limits, guard: { ...state.limits.guard, enabled: b.guard_enabled, holding: b.guard_enabled, top: null } }
      }
      return [200, state.limits]
    },
    'POST /api/limits/continue': () => {
      state.limits = { ...state.limits, guard: { ...state.limits.guard, holding: false, top: { continued: true } } }
      return [200, state.limits]
    },

    /* ---- notifications ---- */
    'GET /api/ops/attention': () => [200, state.attention],
    'PUT /api/ops/attention': (b) => {
      state.attention = {
        ...state.attention,
        ...(b.quiet_hours !== undefined ? { quiet_hours: b.quiet_hours } : {}),
        ...(b.nudges_per_hour !== undefined ? { nudges_per_hour: b.nudges_per_hour } : {}),
      }
      return [200, state.attention]
    },

    /* ---- recurring work ---- */
    'GET /api/recurring': () => [200, state.recurring],
    'POST /api/recurring': (b) => {
      const made = recRow({ id: NEW_REC, text: b.text, human: 'Every weekday at 9:00 AM (local)', next_due_at: '2026-12-08T09:00:00Z' })
      state.recurring = [...state.recurring, made]
      return [201, made]
    },
    [`DELETE /api/recurring/${REC}`]: () => {
      state.recurring = state.recurring.filter((r: any) => r.id !== REC)
      return [204, undefined]
    },
    [`GET /api/recurring/${REC}/runs?limit=5`]: () => [
      200,
      [{ id: 9, due_at: '2026-11-30T09:00:00', at: '2026-11-30T09:00:04', trigger: 'schedule', result: 'done', folded: 0, reason: '' }],
    ],

    /* ---- notes ---- */
    'GET /api/notes': () => [200, state.notes],
    'PUT /api/notes/4': (b) => {
      state.notes = { ...state.notes, notes: state.notes.notes.map((n: any) => (n.id === 4 ? { ...n, text: b.text, expires: b.expires } : n)) }
      return [200, { ok: true }]
    },
    'DELETE /api/notes/4': () => {
      state.notes = { ...state.notes, notes: state.notes.notes.filter((n: any) => n.id !== 4) }
      return [204, undefined]
    },

    /* ---- connectors: the one-call test and the CLI-file chooser ---- */
    'POST /api/connectors/claude/test': () => [
      200,
      { ok: true, provider: 'claude', model: 'sonnet', seconds: 1.2, tokens_in: 12, tokens_out: 7, usd: 0.0123, reply: 'ok' },
    ],
    'PUT /api/connectors/claude/path': (b) => {
      state.cliPath = b.path
      return [200, { provider: 'claude', path: b.path ?? '', installed: b.path !== null, signed_in: true, detail: 'Signed in' }]
    },

    /* ---- appearance ---- */
    'GET /api/appearance': () => [200, state.appearance],
    'PUT /api/appearance': (b) => {
      state.appearance = { version: state.appearance.version + 1, avatars: b.avatars }
      return [200, state.appearance]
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
      const [status, json] = route ? route(body) : [404, { error: { code: 'not_found', message: `no such route: ${method} ${url}` } }]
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

afterEach(() => vi.unstubAllGlobals())

/* ------------------------------------------------------------------ Working folder */
describe('Working folder writes', () => {
  it('saves a typed path with PUT {path} and shows the folder the server now holds', async () => {
    const server = fakeServer()
    renderScreen()
    await screen.findByText('In use: ~/Work/atlas')
    const wd = within(group('workdir'))

    fireEvent.change(wd.getByLabelText('Folder'), { target: { value: '  ~/Work/ledger ' } })
    fireEvent.click(wd.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('In use: ~/Work/ledger')).toBeInTheDocument()
    expect(await wd.findByText('Saved. The next message in any chat can read this folder.')).toBeInTheDocument()
    expect(server.sent('PUT', '/api/connectors/workdir').map((c) => c.body)).toEqual([{ path: '~/Work/ledger' }])
  })

  it('an empty path is refused here, before anything is sent', async () => {
    const server = fakeServer()
    renderScreen()
    await screen.findByText('In use: ~/Work/atlas')
    const wd = within(group('workdir'))

    fireEvent.change(wd.getByLabelText('Folder'), { target: { value: '   ' } })
    fireEvent.click(wd.getByRole('button', { name: 'Save' }))

    expect(await wd.findByText('Write the full path of the folder, for example ~/Documents/my-project.')).toBeInTheDocument()
    expect(server.sent('PUT', '/api/connectors/workdir')).toHaveLength(0)
  })

  it('changes access alone with PUT {access}: no path rides along', async () => {
    const server = fakeServer()
    renderScreen()
    await screen.findByText('In use: ~/Work/atlas')
    const wd = within(group('workdir'))
    expect(wd.getByRole('button', { name: 'Read and change files' })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(wd.getByRole('button', { name: 'Read only' }))

    expect(await wd.findByText('Saved. Teams only read this folder.')).toBeInTheDocument()
    expect(wd.getByRole('button', { name: 'Read only' })).toHaveAttribute('aria-pressed', 'true')
    expect(server.sent('PUT', '/api/connectors/workdir').map((c) => c.body)).toEqual([{ access: 'read' }])
    // the access press never re-sends the folder; the server keeps the one it has
    expect(server.state.workdir.path).toBe('~/Work/atlas')
  })
})

/* ------------------------------------------------------------------ Limits: the guard and Continue */
describe('Plan-window guard writes', () => {
  it('switches the guard on with PUT {guard_enabled}, then Continue POSTs /api/limits/continue', async () => {
    const server = fakeServer()
    renderScreen()
    const lim = within(group('limits'))
    const guard = await lim.findByRole('switch', { name: /Hold new team runs/ })
    expect(guard).not.toBeChecked()
    // with the guard off nothing is held, so there is nothing to continue
    expect(lim.queryByRole('button', { name: 'Continue' })).toBeNull()

    fireEvent.click(guard)

    expect(await lim.findByText('Saved. New team runs wait while a plan window is at 80% or more.')).toBeInTheDocument()
    expect(server.sent('PUT', '/api/limits').map((c) => c.body)).toEqual([{ guard_enabled: true }])
    expect(
      lim.getByText('Claude 5-hour window is at 84%, resets 14:05. New team runs wait. Press Continue to let them proceed until it resets.'),
    ).toBeInTheDocument()

    // now the server is holding: Continue is offered, and it posts with no body
    fireEvent.click(await lim.findByRole('button', { name: 'Continue' }))

    expect(
      await lim.findByText('Claude 5-hour window is at 84%, resets 14:05. Continuing: work proceeds until that window resets.'),
    ).toBeInTheDocument()
    expect(server.sent('POST', '/api/limits/continue').map((c) => c.body)).toEqual([undefined])
    // the Continue is not a limit change: the monthly limit route was never touched by it
    expect(server.sent('PUT', '/api/limits')).toHaveLength(1)
    expect(lim.queryByRole('button', { name: 'Continue' })).toBeNull()
  })
})

/* ------------------------------------------------------------------ Notifications */
describe('Notification writes', () => {
  it('saves quiet hours and the hourly cap in one PUT /api/ops/attention', async () => {
    const server = fakeServer()
    renderScreen()
    const nx = within(group('notices'))
    const cap = (await nx.findByLabelText('Finished-work notices per hour')) as HTMLInputElement
    expect(cap.value).toBe('2')

    fireEvent.change(nx.getByLabelText('Quiet from'), { target: { value: '21:00' } })
    fireEvent.change(nx.getByLabelText('Quiet until'), { target: { value: '08:00' } })
    fireEvent.change(cap, { target: { value: '5' } })
    fireEvent.click(nx.getByRole('button', { name: 'Save' }))

    expect(await nx.findByText('Saved.')).toBeInTheDocument()
    expect(server.sent('PUT', '/api/ops/attention').map((c) => c.body)).toEqual([
      { quiet_hours: { start: '21:00', end: '08:00' }, nudges_per_hour: 5 },
    ])
    expect(server.state.attention).toMatchObject({ quiet_hours: { start: '21:00', end: '08:00' }, nudges_per_hour: 5 })

    // the window the server now holds can be dropped on its own
    fireEvent.click(await nx.findByRole('button', { name: 'No quiet hours' }))
    expect(await nx.findByText('Saved. There are no quiet hours.')).toBeInTheDocument()
    expect(server.sent('PUT', '/api/ops/attention').map((c) => c.body)[1]).toEqual({ quiet_hours: null })
  })

  it('a cap over the ceiling is refused here, before anything is sent', async () => {
    const server = fakeServer()
    renderScreen()
    const nx = within(group('notices'))
    fireEvent.change(await nx.findByLabelText('Finished-work notices per hour'), { target: { value: '11' } })
    fireEvent.click(nx.getByRole('button', { name: 'Save' }))

    expect(await nx.findByText('The cap is a whole number from 0 to 10.')).toBeInTheDocument()
    expect(server.sent('PUT', '/api/ops/attention')).toHaveLength(0)
  })
})

/* ------------------------------------------------------------------ Recurring work */
describe('Recurring work writes', () => {
  it('adds a standing task with the schedule the server accepts', async () => {
    const server = fakeServer()
    renderScreen()
    await screen.findByText('Send the invoices')
    const rec = within(group('recurring'))

    fireEvent.change(rec.getByLabelText('Team'), { target: { value: 'atlas' } })
    fireEvent.change(rec.getByLabelText('At (your local time)'), { target: { value: '09:30' } })
    fireEvent.change(rec.getByLabelText('What the team does each time'), { target: { value: '  Write the weekly summary ' } })
    fireEvent.click(rec.getByRole('button', { name: 'Add' }))

    expect(await rec.findByText('Added.')).toBeInTheDocument()
    expect(await rec.findByText('Write the weekly summary')).toBeInTheDocument()
    expect(server.sent('POST', '/api/recurring').map((c) => c.body)).toEqual([
      { dept_id: 'atlas', text: 'Write the weekly summary', schedule: { every: 'weekdays', hour: 9, minute: 30 } },
    ])
  })

  it('a standing task with no words is refused here, before anything is sent', async () => {
    const server = fakeServer()
    renderScreen()
    await screen.findByText('Send the invoices')
    const rec = within(group('recurring'))
    fireEvent.change(rec.getByLabelText('Team'), { target: { value: 'atlas' } })
    fireEvent.click(rec.getByRole('button', { name: 'Add' }))

    expect(await rec.findByText('Write what the team should do each time.')).toBeInTheDocument()
    expect(server.sent('POST', '/api/recurring')).toHaveLength(0)
  })

  it('removes a standing task on its own path, only after the confirm', async () => {
    const server = fakeServer()
    renderScreen()
    await screen.findByText('Send the invoices')
    const rec = within(group('recurring'))

    fireEvent.click(rec.getByRole('button', { name: 'Remove' }))
    expect(server.sent('DELETE', `/api/recurring/${REC}`)).toHaveLength(0) // the first press only asks
    fireEvent.click(rec.getByRole('button', { name: 'Yes, remove' }))

    expect(await rec.findByText('Nothing is scheduled yet.')).toBeInTheDocument()
    expect(server.sent('DELETE', `/api/recurring/${REC}`)).toHaveLength(1)
    expect(server.state.recurring).toHaveLength(0)
  })

  it('reads a schedule’s run history from /{id}/runs and tells each run in words', async () => {
    const server = fakeServer()
    renderScreen()
    await screen.findByText('Send the invoices')
    const rec = within(group('recurring'))

    fireEvent.click(rec.getByRole('button', { name: 'History' }))

    expect(await rec.findByText('Mon 30 Nov, 9:00 AM: started on schedule, done')).toBeInTheDocument()
    expect(server.sent('GET', `/api/recurring/${REC}/runs?limit=5`)).toHaveLength(1)
  })
})

/* ------------------------------------------------------------------ Notes */
describe('Note writes', () => {
  it('edits a note with PUT /api/notes/{id} and reads the list again', async () => {
    const server = fakeServer()
    renderScreen()
    await screen.findByText('Invoices go out on the first Monday.')
    const notes = within(group('notes'))

    fireEvent.click(notes.getByRole('button', { name: 'Edit' }))
    const editing = group('notes').querySelector('li.editing') as HTMLElement
    fireEvent.change(within(editing).getByLabelText('The note'), { target: { value: 'Invoices go out on the first Tuesday.' } })
    fireEvent.change(within(editing).getByLabelText('Stops applying on (optional)'), { target: { value: '2027-01-31' } })
    fireEvent.click(within(editing).getByRole('button', { name: 'Save' }))

    expect(await notes.findByText('Invoices go out on the first Tuesday.')).toBeInTheDocument()
    expect(server.sent('PUT', '/api/notes/4').map((c) => c.body)).toEqual([
      { text: 'Invoices go out on the first Tuesday.', expires: '2027-01-31' },
    ])
    // the list is the server's again after the write, never patched locally
    expect(server.sent('GET', '/api/notes').length).toBeGreaterThanOrEqual(2)
  })

  it('forgets a note with DELETE /api/notes/{id}, only after the confirm', async () => {
    const server = fakeServer()
    renderScreen()
    await screen.findByText('Invoices go out on the first Monday.')
    const notes = within(group('notes'))

    fireEvent.click(notes.getByRole('button', { name: 'Forget' }))
    expect(server.sent('DELETE', '/api/notes/4')).toHaveLength(0) // the first press only asks
    fireEvent.click(notes.getByRole('button', { name: 'Yes, forget' }))

    expect(await notes.findByText('Forgotten.')).toBeInTheDocument()
    expect(notes.queryByText('Invoices go out on the first Monday.')).toBeNull()
    expect(server.sent('DELETE', '/api/notes/4')).toHaveLength(1)
  })
})

/* ------------------------------------------------------------------ Connectors */
describe('Connector writes', () => {
  it('Test connection POSTs /{provider}/test once and states who answered, how fast and what it cost', async () => {
    const server = fakeServer()
    renderScreen()
    const conn = within(group('connectors'))

    fireEvent.click(await conn.findByRole('button', { name: 'Test connection' }))

    expect(await conn.findByText('Claude answered in 1.2s on sonnet (19 tokens, $0.01).')).toBeInTheDocument()
    expect(server.sent('POST', '/api/connectors/claude/test').map((c) => c.body)).toEqual([undefined])
  })

  it('the CLI-file chooser PUTs {path} to /{provider}/path, and Forget PUTs null', async () => {
    const server = fakeServer()
    renderScreen()
    const conn = within(group('connectors'))
    const field = await conn.findByLabelText('Command-line file for claude')

    fireEvent.change(field, { target: { value: '  ~/.local/bin/claude ' } })
    fireEvent.click(conn.getByRole('button', { name: 'Use this file' }))

    expect(await conn.findByText('Using ~/.local/bin/claude.')).toBeInTheDocument()
    expect(server.state.cliPath).toBe('~/.local/bin/claude')

    fireEvent.click(conn.getByRole('button', { name: 'Forget' }))

    expect(await conn.findByText('Forgotten. The command found on your PATH is used again.')).toBeInTheDocument()
    expect(server.sent('PUT', '/api/connectors/claude/path').map((c) => c.body)).toEqual([{ path: '~/.local/bin/claude' }, { path: null }])
    expect(server.state.cliPath).toBeNull()
  })
})

/* ------------------------------------------------------------------ Appearance */
describe('Appearance writes', () => {
  it('saves the avatar style with PUT {avatars} and puts it on <html data-avatars> at once', async () => {
    const server = fakeServer()
    renderScreen()
    const app = within(group('appearance'))
    expect(await app.findByRole('button', { name: 'Classic' })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(app.getByRole('button', { name: 'Illustrated' }))

    expect(await app.findByText('Saved. Team avatars are illustrated.')).toBeInTheDocument()
    expect(app.getByRole('button', { name: 'Illustrated' })).toHaveAttribute('aria-pressed', 'true')
    expect(document.documentElement.dataset.avatars).toBe('illustrated')
    expect(server.sent('PUT', '/api/appearance').map((c) => c.body)).toEqual([{ avatars: 'illustrated' }])
    // pressing the style already in force sends nothing
    fireEvent.click(app.getByRole('button', { name: 'Illustrated' }))
    expect(server.sent('PUT', '/api/appearance')).toHaveLength(1)
  })
})
