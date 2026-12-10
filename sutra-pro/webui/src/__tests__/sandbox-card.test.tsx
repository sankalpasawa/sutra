/** The sandbox card (D571): the live state in plain words with its way forward, drawn by Settings > Engine and by a refused real run in the project
 *  chat. Served app, exact `METHOD url` keys, every word and every call asserted. "mutation:" lines say what was broken to see the test go red. */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootServed, errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, Json, RouteTable } from '../test/liveHarness'
import { settingsRoutes } from '../test/fixtures/settingsRoutes'
import { closeSettings, openSettings } from '../test/openSettings'
import {
  BUILDER_NOTE,
  RUNNING,
  SANDBOX_MAC,
  SANDBOX_WIN_BROKEN,
  SANDBOX_WIN_IMPOSSIBLE,
  SANDBOX_WIN_NEEDS_SETUP,
  SANDBOX_WIN_OFF,
  SANDBOX_WIN_READY,
  withSetup,
} from '../test/fixtures/sandbox'
import type { SandboxWire } from '../test/fixtures/sandbox'

const GET = 'GET /api/engine/sandbox'
const GET_FRESH = 'GET /api/engine/sandbox?fresh=1'
const POST_SETUP = 'POST /api/engine/sandbox/setup'
const EXPLAIN = 'The sandbox covers real runs, test reruns and package installs. The commands builders run themselves (Bash, Write, Edit) are not fenced on Windows.'
const WITHOUT = 'On a PC that uses made-up data only, you can run real work without the sandbox.'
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

describe('builders with no shell (D628)', () => {
  const LINE = 'Builders have no shell on this computer: the line the server wrote.'

  // mutation: SandboxCard `{info.builderShellOff ? (` -> `{false ? (` (red: the owner is not told the shell is off)
  it.each([
    ['macOS', SANDBOX_MAC],
    ['Windows, ready', SANDBOX_WIN_READY],
  ])('%s: says the server\'s line, in place of the note about unfenced builder commands', async (_name, body) => {
    await card({ [GET]: j({ ...body, builder_shell: { offered: false, line: LINE } }) })
    expect(await screen.findByText(LINE)).toBeInTheDocument()
    expect(screen.queryByText(new RegExp(BUILDER_NOTE))).toBeNull()
  })

  it('says nothing about it while builders have a shell', async () => {
    await card({ [GET]: j({ ...SANDBOX_MAC, builder_shell: { offered: true, line: null } }) })
    expect(await screen.findByText(SANDBOX_MAC.reason)).toBeInTheDocument()
    expect(document.querySelector('[data-builder-shell]')).toBeNull()
  })
})

describe('the card says what is true now', () => {
  it('macOS: the server\'s sentence and nothing to press, nothing about builders', async () => {
    await card({ [GET]: j(SANDBOX_MAC) })
    expect(await screen.findByText(SANDBOX_MAC.reason)).toBeInTheDocument()
    expect(buttons()).toEqual([])
    expect(screen.queryByText(new RegExp(BUILDER_NOTE))).toBeNull()
    expect(calls()).toEqual([GET])
  })

  // mutation: SandboxCard `{canSwitch && <p ...>{BYPASS_HINT}</p>}` -> `{false && ...}` (red: the way out is gone)
  // mutation: SandboxCard `{info.builderNote && (` -> `{false && (` (red: the honest builder line is gone)
  it.each([
    ['needs setup, setup possible', SANDBOX_WIN_NEEDS_SETUP, ['Set up the sandbox', 'Check again', 'Run without the sandbox'], true],
    ['ready', SANDBOX_WIN_READY, ['Check again'], false],
    ['off on purpose', SANDBOX_WIN_OFF, ['Check again'], false],
    ['a PC that does not allow it', SANDBOX_WIN_IMPOSSIBLE, ['Check again', 'Run without the sandbox'], true],
    ['broken', SANDBOX_WIN_BROKEN, ['Check again', 'Run without the sandbox'], true],
  ])('Windows, %s: its sentence, the builder line, the buttons it may have', async (_name, body, want, withoutLine) => {
    await card({ [GET]: j(body) })
    expect(await screen.findByText(body.reason)).toBeInTheDocument()
    expect(screen.getByText(`${BUILDER_NOTE} ${EXPLAIN}`)).toBeInTheDocument()      // said plainly next to the status, on every Windows state
    expect(buttons()).toEqual(want)
    expect(!!screen.queryByText(WITHOUT)).toBe(withoutLine)
    expect(calls()).toEqual([GET])
  })

  // mutation: SandboxCard `{info.setupPossible && (` -> `{true && (` (red: a button on a PC that cannot say yes)
  it('offers no setup button on a managed PC that cannot allow it, only the reason', async () => {
    await card({ [GET]: j(SANDBOX_WIN_IMPOSSIBLE) })
    expect(await screen.findByText(/This PC does not allow it: the Secondary Logon service is disabled/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Set up the sandbox' })).toBeNull()
  })

  it('a read that fails says so and offers Check again', async () => {
    await card({ [GET]: () => errorEnvelope(500, 'boom', 'no'), [GET_FRESH]: j(SANDBOX_WIN_READY) })
    expect(await screen.findByRole('alert')).toHaveTextContent('The sandbox state could not be read.')
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
    expect(await screen.findByText(SANDBOX_WIN_READY.reason)).toBeInTheDocument()
    expect(calls()).toEqual([GET, GET_FRESH])
  })
})

describe('the buttons', () => {
  // mutation: startSandboxSetup posts to SANDBOX_PATH (red: the exact route)
  it('"Set up the sandbox" is one POST to the setup route and then the progress line; it is disabled while it runs', async () => {
    await card({ [GET]: j({ ...SANDBOX_WIN_NEEDS_SETUP, prompt: 'not_now' }), [POST_SETUP]: j(withSetup(SANDBOX_WIN_NEEDS_SETUP, 'running', RUNNING)) })
    fireEvent.click(await screen.findByRole('button', { name: 'Set up the sandbox' }))
    expect(await screen.findByText(RUNNING)).toBeInTheDocument()
    expect(calls()).toEqual([GET, POST_SETUP])
    expect(screen.getByRole('button', { name: 'Set up the sandbox' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Check again' })).toBeDisabled()
  })

  // mutation: useSandbox's `check` reads fetchSandbox(false) (red: the fresh query is gone)
  it('"Check again" is a GET with ?fresh=1 and shows what it answers', async () => {
    await card({ [GET]: j(SANDBOX_WIN_NEEDS_SETUP), [GET_FRESH]: j(SANDBOX_WIN_READY) })
    fireEvent.click(await screen.findByRole('button', { name: 'Check again' }))
    expect(await screen.findByText(SANDBOX_WIN_READY.reason)).toBeInTheDocument()
    expect(calls()).toEqual([GET, GET_FRESH])
    expect(screen.queryByRole('button', { name: 'Set up the sandbox' })).toBeNull()
  })

  it('a refusal of the click is shown in the server\'s own words', async () => {
    await card({
      [GET]: j(SANDBOX_WIN_NEEDS_SETUP),
      [POST_SETUP]: () => errorEnvelope(409, 'setup_not_possible', 'This PC does not allow it: the Secondary Logon service is disabled.'),
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Set up the sandbox' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('This PC does not allow it: the Secondary Logon service is disabled.')
  })

  it('a setup that ended is read in plain words', async () => {
    const done = withSetup(SANDBOX_WIN_READY, 'done', 'The sandbox is set up. Windows asked for permission once and will not ask again.', 0)
    await card({ [GET]: j(done) })
    expect(await screen.findByText(done.setup.sentence as string)).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('The sandbox is set up.')
  })
})

describe('Settings > Engine', () => {
  // mutation: EngineGroup drops `<SandboxCard />` (red: no live Sandbox section)
  // mutation: EngineGroup's `l.field !== 'sandbox'` -> `true` (red: the stored setting is listed beside the live state)
  it('shows the LIVE sandbox state in its own section, still offers the setup after a Not now, and has no stored "Sandbox" row under Locked', async () => {
    const locked = settingsRoutes()
    const engine = (locked['GET /api/engine/settings'] ?? {}) as Record<string, unknown>
    const h = await openSettings(
      settingsRoutes({
        [GET]: j({ ...SANDBOX_WIN_NEEDS_SETUP, prompt: 'not_now' }),
        'GET /api/engine/settings': { ...engine, locked: ['send_mode', 'sandbox'] } as Json,
      }),
      '/settings?group=engine',
    )
    const group = document.getElementById('set-engine') as HTMLElement
    expect(await within(group).findByRole('heading', { name: 'Sandbox' })).toBeInTheDocument()
    expect(await within(group).findByText('The sandbox needs one-time setup on this PC.')).toBeInTheDocument()
    expect(within(group).getByRole('button', { name: 'Set up the sandbox' })).toBeInTheDocument()      // after a No it is still here
    expect(within(group).getByText(`${BUILDER_NOTE} ${EXPLAIN}`)).toBeInTheDocument()
    const terms = Array.from(group.querySelectorAll('.sg-locked dt')).map((t) => t.textContent)
    expect(terms).not.toContain('Sandbox')
    expect(h.calls().filter((c) => c.url.startsWith('/api/engine/sandbox')).map((c) => `${c.method} ${c.url}`)).toEqual([GET.slice(4)].map((u) => `GET ${u}`))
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
    expect(screen.getByText(/this PC has no sandbox ready \(it needs one-time setup\)/)).toBeInTheDocument()
    expect(await screen.findByText('The sandbox needs one-time setup on this PC.')).toBeInTheDocument()
    expect(screen.getByText(`${BUILDER_NOTE} ${EXPLAIN}`)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Set up the sandbox' }))
    expect(await screen.findByText(RUNNING)).toBeInTheDocument()
    expect(calls()).toEqual([GET, POST_SETUP])
  })

  it('any other outcome has no card and asks the server nothing', async () => {
    await chat('Done: the folder is tidy.', {})
    await act(async () => undefined)
    expect(screen.queryByText('Sandbox')).toBeNull()
    expect(calls()).toEqual([])
    expect(screen.getByText('Done: the folder is tidy.')).toBeInTheDocument()
  })
})
