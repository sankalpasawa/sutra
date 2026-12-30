/** What must be there before a request can start work: Claude, and the closed room of the builders on Windows. Both are asked for when the request
 *  is sent, over the page, and the request goes on by itself. A chat asks for Claude when it is opened. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { CHAT_ROUTE, mapSetup } from '../api/cliSetup'
import { CliSetupGate } from '../components/setup/CliSetupGate'
import { AttentionScreen } from '../screens/AttentionScreen'
import { StartScreen } from '../screens/StartScreen'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, Json, RouteTable } from '../test/liveHarness'
import { RUNNING, SANDBOX_MAC, SANDBOX_WIN_BROKEN, SANDBOX_WIN_IMPOSSIBLE, SANDBOX_WIN_NEEDS_SETUP, SANDBOX_WIN_OFF, SANDBOX_WIN_READY, withBypassOn, withSetup } from '../test/fixtures/sandbox'
import { closedRoom } from '../lib/sandboxRefusal'
import type { SandboxWire } from '../test/fixtures/sandbox'
import { ROOM, SETUP, here, openPage, say, sendButton, words } from '../test/startKit'
import type { Page } from '../test/startKit'

const FRESH = `${SETUP}?refresh=true`
const MODEL = 'The teams need Claude to work'
const CLOSED = 'Set up the closed room for builders?'
const NO_ROOM = 'No builder can run commands until the closed room is set up.'
const provider = (over: Record<string, Json> = {}): Json => ({ label: 'Claude Code', installed: false, signed_in: false, path: null, can_install: true, how: '', blocker: '', job: null, ...over }) as Json
const setup = (claude: Json, ready = false): Json => ({ ready, providers: { claude } })
const step = (id: string, state: string, extra: Record<string, Json> = {}): Json => ({ id, label: id, state, detail: '', ...extra })
const job = (state: string, steps: Json[], reason = ''): Json => ({ id: 'j1', provider: 'claude', label: 'Claude Code', state, reason, steps, log: [] })
const wire = (b: SandboxWire): Json => b as unknown as Json
const GOES: RouteTable = { 'POST /api/teams': { team: { id: 'menu', name: 'Summer menu' }, folder: '~/x', access: 'edit' }, 'POST /api/say?dept=menu': { ok: true } }

let p: Page
let net: Harness | undefined
const send = async (over: RouteTable): Promise<void> => {
  p = openPage(<StartScreen />, { ...GOES, ...over })
  await screen.findByRole('button', { name: '$20 budget' })
  say('Make a summer menu')
  fireEvent.click(sendButton())
}
const went = (): Promise<void> => waitFor(() => expect(here()).toBe('/team/menu'))
beforeEach(() => localStorage.clear())
afterEach(async () => {
  await act(async () => {})
  const stray = (net ?? p.net).unmatched()
  cleanup()
  vi.useRealTimers()
  if (net) net.restore()
  else p.close()
  net = undefined
  expect(stray).toEqual([])
})

describe('Claude', () => {
  it('is asked for only when it is missing; "Not now" keeps the request in its box and nothing was made', async () => {
    await send({ [SETUP]: setup(provider()), [FRESH]: setup(provider()) })
    const box = await screen.findByRole('dialog', { name: MODEL })
    expect(within(box).getByText('Your request is kept. It starts as soon as Claude is here.')).toBeInTheDocument()
    fireEvent.click(within(box).getByRole('button', { name: 'Not now' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(words()).toHaveValue('Make a summer menu')
    await waitFor(() => expect(sendButton()).toBeEnabled())
    expect(p.writes()).toEqual([])
  })

  it('that was installed a minute ago counts: the programs themselves are asked before the owner is', async () => {
    await send({ [SETUP]: setup(provider()), [FRESH]: setup(provider({ installed: true, signed_in: true }), true) })
    await went()
  })

  it('is fetched, signed in and tried, a line each, and then the request goes on by itself', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let now = setup(provider())
    await send({
      [SETUP]: () => now,
      [FRESH]: () => now,
      [`POST /api/connectors/setup/claude/install`]: () => {
        const j = job('running', [step('download', 'running', { detail: '40 of 90 MB' }), step('sign_in', 'pending'), step('verify', 'pending')])
        now = setup(provider({ job: j }))
        return j
      },
    })
    const box = await screen.findByRole('dialog', { name: MODEL })
    fireEvent.click(await within(box).findByRole('button', { name: 'Get Claude Code' }))
    expect(await within(box).findByText('40 of 90 MB')).toBeInTheDocument()
    expect(within(box).getByRole('button', { name: 'Sign in' })).toBeDisabled()

    now = setup(provider({ installed: true, job: job('running', [step('download', 'done'), step('sign_in', 'waiting', { extra: { url: 'https://claude.ai/x', code: 'AB-12' } }), step('verify', 'pending')]) }))
    await act(() => vi.advanceTimersByTimeAsync(2000))
    expect(within(box).getByText('AB-12')).toBeInTheDocument()
    expect(within(box).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', 'https://claude.ai/x')

    now = setup(provider({ installed: true, signed_in: true }), true)
    await act(() => vi.advanceTimersByTimeAsync(2000))
    await went()
  })

  it('that could not be installed says why, and can be tried again; one that cannot be installed here says that', async () => {
    const failed = setup(provider({ job: job('failed', [step('download', 'failed')], 'The download was cut off.') }))
    await send({ [SETUP]: failed, [FRESH]: failed })
    const box = await screen.findByRole('dialog', { name: MODEL })
    expect(await within(box).findByRole('alert')).toHaveTextContent('The download was cut off.')
    expect(within(box).getByRole('button', { name: 'Try again' })).toBeEnabled()
    cleanup()
    p.close()
    const never = setup(provider({ can_install: false, blocker: 'This computer does not allow it.' }))
    await send({ [SETUP]: never, [FRESH]: never })
    expect(await screen.findByRole('link', { name: 'Get it from claude.com' })).toHaveAttribute('href', 'https://claude.com/claude-code')
    expect(screen.getByText(/It cannot be installed from here on this computer\..*press “I have it already”\./)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'I have it already' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Get Claude Code' })).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('a read that fails never holds a request back', async () => {
    await send({ [SETUP]: () => errorEnvelope(500, 'internal', 'x') })
    await went()
  })
  it('reads a status without trusting what is missing', () => {
    expect(mapSetup({ providers: { claude: { label: 'Claude Code' } } })).toMatchObject({ ready: false, providers: [{ installed: false, signedIn: false, canInstall: false }] })
  })
})

describe('a chat without a model', () => {
  const open = (path: string, table: RouteTable): void => {
    net = routeFetch(table)
    render(
      <MemoryRouter initialEntries={[path]}>
        <CliSetupGate />
      </MemoryRouter>,
    )
  }
  it('asks where a chat is, and nowhere else', () => {
    for (const ok of ['/project/p1', '/team/d1', '/raw', '/chat/s1']) expect(CHAT_ROUTE.test(ok), ok).toBe(true)
    for (const no of ['/', '/new', '/settings', '/library', '/chatty', '/attention']) expect(CHAT_ROUTE.test(no), no).toBe(false)
  })
  it('asks when it is opened, and "Not now" closes it', async () => {
    open('/raw', { [FRESH]: setup(provider()), [SETUP]: setup(provider()) })
    const box = await screen.findByRole('dialog', { name: MODEL })
    expect(within(box).getByText('You can write as soon as Claude is here.')).toBeInTheDocument()
    await act(async () => {})
    fireEvent.click(within(box).getByRole('button', { name: 'Not now' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
  it.each<[string, Json | (() => Response)]>([
    ['a model is ready', setup(provider(), true)],
    ['an install runs already', setup(provider({ job: job('running', [step('download', 'running')]) }))],
    ['the read fails', () => errorEnvelope(500, 'internal', 'x')],
  ])('says nothing when %s', async (_when, answer) => {
    open('/team/d1', { [FRESH]: answer as Json })
    await waitFor(() => expect(net?.calls()).toHaveLength(1))
    await act(async () => {})
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('the closed room', () => {
  it.each<[string, SandboxWire]>([
    ['macOS', SANDBOX_MAC],
    ['Windows, ready', SANDBOX_WIN_READY],
    ['Windows, off on purpose', SANDBOX_WIN_OFF],
    ['Windows, a PC that does not allow it', SANDBOX_WIN_IMPOSSIBLE],
    ['Windows, broken', SANDBOX_WIN_BROKEN],
    ['Windows, "Not now" was said before', { ...SANDBOX_WIN_NEEDS_SETUP, prompt: 'not_now' }],
    ['Windows, being set up already', withSetup(SANDBOX_WIN_NEEDS_SETUP, 'running', RUNNING)],
  ])('is not asked about: %s', async (_when, room) => {
    await send({ [ROOM]: wire(room) })
    await went()
  })

  it('"Set it up" is one press, says what the server says, and the request goes on when it is ready', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let room = SANDBOX_WIN_NEEDS_SETUP
    await send({
      [ROOM]: () => wire(room),
      [`${ROOM}?fresh=1`]: () => wire(room),
      'POST /api/engine/sandbox/setup': () => wire((room = withSetup(SANDBOX_WIN_NEEDS_SETUP, 'running', RUNNING))),
    })
    const box = await screen.findByRole('dialog', { name: CLOSED })
    const go = within(box).getByRole('button', { name: 'Set it up' })
    await waitFor(() => expect(go).toBeEnabled())
    fireEvent.click(go)
    expect(await within(box).findByText(closedRoom(RUNNING))).toBeInTheDocument()
    expect(go).toBeDisabled()
    room = SANDBOX_WIN_READY
    await act(() => vi.advanceTimersByTimeAsync(5000))
    await went()
    expect(p.writes().filter(([call]) => call.includes('sandbox'))).toHaveLength(1)
  })

  it('"Not now" is kept by the server, and the request stays in its box', async () => {
    await send({ [ROOM]: wire(SANDBOX_WIN_NEEDS_SETUP), 'PUT /api/engine/sandbox/prompt': wire({ ...SANDBOX_WIN_NEEDS_SETUP, prompt: 'not_now' }) })
    const box = await screen.findByRole('dialog', { name: CLOSED })
    await act(async () => {})
    fireEvent.click(within(box).getByRole('button', { name: 'Not now' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(p.writes().map(([call]) => call)).toEqual(['PUT /api/engine/sandbox/prompt'])
    expect(words()).toHaveValue('Make a summer menu')
  })

  it('Escape and the X only close it: nothing is kept, and the next request asks again', async () => {
    await send({ [ROOM]: wire(SANDBOX_WIN_NEEDS_SETUP) })
    const box = await screen.findByRole('dialog', { name: CLOSED })
    fireEvent.keyDown(box, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(sendButton()).toBeEnabled())
    fireEvent.click(sendButton())
    fireEvent.click(within(await screen.findByRole('dialog', { name: CLOSED })).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(p.writes()).toEqual([])
  })

  it('after "Not now" one line says that no builder can run commands, with the button that sets it up', async () => {
    let room = SANDBOX_WIN_NEEDS_SETUP
    await send({ [ROOM]: () => wire(room), 'PUT /api/engine/sandbox/prompt': () => wire((room = { ...room, prompt: 'not_now' })) })
    const box = await screen.findByRole('dialog', { name: CLOSED })
    expect(screen.queryByText(NO_ROOM)).not.toBeInTheDocument()
    await act(async () => {})
    fireEvent.click(within(box).getByRole('button', { name: 'Not now' }))
    expect(await screen.findByText(NO_ROOM)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Set it up' }))
    expect(await screen.findByRole('dialog', { name: CLOSED })).toBeInTheDocument()
  })

  it.each<[string, SandboxWire, boolean]>([
    ['a room that is broken leads to Health', SANDBOX_WIN_BROKEN, true],
    ['a PC that does not allow it leads to Health', SANDBOX_WIN_IMPOSSIBLE, true],
    ['work without it was chosen', withBypassOn(SANDBOX_WIN_NEEDS_SETUP), false],
    ['it is ready', SANDBOX_WIN_READY, false],
  ])('on Start: %s', async (_when, room, said) => {
    p = openPage(<StartScreen />, { [ROOM]: wire(room) })
    await waitFor(() => expect(p.net.calls().map((c) => c.url)).toContain('/api/engine/sandbox'))
    await act(async () => {})
    if (said) expect(screen.getByRole('link', { name: 'See why' })).toHaveAttribute('href', '/logs?tab=health')
    expect(screen.queryAllByText(NO_ROOM)).toHaveLength(said ? 1 : 0)
  })

  it('working without it stands behind its own warning and one more press', async () => {
    await send({ [ROOM]: wire(SANDBOX_WIN_NEEDS_SETUP), 'PUT /api/engine/sandbox/bypass': wire(withBypassOn(SANDBOX_WIN_NEEDS_SETUP)) })
    const box = await screen.findByRole('dialog', { name: CLOSED })
    const more = await within(box).findByRole('button', { name: 'Work without it' })
    expect(more).toHaveAttribute('aria-expanded', 'false')
    expect(p.writes()).toEqual([])
    fireEvent.click(more)
    expect(within(box).getByText(/a builder could read and change any file that you can/)).toBeInTheDocument()
    expect(p.writes()).toEqual([])
    fireEvent.click(within(box).getByRole('button', { name: 'I understand, work without it' }))
    await went()
    expect(p.writes()[0][1]).toMatchObject({ on: true })
  })

  it('a refusal is said in the words of the server, and the press can be made again', async () => {
    await send({ [ROOM]: wire(SANDBOX_WIN_NEEDS_SETUP), 'POST /api/engine/sandbox/setup': () => errorEnvelope(409, 'busy', 'Windows is busy.') })
    const box = await screen.findByRole('dialog', { name: CLOSED })
    const go = within(box).getByRole('button', { name: 'Set it up' })
    await waitFor(() => expect(go).toBeEnabled())
    fireEvent.click(go)
    expect(await within(box).findByRole('alert')).toHaveTextContent('Windows is busy.')
    await waitFor(() => expect(go).toBeEnabled())
  })
})

describe('work without the closed room', () => {
  const OPEN = 'The closed room is open'
  it.each(['Start', 'Attention'])('is said on %s with one read of the room, until it is closed again', async (page) => {
    let room = withBypassOn(SANDBOX_WIN_NEEDS_SETUP)
    let busy = true
    const reads: RouteTable = {
      [ROOM]: () => wire(room),
      'PUT /api/engine/sandbox/bypass': () => (busy ? errorEnvelope(409, 'busy', 'Windows is busy.') : wire((room = SANDBOX_WIN_NEEDS_SETUP))),
      'GET /api/results': [],
      'GET /api/ops/attention': { quiet_hours: null, nudges_per_hour: 0 },
    }
    p = page === 'Start' ? openPage(<StartScreen />, reads) : openPage(<AttentionScreen />, reads, '/attention')
    const line = await screen.findByRole('region', { name: OPEN })
    expect(line).toHaveTextContent('Builders can touch every file of this computer.')
    if (page === 'Start') expect(line.compareDocumentPosition(words()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const close = within(line).getByRole('button', { name: 'Close it again' })
    fireEvent.click(close)
    expect(await within(line).findByRole('alert')).toHaveTextContent('Windows is busy.')
    busy = false
    fireEvent.click(close)
    await waitFor(() => expect(screen.queryByRole('region', { name: OPEN })).not.toBeInTheDocument())
    expect(p.writes().map(([, body]) => body)).toEqual([{ on: false }, { on: false }])
    expect(p.net.calls().filter((c) => c.method === 'GET' && c.url === '/api/engine/sandbox')).toHaveLength(1)
  })
})

describe('a limit that is used up', () => {
  const at = async (spent: number, level: string, guard: object = {}): Promise<void> => {
    p = openPage(<StartScreen />, { 'GET /api/limits': { spend: { limit: 400, spent, pct: spent / 400, level, line: '' }, guard } as Json })
    await waitFor(() => expect(p.net.calls().map((c) => c.url)).toContain('/api/limits'))
    await act(async () => {})
  }
  it('is said under the box, with the way to the limit', async () => {
    await at(401.2, 'over')
    expect(screen.getByText('New work waits: $401 of $400 are used this month.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open the limits' })).toHaveAttribute('href', '/settings?group=usage')
  })
  it('of the plan too', async () => {
    await at(10, 'ok', { enabled: true, level: 'hold', holding: true, line: '92% of the 5-hour window is used' })
    expect(screen.getByText('New work waits: 92% of the 5-hour window is used.')).toBeInTheDocument()
  })
  it('says nothing here while work still starts', async () => {
    await at(330, 'warn')
    expect(screen.queryByText(/New work waits/)).not.toBeInTheDocument()
  })
})
