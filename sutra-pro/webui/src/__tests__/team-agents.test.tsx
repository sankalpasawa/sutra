import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TeamAgent } from '../api/chat'
import fixture from '../test/fixtures/teamState.web-design.json'
import { TEAM_NEIGHBOURS } from '../test/fixtures/teamNeighbours'
import { routeFetch, type Harness } from '../test/liveHarness'
import { TeamAgents } from '../components/session/TeamAgents'
import { TeamScreen } from '../screens/TeamScreen'

// replaced IN THIS TEST ONLY: it records which session the dialog or the panel asks for
vi.mock('../components/session/AgentSession', () => ({
  AgentSession: (p: { sessionId?: string; deptId?: string; agent?: string }) => (
    <div data-testid="agent-session" data-sid={p.sessionId ?? ''} data-dept={p.deptId ?? ''} data-agent={p.agent ?? ''} />
  ),
}))

const row = (over: Partial<TeamAgent>): TeamAgent => ({
  agent: 'identity',
  label: 'Identity',
  kind: 'function',
  title: 'Talks to you',
  session_id: 'cs_aaaaaaaaaaaa',
  node_id: 'n-1',
  run_id: 'j2-1',
  task_id: null,
  state: 'idle',
  live: false,
  status: 'active',
  own: null,
  effective: {},
  usage: { calls: 0, usd: 0, tokens_in: 0, tokens_out: 0, by_purpose: {} },
  last_at: null,
  ...over,
})
const ROWS: TeamAgent[] = [
  row({}),
  row({ agent: 'adaptation', label: 'Adaptation', title: 'Plans the work', session_id: 'cs_bbbbbbbbbbbb', state: 'running', live: true }),
  row({ agent: 'W-3', label: 'W-3 Builder', kind: 'step', title: 'Build the hero', session_id: 'cs_cccccccccccc', state: 'done' }),
]
const LIST = 'GET /api/teams/d_1/agents'
// an open dialog reads its own row again, in the run of the row
const ROW = 'GET /api/teams/d_1/agents?run=j2-1'

let h: Harness | null = null
afterEach(() => {
  cleanup()
  expect(h?.unmatched() ?? []).toEqual([])
  h?.restore()
  h = null
})

describe('TeamAgents', () => {
  it('lists the rows of GET /api/teams/d_1/agents, steps included, and marks the live one', async () => {
    h = routeFetch({ [LIST]: ROWS })
    render(<TeamAgents deptId="d_1" />)
    const list = await screen.findByRole('list')
    const items = within(list).getAllByRole('button')
    expect(items.map((b) => b.querySelector('.team-ag-label')?.textContent)).toEqual(['Identity', 'Adaptation', 'W-3 Builder'])
    expect(items.map((b) => b.getAttribute('data-live'))).toEqual(['0', '1', '0'])
    expect(within(items[1]).getByText('Running')).toBeInTheDocument()
    expect(within(items[2]).getByText('done')).toBeInTheDocument()
    expect(h.calls()).toEqual([{ method: 'GET', url: '/api/teams/d_1/agents' }])
  })

  it('draws a card each: a letter badge in the agent’s own colour, its name, and what it is for (a function’s role, a step’s title)', async () => {
    h = routeFetch({ [LIST]: ROWS })
    render(<TeamAgents deptId="d_1" />)
    const list = await screen.findByRole('list')
    const items = within(list).getAllByRole('button')
    expect(items.map((b) => b.querySelector('.avatar')?.textContent)).toEqual(['I', 'A', 'W'])
    expect(items.map((b) => b.querySelector('.team-ag-sub')?.textContent)).toEqual(['Talks with you, keeps the brief', 'Plans the work', 'Build the hero'])
  })

  it('reads one saved run with ?run=', async () => {
    h = routeFetch({ 'GET /api/teams/d_1/agents?run=j2-1': ROWS })
    render(<TeamAgents deptId="d_1" runId="j2-1" />)
    expect(await screen.findByRole('list')).toBeInTheDocument()
    expect(h.calls()).toEqual([{ method: 'GET', url: '/api/teams/d_1/agents?run=j2-1' }])
  })

  it('a team with no agents says "This team has no agents yet."', async () => {
    h = routeFetch({ [LIST]: [] })
    render(<TeamAgents deptId="d_1" />)
    expect(await screen.findByText('This team has no agents yet.')).toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it('a row opens that agent\'s session', async () => {
    h = routeFetch({ [LIST]: ROWS, [ROW]: ROWS, 'GET /api/activity?dept=d_1&run=j2-1&who=W-3': { schema: 'activity/1', who: 'W-3', found: false, events: [] } })
    render(<TeamAgents deptId="d_1" />)
    fireEvent.click(await screen.findByRole('button', { name: /W-3 Builder/ }))
    const dialog = await screen.findByRole('dialog', { name: 'W-3 Builder session' })
    expect(within(dialog).getByTestId('agent-session')).toHaveAttribute('data-sid', 'cs_cccccccccccc')
  })
})

describe('the team page opens no page of the old app', () => {
  it('has no link to /d/ anywhere (the agent list open, a finished run)', async () => {
    const READY = { ...fixture, status: 'idle', outcome: 'Done: the site is ready', versions: 1, doc: false, paused: null, error: null }
    h = routeFetch({
      ...TEAM_NEIGHBOURS,
      'GET /api/departments/web-design': { id: 'web-design', name: 'sutra-pulse', session_id: 'cs_27a6fc733411', live_task_id: null },
      'GET /api/state?dept=web-design&since=0': READY,
      'GET /api/artifacts?dept=web-design': { deliverables: [], records: [] },
      'GET /api/teams/web-design/agents': ROWS,
    })
    const { container } = render(
      <MemoryRouter initialEntries={['/team/web-design?agent=all']}>
        <Routes>
          <Route path="/team/:deptId" element={<TeamScreen />} />
        </Routes>
      </MemoryRouter>,
    )
    await screen.findByRole('heading', { name: 'Agent view' })
    await screen.findByRole('button', { name: /W-3 Builder/ })
    const hrefs = Array.from(container.querySelectorAll('a[href]')).map((a) => a.getAttribute('href'))
    expect(hrefs.filter((x) => /^\/(d|console)\b|^\/\?pane=/.test(x ?? ''))).toEqual([])
    // the one server link is the run's own output, a new tab, never a team page
    const site = screen.getByRole('link', { name: 'Open the site' })
    expect(site).toHaveAttribute('href', '/site/latest?dept=web-design')
    expect(site).toHaveAttribute('target', '_blank')
  })
})
