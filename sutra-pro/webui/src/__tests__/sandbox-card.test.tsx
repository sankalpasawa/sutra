/** The sandbox card (D571): the live state in plain words with its way forward, drawn by Settings > Engine and by a refused real run in the project
 *  chat. Served app, exact `METHOD url` keys, every word and every call asserted. "mutation:" lines say what was broken to see the test go red. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootServed, errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, Json, RouteTable } from '../test/liveHarness'
import { settingsRoutes } from '../test/fixtures/settingsRoutes'
import { closeSettings, openSettings } from '../test/openSettings'
import {
  BUILDER_NOTE,
  BUILDER_NOTE_NOT_READY,
  RUNNING,
  SANDBOX_MAC,
  SANDBOX_WIN_BROKEN,
  SANDBOX_WIN_IMPOSSIBLE,
  SANDBOX_WIN_NEEDS_SETUP,
  SANDBOX_WIN_OFF,
  SANDBOX_WIN_READY,
  withSetup,
} from '../test/fixtures/sandbox'
import { closedRoom } from '../lib/sandboxRefusal'
import type { SandboxWire } from '../test/fixtures/sandbox'

const GET = 'GET /api/engine/sandbox'
const GET_FRESH = 'GET /api/engine/sandbox?fresh=1'
const POST_SETUP = 'POST /api/engine/sandbox/setup'
const EXPLAIN = 'The closed room covers real runs, test reruns, package installs and the commands builders run. The files builders write go only into their own folder.'
const WITHOUT = 'On a PC that uses made-up data only, you can run real work without the closed room.'
const REFUSAL =
  "W-1's real run did not pass: this PC has no sandbox ready (it needs one-time setup), so the real run was not started. Open Settings > Engine and press Set up the sandbox, or turn on Run without the sandbox there for a PC that uses made-up data"

let net: Harness | null = null
let unboot: (() => void) | null = null
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  net?.restore()
  unboot?.()
  net = unboot = null
  closeSettings()
  vi.resetModules()
})

const j = (b: SandboxWire): Json => b as unknown as Json
const calls = (): string[] => (net as Harness).calls().map((c) => `${c.method} ${c.url}`)

async function card(table: RouteTable) {
  unboot = bootServed()
  net = routeFetch(table)
  vi.resetModules()
  const { SandboxCard } = await import('../components/sandbox/SandboxCard')
  return render(<SandboxCard />)
}
const buttons = (): string[] => screen.queryAllByRole('button').map((b) => b.textContent ?? '')

describe('the card says what is true now', () => {
  it('macOS: the server\'s sentence and nothing to press, nothing about builders', async () => {
    await card({ [GET]: j(SANDBOX_MAC) })
    expect(await screen.findByText(closedRoom(SANDBOX_MAC.reason))).toBeInTheDocument()
    expect(buttons()).toEqual([])
    expect(screen.queryByText(/^Builders run/)).toBeNull()
    expect(calls()).toEqual([GET])
  })

  // mutation: SandboxCard `{canSwitch && <p ...>{BYPASS_HINT}</p>}` -> `{false && ...}` (red: the way out is gone)
  // mutation: SandboxCard `{info.builderNote && (` -> `{false && (` (red: the honest builder line is gone)
  it.each([
    ['needs setup, setup possible', SANDBOX_WIN_NEEDS_SETUP, ['Set up the closed room', 'Check again', 'Run without the closed room'], true],
    ['ready', SANDBOX_WIN_READY, ['Check again'], false],
    ['off on purpose', SANDBOX_WIN_OFF, ['Check again'], false],
    ['a PC that does not allow it', SANDBOX_WIN_IMPOSSIBLE, ['Check again', 'Run without the closed room'], true],
    ['broken', SANDBOX_WIN_BROKEN, ['Check again', 'Run without the closed room'], true],
  ])('Windows, %s: its sentence, the builder line, the buttons it may have', async (_name, body, want, withoutLine) => {
    await card({ [GET]: j(body) })
    expect(await screen.findByText(closedRoom(body.reason))).toBeInTheDocument()
    expect(screen.getByText(`${closedRoom(body.builder_note as string)} ${EXPLAIN}`)).toBeInTheDocument()      // said plainly next to the status, on every Windows state
    expect(body.builder_note).toBe(body.state === 'ready' ? BUILDER_NOTE : BUILDER_NOTE_NOT_READY)
    expect(buttons()).toEqual(want)
    expect(!!screen.queryByText(WITHOUT)).toBe(withoutLine)
    expect(calls()).toEqual([GET])
  })

  // mutation: SandboxCard `{info.setupPossible && (` -> `{true && (` (red: a button on a PC that cannot say yes)
  it('offers no setup button on a managed PC that cannot allow it, only the reason', async () => {
    await card({ [GET]: j(SANDBOX_WIN_IMPOSSIBLE) })
    expect(await screen.findByText(/This PC does not allow it: the Secondary Logon service is disabled/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Set up the closed room' })).toBeNull()
  })

  it('a read that fails says so and offers Check again', async () => {
    await card({ [GET]: () => errorEnvelope(500, 'boom', 'no'), [GET_FRESH]: j(SANDBOX_WIN_READY) })
    expect(await screen.findByRole('alert')).toHaveTextContent('The closed room could not be looked at.')
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
    expect(await screen.findByText(closedRoom(SANDBOX_WIN_READY.reason))).toBeInTheDocument()
    expect(calls()).toEqual([GET, GET_FRESH])
  })
})

describe('the buttons', () => {
  // mutation: startSandboxSetup posts to SANDBOX_PATH (red: the exact route)
  it('"Set up the closed room" is one POST to the setup route and then the progress line; it is disabled while it runs', async () => {
    await card({ [GET]: j({ ...SANDBOX_WIN_NEEDS_SETUP, prompt: 'not_now' }), [POST_SETUP]: j(withSetup(SANDBOX_WIN_NEEDS_SETUP, 'running', RUNNING)) })
    fireEvent.click(await screen.findByRole('button', { name: 'Set up the closed room' }))
    expect(await screen.findByText(closedRoom(RUNNING))).toBeInTheDocument()
    expect(calls()).toEqual([GET, POST_SETUP])
    expect(screen.getByRole('button', { name: 'Set up the closed room' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Check again' })).toBeDisabled()
  })

  // mutation: useSandbox's `check` reads fetchSandbox(false) (red: the fresh query is gone)
  it('"Check again" is a GET with ?fresh=1 and shows what it answers', async () => {
    await card({ [GET]: j(SANDBOX_WIN_NEEDS_SETUP), [GET_FRESH]: j(SANDBOX_WIN_READY) })
    fireEvent.click(await screen.findByRole('button', { name: 'Check again' }))
    expect(await screen.findByText(closedRoom(SANDBOX_WIN_READY.reason))).toBeInTheDocument()
    expect(calls()).toEqual([GET, GET_FRESH])
    expect(screen.queryByRole('button', { name: 'Set up the closed room' })).toBeNull()
  })

  it('a refusal of the click is shown in the server\'s own words', async () => {
    await card({
      [GET]: j(SANDBOX_WIN_NEEDS_SETUP),
      [POST_SETUP]: () => errorEnvelope(409, 'setup_not_possible', 'This PC does not allow it: the Secondary Logon service is disabled.'),
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Set up the closed room' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('This PC does not allow it: the Secondary Logon service is disabled.')
  })

  it('a setup that ended is read in plain words', async () => {
    const done = withSetup(SANDBOX_WIN_READY, 'done', 'The sandbox is set up. Windows asked for permission once and will not ask again.', 0)
    await card({ [GET]: j(done) })
    expect(await screen.findByText('The closed room is set up. Windows asked for permission once and will not ask again.')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('The closed room is set up.')
  })
})

describe('Settings, Engine', () => {
  // mutation: EnginePage drops `<SandboxState />` (red: no live state)
  // mutation: lockedRows keeps 'sandbox' (red: the stored setting is listed beside the live state)
  it('shows the LIVE state in the part about safety, still offers the setup after a Not now, and does not list the stored setting', async () => {
    const engine = settingsRoutes()['GET /api/engine/settings'] as Record<string, unknown>
    const h = await openSettings(
      settingsRoutes({
        [GET]: j({ ...SANDBOX_WIN_NEEDS_SETUP, prompt: 'not_now' }),
        'GET /api/engine/settings': { ...engine, locked: ['send_mode', 'sandbox'] } as Json,
      }),
      '/settings?group=engine',
    )
    const head = await screen.findByRole('button', { name: /^Safety/ })
    await waitFor(() => expect(head).toHaveTextContent('the closed room needs a look'))
    fireEvent.click(head)
    const safety = screen.getByRole('region', { name: /^Safety/ })
    expect(within(safety).getByText('The closed room needs one-time setup on this PC.')).toBeInTheDocument()
    expect(within(safety).getByRole('button', { name: 'Set up the closed room' })).toBeInTheDocument()      // after a No it is still here
    expect(within(safety).getByText(`${closedRoom(BUILDER_NOTE_NOT_READY)} ${EXPLAIN}`)).toBeInTheDocument()
    expect(within(safety).getAllByRole('term').map((t) => t.textContent)).toEqual(['Mail of a run'])
    expect(h.calls().filter((c) => c.url.startsWith('/api/engine/sandbox')).map((c) => `${c.method} ${c.url}`)).toEqual([GET])
    expect(h.unmatched()).toEqual([])
  })
})

describe('a refused real run in the project chat', () => {
  async function chat(outcome: string, table: RouteTable) {
    unboot = bootServed()
    net = routeFetch(table)
    vi.resetModules()
    const { ChatCardView } = await import('../components/chat/ChatCardView')
    return render(
      <MemoryRouter>
        <ChatCardView card={{ type: 'done', taskId: 't1', deptId: 'd1', deptName: 'Pulse', title: 'Run it', status: 'done_with_open_items', outcome, projectId: 'p1' }} />
      </MemoryRouter>,
    )
  }

  // mutation: ChatCardView `{isSandboxRefusal(card.outcome) && <SandboxCard />}` -> `{false && ...}` (red: no card)
  it('carries the same card: the refusal in words, the live state, the button, the builder line', async () => {
    await chat(`Done with open items: ${REFUSAL}.`, { [GET]: j(SANDBOX_WIN_NEEDS_SETUP), [POST_SETUP]: j(withSetup(SANDBOX_WIN_NEEDS_SETUP, 'running', RUNNING)) })
    expect(screen.getByText(/^This PC has no closed room ready \(it needs one-time setup\)/)).toBeInTheDocument()
    expect(await screen.findByText('The closed room needs one-time setup on this PC.')).toBeInTheDocument()
    expect(screen.getByText(`${closedRoom(BUILDER_NOTE_NOT_READY)} ${EXPLAIN}`)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Set up the closed room' }))
    expect(await screen.findByText(closedRoom(RUNNING))).toBeInTheDocument()
    expect(calls()).toEqual([GET, POST_SETUP])
  })

  it('any other outcome has no card and asks the server nothing', async () => {
    await chat('Done: the folder is tidy.', {})
    await act(async () => undefined)
    expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull()
    expect(calls()).toEqual([])
    expect(screen.getByText('Done: the folder is tidy.')).toBeInTheDocument()
  })
})
