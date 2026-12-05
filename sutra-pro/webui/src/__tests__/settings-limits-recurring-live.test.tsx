/** Settings, served app: three writes the sweep of the groups found with no test of their own.
 *
 *    Limits      "No limit"      PUT  /api/limits {monthly_usd: null}               api/settings.ts saveMonthlyLimit
 *    Recurring   "Switch on"     PUT  /api/recurring/{id} {enabled: true}           setRecurringEnabled (Pause is in settings-groups-live)
 *    Recurring   "Run now" ok    POST /api/recurring/{id}/run -> started or held    runRecurringNow (the busy 409 is in settings-groups-live)
 *
 *  fetch is stubbed and answers only the exact method + URL it is given; each call is recorded. No server is reached,
 *  and no run starts anywhere (the POST above is a stub's answer).
 */
import { fireEvent, render, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { SettingsScreen } from '../screens/SettingsScreen'

vi.mock('../api/config', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/config')>()), LIVE: true }))

/* eslint-disable @typescript-eslint/no-explicit-any */
type Handler = (body: any) => [number, unknown]
interface Call {
  method: string
  url: string
  body: any
}

const REC = 'rec_00112233aabb'

const limits = (limit: number | null): unknown => ({
  spend: {
    limit,
    spent: 20,
    pct: limit ? 20 / limit : null,
    level: 'ok',
    line: limit ? `About $20 of your $${limit} monthly limit` : 'No monthly limit is set',
    unpriced_calls: 0,
    month: '2026-12',
  },
  guard: { enabled: false, level: 'none', holding: false, top: null, line: '', windows: [] },
})

const task = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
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

function fakeServer(over: Record<string, Handler> = {}) {
  const routes: Record<string, Handler> = {
    'GET /api/connectors/status': () => [200, { mode: 'live', providers: [] }],
    'GET /api/usage?include_stub=0&newest=true&limit=50': () => [200, { rows: [], totals: { calls: 0 } }],
    'GET /api/health': () => [200, { version: '0.13.0', schema: 12 }],
    'GET /api/config': () => [200, { data_dir: '~/.sutra-pro', connector: 'auto', engine: 'process', offline: false }],
    'GET /api/departments': () => [200, [{ id: 'atlas', name: 'Atlas', node_status: 'idle' }]],
    'GET /api/limits': () => [200, limits(80)],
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
  return { calls, sent }
}

const renderScreen = () =>
  render(
    <MemoryRouter>
      <SettingsScreen />
    </MemoryRouter>,
  )
const group = (id: string): HTMLElement => document.getElementById(`set-${id}`) as HTMLElement

afterEach(() => vi.unstubAllGlobals())

describe('Limits: No limit', () => {
  // mutation: LimitsGroups' "No limit" button `saveLimit('')` -> `saveLimit(shown)` (it re-saves the shown $80 instead of clearing it)
  it('PUTs {monthly_usd: null}, says there is no limit, and the button goes away', async () => {
    const server = fakeServer({ 'PUT /api/limits': () => [200, limits(null)] })
    renderScreen()
    const lim = group('limits')
    expect(await within(lim).findByText('About $20 of your $80 monthly limit')).toBeInTheDocument()
    expect((within(lim).getByLabelText('Limit in dollars') as HTMLInputElement).value).toBe('80')

    fireEvent.click(within(lim).getByRole('button', { name: 'No limit' }))

    expect(await within(lim).findByText('Saved. There is no monthly limit.')).toBeInTheDocument()
    expect(server.sent('PUT', '/api/limits').map((c) => c.body)).toEqual([{ monthly_usd: null }])
    expect(within(lim).queryByRole('button', { name: 'No limit' })).toBeNull()
    expect((within(lim).getByLabelText('Limit in dollars') as HTMLInputElement).value).toBe('')
  })
})

describe('Recurring work: a paused task and Run now', () => {
  // mutation: RecurringGroup's toggle `setRecurringEnabled(r.id, !r.enabled)` -> `setRecurringEnabled(r.id, false)` (Switch on pauses again)
  it('Switch on PUTs {enabled: true} on the task’s own path and says its next time counts from now', async () => {
    const server = fakeServer({
      'GET /api/recurring': () => [200, [task({ enabled: false, paused_reason: 'paused', next_due_at: null })]],
      [`PUT /api/recurring/${REC}`]: () => [200, task()],
    })
    renderScreen()
    const rec = group('recurring')
    expect(await within(rec).findByText('Paused', { selector: '.pill' })).toBeInTheDocument()

    fireEvent.click(within(rec).getByRole('button', { name: 'Switch on' }))

    expect(await within(rec).findByText('Switched on. Its next time counts from now.')).toBeInTheDocument()
    expect(server.sent('PUT', `/api/recurring/${REC}`).map((c) => c.body)).toEqual([{ enabled: true }])
    expect(within(rec).getByRole('button', { name: 'Pause' })).toBeInTheDocument()
    expect(within(rec).queryByText('Paused', { selector: '.pill' })).toBeNull()
  })

  // mutation: runNow's success sentence `run.result === 'held' ? ... : ...` -> always the 'Started.' sentence
  it('Run now POSTs /{id}/run with no body and says started, or queued when a limit holds it', async () => {
    let result = 'working'
    const server = fakeServer({
      'GET /api/recurring': () => [200, [task()]],
      [`POST /api/recurring/${REC}/run`]: () => [200, { id: 7, due_at: '2026-12-05T09:00:00Z', at: '2026-12-05T09:00:01Z', trigger: 'manual', result, folded: 0, reason: '' }],
    })
    renderScreen()
    const rec = group('recurring')
    fireEvent.click(await within(rec).findByRole('button', { name: 'Run now' }))
    expect(await within(rec).findByText('Started. The team has the task now.')).toBeInTheDocument()

    result = 'held'
    fireEvent.click(within(rec).getByRole('button', { name: 'Run now' }))
    expect(await within(rec).findByText('Queued: a limit keeps it from starting for now.')).toBeInTheDocument()

    expect(server.sent('POST', `/api/recurring/${REC}/run`).map((c) => c.body)).toEqual([undefined, undefined])
    expect(server.calls.filter((c) => c.method === 'POST').map((c) => c.url)).toEqual([`/api/recurring/${REC}/run`, `/api/recurring/${REC}/run`])
  })
})
