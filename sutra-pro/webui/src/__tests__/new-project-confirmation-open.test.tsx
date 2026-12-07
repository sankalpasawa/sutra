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
import { PLAN_WAIT_MS } from '../api/newProject'
import { bootServed, errorEnvelope, routeFetch, type Harness, type RouteTable } from '../test/liveHarness'

const CLIENT_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
const THEIRS = 'zzzzzzzz-1111-2222-3333-444444444444'
const TEAM = 'pulse-2'
const MADE = { team: { id: TEAM, name: 'Pulse', purpose: '', node_status: 'idle', functions: [] }, folder: '~/Documents/Sutra Pro/Pulse', access: 'edit' }
const ACCEPTED = { message_id: 41, turn: 'started', duplicate: false, client_id: CLIENT_ID }
const MINE = 'prj_0123456789ab'
const OTHER = 'prj_ffffffffffff'
const OWN_PROJECTS = `GET /api/projects?client_id=${CLIENT_ID}`
/** The owner's line of the request (message 41) and what follows it in the org chat: the page asks whether the plan could be made. */
const LINE = 'GET /api/chats/cs_org/messages?after=40&limit=200'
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
    [LINE]: { messages: [], next_after: 40 },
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
    // nothing moves when it turns live: the button keeps its words and the line under the row keeps its place
    const label = openButton().textContent
    const line = document.getElementById('npf-open-why')
    expect(label).toBe('Open the project')
    expect(line).not.toBeNull()

    made = true
    await emit('project.created', { id: MINE })
    await waitFor(() => expect(openButton()).toBeEnabled())
    expect(openButton().textContent).toBe(label)
    expect(document.getElementById('npf-open-why')).toBe(line)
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

/* ---------------- a plan that ends without a project never leaves the button waiting for ever ---------------- */

/** The owner's line of the first request (message 41) and the lines after it, as GET /api/chats/cs_org/messages?after=40 answers them. */
const owner = (state: 'pending' | 'ok' | 'error'): Record<string, unknown> => ({
  id: 41,
  session_id: 'cs_org',
  role: 'user',
  who: 'user',
  kind: 'text',
  state,
  text: 'A landing page',
})
const agentError = (text: string): Record<string, unknown> => ({ id: 42, session_id: 'cs_org', role: 'agent', who: 'sutra', kind: 'error', state: 'ok', text })
const pageOf = (...messages: Array<Record<string, unknown>>): { messages: Array<Record<string, unknown>>; next_after: number } => ({
  messages,
  next_after: messages.length ? 42 : 40,
})
const chatReads = (): number => net.calls().filter((c) => c.url.startsWith('/api/chats/cs_org/messages')).length

describe('the plan ends without a project: the server says so, and the button opens the team page', () => {
  const WHY = 'No provider is ready. Sign in to one in Settings'

  // mutation: skip the read of the owner's line (drop `lookPlan()` in useNewProject.ts) -> the button stays disabled for ever
  it('the owner’s line of this request is `error` on the first read: the sentence is the server’s, and the click lands on the team page', async () => {
    net = routeFetch(table({ [LINE]: pageOf(owner('error'), agentError(WHY)) }))
    await create('A landing page')

    expect(await screen.findByText(`The plan could not be made: ${WHY}.`)).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(`The plan could not be made: ${WHY}.`)
    expect(screen.queryByText(/is being drafted/)).not.toBeInTheDocument()
    expect(openButton()).toBeEnabled()
    expect(openButton()).toHaveAccessibleDescription('No project was made, so this opens the team page.')
    fireEvent.click(openButton())
    expect(window.location.hash).toBe(`#/team/${TEAM}`)
    expect(window.location.hash).not.toContain('agent-org')
  })

  // mutation: do not re-read on `chat.message` (drop the `chat` topic) -> a failure that comes later is never noticed
  it('a failure that comes after the first read is noticed on the chat’s own frame, and only on the org chat’s', async () => {
    let state: 'pending' | 'error' = 'pending'
    net = routeFetch(table({ [LINE]: () => (state === 'pending' ? pageOf(owner('pending')) : pageOf(owner('error'), agentError(WHY))) }))
    await create('A landing page')
    await waitFor(() => expect(chatReads()).toBe(1))
    expect(openButton()).toBeDisabled()

    // a frame of another chat is not about this request: nothing is read
    state = 'error'
    await emit('chat.message', { session_id: 'cs_pulse', message: { id: 9, state: 'ok' } })
    expect(chatReads()).toBe(1)
    expect(openButton()).toBeDisabled()

    await emit('chat.message', { session_id: 'cs_org', message: owner('error') })
    await waitFor(() => expect(openButton()).toBeEnabled())
    expect(chatReads()).toBe(2)
    expect(screen.getByText(`The plan could not be made: ${WHY}.`)).toBeInTheDocument()
  })

  // mutation: take any owner line in the page that is `error` (not only this request's) -> another request's failure enables the button
  it('another request that failed in the same chat is not this plan: the button keeps waiting', async () => {
    const theirs = { ...owner('error'), id: 43 }
    net = routeFetch(table({ [LINE]: pageOf(owner('pending'), theirs, { ...agentError('Theirs failed'), id: 44 }) }))
    await create('A landing page')
    await waitFor(() => expect(chatReads()).toBe(1))
    await emit('chat.message', { session_id: 'cs_org', message: theirs })
    await waitFor(() => expect(chatReads()).toBe(2))
    expect(openButton()).toBeDisabled()
    expect(screen.queryByText(/could not be made/)).not.toBeInTheDocument()
  })

  it('a line that failed with no sentence of its own says so in plain words, and invents no reason', async () => {
    net = routeFetch(table({ [LINE]: pageOf(owner('error')) }))
    await create('A landing page')
    expect(await screen.findByText('The plan could not be made.')).toBeInTheDocument()
    expect(openButton()).toBeEnabled()
  })

  // mutation: let `planError` outrank a project that was found -> the page still says the plan failed and opens the team page
  it('a project that turns up after the failure is still the page to open', async () => {
    let made = false
    net = routeFetch(
      table({
        [LINE]: pageOf(owner('error'), agentError(WHY)),
        [OWN_PROJECTS]: () => (made ? [{ id: MINE, title: 'Landing page', status: 'planning' }] : []),
      }),
    )
    await create('A landing page')
    expect(await screen.findByText(`The plan could not be made: ${WHY}.`)).toBeInTheDocument()

    made = true
    await emit('project.created', { id: MINE })
    await waitFor(() => expect(screen.queryByText(/could not be made/)).not.toBeInTheDocument())
    expect(openButton()).toBeEnabled()
    fireEvent.click(openButton())
    expect(window.location.hash).toBe(`#/project/${MINE}`)
  })

  // mutation: let a failed read of the org chat enable the button -> an unreadable chat is taken for a failed plan
  it('a chat that cannot be read is not a failed plan: the button keeps waiting', async () => {
    net = routeFetch(table({ [LINE]: () => errorEnvelope(500, 'internal', 'boom') }))
    await create('A landing page')
    await waitFor(() => expect(chatReads()).toBe(1))
    expect(openButton()).toBeDisabled()
    expect(screen.getByText(/^Got it\. A plan for Pulse is being drafted\./)).toBeInTheDocument()
  })
})

describe('nothing is heard: the button stops waiting after 120 seconds', () => {
  // Testing Library's findBy/waitFor drain the microtask queue with a `setTimeout` of its own, which a faked clock never fires: so nothing here
  // uses them. `until` moves the clock by nothing and lets the page's promises run, until the thing that is waited for is there.
  afterEach(() => {
    vi.useRealTimers()
  })

  /** Move the faked clock by `ms`, with the promises the page is waiting on let through. */
  async function tick(ms: number): Promise<void> {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
    })
  }

  async function until(check: () => void): Promise<void> {
    for (let i = 0; i < 500; i += 1) {
      try {
        check()
        return
      } catch {
        await tick(0)
      }
    }
    check()
  }

  /** Create with a first request while the page's `setTimeout` is a faked one, and wait for the confirmation and its first look for the project. */
  async function createFaked(): Promise<void> {
    await open()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.change(briefBox(), { target: { value: 'A landing page' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))
    await until(() => expect(screen.getByText('Project made')).toBeInTheDocument())
    await until(() => expect(projectReads()).toHaveLength(1))
  }

  it('says what the bound is: 120 seconds', () => {
    expect(PLAN_WAIT_MS).toBe(120_000)
  })

  // mutation: no timer at all, or PLAN_WAIT_MS 120_000 -> 1_200_000: still disabled at 120 s; or -> 12_000: already enabled at 119 s
  it('is disabled at 119 s, enabled at 120 s, says it is taking longer, and opens the team page', async () => {
    net = routeFetch(table())
    await createFaked()
    expect(openButton()).toBeDisabled()

    await tick(PLAN_WAIT_MS - 1_000)
    expect(openButton()).toBeDisabled()
    expect(screen.queryByText('Taking longer than expected. This opens the team page for now.')).not.toBeInTheDocument()

    await tick(1_000)
    expect(openButton()).toBeEnabled()
    expect(screen.getByText('Taking longer than expected. This opens the team page for now.')).toBeInTheDocument()
    expect(openButton()).toHaveAccessibleDescription('Taking longer than expected. This opens the team page for now.')
    fireEvent.click(openButton())
    expect(window.location.hash).toBe(`#/team/${TEAM}`)
  })

  // mutation: let `late` outrank a project that was found (drop `!result.projectId` from it in Confirmation.tsx) -> still the team page, still "taking longer"
  it('a project that turns up after the bound is still the page to open', async () => {
    let made = false
    net = routeFetch(table({ [OWN_PROJECTS]: () => (made ? [{ id: MINE, title: 'Landing page', status: 'planning' }] : []) }))
    await createFaked()
    await tick(PLAN_WAIT_MS)
    expect(openButton()).toBeEnabled()
    expect(screen.getByText('Taking longer than expected. This opens the team page for now.')).toBeInTheDocument()

    made = true
    await act(async () => {
      net.emit('project.updated', { id: MINE })
    })
    await until(() => expect(screen.getByText('The plan is made. This opens the project.')).toBeInTheDocument())
    expect(screen.queryByText(/Taking longer than expected/)).not.toBeInTheDocument()
    fireEvent.click(openButton())
    expect(window.location.hash).toBe(`#/project/${MINE}`)
  })

  // mutation: do not clear the timer when the project is found -> the late flag could flip the line back after a project exists
  it('a project found before the bound never shows it', async () => {
    let made = false
    net = routeFetch(table({ [OWN_PROJECTS]: () => (made ? [{ id: MINE, title: 'Landing page', status: 'planning' }] : []) }))
    await createFaked()

    made = true
    await tick(0)
    await act(async () => {
      net.emit('project.created', { id: MINE })
    })
    await until(() => expect(openButton()).toBeEnabled())
    await tick(PLAN_WAIT_MS * 2)
    expect(screen.queryByText(/Taking longer than expected/)).not.toBeInTheDocument()
    expect(screen.getByText('The plan is made. This opens the project.')).toBeInTheDocument()
    fireEvent.click(openButton())
    expect(window.location.hash).toBe(`#/project/${MINE}`)
  })
})
