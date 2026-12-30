/** Settings, Models: who is here and signed in, a set-up step by step, and who does the work. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { wireConnectors, wirePolicy } from '../test/fixtures/settings'
import { settingsRoutes } from '../test/fixtures/settingsRoutes'
import { errorEnvelope } from '../test/liveHarness'
import type { Call, Harness, RouteTable } from '../test/liveHarness'
import { closeSettings, openSettings } from '../test/openSettings'

afterEach(() => {
  vi.useRealTimers()
  closeSettings()
})
const writes = (h: Harness): Call[] => h.calls().filter((c) => c.method !== 'GET')
const h1 = (): string | null => screen.getByRole('heading', { level: 1 }).textContent

const ready = { label: 'Claude Code', installed: true, signed_in: true, detail: 'signed in', path: '~/.local/bin/claude', can_install: true, how: '', blocker: '', job: null }
const missing = { label: 'Codex', installed: false, signed_in: false, detail: '', path: null, can_install: true, how: '', blocker: '', job: null }
const setup = (claude: object, codex: object) => ({ ready: true, ready_providers: ['claude'], providers: { claude, codex } })
const claudeOnly = [wireConnectors[0], { ...wireConnectors[1], installed: false, signed_in: false, quota: null }]
const SETUP = 'GET /api/connectors/setup?refresh=true'

describe('Settings, Models', () => {
  it('leads with who does the work, and shows who is signed in and how much of the plan is used', async () => {
    const h = await openSettings(settingsRoutes())
    await waitFor(() => expect(h1()).toBe('Claude and Codex are ready.'))
    const claude = screen.getByRole('region', { name: 'Claude Code' })
    expect(claude.textContent).toContain('Signed in as you@example.com, Claude Max plan.')
    expect(within(claude).getByRole('img', { name: 'Weekly: 81 percent used' })).toBeTruthy()
    expect(h.unmatched()).toEqual([])
  })

  it('puts another maker first by saving the stored policy with that one change', async () => {
    const h = await openSettings(settingsRoutes({ 'PUT /api/connectors/policy': (init) => JSON.parse(String(init.body)) }))
    fireEvent.click(await screen.findByRole('button', { name: 'Make Codex first' }))
    expect(await screen.findByText('Codex does the work from the next call on.')).toBeTruthy()
    expect(writes(h)).toEqual([{ method: 'PUT', url: '/api/connectors/policy', body: { ...wirePolicy, defaults: { ...wirePolicy.defaults, order: ['codex', 'claude'] } } }])
    expect(screen.getByRole('button', { name: 'Make Claude first' })).toBeTruthy()
  })

  it('refuses to switch the last one off without asking the server, and a failed save changes nothing', async () => {
    const one = { ...wirePolicy, providers: { ...wirePolicy.providers, codex: { ...wirePolicy.providers?.codex, enabled: false } } }
    const h = await openSettings(settingsRoutes({ 'GET /api/connectors/policy': one, 'PUT /api/connectors/policy': () => errorEnvelope(500, 'internal', 'disk I/O error') }))
    const claude = await screen.findByRole('switch', { name: 'Claude is on' })
    fireEvent.click(claude)
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(writes(h)).toEqual([])
    fireEvent.change(screen.getByRole('combobox', { name: 'Model of Claude' }), { target: { value: 'opus' } })
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/could not be saved, so nothing changed/))
    expect((screen.getByRole('combobox', { name: 'Model of Claude' }) as HTMLSelectElement).value).toBe('sonnet')
    expect(document.body.textContent).not.toContain('disk I/O')
  })

  it('tests a maker and says how long it took', async () => {
    const h = await openSettings(settingsRoutes({ 'POST /api/connectors/claude/test': { ok: true, seconds: 2.14, usd: 0.002, model: 'haiku' } }))
    fireEvent.click(within(await screen.findByRole('region', { name: 'Claude Code' })).getByRole('button', { name: 'Test it' }))
    expect(await screen.findByText('Claude answered in 2.1 seconds, for less than one cent.')).toBeTruthy()
    expect(writes(h).map((c) => c.url)).toEqual(['/api/connectors/claude/test'])
  })

  it('says when it looked for the program again, and what it found', async () => {
    let path = ready.path
    await openSettings(settingsRoutes({ [SETUP]: () => setup({ ...ready, path }, missing) }))
    const look = async (): Promise<void> => {
      fireEvent.click(await screen.findByRole('button', { name: 'More about Claude Code' }))
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Look for it again' }))
    }
    await look()
    expect(await screen.findByText(/^Looked at \d\d:\d\d, nothing new\.$/)).toBeTruthy()
    path = '/opt/claude'
    await look()
    expect(await screen.findByText(/^Looked at \d\d:\d\d, and found Claude Code\.$/)).toBeTruthy()
  })

  it('says a refused choice in plain words', async () => {
    await openSettings(settingsRoutes({ 'PUT /api/connectors/policy': () => errorEnvelope(422, 'validation', 'policy.providers') }))
    fireEvent.click(await screen.findByRole('button', { name: 'Make Codex first' }))
    expect((await screen.findByRole('alert')).textContent).toBe('That was not taken. Open this page again, then choose once more.')
  })

  it('takes another program file, and gives the search back to the app', async () => {
    const h = await openSettings(settingsRoutes({ 'PUT /api/connectors/claude/path': { ...wireConnectors[0] } }))
    const open = async (): Promise<HTMLElement> => {
      fireEvent.click(await screen.findByRole('button', { name: 'More about Claude Code' }))
      fireEvent.click(await screen.findByRole('menuitem', { name: /Choose another program file/ }))
      return screen.findByRole('dialog', { name: 'The program file of Claude Code' })
    }
    let dialog = await open()
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: '~/bin/claude' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use this file' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    dialog = await open()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Let the app find it' }))
    await waitFor(() => expect(writes(h).map((c) => c.body)).toEqual([{ path: '~/bin/claude' }, { path: null }]))
  })
})

describe('a set-up', () => {
  const job = (state: string, steps: [string, string, string][], extra: object = {}) => ({ id: 'job1', provider: 'codex', label: 'Codex', state, reason: '', log: ['line one'], steps: steps.map(([id, label, s]) => ({ id, label, state: s, detail: '', extra: s === 'waiting' ? extra : {} })) })
  const table = (jobNow: () => object | null, over: RouteTable = {}): RouteTable => ({
    ...settingsRoutes({ 'GET /api/connectors/status': { mode: 'live', providers: claudeOnly } }),
    [SETUP]: () => setup(ready, { ...missing, job: jobNow() }),
    'GET /api/connectors/setup': () => setup(ready, { ...missing, job: jobNow() }),
    ...over,
  })

  it('begins when you ask, shows each step with the code of the sign-in, and can be stopped', async () => {
    let now: object | null = null
    const h = await openSettings(
      table(() => now, {
        'POST /api/connectors/setup/codex/install': () => (now = job('running', [['download', 'Download', 'done'], ['sign_in', 'Sign in', 'waiting'], ['verify', 'Check that it runs', 'pending']], { url: 'https://example.com/device', code: 'ABCD-1234' })),
        'DELETE /api/connectors/setup/jobs/job1': {},
      }),
    )
    const card = await screen.findByRole('region', { name: 'Codex' })
    expect(card.textContent).toContain('You do not need it')
    fireEvent.click(within(card).getByRole('button', { name: 'Set it up' }))
    await waitFor(() => expect(h1()).toBe('Setting up Codex, step 2 of 3.'))
    expect(within(card).getByText('ABCD-1234')).toBeTruthy()
    expect(within(card).getByText('Downloaded')).toBeTruthy()
    expect(within(card).getByText('It looks whether the program answers. That costs nothing.')).toBeTruthy()
    expect(within(card).getByRole('link', { name: 'Open the page again' }).getAttribute('href')).toBe('https://example.com/device')
    fireEvent.click(within(card).getByRole('button', { name: 'Stop' }))
    await waitFor(() => expect(writes(h).map((c) => c.method)).toEqual(['POST', 'DELETE']))
  })

  it('starts once from the address a chat sends you to, and not for a maker that is ready', async () => {
    let now: object | null = null
    const start = () => (now = job('running', [['get', 'Download it', 'running']]))
    const h = await openSettings(table(() => now, { 'POST /api/connectors/setup/codex/install': start }), '/settings?group=setup&install=codex')
    await waitFor(() => expect(writes(h)).toHaveLength(1))
    cleanup()
    closeSettings()
    const again = await openSettings(table(() => null), '/settings?group=models&install=claude')
    await waitFor(() => expect(h1()).toMatch(/ready/))
    expect(writes(again)).toEqual([])
  })

  it('says why it stopped, in the words of the server, and what the installer printed', async () => {
    await openSettings(table(() => ({ ...job('failed', [['get', 'Download it', 'failed']]), reason: 'The download did not arrive.' })))
    const card = await screen.findByRole('region', { name: 'Codex' })
    expect((await within(card).findByRole('alert')).textContent).toBe('The download did not arrive.')
    expect(within(card).getByText('What the installer says')).toBeTruthy()
    expect(within(card).getByRole('button', { name: 'Set it up' })).toBeTruthy()
  })

  it('signs Codex in with a code when it is there and the app cannot install it', async () => {
    let state = 'pending'
    const codex = { ...wireConnectors[1], signed_in: false, quota: null }
    const h = await openSettings(
      settingsRoutes({
        'GET /api/connectors/status': { mode: 'live', providers: [wireConnectors[0], codex] },
        [SETUP]: setup(ready, { ...missing, installed: true, can_install: false }),
        'POST /api/connectors/codex/sign-in': { id: 's1', url: 'https://example.com/codex', code: 'WXYZ-9', expires_in: 900 },
        'GET /api/connectors/codex/sign-in/s1': () => ({ state, reason: state === 'failed' ? 'The code was refused.' : '' }),
      }),
    )
    const card = await screen.findByRole('region', { name: 'Codex' })
    const begin = await within(card).findByRole('button', { name: 'Sign in' })
    vi.useFakeTimers()
    fireEvent.click(begin)
    await act(async () => void (await vi.advanceTimersByTimeAsync(10)))
    expect(within(card).getByText('WXYZ-9')).toBeTruthy()
    state = 'failed'
    await act(async () => void (await vi.advanceTimersByTimeAsync(2600)))
    expect(within(card).getByRole('alert').textContent).toBe('The code was refused.')
    expect(h.unmatched()).toEqual([])
  })
})

it('says that Claude Code and Codex cannot be read, and tries again', async () => {
  let down = true
  const status = settingsRoutes()['GET /api/connectors/status']
  const boom = () => errorEnvelope(500, 'internal', 'boom')
  await openSettings(settingsRoutes({ [SETUP]: () => (down ? boom() : setup(ready, missing)), 'GET /api/connectors/status': () => (down ? boom() : (status as object)) }))
  await waitFor(() => expect(h1()).toBe('The models could not be read.'))
  down = false
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(h1()).toMatch(/ready/))
})
