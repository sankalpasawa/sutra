/** The owner's switch "run without the sandbox" (D574) on the sandbox card: drawn only on Windows and only while the sandbox is not ready; turning it on is a question whose "Yes" is one
 *  PUT with the explicit confirm; while on, the card says "Not fenced" and offers a one-click "Turn it off". Served app, exact `METHOD url` keys and exact bodies. "mutation:" lines
 *  say what was broken to see the test go red. */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootServed, errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, Json, RouteTable } from '../test/liveHarness'
import { settingsRoutes } from '../test/fixtures/settingsRoutes'
import { closeSettings, openSettings } from '../test/openSettings'
import {
  SANDBOX_MAC,
  SANDBOX_WIN_BROKEN,
  SANDBOX_WIN_IMPOSSIBLE,
  SANDBOX_WIN_NEEDS_SETUP,
  SANDBOX_WIN_OFF,
  SANDBOX_WIN_READY,
  withBypassOn,
} from '../test/fixtures/sandbox'
import { closedRoom } from '../lib/sandboxRefusal'
import type { SandboxWire } from '../test/fixtures/sandbox'

const GET = 'GET /api/engine/sandbox'
const PUT = 'PUT /api/engine/sandbox/bypass'
const TITLE = 'Run without the closed room on this PC?'
const WARNING =
  'Commands the team runs will not be fenced: they can read and change what this Windows user can. Use it only with made-up data, or with a PC and folders you trust.'
const HINT = 'On a PC that uses made-up data only, you can run real work without the closed room.'
const STATUS_TEXT = 'Real runs you start now are not run in the closed room. Commands the team runs can read and change what this Windows user can.'
const REFUSAL =
  "W-1's real run did not pass: this PC has no sandbox ready (it needs one-time setup), so the real run was not started. Open Settings > Engine and press Set up the sandbox, or turn on Run without the sandbox there for a PC that uses made-up data"

let net: Harness | null = null
let unboot: (() => void) | null = null
afterEach(() => {
  cleanup()
  net?.restore()
  unboot?.()
  net = unboot = null
  closeSettings()
  vi.resetModules()
})

const j = (b: SandboxWire): Json => b as unknown as Json
const calls = (): string[] => (net as Harness).calls().map((c) => `${c.method} ${c.url}`)
const puts = () => (net as Harness).calls().filter((c) => c.method === 'PUT')

async function card(table: RouteTable) {
  unboot = bootServed()
  net = routeFetch(table)
  vi.resetModules()
  const { SandboxCard } = await import('../components/sandbox/SandboxCard')
  return render(<SandboxCard />)
}
const switchButton = () => screen.queryByRole('button', { name: 'Run without the closed room' })

describe('where the switch is drawn', () => {
  // mutation: SandboxCard `canSwitch = info.bypass.available && ...` -> `true` (red: it is drawn on a Mac and on a ready sandbox)
  it.each([
    ['macOS', SANDBOX_MAC],
    ['Windows, the sandbox ready', SANDBOX_WIN_READY],
    ['Windows, the sandbox off on purpose', SANDBOX_WIN_OFF],
  ])('%s: no switch, no hint, no way to ask the server for it', async (_name, body) => {
    await card({ [GET]: j(body) })
    expect(await screen.findByText(closedRoom(body.reason))).toBeInTheDocument()
    expect(switchButton()).toBeNull()
    expect(screen.queryByText(HINT)).toBeNull()
    expect(screen.queryByText('Not fenced')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Turn it off' })).toBeNull()
    expect(calls()).toEqual([GET])
  })

  it.each([
    ['needs setup', SANDBOX_WIN_NEEDS_SETUP],
    ['a PC that does not allow the setup', SANDBOX_WIN_IMPOSSIBLE],
    ['broken', SANDBOX_WIN_BROKEN],
  ])('Windows, %s: the hint and the switch, off, and nothing sent until the owner answers', async (_name, body) => {
    await card({ [GET]: j(body) })
    expect(await screen.findByText(HINT)).toBeInTheDocument()
    expect(switchButton()).toBeInTheDocument()
    expect(screen.queryByText('Not fenced')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()                       // every dialog starts closed
    expect(calls()).toEqual([GET])
  })

  it('a body that says the switch is on while it is not available is not believed (a ready sandbox is always used)', async () => {
    await card({ [GET]: j({ ...SANDBOX_WIN_READY, bypass: { available: false, on: true } }) })
    expect(await screen.findByText(closedRoom(SANDBOX_WIN_READY.reason))).toBeInTheDocument()
    expect(screen.queryByText('Not fenced')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Turn it off' })).toBeNull()
  })

  it('a body with no `bypass` at all (an older server) draws no switch', async () => {
    const { bypass: _drop, ...older } = SANDBOX_WIN_NEEDS_SETUP
    await card({ [GET]: older as unknown as Json })
    expect(await screen.findByText(closedRoom(SANDBOX_WIN_NEEDS_SETUP.reason))).toBeInTheDocument()
    expect(switchButton()).toBeNull()
  })
})

describe('turning it on is a question', () => {
  // mutation: the button calls `bypass(true)` itself instead of `setAsking(true)` (red: a PUT with no question)
  it('the button opens the dialog with its words and sends nothing', async () => {
    await card({ [GET]: j(SANDBOX_WIN_NEEDS_SETUP) })
    fireEvent.click(await screen.findByRole('button', { name: 'Run without the closed room' }))
    const dialog = await screen.findByRole('dialog', { name: TITLE })
    expect(within(dialog).getByText(WARNING)).toBeInTheDocument()
    expect(within(dialog).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Close', 'Cancel', 'Yes, run without it'])
    expect(calls()).toEqual([GET])
  })

  // mutation: Cancel calls `bypass(true)` or does not close the dialog (red)
  it('Cancel, the X and Escape close it and do nothing', async () => {
    await card({ [GET]: j(SANDBOX_WIN_NEEDS_SETUP) })
    for (const how of ['cancel', 'x', 'escape']) {
      fireEvent.click(await screen.findByRole('button', { name: 'Run without the closed room' }))
      const dialog = await screen.findByRole('dialog', { name: TITLE })
      if (how === 'cancel') fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
      else if (how === 'x') fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
      else fireEvent.keyDown(dialog, { key: 'Escape' })
      expect(screen.queryByRole('dialog')).toBeNull()
    }
    expect(calls()).toEqual([GET])
    expect(screen.queryByText('Not fenced')).toBeNull()
  })

  // mutation: setBypass(true) sends `{ on: true }` without the confirm, or the wrong path (red: the exact body and route)
  it('"Yes, run without it" is one PUT with the exact body, then the card says Not fenced', async () => {
    await card({ [GET]: j(SANDBOX_WIN_NEEDS_SETUP), [PUT]: j(withBypassOn(SANDBOX_WIN_NEEDS_SETUP)) })
    fireEvent.click(await screen.findByRole('button', { name: 'Run without the closed room' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, run without it' }))
    expect(await screen.findByText('Not fenced')).toBeInTheDocument()
    expect(screen.getByText(STATUS_TEXT, { exact: false })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(calls()).toEqual([GET, PUT])
    expect(puts()).toEqual([{ method: 'PUT', url: '/api/engine/sandbox/bypass', body: { on: true, confirm: true } }])
    expect(screen.getByText(closedRoom(SANDBOX_WIN_NEEDS_SETUP.reason))).toBeInTheDocument()      // the sandbox's own state is still said as it is
    expect(switchButton()).toBeNull()                                                // the way in is replaced by the way out
    expect(screen.queryByText(HINT)).toBeNull()
    expect(screen.getByRole('button', { name: 'Turn it off' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Set up the closed room' })).toBeInTheDocument()      // the better way is still offered
  })

  // mutation: the card closes the dialog before the answer and hides a refusal (red: the server's words are not shown)
  it('a refusal of the server is shown in its own words and the card does not say Not fenced', async () => {
    await card({
      [GET]: j(SANDBOX_WIN_NEEDS_SETUP),
      [PUT]: () => errorEnvelope(409, 'sandbox_ready', 'The sandbox is ready on this PC, so it is always used. There is nothing to switch off.'),
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Run without the closed room' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, run without it' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The closed room is ready on this PC, so it is always used. There is nothing to switch off.')
    expect(screen.queryByText('Not fenced')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(puts()).toHaveLength(1)
  })
})

describe('turning it off is one click', () => {
  // mutation: "Turn it off" opens the dialog first, or sends `{ on: false, confirm: true }` (red)
  it('"Turn it off" is one PUT with {on:false}, no question, and the card goes back to offering the switch', async () => {
    await card({ [GET]: j(withBypassOn(SANDBOX_WIN_NEEDS_SETUP)), [PUT]: j(SANDBOX_WIN_NEEDS_SETUP) })
    expect(await screen.findByText('Not fenced')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Turn it off' }))
    expect(await screen.findByText(HINT)).toBeInTheDocument()
    expect(screen.queryByText('Not fenced')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(calls()).toEqual([GET, PUT])
    expect(puts()).toEqual([{ method: 'PUT', url: '/api/engine/sandbox/bypass', body: { on: false } }])
    expect(switchButton()).toBeInTheDocument()
  })

  it('a switch that is on when the card opens says Not fenced at once, with the way out', async () => {
    await card({ [GET]: j(withBypassOn(SANDBOX_WIN_BROKEN)) })
    expect(await screen.findByText('Not fenced')).toBeInTheDocument()
    expect(screen.getByText(STATUS_TEXT, { exact: false })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Turn it off' })).toBeInTheDocument()
    expect(calls()).toEqual([GET])
  })
})

describe('where the card is drawn', () => {
  // mutation: ChatCardView drops `<SandboxCard />` (red: no switch under a refused real run)
  it('under a refused real run in the project chat: the same switch and the same question', async () => {
    unboot = bootServed()
    net = routeFetch({ [GET]: j(SANDBOX_WIN_NEEDS_SETUP), [PUT]: j(withBypassOn(SANDBOX_WIN_NEEDS_SETUP)) })
    vi.resetModules()
    const { ChatCardView } = await import('../components/chat/ChatCardView')
    render(
      <MemoryRouter>
        <ChatCardView
          card={{ type: 'done', taskId: 't1', deptId: 'd1', deptName: 'Pulse', title: 'Run it', status: 'done_with_open_items', outcome: `Done with open items: ${REFUSAL}.`, projectId: 'p1' }}
        />
      </MemoryRouter>,
    )
    expect(screen.getByText(/turn on Run without the closed room there for a PC that uses made-up data/)).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'Run without the closed room' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, run without it' }))
    expect(await screen.findByText('Not fenced')).toBeInTheDocument()
    expect(calls()).toEqual([GET, PUT])
  })

  // mutation: EnginePage drops `<SandboxState />` (red: no switch in Settings, Engine)
  it('in Settings, Engine, in the part about safety', async () => {
    const h = await openSettings(settingsRoutes({ [GET]: j(SANDBOX_WIN_NEEDS_SETUP), [PUT]: j(withBypassOn(SANDBOX_WIN_NEEDS_SETUP)) }), '/settings?group=engine')
    fireEvent.click(await screen.findByRole('button', { name: /^Safety/ }))
    const safety = screen.getByRole('region', { name: /^Safety/ })
    fireEvent.click(await within(safety).findByRole('button', { name: 'Run without the closed room' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, run without it' }))
    expect(await within(safety).findByText('Not fenced')).toBeInTheDocument()
    expect(h.calls().filter((c) => c.url.startsWith('/api/engine/sandbox')).map((c) => `${c.method} ${c.url}`)).toEqual([GET, PUT])
    expect(h.unmatched()).toEqual([])
    await act(async () => undefined)
  })
})

describe('the wire is read defensively', () => {
  it('parseSandbox: the switch is on only when it is available and says so', async () => {
    const { parseSandbox } = await import('../api/sandbox')
    const base = SANDBOX_WIN_NEEDS_SETUP as unknown as Record<string, unknown>
    expect(parseSandbox(base)?.bypass).toEqual({ available: true, on: false })
    expect(parseSandbox({ ...base, bypass: { available: true, on: true } })?.bypass).toEqual({ available: true, on: true })
    expect(parseSandbox({ ...base, bypass: { available: false, on: true } })?.bypass).toEqual({ available: false, on: false })
    expect(parseSandbox({ ...base, bypass: { available: 'yes', on: 'yes' } })?.bypass).toEqual({ available: false, on: false })
    expect(parseSandbox({ ...base, bypass: 'on' })?.bypass).toEqual({ available: false, on: false })
  })
})
