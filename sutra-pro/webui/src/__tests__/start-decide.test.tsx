/** Decide for me on the Start composer (S02-DECIDE): the switch beside the budget reads the engine's value, a click keeps it where the team switch keeps
 *  it (POST /api/settings?dept) or, with no project, as the owner's default (PUT /api/engine/settings). Multi-team plans were removed, so Start sends no
 *  brief to the org chat any more: a brief needs a picked project, and the team's saved switch is what its run reads. Every request is by exact method, path, query and body; the stub stands in for the server, so no run starts and no quota is spent. */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { StartScreen } from '../screens/StartScreen'
import { decideBody, decideOf } from '../api/startDecide'
import { createProject } from '../api/live'
import { sendOrgMessage } from '../api/orgChat'
import { routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'
import { startReads } from '../test/startKit'

let net: Harness
afterEach(() => {
  const stray = net?.unmatched() ?? []
  net?.restore()
  expect(stray).toEqual([])
})

const CLIENT_ID = expect.stringMatching(/^[A-Za-z0-9_-]{8,64}$/)
const GLOBAL = 'GET /api/engine/settings'
const settings = (decide: boolean) => ({ output_types: [], effective: { output: 'auto', usd_budget: 20, decide_for_me: decide } })

async function mount(over: RouteTable = {}): Promise<void> {
  net = routeFetch(startReads(over))
  render(
    <MemoryRouter>
      <StartScreen />
    </MemoryRouter>,
  )
  await screen.findByRole('switch', { name: 'Decide for me' })
}
const posts = () => net.calls().filter((c) => c.method !== 'GET')
/** Pick "Landing page" from the heading's menu once the team list is in (the pick the owner makes; the team list store is shared by the tests of this file). */
async function pickLanding(): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: /pick a project/i }))
  fireEvent.click(within(screen.getByRole('menu', { name: /where this goes/i })).getByRole('menuitemradio', { name: 'Landing page' }))
  await screen.findByRole('button', { name: 'Landing page' })
}
const brief = (text: string): void => {
  fireEvent.change(screen.getByRole('textbox', { name: /describe what to make/i }), { target: { value: text } })
  fireEvent.click(screen.getByRole('button', { name: 'Start' }))
}

describe('the Decide for me pure parts', () => {
  it('reads only `true` as on, and sends the key only when on', () => {
    expect(decideOf({ decide_for_me: true })).toBe(true)
    expect(decideOf({ decide_for_me: 'true' })).toBe(false)
    expect(decideOf({})).toBe(false)
    expect(decideOf(undefined)).toBe(false)
    expect(decideBody(true)).toEqual({ decide_for_me: true })
    expect(decideBody(false)).toEqual({})
    expect(decideBody(null)).toEqual({})
  })

  it('puts the key on both org routes only when asked', () => {
    const seen: Array<{ url: string; body: unknown }> = []
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      seen.push({ url, body: JSON.parse(String(init.body)) })
      return Promise.resolve(new Response('{}', { status: 202, headers: { 'Content-Type': 'application/json' } }))
    })
    return Promise.all([createProject('a', null, true), createProject('b'), sendOrgMessage('c', [], null, null, true), sendOrgMessage('d')]).then(() => {
      vi.unstubAllGlobals()
      expect(seen.map((s) => [s.url, s.body])).toEqual([
        ['/api/projects', { client_id: CLIENT_ID, text: 'a', decide_for_me: true }],
        ['/api/projects', { client_id: CLIENT_ID, text: 'b' }],
        ['/api/chats/cs_org/messages', { text: 'c', decide_for_me: true }],
        ['/api/chats/cs_org/messages', { text: 'd' }],
      ])
    })
  })
})

describe('the Decide for me switch on Start', () => {
  // mutation: in DecideForMe read `decideOf` as always false (`fetchDecideDefault` returns false) -> an engine that says on is shown off and this goes red
  it('shows what the engine says: on when the owner default is on, off when it is not', async () => {
    await mount({ [GLOBAL]: settings(true) })
    expect(screen.getByRole('switch', { name: 'Decide for me' })).toHaveAttribute('aria-checked', 'true')
  })

  it('is off for an engine that does not mention it, and says what it does and does not do', async () => {
    await mount()
    const sw = screen.getByRole('switch', { name: 'Decide for me' })
    expect(sw).toHaveAttribute('aria-checked', 'false')
    expect(sw).toHaveAttribute('title', 'The team picks the suggested answer and keeps going. Money and approvals still come to you.')
    expect(posts()).toEqual([]) // reading it writes nothing
  })

  // mutation: make saveDecideDefault('') send {set: {decide_for_me: false}} (or a different route) -> the exact PUT is not seen and this goes red
  it('keeps the owner default with no project picked: PUT /api/engine/settings, and a brief with no project is not sent', async () => {
    await mount({ 'PUT /api/engine/settings': settings(true) })
    fireEvent.click(screen.getByRole('switch', { name: 'Decide for me' }))
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Decide for me' })).toHaveAttribute('aria-checked', 'true'))
    expect(posts()).toEqual([{ method: 'PUT', url: '/api/engine/settings', body: { set: { decide_for_me: true }, unset: [] } }])
    brief('a cafe site')
    expect(await screen.findByText('Pick a project for this request, or make a New project.')).toBeInTheDocument()
    expect(posts()).toHaveLength(1)
  })

  // mutation: make a refused save keep the new value (drop `setOn(!next)`) -> the switch says on while the engine says off and this goes red
  it('puts the old value back, and says why, when the engine refuses', async () => {
    await mount({ 'PUT /api/engine/settings': () => new Response(JSON.stringify({ error: { code: 'bad', message: 'no' } }), { status: 422, headers: { 'Content-Type': 'application/json' } }) })
    fireEvent.click(screen.getByRole('switch', { name: 'Decide for me' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The setting did not change. Try again.')
    expect(screen.getByRole('switch', { name: 'Decide for me' })).toHaveAttribute('aria-checked', 'false')
  })
})

describe('the Decide for me switch for a picked project', () => {
  const TEAM = 'GET /api/engine/settings?dept=landing'
  const picked = (decide: boolean): RouteTable => ({
    'GET /api/departments': [{ id: 'landing', name: 'Landing page', node_status: 'idle' }],
    'PUT /api/teams/last': { dept: 'landing' },
    [TEAM]: { ...settings(decide), next_run: { output: 'auto' } },
  })

  // mutation: make saveDecideDefault ignore `dept` (always PUT /api/engine/settings) -> the team's own switch is not written and this goes red
  it("is the team's own switch: read from its settings, kept with POST /api/settings?dept, and a brief for it carries no key", async () => {
    await mount({ ...picked(false), 'POST /api/settings?dept=landing': { ok: true, decide_for_me: true }, 'POST /api/say?dept=landing': { ok: true } })
    await pickLanding()
    await waitFor(() => expect(net.calls().filter((c) => c.url === '/api/engine/settings?dept=landing').length).toBeGreaterThan(0))
    fireEvent.click(await screen.findByRole('switch', { name: 'Decide for me' }))
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Decide for me' })).toHaveAttribute('aria-checked', 'true'))
    expect(posts().filter((c) => c.url !== '/api/teams/last')).toEqual([{ method: 'POST', url: '/api/settings?dept=landing', body: { decide_for_me: true } }])
    brief('ship it')
    await waitFor(() => expect(posts().filter((c) => c.url !== '/api/teams/last')).toHaveLength(2))
    // POST /api/say?dept takes no such key: the team's saved switch is what its run reads
    expect(posts().filter((c) => c.url !== '/api/teams/last')[1]).toEqual({ method: 'POST', url: '/api/say?dept=landing', body: { text: 'ship it' } })
  })

  it('reads the picked project, not the owner default', async () => {
    await mount({ ...picked(true), [GLOBAL]: settings(false) })
    await pickLanding()
    await waitFor(() => expect(within(document.body).getByRole('switch', { name: 'Decide for me' })).toHaveAttribute('aria-checked', 'true'))
  })
})
