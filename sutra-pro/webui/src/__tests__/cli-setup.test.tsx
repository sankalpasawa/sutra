/** The guided install of a model CLI (D638): the question the shell asks when a chat has no model (`CliSetupGate`) and the Settings group that does
 *  the install (`SetupGroup`), against the live harness (exact `METHOD url` keys; a call outside the table fails the test). */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootServed, routeFetch } from '../test/liveHarness'
import type { Harness, Json } from '../test/liveHarness'
import { CHAT_ROUTE, SETUP_LINK, mapSetup } from '../api/cliSetup'
import { CliSetupGate, GATE_TITLE } from '../components/setup/CliSetupGate'
import { SetupGroup } from '../screens/settings/SetupGroup'

const provider = (over: Record<string, Json>): Json => ({
  label: 'Claude Code', installed: false, signed_in: false, detail: '', path: null, can_install: true, how: 'The installer from claude.ai, run once',
  blocker: '', job: null, ...over,
})
const NO_NPM = 'Codex installs through npm, and npm (Node.js) is not on this computer. Claude Code needs nothing else.'
const STATUS = (claude: Json, ready = false): Json => ({
  ready, ready_providers: [], providers: { claude, codex: provider({ label: 'Codex', how: 'npm', can_install: false, blocker: NO_NPM }) },
})
const EMPTY = STATUS(provider({}))
const job = (state: string, steps: Json[], extra: Record<string, Json> = {}): Json => ({
  id: 'j1', provider: 'claude', label: 'Claude Code', state, reason: '', steps, log: [], started_at: 1, ...extra,
})
const step = (id: string, label: string, state: string, extra: Record<string, Json> = {}): Json => ({ id, label, state, detail: '', ...extra })

let net: Harness | null = null
let unboot: (() => void) | null = null
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  net?.restore()
  unboot?.()
  net = unboot = null
})
function Here(): JSX.Element {
  const l = useLocation()
  return <span data-testid="where">{l.pathname + l.search}</span>
}

describe('which pages ask', () => {
  it('asks only where a chat or a project starts', () => {
    for (const ok of ['/project/p1', '/team/d1', '/raw', '/chat/s1', '/new']) expect(CHAT_ROUTE.test(ok), ok).toBe(true)
    for (const no of ['/', '/settings', '/library', '/projects', '/chatty', '/attention']) expect(CHAT_ROUTE.test(no), no).toBe(false)
  })
  it('links to the group, with the provider when one is named', () => {
    expect(SETUP_LINK()).toBe('/settings?group=setup')
    expect(SETUP_LINK('claude')).toBe('/settings?group=setup&install=claude')
  })
  it('reads a status without trusting what is missing', () => {
    const s = mapSetup({ providers: { claude: { label: 'Claude Code' } } })
    expect(s.ready).toBe(false)
    expect(s.providers).toHaveLength(1)
    expect(s.providers[0]).toMatchObject({ installed: false, signedIn: false, canInstall: false })
  })
})

describe('the question when a chat has no model', () => {
  const open = (path: string, table: Record<string, Json>) => {
    unboot = bootServed()
    net = routeFetch(table)
    render(
      <MemoryRouter initialEntries={[path]}>
        <CliSetupGate />
        <Routes>
          <Route path="*" element={<Here />} />
        </Routes>
      </MemoryRouter>,
    )
  }

  it('asks on a chat page, and Yes goes to the group and names the install to start', async () => {
    open('/project/p1', { 'GET /api/connectors/setup?refresh=true': EMPTY })
    const dlg = await screen.findByRole('dialog', { name: GATE_TITLE })
    expect(within(dlg).getByText(/neither is set up on this computer/)).toBeTruthy()
    expect(within(dlg).queryByRole('button', { name: /Download Codex/ })).toBeNull() // it cannot install here: not offered
    fireEvent.click(within(dlg).getByRole('button', { name: 'Download Claude Code' }))
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/settings?group=setup&install=claude'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('"Not now" closes it and stays on the page', async () => {
    open('/raw', { 'GET /api/connectors/setup?refresh=true': EMPTY })
    fireEvent.click(await screen.findByRole('button', { name: 'Not now' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByTestId('where').textContent).toBe('/raw')
  })

  it('says nothing when a model is ready, on other pages, or when the read fails', async () => {
    open('/chat/s1', { 'GET /api/connectors/setup?refresh=true': { ...(EMPTY as object), ready: true } })
    await waitFor(() => expect(net?.calls().length).toBe(1))
    expect(screen.queryByRole('dialog')).toBeNull()
    cleanup()
    net?.restore()
    open('/library', {})
    expect(net?.calls().length).toBe(0)
    cleanup()
    net?.restore()
    open('/team/d1', { 'GET /api/connectors/setup?refresh=true': () => new Response('no', { status: 500 }) as unknown as Json })
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('offers to sign in when a model is installed but signed out', async () => {
    open('/project/p1', { 'GET /api/connectors/setup?refresh=true': STATUS(provider({ installed: true, path: '/x/claude' }))})
    const dlg = await screen.findByRole('dialog', { name: GATE_TITLE })
    fireEvent.click(within(dlg).getByRole('button', { name: 'Sign in to Claude Code' }))
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/settings?group=setup&install=claude'))
  })

  it('stays quiet while an install is already running', async () => {
    open('/project/p1', { 'GET /api/connectors/setup?refresh=true': STATUS(provider({ job: job('running', [step('download', 'Download', 'running')]) }))})
    await waitFor(() => expect(net?.calls().length).toBe(1))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('Settings > Set up a model', () => {
  const mount = (search: string, table: Record<string, Json>) => {
    unboot = bootServed()
    net = routeFetch(table)
    render(
      <MemoryRouter initialEntries={[`/settings${search}`]}>
        <SetupGroup />
        <Here />
      </MemoryRouter>,
    )
  }

  it('shows each model with its state and the reason one cannot be installed', async () => {
    mount('?group=setup', { 'GET /api/connectors/setup?refresh=true': EMPTY })
    expect(await screen.findAllByText('Not installed')).toHaveLength(2)
    expect(screen.getByText(/npm \(Node.js\) is not on this computer/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Download and set up Claude Code' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Download and set up Codex/ })).toBeNull()
  })

  it('starts the install named in the link once, drops it from the address, and shows each step', async () => {
    const running = job('running', [
      step('download', 'Download', 'done'),
      step('install', 'Install', 'running'),
      step('locate', 'Connect to Sutra Pro', 'pending'),
      step('sign_in', 'Sign in', 'pending'),
      step('verify', 'Check that it runs', 'pending'),
    ])
    mount('?group=setup&install=claude', {
      'GET /api/connectors/setup?refresh=true': EMPTY,
      'POST /api/connectors/setup/claude/install': running,
      'GET /api/connectors/setup': STATUS(provider({ job: running })), // the poll while a job runs
    })
    const card = await screen.findByRole('group', { name: 'Claude Code setup' })
    expect(within(card).getByText('Install').closest('li')?.getAttribute('data-state')).toBe('running')
    expect(within(card).getByText('Download').closest('li')?.getAttribute('data-state')).toBe('done')
    expect(net?.calls().filter((c) => c.method === 'POST')).toHaveLength(1)
    expect(screen.getByTestId('where').textContent).toBe('/settings?group=setup')
    expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Setting up…' })).toBeTruthy()
  })

  it('says why a failed install failed and offers Try again', async () => {
    const failed = job('failed', [step('download', 'Download', 'failed')], { reason: 'Could not download it: offline. Check the internet connection and try again.' })
    mount('?group=setup', { 'GET /api/connectors/setup?refresh=true': STATUS(provider({ job: failed }))})
    expect((await screen.findByRole('alert')).textContent).toContain('Could not download it: offline')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  })

  it('shows a ready model as ready, with nothing to press', async () => {
    mount('?group=setup', { 'GET /api/connectors/setup?refresh=true': STATUS(provider({ installed: true, signed_in: true, path: '/x/claude' }), true) })
    expect(await screen.findByText('Ready')).toBeTruthy()
    expect(screen.getByText('Found at /x/claude')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Download and set up/ })).toBeNull()
  })

  it('survives a failed poll, and after four gives up and offers to look again', async () => {
    const running = job('running', [step('download', 'Download', 'running')])
    let polls = 0
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    mount('?group=setup', {
      'GET /api/connectors/setup?refresh=true': STATUS(provider({ job: running })),
      'GET /api/connectors/setup': () => {
        polls += 1
        return new Response('x', { status: 500 }) as unknown as Json
      },
    })
    expect(await screen.findByRole('group', { name: 'Claude Code setup' })).toBeTruthy()
    for (let i = 0; i < 5; i++) await act(async () => void (await vi.advanceTimersByTimeAsync(1600)))
    vi.useRealTimers()
    await waitFor(() => expect(screen.getByText(/Lost track of the install/)).toBeTruthy())
    expect(polls).toBe(4)
    expect(screen.getAllByRole('button', { name: 'Check again' }).length).toBeGreaterThan(0)
  })
})
