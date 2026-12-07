/** A new project is its own world: the first request NAMES the team that was just made (`team_id`), so the server plans it inside that team
 *  and never in an older one. Served path (`bootServed`, the real config and client), `fetch` answered by exact `METHOD /path?query` keys,
 *  every URL the page asks for in the table (an unmatched one fails the test).
 *
 *  The id comes from what POST /api/teams ANSWERED (`pulse-2` here, not the slug of the name), and the same builder serves the form, Asha's
 *  conversation and a folder dropped on Start. Nothing here spends a model call: the network is a table.
 *
 *  Each `mutation:` comment says what to break to see the test go red. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HashRouter } from 'react-router-dom'
import { bootServed, errorEnvelope, routeFetch, type Call, type Harness, type RouteTable } from '../test/liveHarness'

const CLIENT_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
/** The team the server made: its id is NOT the slug of the name, so a body that guessed it would be wrong. */
const MADE = { team: { id: 'pulse-2', name: 'Pulse', purpose: '', node_status: 'idle', functions: [] }, folder: '~/Documents/Sutra Pro/Pulse', access: 'edit' }
const MADE_CAFE = { team: { id: 'cafe-site-2', name: 'cafe-site', purpose: '', node_status: 'idle', functions: [] }, folder: '/Users/me/cafe-site', access: 'edit' }
const ACCEPTED = { message_id: 41, turn: 'started', duplicate: false, client_id: CLIENT_ID }

let net: Harness
let unboot: () => void

function table(extra: RouteTable = {}): RouteTable {
  return {
    'GET /api/engine/settings': { output_types: [], effective: { usd_budget: 20 } },
    'GET /api/engine/settings?dept=pulse-2': { effective: { usd_budget: 20, send_mode: 'dry-run', decide_for_me: false } },
    'GET /api/engine/settings?dept=cafe-site-2': { effective: { usd_budget: 20, send_mode: 'dry-run', decide_for_me: false } },
    'POST /api/teams': MADE,
    'POST /api/projects': ACCEPTED,
    [`GET /api/projects?client_id=${CLIENT_ID}`]: [],
    'GET /api/chats/cs_org/messages?after=40&limit=200': { messages: [], next_after: 40 },
    ...extra,
  }
}

/** The page as the served app mounts it: the real boot block, a fresh module graph, the hash router on `hash`. */
async function open(hash = '#/new', style: 'form' | 'conversation' = 'form'): Promise<void> {
  window.location.hash = hash
  unboot = bootServed()
  vi.resetModules()
  const { setNewProjectStyle } = await import('../screens/new/newProjectStyle')
  setNewProjectStyle(style)
  const { NewProjectScreen } = await import('../screens/NewProjectScreen')
  render(
    <HashRouter>
      <NewProjectScreen />
    </HashRouter>,
  )
}

const posts = (): Call[] => net.calls().filter((c) => c.method === 'POST')
const nameBox = (): HTMLElement => screen.getByRole('textbox', { name: 'Project name' })
const briefBox = (): HTMLElement => screen.getByRole('textbox', { name: 'What should we make first?' })

beforeEach(() => {
  vi.spyOn(crypto, 'randomUUID').mockReturnValue(CLIENT_ID)
})
afterEach(async () => {
  const stray = net.unmatched()
  net.restore()
  unboot()
  vi.restoreAllMocks()
  const { setNewProjectStyle } = await import('../screens/new/newProjectStyle')
  setNewProjectStyle('form')
  window.location.hash = ''
  expect(stray).toEqual([])
})

describe('the first request names the team that was just made', () => {
  // mutation: drop `team_id: teamId` from startBody (api/newProject.ts) -> the body has no team_id and this fails
  // mutation: send the slug of the typed name instead of `made.id` (useNewProject.ts) -> `pulse` is not `pulse-2`
  it('the form: POST /api/teams, then POST /api/projects with team_id = the id that answer carried', async () => {
    net = routeFetch(table())
    await open()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.change(briefBox(), { target: { value: 'A landing page for the cafe' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))
    expect(await screen.findByText('Project made')).toBeInTheDocument()

    expect(posts()).toEqual([
      { method: 'POST', url: '/api/teams', body: { name: 'Pulse' } },
      { method: 'POST', url: '/api/projects', body: { client_id: CLIENT_ID, text: 'A landing page for the cafe', team_id: 'pulse-2' } },
    ])
  })

  // mutation: build the first request before POST /api/teams has answered (as it was) -> there is no id to name, the body lacks team_id
  it('the team is made first, and the request is sent only after it', async () => {
    net = routeFetch(table())
    await open()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.change(briefBox(), { target: { value: 'A landing page' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))
    expect(await screen.findByText('Project made')).toBeInTheDocument()
    expect(net.calls().map((c) => `${c.method} ${c.url}`).filter((k) => k.startsWith('POST'))).toEqual(['POST /api/teams', 'POST /api/projects'])
  })

  // mutation: send usd_budget always (null) -> the body gains `usd_budget`; or drop it when set -> the 12.5 is missing
  it('the dollars of the Budget chip ride along only when the owner set an amount', async () => {
    net = routeFetch(table())
    await open()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.change(briefBox(), { target: { value: 'A landing page' } })
    fireEvent.click(await screen.findByRole('button', { name: '$20 budget, default, API price' }))
    fireEvent.click(screen.getByRole('button', { name: 'Custom' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Another amount, in dollars' }), { target: { value: '12.50' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))
    expect(await screen.findByText('Project made')).toBeInTheDocument()
    expect(posts()[1]).toEqual({
      method: 'POST',
      url: '/api/projects',
      body: { client_id: CLIENT_ID, text: 'A landing page', team_id: 'pulse-2', usd_budget: 12.5 },
    })
  })

  // mutation: post /api/projects even when no request was written -> a second POST appears
  it('with no first request there is no POST /api/projects at all', async () => {
    net = routeFetch(table())
    await open()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    expect(await screen.findByText('Project made')).toBeInTheDocument()
    expect(posts()).toEqual([{ method: 'POST', url: '/api/teams', body: { name: 'Pulse' } }])
    expect(net.calls().some((c) => c.url.startsWith('/api/projects'))).toBe(false)
  })

  // mutation: build Asha's request by hand without the team (a second builder) -> the body has no team_id
  it('Asha asks the same questions and sends the same request, naming the same team', async () => {
    net = routeFetch(table())
    await open('#/new', 'conversation')
    fireEvent.change(screen.getByRole('textbox', { name: 'Project name' }), { target: { value: 'Pulse' } })
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.click(screen.getByRole('button', { name: /A new folder in Sutra's folder/ }))
    fireEvent.change(screen.getByRole('textbox', { name: 'What should we make first?' }), { target: { value: 'A landing page' } })
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))
    expect(await screen.findByText('Project made')).toBeInTheDocument()
    expect(posts()).toEqual([
      { method: 'POST', url: '/api/teams', body: { name: 'Pulse' } },
      { method: 'POST', url: '/api/projects', body: { client_id: CLIENT_ID, text: 'A landing page', team_id: 'pulse-2' } },
    ])
  })

  // mutation: skip the team_id on the path a dropped folder takes -> the body lacks it
  it('a folder dropped on Start: the project made for the folder is the team its first request names', async () => {
    net = routeFetch(table({ 'POST /api/teams': MADE_CAFE }))
    await open('#/new?folder=%2FUsers%2Fme%2Fcafe-site&name=cafe-site&files=24')
    expect(nameBox()).toHaveValue('cafe-site')
    fireEvent.click(screen.getByRole('button', { name: 'Read and edit' }))
    fireEvent.change(briefBox(), { target: { value: 'Tidy the menu page' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))
    expect(await screen.findByText('Project made')).toBeInTheDocument()
    expect(posts()).toEqual([
      { method: 'POST', url: '/api/teams', body: { name: 'cafe-site', folder: '/Users/me/cafe-site', access: 'edit' } },
      { method: 'POST', url: '/api/projects', body: { client_id: CLIENT_ID, text: 'Tidy the menu page', team_id: 'cafe-site-2' } },
    ])
  })
})

describe('a team the server refuses is a refusal like any other', () => {
  // mutation: map every 404 to the "cannot start a request from this page" sentence (as it was) -> the team's own sentence is lost
  it('a 404 about the team shows the server’s sentence, and the project can still be opened', async () => {
    net = routeFetch(table({ 'POST /api/projects': () => errorEnvelope(404, 'not_found', 'that team was not found') }))
    await open()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.change(briefBox(), { target: { value: 'A landing page' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))
    expect(await screen.findByText('Your first request could not be sent: that team was not found.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open the project' })).toBeEnabled()
  })

  it('a 422 shows the server’s sentence as it is', async () => {
    net = routeFetch(table({ 'POST /api/projects': () => errorEnvelope(422, 'validation', 'team_id is not a team') }))
    await open()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.change(briefBox(), { target: { value: 'A landing page' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))
    expect(await screen.findByText('Your first request could not be sent: team_id is not a team.')).toBeInTheDocument()
  })

  // mutation: show the server's bare sentence for the route guard too -> "that was not found" is not what the owner reads
  it('the route being off (the guard’s own bare 404) still says this version cannot start a request here', async () => {
    net = routeFetch(table({ 'POST /api/projects': () => errorEnvelope(404, 'not_found', 'that was not found') }))
    await open()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.change(briefBox(), { target: { value: 'A landing page' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))
    expect(await screen.findByText('Your first request could not be sent: This version of Sutra Pro cannot start a request from this page.')).toBeInTheDocument()
  })

  it('the retry sends the same request again with the same client_id and the same team', async () => {
    let tries = 0
    net = routeFetch(
      table({
        'POST /api/projects': () => {
          tries += 1
          return tries === 1 ? errorEnvelope(503, 'provider_unavailable', 'No provider is ready.') : { ...ACCEPTED, duplicate: false }
        },
      }),
    )
    await open()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.change(briefBox(), { target: { value: 'A landing page' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(posts().filter((c) => c.url === '/api/projects')).toHaveLength(2))
    const [first, second] = posts().filter((c) => c.url === '/api/projects')
    expect(second.body).toEqual(first.body)
    expect(second.body).toEqual({ client_id: CLIENT_ID, text: 'A landing page', team_id: 'pulse-2' })
  })
})
