/** The three Settings blocks that were implemented but had no end-to-end test in the served app: the About group's
 *  update check and automatic-update toggle, the Connectors group's Codex sign-in UI block, and the Working folder's
 *  desktop folder-picker bridge.
 *
 *  `updates-api.test.ts` proves api/updates.ts in isolation and `codex-signin.test.ts` proves the useCodexSignIn hook
 *  in isolation. Neither touches the UI that drives them, so a button wired to the wrong call — or to nothing — would
 *  ship green. Everything below renders the real SettingsScreen with LIVE on and asserts the exact method, path and
 *  body that reaches the backend route, plus the state the page then shows.
 *
 *    about      POST   /api/ops/update-check                       sutra_app/ops/update_api.py:104
 *               GET    /api/ops/update-setting                     sutra_app/ops/update_api.py:126
 *               PUT    /api/ops/update-setting {auto}              sutra_app/ops/update_api.py:131
 *    codex      POST   /api/connectors/codex/sign-in               sutra_app/connectors/api.py:281
 *               GET    /api/connectors/codex/sign-in/{id}          sutra_app/connectors/api.py:246
 *               DELETE /api/connectors/codex/sign-in/{id}          sutra_app/connectors/api.py:285
 *    workdir    PUT    /api/connectors/workdir {path}              sutra_app/connectors/api.py:313
 *
 *  Nothing reaches a real server: fetch is stubbed in every test, and no route here starts a model call. */
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { SettingsScreen } from '../screens/SettingsScreen'
import { POLL_MS } from '../hooks/useCodexSignIn'

// The served app: LIVE on, so every group reads and writes the fake backend below instead of showing sample data.
vi.mock('../api/config', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/config')>()), LIVE: true }))

/* eslint-disable @typescript-eslint/no-explicit-any */
type Handler = (body: any) => [number, unknown]
interface Call {
  method: string
  url: string
  body: any
}

const SIGN_IN_ID = 'si_7f3a91'
const SIGN_IN_URL = 'https://auth.openai.com/device'
const SIGN_IN_CODE = 'BRVK-2Q7H'
const SIGN_IN_PATH = `/api/connectors/codex/sign-in/${SIGN_IN_ID}`

const workdirAt = (path: string | null) => ({
  path,
  usable: path !== null,
  problem: null,
  access: 'edit',
  preview: path === null ? null : { entries: [], total: 0, shown: 0, capped: false, readable: true },
  instructions: null,
})

/** A backend shaped like the real routes, holding its own state, so a write is seen in what the page shows next. */
function fakeServer(over: Record<string, Handler> = {}) {
  const state = {
    /** the desktop build, online, never checked, automatic check off — the shape update_api.py:126 answers. */
    update: {
      auto: false,
      chosen: true,
      default: true,
      desktop: true,
      offline: false,
      last: null as Record<string, unknown> | null,
      install: { can: true, why: '' },
    },
    /** 'pending' until the test says the owner finished it in the browser. */
    signIn: 'pending' as 'pending' | 'signed_in' | 'failed' | 'expired',
    signInReason: '',
    /** the Codex card's own health: signed out until the sign-in lands and the status is read again. */
    codexReady: false,
    workdir: workdirAt('~/Work/atlas'),
  }
  const codexProvider = () => ({
    name: 'codex',
    installed: true,
    version: '0.41.0',
    signed_in: state.codexReady,
    detail: state.codexReady ? 'Signed in' : 'Not signed in',
    health: { state: state.codexReady ? 'ok' : 'signed_out' },
    today: { calls: 0, tokens: 0, usd: 0 },
  })
  const routes: Record<string, Handler> = {
    /* ---- the reads the page needs to come up ---- */
    'GET /api/connectors/status': () => [200, { mode: 'live', providers: [codexProvider()] }],
    'GET /api/usage?include_stub=0&newest=true&limit=50': () => [200, { rows: [], totals: { calls: 0 } }],
    'GET /api/health': () => [200, { version: '0.12.0', schema: 12 }],
    'GET /api/config': () => [200, { data_dir: '~/.sutra-pro', connector: 'auto', engine: 'process', offline: false }],
    'GET /api/departments': () => [200, [{ id: 'atlas', name: 'Atlas', node_status: 'idle' }]],
    'GET /api/connectors/policy': () => [
      200,
      { version: 1, providers: { codex: { enabled: true, model: 'gpt-5' } }, defaults: { order: ['codex'], effort_text: 'high' }, rules: [], rates: {} },
    ],
    'GET /api/connectors/models': () => [200, { models: [{ provider: 'codex', slug: 'gpt-5', label: 'GPT-5', group: 'main' }] }],
    'GET /api/engine/settings': () => [
      200,
      { defaults: { output: 'auto' }, global: {}, effective: { output: 'auto' }, editable: ['output'], locked: [], effective_flags: {}, output_types: [] },
    ],
    'GET /api/limits': () => [
      200,
      {
        spend: { limit: null, spent: 0, pct: null, level: 'none', line: '', unpriced_calls: 0, month: '2026-12' },
        guard: { enabled: false, level: 'none', holding: false, top: null, line: '', windows: [] },
      },
    ],
    'GET /api/ops/attention': () => [200, { quiet_hours: null, nudges_per_hour: 2, default_nudges_per_hour: 3, max_nudges_per_hour: 10, quiet_now: false }],
    'GET /api/recurring': () => [200, []],
    'GET /api/notes': () => [200, { notes: [], groups: [{ id: 'work', label: 'Your work' }], per_group: 10, max_chars: 300 }],
    'GET /api/appearance': () => [200, { version: 1, avatars: 'classic' }],

    /* ---- About: the update check and the automatic-check toggle ---- */
    'GET /api/ops/update-setting': () => [200, state.update],
    'PUT /api/ops/update-setting': (b) => {
      state.update = { ...state.update, auto: b.auto === true, chosen: true }
      return [200, state.update]
    },
    'POST /api/ops/update-check': () => {
      state.update = {
        ...state.update,
        last: { at: 1765000000, state: 'newer', version: '0.13.0', message: 'Sutra Pro 0.13.0 is out.' },
      }
      return [
        200,
        {
          current: '0.12.0',
          latest: '0.13.0',
          newer: true,
          url: 'https://github.com/example/sutra/releases/tag/v0.13.0',
          notes_url: 'https://github.com/example/sutra/releases/tag/v0.13.0#notes',
          how: 'Download it and open it; Sutra Pro replaces itself.',
          kind: 'release',
          error: null,
          tag: 'v0.13.0',
          said: 'Sutra Pro 0.13.0 is out.',
        },
      ]
    },

    /* ---- Connectors: the Codex device sign-in ---- */
    'POST /api/connectors/codex/sign-in': () => [200, { id: SIGN_IN_ID, url: SIGN_IN_URL, code: SIGN_IN_CODE, expires_in: 900 }],
    [`GET ${SIGN_IN_PATH}`]: () => [200, { state: state.signIn, reason: state.signInReason }],
    [`DELETE ${SIGN_IN_PATH}`]: () => [204, undefined],

    /* ---- the working folder ---- */
    'GET /api/connectors/workdir': () => [200, state.workdir],
    'PUT /api/connectors/workdir': (b) => {
      if (typeof b.path === 'string') state.workdir = workdirAt(b.path)
      return [200, state.workdir]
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
  return { state, calls, sent }
}

const renderScreen = () =>
  render(
    <MemoryRouter>
      <SettingsScreen />
    </MemoryRouter>,
  )
const group = (id: string): HTMLElement => document.getElementById(`set-${id}`) as HTMLElement
const codexCard = (): HTMLElement => document.querySelector('[data-provider="codex"]') as HTMLElement
/** Let every pending promise settle (and, under fake timers, the next `ms` of scheduled work) inside act(). */
const settle = async (ms = 0): Promise<void> => {
  await act(async () => {
    if (ms > 0) await vi.advanceTimersByTimeAsync(ms)
    await Promise.resolve()
  })
}

afterEach(() => {
  vi.useRealTimers()
  delete (window as unknown as { sutraDesktop?: unknown }).sutraDesktop
  vi.unstubAllGlobals()
})

/* ================================================================= About: software updates */
describe('About → Updates', () => {
  const checkButton = () => within(group('about')).getByRole('button', { name: 'Check for updates' })
  const autoSwitch = () => within(group('about')).getByRole('switch', { name: 'Check for updates automatically' })

  it('POSTs /api/ops/update-check, shows the answer with its links, and reads the setting again for the last-check line', async () => {
    const server = fakeServer()
    renderScreen()
    const about = within(group('about'))
    expect(await about.findByText('Not checked yet.')).toBeInTheDocument()
    const readsBefore = server.sent('GET', '/api/ops/update-setting').length

    fireEvent.click(checkButton())
    await settle()

    // the exact request the route expects: a POST with no body (it makes the outbound call itself)
    const posts = server.sent('POST', '/api/ops/update-check')
    expect(posts).toHaveLength(1)
    expect(posts[0].body).toBeUndefined()

    // the mapped answer, as the owner reads it
    expect(about.getByText(/Sutra Pro 0\.13\.0 is out\./, { selector: 'span.sg-status' })).toBeInTheDocument()
    expect(about.getByRole('link', { name: 'Download' })).toHaveAttribute('href', 'https://github.com/example/sutra/releases/tag/v0.13.0')
    expect(about.getByRole('link', { name: 'Release notes' })).toHaveAttribute(
      'href',
      'https://github.com/example/sutra/releases/tag/v0.13.0#notes',
    )
    expect(about.getByText('Download it and open it; Sutra Pro replaces itself.')).toBeInTheDocument()

    // the check also re-reads the setting, so the stored last-check line follows
    expect(server.sent('GET', '/api/ops/update-setting').length).toBe(readsBefore + 1)
    expect(about.getByText(/^Sutra Pro 0\.13\.0 is out\. \(checked .+\)$/)).toBeInTheDocument()
    expect(about.queryByText('Not checked yet.')).toBeNull()
  })

  it('a 409 (the app runs offline) is said in the owner’s words, and no answer is shown', async () => {
    const server = fakeServer({
      'POST /api/ops/update-check': () => [409, { error: { code: 'offline', message: 'offline' } }],
    })
    renderScreen()
    const about = within(group('about'))
    await about.findByText('Not checked yet.')

    fireEvent.click(checkButton())
    await settle()

    expect(server.sent('POST', '/api/ops/update-check')).toHaveLength(1)
    expect(about.getByText('Update check is not available while the app runs offline.')).toBeInTheDocument()
    expect(about.queryByRole('link', { name: 'Download' })).toBeNull()
  })

  it('a 200 that carries `error` (GitHub could not be asked) shows the sentence, not a failure', async () => {
    fakeServer({
      'POST /api/ops/update-check': () => [
        200,
        { current: '0.12.0', latest: null, newer: false, url: '', notes_url: null, how: '', kind: 'none', error: 'GitHub could not be reached.', tag: null, said: '' },
      ],
    })
    renderScreen()
    const about = within(group('about'))
    await about.findByText('Not checked yet.')

    fireEvent.click(checkButton())
    await settle()

    expect(about.getByText('GitHub could not be reached.')).toBeInTheDocument()
    expect(about.queryByRole('link', { name: 'Download' })).toBeNull()
  })

  it('the automatic-update toggle PUTs the value it is moving to, both ways, and shows what the server now holds', async () => {
    const server = fakeServer()
    renderScreen()
    const about = within(group('about'))
    await about.findByText('Not checked yet.')
    expect(autoSwitch()).not.toBeChecked()

    fireEvent.click(autoSwitch())
    await settle()

    expect(server.sent('PUT', '/api/ops/update-setting').map((c) => c.body)).toEqual([{ auto: true }])
    expect(server.state.update.auto).toBe(true)
    expect(autoSwitch()).toBeChecked()
    expect(about.getByText('Saved. Sutra Pro checks for updates by itself.')).toBeInTheDocument()

    fireEvent.click(autoSwitch())
    await settle()

    expect(server.sent('PUT', '/api/ops/update-setting').map((c) => c.body)).toEqual([{ auto: true }, { auto: false }])
    expect(server.state.update.auto).toBe(false)
    expect(autoSwitch()).not.toBeChecked()
    expect(about.getByText('Saved. Sutra Pro will not check on its own.')).toBeInTheDocument()
  })

  it('offline, the block says so and offers no control: nothing can be sent', async () => {
    const server = fakeServer({
      'GET /api/ops/update-setting': () => [200, { auto: true, chosen: true, desktop: true, offline: true, last: null }],
    })
    renderScreen()
    const about = within(group('about'))

    expect(await about.findByText(/The app runs offline, so it cannot check for updates/)).toBeInTheDocument()
    expect(about.queryByRole('button', { name: 'Check for updates' })).toBeNull()
    expect(about.queryByRole('switch', { name: 'Check for updates automatically' })).toBeNull()
    expect(server.sent('POST', '/api/ops/update-check')).toHaveLength(0)
  })

  it('in a browser tab (not the desktop build) there is nothing to update and no control is drawn', async () => {
    fakeServer({
      'GET /api/ops/update-setting': () => [200, { auto: true, chosen: false, desktop: false, offline: false, last: null }],
    })
    renderScreen()
    const about = within(group('about'))

    expect(await about.findByText(/In a browser tab there is nothing to update here\./)).toBeInTheDocument()
    expect(about.queryByRole('button', { name: 'Check for updates' })).toBeNull()
  })
})

/* ================================================================= Connectors: the Codex sign-in block */
describe('Connectors → Codex sign-in', () => {
  const signInButton = () => within(codexCard()).getByRole('button', { name: 'Sign in to Codex' })
  const panel = () => screen.queryByRole('group', { name: 'Codex sign-in' })

  /** Bring the page up on real timers, then switch to fake ones so the poll cadence is the test's to drive. */
  const openToSignedOut = async () => {
    renderScreen()
    // the block the gap is about: the card is signed out, so the Connectors group draws the sign-in button
    expect(await within(group('connectors')).findByRole('button', { name: 'Sign in to Codex' })).toBeInTheDocument()
    expect(codexCard()).toHaveAttribute('data-state', 'signed_out')
    vi.useFakeTimers()
  }

  it('the button starts the sign-in and the panel shows the server’s own link and one-time code', async () => {
    const server = fakeServer()
    await openToSignedOut()

    fireEvent.click(signInButton())
    await settle()

    const posts = server.sent('POST', '/api/connectors/codex/sign-in')
    expect(posts).toHaveLength(1)
    expect(posts[0].body).toBeUndefined()

    const box = panel() as HTMLElement
    expect(box).toBeInTheDocument()
    expect(within(box).getByRole('link', { name: SIGN_IN_URL })).toHaveAttribute('href', SIGN_IN_URL)
    expect(within(box).getByText(SIGN_IN_CODE)).toBeInTheDocument()
    expect(within(box).getByText('Waiting for you to sign in…')).toBeInTheDocument()
    // the button it replaced is gone while the code is live
    expect(within(codexCard()).queryByRole('button', { name: 'Sign in to Codex' })).toBeNull()

    // and it polls that sign-in, at its own cadence, while the owner is still in the browser
    expect(server.sent('GET', SIGN_IN_PATH)).toHaveLength(0)
    await settle(POLL_MS)
    expect(server.sent('GET', SIGN_IN_PATH)).toHaveLength(1)
    await settle(POLL_MS)
    expect(server.sent('GET', SIGN_IN_PATH)).toHaveLength(2)
    expect(panel()).toBeInTheDocument()
  })

  it('once the poll answers signed_in the polling stops and the connectors are read again', async () => {
    const server = fakeServer()
    await openToSignedOut()

    fireEvent.click(signInButton())
    await settle()
    await settle(POLL_MS)
    expect(server.sent('GET', SIGN_IN_PATH)).toHaveLength(1)
    const statusReads = server.sent('GET', '/api/connectors/status').length

    server.state.signIn = 'signed_in'
    await settle(POLL_MS)

    expect(server.sent('GET', SIGN_IN_PATH)).toHaveLength(2)
    expect(panel()).toBeNull()
    expect(within(codexCard()).getByText('Signed in. Codex is ready.')).toBeInTheDocument()
    // the card is told to read itself again, which is what flips it to Ready
    expect(server.sent('GET', '/api/connectors/status').length).toBe(statusReads + 1)

    // and nothing is polled any more, however long the window stays open
    await settle(POLL_MS * 5)
    expect(server.sent('GET', SIGN_IN_PATH)).toHaveLength(2)
  })

  it('the re-read flips the card to Ready and the whole sign-in block goes away', async () => {
    const server = fakeServer()
    await openToSignedOut()

    fireEvent.click(signInButton())
    await settle()
    server.state.signIn = 'signed_in'
    server.state.codexReady = true
    await settle(POLL_MS)

    expect(codexCard()).toHaveAttribute('data-state', 'ready')
    expect(within(codexCard()).getByText('Ready')).toBeInTheDocument()
    expect(panel()).toBeNull()
    expect(within(codexCard()).queryByRole('button', { name: 'Sign in to Codex' })).toBeNull()
    expect(within(codexCard()).queryByText('Signed in. Codex is ready.')).toBeNull()
  })

  it('Cancel DELETEs the pending sign-in, stops the polling and puts the button back', async () => {
    const server = fakeServer()
    await openToSignedOut()

    fireEvent.click(signInButton())
    await settle()
    await settle(POLL_MS)
    expect(server.sent('GET', SIGN_IN_PATH)).toHaveLength(1)

    fireEvent.click(within(panel() as HTMLElement).getByRole('button', { name: 'Cancel' }))
    await settle()

    expect(server.sent('DELETE', SIGN_IN_PATH)).toHaveLength(1)
    expect(panel()).toBeNull()
    expect(signInButton()).toBeInTheDocument()

    await settle(POLL_MS * 4)
    expect(server.sent('GET', SIGN_IN_PATH)).toHaveLength(1)
  })

  it('a refused start (503: Codex is not configured) is said on the card and draws no panel', async () => {
    const server = fakeServer({
      'POST /api/connectors/codex/sign-in': () => [503, { error: { code: 'unavailable', message: 'no codex' } }],
    })
    await openToSignedOut()

    fireEvent.click(signInButton())
    await settle()

    expect(server.sent('POST', '/api/connectors/codex/sign-in')).toHaveLength(1)
    expect(panel()).toBeNull()
    expect(within(codexCard()).getByText('Codex is not configured. Check the routing policy.')).toBeInTheDocument()
    expect(server.sent('GET', SIGN_IN_PATH)).toHaveLength(0)
  })

  it('a poll that answers expired ends the flow with the server’s reason and stops polling', async () => {
    const server = fakeServer()
    await openToSignedOut()

    fireEvent.click(signInButton())
    await settle()
    server.state.signIn = 'expired'
    server.state.signInReason = 'The one-time code ran out after 15 minutes.'
    await settle(POLL_MS)

    expect(panel()).toBeNull()
    expect(within(codexCard()).getByText('The one-time code ran out after 15 minutes.')).toBeInTheDocument()
    expect(signInButton()).toBeInTheDocument()
    await settle(POLL_MS * 4)
    expect(server.sent('GET', SIGN_IN_PATH)).toHaveLength(1)
  })
})

/* ================================================================= Working folder: the desktop picker */
describe('Working folder → Choose folder…', () => {
  const installBridge = (chooseFolder: () => Promise<unknown>) => {
    const spy = vi.fn(chooseFolder)
    ;(window as unknown as { sutraDesktop?: unknown }).sutraDesktop = { chooseFolder: spy }
    return spy
  }

  it('saves the path the desktop dialog returned — that path, trimmed, and nothing the field held', async () => {
    const chooseFolder = installBridge(() => Promise.resolve('  ~/Work/picked-in-the-dialog  '))
    const server = fakeServer()
    renderScreen()
    await screen.findByText('In use: ~/Work/atlas')
    const wd = within(group('workdir'))

    // something else is half-typed in the field: the dialog's answer must win
    fireEvent.change(wd.getByLabelText('Folder'), { target: { value: '~/Work/half-typed' } })
    fireEvent.click(wd.getByRole('button', { name: 'Choose folder…' }))
    await settle()

    expect(chooseFolder).toHaveBeenCalledTimes(1)
    expect(server.sent('PUT', '/api/connectors/workdir').map((c) => c.body)).toEqual([{ path: '~/Work/picked-in-the-dialog' }])
    expect(await screen.findByText('In use: ~/Work/picked-in-the-dialog')).toBeInTheDocument()
    expect(wd.getByLabelText('Folder')).toHaveValue('~/Work/picked-in-the-dialog')
    expect(wd.getByText('Saved. The next message in any chat can read this folder.')).toBeInTheDocument()
  })

  it('a cancelled dialog (null) changes nothing and sends nothing', async () => {
    const chooseFolder = installBridge(() => Promise.resolve(null))
    const server = fakeServer()
    renderScreen()
    await screen.findByText('In use: ~/Work/atlas')
    const wd = within(group('workdir'))

    fireEvent.click(wd.getByRole('button', { name: 'Choose folder…' }))
    await settle()

    expect(chooseFolder).toHaveBeenCalledTimes(1)
    expect(server.sent('PUT', '/api/connectors/workdir')).toHaveLength(0)
    expect(screen.getByText('In use: ~/Work/atlas')).toBeInTheDocument()
  })

  it('a dialog that throws leaves the typed field alone instead of breaking the page', async () => {
    const chooseFolder = installBridge(() => Promise.reject(new Error('no window handle')))
    const server = fakeServer()
    renderScreen()
    await screen.findByText('In use: ~/Work/atlas')
    const wd = within(group('workdir'))

    fireEvent.click(wd.getByRole('button', { name: 'Choose folder…' }))
    await settle()

    expect(chooseFolder).toHaveBeenCalledTimes(1)
    expect(server.sent('PUT', '/api/connectors/workdir')).toHaveLength(0)
    expect(wd.getByLabelText('Folder')).toHaveValue('~/Work/atlas')
  })

  it('without the desktop bridge (a plain browser tab) the button is not drawn at all', async () => {
    fakeServer()
    renderScreen()
    await screen.findByText('In use: ~/Work/atlas')

    expect(within(group('workdir')).queryByRole('button', { name: 'Choose folder…' })).toBeNull()
    expect(within(group('workdir')).getByLabelText('Folder')).toBeInTheDocument()
  })
})
