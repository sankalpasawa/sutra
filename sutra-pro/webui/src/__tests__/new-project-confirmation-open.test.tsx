/** "Open the project" in the confirmation of a new project: it opens THIS project's own page, the team that was just made, and never a
 *  generic or a foreign page.
 *
 *  Multi-team plans were removed: the first request goes to the new team (POST /api/say?dept=<team>) and runs as that team's task, so
 *  there is no plan to wait for. Whatever became of the first request (sent, none written, held back, refused) the button is enabled at
 *  once and opens `#/team/<id>`, never `#/agent-org` or `#/project/<prj>`; there is no "See it in Agent Org" button and no line under the
 *  buttons, and the page never asks GET /api/projects.
 *
 *  Served path (`bootServed`, the real config and client, a fresh module graph), the hash router, so a click is judged by the exact hash it lands on.
 *  `fetch` is answered by exact `METHOD /path?query` keys; an URL that is not in a table fails the test. Nothing here starts a run or a model call.
 *
 *  Each `mutation:` comment says what to break to see the test go red. */
import { fireEvent, render, screen } from '@testing-library/react'
import { HashRouter } from 'react-router-dom'
import { bootServed, errorEnvelope, routeFetch, type Harness, type RouteTable } from '../test/liveHarness'

const TEAM = 'pulse-2'
const MADE = { team: { id: TEAM, name: 'Pulse', purpose: '', node_status: 'idle', functions: [] }, folder: '~/Documents/Sutra Pro/Pulse', access: 'edit' }
const SAY = `POST /api/say?dept=${TEAM}`

let net: Harness
let unboot: () => void

function table(extra: RouteTable = {}): RouteTable {
  return {
    'GET /api/engine/settings': { output_types: [], effective: { usd_budget: 20 } },
    [`GET /api/engine/settings?dept=${TEAM}`]: { effective: { usd_budget: 20, send_mode: 'dry-run', decide_for_me: false } },
    'POST /api/teams': MADE,
    [SAY]: { ok: true },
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

const posts = (): string[] =>
  net
    .calls()
    .filter((c) => c.method === 'POST')
    .map((c) => c.url)
const projectReads = (): string[] =>
  net
    .calls()
    .filter((c) => c.url.startsWith('/api/projects'))
    .map((c) => c.url)

afterEach(() => {
  const stray = net.unmatched()
  net.restore()
  unboot()
  vi.restoreAllMocks()
  window.location.hash = ''
  expect(stray).toEqual([])
})

describe('a first request was sent: the button opens the team’s own page at once', () => {
  // mutation: put back a wait for a plan (`disabled` until a project is found) -> the button is disabled and the click goes nowhere
  it('is enabled, says nothing under the buttons, opens #/team/<id>, and never looks for a plan', async () => {
    net = routeFetch(table())
    await create('A landing page for the cafe')
    expect(await screen.findByText('Got it. Pulse has started on your request. Its page shows the work as it happens.')).toBeInTheDocument()
    expect(openButton()).toBeEnabled()
    expect(openButton()).not.toHaveAttribute('aria-describedby')
    expect(document.getElementById('npf-open-why')).toBeNull()
    expect(screen.queryByRole('button', { name: 'See it in Agent Org' })).not.toBeInTheDocument()
    fireEvent.click(openButton())
    expect(window.location.hash).toBe(`#/team/${TEAM}`)
    expect(posts()).toEqual(['/api/teams', `/api/say?dept=${TEAM}`])
    expect(projectReads()).toEqual([])
  })
})

describe('no request is running: the button still opens the team’s own page, never a generic one', () => {
  // mutation: navigate to Agent Org (the old onOrg) -> the hash is #/agent-org
  it('no first request was written', async () => {
    net = routeFetch(table())
    await create('')
    expect(openButton()).toBeEnabled()
    fireEvent.click(openButton())
    expect(window.location.hash).toBe(`#/team/${TEAM}`)
    expect(posts()).toEqual(['/api/teams'])
  })

  // mutation: send the first request even when a file could not be added -> POST /api/say is seen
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
    expect(posts().some((c) => c.startsWith('/api/say'))).toBe(false)
  })

  // mutation: disable the button when the request failed -> the click goes nowhere
  it('the request was refused', async () => {
    net = routeFetch(table({ [SAY]: () => errorEnvelope(503, 'provider_unavailable', 'No provider is ready. Sign in to one in Settings.') }))
    await create('A landing page')
    expect(await screen.findByText('Your first request could not be sent: No provider is ready. Sign in to one in Settings.')).toBeInTheDocument()
    expect(openButton()).toBeEnabled()
    fireEvent.click(openButton())
    expect(window.location.hash).toBe(`#/team/${TEAM}`)
    expect(projectReads()).toEqual([])
  })
})
