/** The Agent Org screen against the harness (an exact "METHOD /path?query" table; any other URL is a failure):
 *   - its deep-link parameters (what the old pages' links become): ?view=, ?node=, ?change=
 *   - 'Open team page' (the org-chart node card) goes to /team/<id>
 *   - the Map orbits TEAMS (GET /api/departments), not plans (GET /api/projects is never read)
 *   - nothing in the screen is an anchor to the old /d/ pages
 *  Every request is a GET; no write is reachable. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AgentOrgScreen } from '../screens/AgentOrgScreen'
import { routeFetch, type Harness, type RouteTable } from '../test/liveHarness'

// A Canvas cannot run in jsdom: the Map's scene is stood in for by a list of what it was GIVEN (its `teams` prop).
vi.mock('../three/SolarSystem', () => ({
  default: ({ teams }: { teams: Array<{ id: string; name: string; tone: string }> }) => (
    <ul aria-label="Planets">
      {teams.map((t) => (
        <li key={t.id}>{`${t.name}:${t.tone}`}</li>
      ))}
    </ul>
  ),
}))

const GRAPH = {
  version: 1,
  chart_version: 1,
  nodes: [
    { id: 'root', kind: 'root', label: 'Sutra Pro', status: 'idle', chat_session_id: 'cs_org' },
    { id: 'web-design', kind: 'department', label: 'sutra-pulse', status: 'idle', dept_id: 'web-design', chat_session_id: 'cs_0000000000aa' },
    { id: 'web-design.adaptation', kind: 'function', label: 'Adaptation', status: 'idle', dept_id: 'web-design', fn: 'adaptation', chat_session_id: 'cs_0000000000bb' },
  ],
  edges: [
    { src: 'root', dst: 'web-design', kind: 'contains' },
    { src: 'web-design', dst: 'web-design.adaptation', kind: 'contains' },
  ],
}
const CHART = [
  { id: 'root', kind: 'root', name: 'Sutra Pro', parent_id: null, position: 0 },
  { id: 'web-design', kind: 'department', name: 'sutra-pulse', parent_id: 'root', position: 0, purpose: 'Design' },
]
const CHANGES = [
  { seq: 7, at: '2026-12-04T09:12:00Z', actor: 'chat_agent', decision: 'create', status: 'applied', summary: 'Added the web team', reason: 'The owner asked' },
  { seq: 6, at: '2026-12-04T09:00:00Z', actor: 'chat_agent', decision: 'reuse', status: 'applied', summary: 'Kept the web team', reason: 'It already existed' },
]
const DEPARTMENTS = [{ id: 'web-design', name: 'sutra-pulse', purpose: 'Design', node_status: 'waiting', last_status: null, live_task_id: null, session_id: 'cs_dept_web-design', functions: [] }]
const NODE = {
  node: { id: 'web-design.adaptation', kind: 'function', label: 'Adaptation', status: 'idle', chat_session_id: 'cs_0000000000bb', dept_id: 'web-design', fn: 'adaptation', meta: {} },
  session: { id: 'cs_0000000000bb', node_id: 'web-design.adaptation', kind: 'function', title: 'Adaptation', writable: false, status: 'active' },
  atoms: [],
  usage_total: {},
  task: null,
  archived_chats: [],
}

const TABLE: RouteTable = {
  'GET /api/state?dept=web-design&since=1000000000': { status: 'running' }, // the team is being made: the Agent Org asks whether its run is quiet (D611); this one is not
  'GET /api/graph?level=chart': GRAPH,
  'GET /api/chart': { version: 1, nodes: CHART },
  'GET /api/chart/notes': { notes: [], total: 0 },
  'GET /api/chart/changes?limit=50&newest=true': CHANGES,
  'GET /api/chats': [],
  'GET /api/departments': DEPARTMENTS,
  'GET /api/needs-you': [],
  'GET /api/graph/nodes/web-design.adaptation': NODE,
}

function Where(): JSX.Element {
  const l = useLocation()
  return <output data-testid="where">{l.pathname + l.search}</output>
}

let harness: Harness
afterEach(() => {
  cleanup()
  harness.restore()
})

function mount(entry: string): void {
  harness = routeFetch(TABLE)
  render(
    <MemoryRouter initialEntries={[entry]}>
      <AgentOrgScreen />
      <Where />
    </MemoryRouter>,
  )
}
const where = (): string => screen.getByTestId('where').textContent ?? ''

describe('Agent Org deep-link parameters', () => {
  it('?view=chart selects the org chart (and none picks the workflow)', async () => {
    mount('/agent-org?view=chart')
    expect(screen.getByRole('button', { name: 'Org chart' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Workflow' })).toHaveAttribute('aria-pressed', 'false')
    await screen.findByRole('textbox', { name: 'Find a team' }) // the chart view's side panel
    expect(harness.unmatched()).toEqual([])
    cleanup()
    harness.restore()
    mount('/agent-org')
    expect(screen.getByRole('button', { name: 'Workflow' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('?node=<id> opens that node in the drawer', async () => {
    mount('/agent-org?node=web-design.adaptation')
    const drawer = await screen.findByRole('dialog')
    expect(await within(drawer).findByRole('heading', { name: 'Adaptation · Strategist' })).toBeInTheDocument()
    expect(harness.calls().map((c) => `${c.method} ${c.url}`)).toContain('GET /api/graph/nodes/web-design.adaptation')
    expect(harness.unmatched()).toEqual([])
  })

  it("the drawer's agent link goes to /team/web-design?agent=adaptation", async () => {
    mount('/agent-org?node=web-design.adaptation')
    fireEvent.click(await screen.findByRole('link', { name: 'Go to the Adaptation agent' }))
    await waitFor(() => expect(where()).toBe('/team/web-design?agent=adaptation'))
  })

  it('?change=<seq> selects that change in the chart view (the newest is selected when none is named)', async () => {
    mount('/agent-org?view=chart&change=6')
    const row = await screen.findByRole('button', { name: /^Change 6/ })
    expect(row).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /^Change 7/ })).toHaveAttribute('aria-pressed', 'false')
    cleanup()
    harness.restore()
    mount('/agent-org?view=chart')
    expect(await screen.findByRole('button', { name: /^Change 7/ })).toHaveAttribute('aria-pressed', 'true')
  })

  it('a link that changes while the screen stays mounted is read again: the view switches, then the node opens', async () => {
    harness = routeFetch({ ...TABLE, 'GET /api/graph?level=chart': GRAPH })
    function Go(): JSX.Element {
      const navigate = useNavigate()
      return (
        <button type="button" onClick={() => navigate('/agent-org?view=chart&node=web-design')}>
          follow the old link
        </button>
      )
    }
    render(
      <MemoryRouter initialEntries={['/agent-org']}>
        <AgentOrgScreen />
        <Go />
      </MemoryRouter>,
    )
    expect(screen.getByRole('button', { name: 'Workflow' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'follow the old link' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Org chart' })).toHaveAttribute('aria-pressed', 'true'))
    // the chart node card for the named team survives the view switch (the selection reset must not eat it)
    expect(await screen.findByRole('region', { name: 'sutra-pulse' })).toBeInTheDocument()
  })
})

describe('Agent Org links stay in the app', () => {
  it("the org chart node card's 'Open team page' is a button that goes to /team/<id>", async () => {
    mount('/agent-org?view=chart')
    // select the team box in the chart
    fireEvent.click(await screen.findByRole('button', { name: /^sutra-pulse, team/ }))
    const open = await screen.findByRole('button', { name: 'Open team page' })
    fireEvent.click(open)
    await waitFor(() => expect(where()).toBe('/team/web-design'))
  })

  it('no anchor in the Agent Org (cards, graph, node card, drawer) points at the old /d/ pages', async () => {
    mount('/agent-org?node=web-design.adaptation')
    await screen.findByRole('link', { name: 'Go to the Adaptation agent' })
    await screen.findByRole('link', { name: /^sutra-pulse, Being made\./ })
    expect(document.querySelectorAll('a[href^="/d/"]')).toHaveLength(0)
    expect(document.querySelectorAll('a[href*="/d/"]')).toHaveLength(0)
  })
})

describe('Agent Org Map', () => {
  it('orbits one planet per TEAM (GET /api/departments) and never reads the plan list', async () => {
    mount('/agent-org')
    fireEvent.click(screen.getByRole('button', { name: 'Map' }))
    const planets = await screen.findByRole('list', { name: 'Planets' })
    await waitFor(() => expect(within(planets).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['sutra-pulse:making']))
    const urls = harness.calls().map((c) => `${c.method} ${c.url}`)
    expect(urls).toContain('GET /api/departments')
    expect(urls).not.toContain('GET /api/projects')
    expect(harness.unmatched()).toEqual([])
  })
})
