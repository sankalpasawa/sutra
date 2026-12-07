/** "Open the project" in the confirmation of a new project: it opens THIS project, and never a generic or a foreign page.
 *
 *    - a first request was sent: the button waits (a real `disabled`, with the reason beside it) until GET /api/projects?client_id=<its own>
 *      finds the project of THIS request; then it opens `#/project/<prj>`;
 *    - no project is coming (no first request, one held back, one refused): it is enabled at once and opens the team's own page `#/team/<id>`,
 *      never `#/agent-org`;
 *    - "See it in Agent Org" lands on what `agentOrgRoute` builds, the team's node.
 *
 *  Served path (`bootServed`, the real config and client, a fresh module graph), the hash router, so a click is judged by the exact hash it lands on.
 *  `fetch` is answered by exact `METHOD /path?query` keys; an URL that is not in a table fails the test. Nothing here starts a run or a model call.
 *
 *  Each `mutation:` comment says what to break to see the test go red. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HashRouter } from 'react-router-dom'
import { bootServed, errorEnvelope, routeFetch, type Harness, type RouteTable } from '../test/liveHarness'

const CLIENT_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
const THEIRS = 'zzzzzzzz-1111-2222-3333-444444444444'
const TEAM = 'pulse-2'
const MADE = { team: { id: TEAM, name: 'Pulse', purpose: '', node_status: 'idle', functions: [] }, folder: '~/Documents/Sutra Pro/Pulse', access: 'edit' }
const ACCEPTED = { message_id: 41, turn: 'started', duplicate: false, client_id: CLIENT_ID }
const MINE = 'prj_0123456789ab'
const OTHER = 'prj_ffffffffffff'
const OWN_PROJECTS = `GET /api/projects?client_id=${CLIENT_ID}`
const WHY_WAITING = 'Plan is being drafted. This opens the project when it is made.'

let net: Harness
let unboot: () => void

function table(extra: RouteTable = {}): RouteTable {
  return {
    'GET /api/engine/settings': { output_types: [], effective: { usd_budget: 20 } },
    [`GET /api/engine/settings?dept=${TEAM}`]: { effective: { usd_budget: 20, send_mode: 'dry-run', decide_for_me: false } },
    'POST /api/teams': MADE,
    'POST /api/projects': ACCEPTED,
    [OWN_PROJECTS]: [],
    ...extra,
  }
}

/** The page as the served app mounts it: the real boot block, a fresh module graph, the hash router on the New project page. */
async function open(): Promise<void> {
  window.location.hash = '#/new'
  unboot = bootServed()
  vi.resetModules()
  const { NewProjectScreen } = await import('../screens/NewProjectScreen')
  render(
    <HashRouter>
      <NewProjectScreen />
    </HashRouter>,
  )
}

const nameBox = (): HTMLElement => screen.getByRole('textbox', { name: 'Project name' })
const briefBox = (): HTMLElement => screen.getByRole('textbox', { name: 'What should we make first?' })
const openButton = (): HTMLElement => screen.getByRole('button', { name: 'Open the project' })

/** Type a name, and a first request when there is one, press Create, and wait for the confirmation. */
async function create(brief: string): Promise<void> {
  await open()
  fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
  if (brief) fireEvent.change(briefBox(), { target: { value: brief } })
  fireEvent.click(screen.getByRole('button', { name: brief ? 'Create and start' : 'Create project' }))
  expect(await screen.findByText('Project made')).toBeInTheDocument()
}

/** One frame of the invalidation stream, once the confirmation is listening (its effect has opened the shared stream). */
async function emit(type: string, data: unknown): Promise<void> {
  await waitFor(() => expect(net.streams()).toEqual(['/api/events']))
  await act(async () => {
    net.emit(type, data)
  })
}

const projectReads = (): string[] =>
  net
    .calls()
    .filter((c) => c.method === 'GET' && c.url.startsWith('/api/projects'))
    .map((c) => c.url)

beforeEach(() => {
  vi.spyOn(crypto, 'randomUUID').mockReturnValue(CLIENT_ID)
})
afterEach(() => {
  const stray = net.unmatched()
  net.restore()
  unboot()
  vi.restoreAllMocks()
  window.location.hash = ''
  expect(stray).toEqual([])
})

describe('a first request was sent: the button waits for this request’s project', () => {
  // mutation: drop `disabled={waiting}` from the button (Confirmation.tsx) -> it is enabled and the click lands on the team page
  it('is disabled while no project exists, says why, and a click goes nowhere', async () => {
    net = routeFetch(table())
    await create('A landing page for the cafe')
    await waitFor(() => expect(projectReads()).toEqual([`/api/projects?client_id=${CLIENT_ID}`])) // looked, and found none

    expect(openButton()).toBeDisabled()
    expect(openButton()).toHaveAccessibleDescription(WHY_WAITING)
    expect(screen.getByText(WHY_WAITING)).toBeInTheDocument()
    fireEvent.click(openButton())
    expect(window.location.hash).toBe('#/new')
    expect(screen.queryByRole('button', { name: 'See it in Agent Org' })).not.toBeInTheDocument()
  })

  // mutation: key the wait on anything but the project (e.g. `waiting = false`) -> the button is live with an empty list
  it('an empty list from the server keeps it disabled, however many times it is asked', async () => {
    net = routeFetch(table())
    await create('A landing page')
    await waitFor(() => expect(projectReads()).toHaveLength(1))
    await emit('project.updated', { id: 'x' })
    await emit('project.created', { id: 'y' })
    await waitFor(() => expect(projectReads()).toHaveLength(3))
    expect(openButton()).toBeDisabled()
    expect(window.location.hash).toBe('#/new')
  })

  // mutation: navigate(projectRoute(...)) -> teamRoute(...) or the id of the team; or drop the look on `project.created`
  it('the moment the project of this request exists, the button is enabled and opens #/project/<prj>', async () => {
    let made = false
    net = routeFetch(table({ [OWN_PROJECTS]: () => (made ? [{ id: MINE, title: 'Landing page', status: 'planning' }] : []) }))
    await create('A landing page')
    await waitFor(() => expect(projectReads()).toHaveLength(1))
    expect(openButton()).toBeDisabled()

    made = true
    await emit('project.created', { id: MINE })
    await waitFor(() => expect(openButton()).toBeEnabled())
    expect(screen.getByText('The plan is made. This opens the project.')).toBeInTheDocument()
    expect(openButton()).toHaveAccessibleDescription('The plan is made. This opens the project.')
    fireEvent.click(openButton())
    expect(window.location.hash).toBe(`#/project/${MINE}`)
  })

  // mutation: ask GET /api/projects (no client_id) and take the first row, or ask for another request's client_id
  it('a project of ANOTHER request is never taken: only this request’s own client_id is asked', async () => {
    net = routeFetch(
      table({
        'GET /api/projects': [{ id: OTHER, title: 'Someone else', status: 'running' }],
        [`GET /api/projects?client_id=${THEIRS}`]: [{ id: OTHER, title: 'Someone else', status: 'running' }],
      }),
    )
    await create('A landing page')
    await waitFor(() => expect(projectReads()).toHaveLength(1))
    await emit('project.created', { id: OTHER })
    await emit('project.updated', { id: OTHER })
    await waitFor(() => expect(projectReads()).toHaveLength(3))

    expect([...new Set(projectReads())]).toEqual([`/api/projects?client_id=${CLIENT_ID}`])
    expect(openButton()).toBeDisabled()
    expect(window.location.hash).toBe('#/new')
  })

  // mutation: navigate('/agent-org') by hand, or agentOrgRoute() without the node
  it('"See it in Agent Org" lands on exactly what agentOrgRoute builds: the team’s own node', async () => {
    net = routeFetch(table({ [OWN_PROJECTS]: [{ id: MINE, title: 'Landing page', status: 'planning' }] }))
    await create('A landing page')
    await waitFor(() => expect(openButton()).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'See it in Agent Org' }))
    expect(window.location.hash).toBe(`#/agent-org?node=${TEAM}`)
  })
})

describe('no project is coming: the button opens the team’s own page at once, never a generic one', () => {
  // mutation: navigate to Agent Org (the old onOrg) when no project is known -> the hash is #/agent-org
  it('no first request was written', async () => {
    net = routeFetch(table())
    await create('')
    expect(openButton()).toBeEnabled()
    expect(screen.queryByText(WHY_WAITING)).not.toBeInTheDocument()
    fireEvent.click(openButton())
    expect(window.location.hash).toBe(`#/team/${TEAM}`)
    expect(net.calls().filter((c) => c.method === 'POST').map((c) => c.url)).toEqual(['/api/teams'])
  })

  // mutation: wait for a project even when the request was held back (`waiting = !result.projectId`) -> it stays disabled for ever
  it('the request was held back because a file could not be added', async () => {
    net = routeFetch(
      table({ [`POST /api/teams/${TEAM}/files`]: () => errorEnvelope(422, 'validation', 'notes.docx could not be read as a Word file') }),
    )
    await open()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.change(briefBox(), { target: { value: 'A landing page' } })
    const files = document.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(files, { target: { files: [new File(['a,b'], 'notes.docx')] } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))

    expect(await screen.findByRole('button', { name: 'Send it anyway' })).toBeInTheDocument()
    expect(openButton()).toBeEnabled()
    fireEvent.click(openButton())
    expect(window.location.hash).toBe(`#/team/${TEAM}`)
    expect(net.calls().some((c) => c.method === 'POST' && c.url === '/api/projects')).toBe(false)
  })

  // mutation: only the held case opens the team; the refused one still waits
  it('the request was refused', async () => {
    net = routeFetch(table({ 'POST /api/projects': () => errorEnvelope(503, 'provider_unavailable', 'No provider is ready. Sign in to one in Settings.') }))
    await create('A landing page')
    expect(await screen.findByText('Your first request could not be sent: No provider is ready. Sign in to one in Settings.')).toBeInTheDocument()
    expect(openButton()).toBeEnabled()
    fireEvent.click(openButton())
    expect(window.location.hash).toBe(`#/team/${TEAM}`)
    expect(projectReads()).toEqual([]) // nothing was sent, so there is no project to look for
  })
})
