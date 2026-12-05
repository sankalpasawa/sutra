/** The Agent Org node card: no link to the old UI, and "See the team's sessions" opens the team's Claude sessions inside the app
 *  (GET /api/teams/{dept}/agents -> a list -> the shared AgentSessionPanel). Every request is a GET; nothing starts a run. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TeamAgent } from '../api/chat'
import type { ChartNodeOut } from '../api/graph'
import { OrgNodeCard } from '../components/org/OrgNodeCard'
import { AgentOrgScreen } from '../screens/AgentOrgScreen'
import { routeFetch, errorEnvelope, type Harness, type RouteTable } from '../test/liveHarness'
import { GOLDEN, GOLDEN_SID, tailUrl } from '../test/sessionKit'

vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())

const NODES: ChartNodeOut[] = [
  { id: 'root', kind: 'root', name: 'Sutra Pro', parent_id: null, position: 0 },
  { id: 'web-design', kind: 'department', name: 'sutra-pulse', parent_id: 'root', position: 0, purpose: 'Design' },
  { id: 'menu', kind: 'division', name: 'Menu', parent_id: 'web-design', position: 0 },
]

describe('OrgNodeCard', () => {
  const card = (node: ChartNodeOut, onOpenSessions: (id: string) => void = () => {}): ReturnType<typeof render> =>
    render(<OrgNodeCard node={node} nodes={NODES} onClose={() => {}} onShowInGraph={() => {}} onOpenChat={() => {}} onOpenTeam={() => {}} onOpenSessions={onOpenSessions} />)

  afterEach(cleanup)

  it("a team card has \"See the team's sessions\" (with the team's id) beside \"Open team page\"", () => {
    const asked: string[] = []
    card(NODES[1], (id) => asked.push(id))
    expect(screen.getByRole('button', { name: 'Open team page' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: "See the team's sessions" }))
    expect(asked).toEqual(['web-design'])
  })

  it('a division has no team, so no sessions button', () => {
    card(NODES[2])
    expect(screen.queryByRole('button', { name: "See the team's sessions" })).toBeNull()
  })

  it('has no anchor at all, so none to the old /d/ pages', () => {
    const { container } = card(NODES[1])
    expect(container.querySelectorAll('a')).toHaveLength(0)
    expect(container.querySelectorAll('a[href*="/d/"]')).toHaveLength(0)
  })
})

/* ---------------- through the screen ---------------- */

const AGENT: TeamAgent = {
  agent: 'writer',
  label: 'Writer',
  kind: 'step',
  title: 'Write the page',
  session_id: GOLDEN_SID,
  node_id: 'web-design.writer',
  run_id: 'run-1',
  task_id: 't-1',
  state: 'running',
  live: false,
  status: 'active',
  own: null,
  effective: { provider: 'claude', model: 'sonnet', effort: 'high' },
  usage: { calls: 12, usd: 1.234, tokens_in: 12_345, tokens_out: 987, by_purpose: {} },
  last_at: '2026-12-01T10:00:12.000Z',
}
const AGENTS_URL = 'GET /api/teams/web-design/agents'
// the open panel reads its own row again (the run of the row), so its facts follow the session
const ROW_URL = 'GET /api/teams/web-design/agents?run=run-1'
const TABLE: RouteTable = {
  'GET /api/graph?level=chart': {
    version: 1,
    chart_version: 1,
    nodes: [
      { id: 'root', kind: 'root', label: 'Sutra Pro', status: 'idle', chat_session_id: 'cs_org' },
      { id: 'web-design', kind: 'department', label: 'sutra-pulse', status: 'idle', dept_id: 'web-design', chat_session_id: 'cs_0000000000aa' },
    ],
    edges: [{ src: 'root', dst: 'web-design', kind: 'contains' }],
  },
  'GET /api/chart': { version: 1, nodes: NODES.slice(0, 2) },
  'GET /api/chart/notes': { notes: [], total: 0 },
  'GET /api/chart/changes?limit=50&newest=true': [],
  'GET /api/chats': [],
  'GET /api/departments': [],
  'GET /api/needs-you': [],
  [AGENTS_URL]: [AGENT],
  [ROW_URL]: [AGENT],
  [tailUrl(GOLDEN_SID)]: GOLDEN,
}

let harness: Harness | undefined
let errors: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  errors = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  harness?.restore()
  harness = undefined
  errors.mockRestore()
})

async function openCard(table: RouteTable): Promise<void> {
  harness = routeFetch(table)
  render(
    <MemoryRouter initialEntries={['/agent-org?view=chart']}>
      <AgentOrgScreen />
    </MemoryRouter>,
  )
  fireEvent.click(await screen.findByRole('button', { name: /^sutra-pulse, team/ }))
  fireEvent.click(await screen.findByRole('button', { name: "See the team's sessions" }))
}

describe("Agent Org: See the team's sessions", () => {
  it('lists the team\'s agents (GET /api/teams/web-design/agents), opens one in the session panel, and Esc walks back out', async () => {
    await openCard(TABLE)
    const list = await screen.findByRole('dialog', { name: 'sutra-pulse sessions' })
    const writer = await within(list).findByRole('button', { name: /Writer/ })
    fireEvent.click(writer)
    const panel = await screen.findByRole('dialog', { name: 'Writer session' })
    expect(await within(panel).findByText('I will read the page first.')).toBeInTheDocument()

    fireEvent.keyDown(panel, { key: 'Escape' }) // back to the list
    expect(await screen.findByRole('dialog', { name: 'sutra-pulse sessions' })).toBeInTheDocument()
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'sutra-pulse sessions' }), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    const urls = harness!.calls().map((c) => `${c.method} ${c.url}`)
    expect(urls).toContain(AGENTS_URL)
    expect(urls).toContain(ROW_URL)
    expect(urls).toContain(tailUrl(GOLDEN_SID))
    expect(harness!.calls().every((c) => c.method === 'GET')).toBe(true) // nothing starts a run
    expect(harness!.unmatched()).toEqual([])
  })

  it('says so when the team has no agent sessions yet', async () => {
    await openCard({ ...TABLE, [AGENTS_URL]: [] })
    expect(await screen.findByText('This team has no agent sessions yet.')).toBeInTheDocument()
  })

  it('says so, and why, when the sessions cannot be read', async () => {
    await openCard({ ...TABLE, [AGENTS_URL]: () => errorEnvelope(500, 'internal', 'The agents are not available') })
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the sessions: The agents are not available')
  })
})
