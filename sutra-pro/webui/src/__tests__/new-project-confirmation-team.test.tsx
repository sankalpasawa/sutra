/** A new project is its own world: the first request goes to the team that was just made (POST /api/say?dept=<team>), so it runs as that
 *  team's task and never in an older one. Multi-team plans were removed: there is no POST /api/projects and no plan; the request is a
 *  message to the team, as on Start. Served path (`bootServed`, the real config and client), `fetch` answered by exact `METHOD /path?query`
 *  keys, every URL the page asks for in the table (an unmatched one fails the test).
 *
 *  The id comes from what POST /api/teams ANSWERED (`pulse-2` here, not the slug of the name), and the same hook serves the form, Asha's
 *  conversation and a folder dropped on Start. Nothing here spends a model call: the network is a table.
 *
 *  Each `mutation:` comment says what to break to see the test go red. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HashRouter } from 'react-router-dom'
import { bootServed, errorEnvelope, routeFetch, type Call, type Harness, type RouteTable } from '../test/liveHarness'

/** The team the server made: its id is NOT the slug of the name, so a URL that guessed it would be wrong. */
const MADE = { team: { id: 'pulse-2', name: 'Pulse', purpose: '', node_status: 'idle', functions: [] }, folder: '~/Documents/Sutra Pro/Pulse', access: 'edit' }
const MADE_CAFE = { team: { id: 'cafe-site-2', name: 'cafe-site', purpose: '', node_status: 'idle', functions: [] }, folder: '/Users/me/cafe-site', access: 'edit' }
const SAY = 'POST /api/say?dept=pulse-2'

let net: Harness
let unboot: () => void

function table(extra: RouteTable = {}): RouteTable {
  return {
    'GET /api/engine/settings': { output_types: [], effective: { usd_budget: 20 } },
    'GET /api/engine/settings?dept=pulse-2': { effective: { usd_budget: 20, send_mode: 'dry-run', decide_for_me: false } },
    'GET /api/engine/settings?dept=cafe-site-2': { effective: { usd_budget: 20, send_mode: 'dry-run', decide_for_me: false } },
    'POST /api/teams': MADE,
    [SAY]: { ok: true },
    'POST /api/say?dept=cafe-site-2': { ok: true },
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

describe('the first request goes to the team that was just made', () => {
  // mutation: send the slug of the typed name instead of `made.id` (useNewProject.ts) -> `pulse` is not `pulse-2`
  it('the form: POST /api/teams, then POST /api/say?dept= the id that answer carried, with the request as written', async () => {
    net = routeFetch(table())
    await open()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.change(briefBox(), { target: { value: 'A landing page for the cafe' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))
    expect(await screen.findByText('Project made')).toBeInTheDocument()

    expect(posts()).toEqual([
      { method: 'POST', url: '/api/teams', body: { name: 'Pulse' } },
      { method: 'POST', url: '/api/say?dept=pulse-2', body: { text: 'A landing page for the cafe' } },
    ])
    expect(net.calls().some((c) => c.url.startsWith('/api/projects'))).toBe(false)
  })

  // mutation: send the first request before POST /api/teams has answered -> there is no id to send it to
  it('the team is made first, and the request is sent only after it', async () => {
    net = routeFetch(table())
    await open()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.change(briefBox(), { target: { value: 'A landing page' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))
    expect(await screen.findByText('Project made')).toBeInTheDocument()
    expect(net.calls().map((c) => `${c.method} ${c.url}`).filter((k) => k.startsWith('POST'))).toEqual(['POST /api/teams', SAY])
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
    expect(posts()[1]).toEqual({ method: 'POST', url: '/api/say?dept=pulse-2', body: { text: 'A landing page', usd_budget: 12.5 } })
  })

  // mutation: send a request even when none was written -> a second POST appears
  it('with no first request only the team is made', async () => {
    net = routeFetch(table())
    await open()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    expect(await screen.findByText('Project made')).toBeInTheDocument()
    expect(posts()).toEqual([{ method: 'POST', url: '/api/teams', body: { name: 'Pulse' } }])
  })

  // mutation: send Asha's request somewhere else (a second path) -> the second POST is not /api/say?dept=pulse-2
  it('Asha asks the same questions and sends the same request to the same team', async () => {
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
      { method: 'POST', url: '/api/say?dept=pulse-2', body: { text: 'A landing page' } },
    ])
  })

  // mutation: send a dropped folder's request to the slug of its name -> `cafe-site` is not `cafe-site-2`
  it('a folder dropped on Start: the project made for the folder is the team its first request goes to', async () => {
    net = routeFetch(table({ 'POST /api/teams': MADE_CAFE }))
    await open('#/new?folder=%2FUsers%2Fme%2Fcafe-site&name=cafe-site&files=24')
    expect(nameBox()).toHaveValue('cafe-site')
    fireEvent.click(screen.getByRole('button', { name: 'Read and edit' }))
    fireEvent.change(briefBox(), { target: { value: 'Tidy the menu page' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))
    expect(await screen.findByText('Project made')).toBeInTheDocument()
    expect(posts()).toEqual([
      { method: 'POST', url: '/api/teams', body: { name: 'cafe-site', folder: '/Users/me/cafe-site', access: 'edit' } },
      { method: 'POST', url: '/api/say?dept=cafe-site-2', body: { text: 'Tidy the menu page' } },
    ])
  })
})

describe('a refusal of the first request shows the server’s sentence', () => {
  // mutation: replace the server's sentence with a generic one -> "that team was not found" is lost
  it('a 404 about the team shows the server’s sentence, and the project can still be opened', async () => {
    net = routeFetch(table({ [SAY]: () => errorEnvelope(404, 'not_found', 'that team was not found') }))
    await open()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.change(briefBox(), { target: { value: 'A landing page' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))
    expect(await screen.findByText('Your first request could not be sent: that team was not found.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open the project' })).toBeEnabled()
  })

  it('a 422 shows the server’s sentence as it is', async () => {
    net = routeFetch(table({ [SAY]: () => errorEnvelope(422, 'validation', 'text is empty') }))
    await open()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.change(briefBox(), { target: { value: 'A landing page' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))
    expect(await screen.findByText('Your first request could not be sent: text is empty.')).toBeInTheDocument()
  })

  // mutation: change the request on the retry (or send it to another team) -> the two bodies or URLs differ
  it('the retry sends the same request again to the same team', async () => {
    let tries = 0
    net = routeFetch(
      table({
        [SAY]: () => {
          tries += 1
          return tries === 1 ? errorEnvelope(503, 'provider_unavailable', 'No provider is ready.') : { ok: true }
        },
      }),
    )
    await open()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.change(briefBox(), { target: { value: 'A landing page' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(posts().filter((c) => c.url.startsWith('/api/say'))).toHaveLength(2))
    const [first, second] = posts().filter((c) => c.url.startsWith('/api/say'))
    expect(second).toEqual(first)
    expect(second.body).toEqual({ text: 'A landing page' })
    expect(await screen.findByText('Got it. Pulse has started on your request. Its page shows the work as it happens.')).toBeInTheDocument()
  })
})
