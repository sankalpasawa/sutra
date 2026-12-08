import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TeamAgent } from '../api/chat'
import fixture from '../test/fixtures/teamState.web-design.json'
import { TEAM_NEIGHBOURS } from '../test/fixtures/teamNeighbours'
import { errorEnvelope, routeFetch, type Harness } from '../test/liveHarness'
import { COUNTS, NO_COUNTS } from '../test/stripKit'
import { TeamAgents } from '../components/session/TeamAgents'
import { TeamScreen } from '../screens/TeamScreen'

/* "Agent view" (D579): a PAGE the width of the team page, not a list in the side column. Every agent of the team for one run is a card, the five functions
 * first (each with its sentence and the run's counts, D578) and then the steps, 12 to a page; "See everything it did" opens the agent's record. Every URL is
 * matched exactly; nothing reaches a server and nothing starts a run. */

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
// the engine lists the steps between the functions: the page puts the five first
const ROWS: TeamAgent[] = [
  row({}),
  row({ agent: 'W-3', label: 'W-3 Builder', kind: 'step', title: 'Build the hero', session_id: 'cs_cccccccccccc', state: 'done', usage: { calls: 4, usd: 0.5, tokens_in: 100, tokens_out: 50, by_purpose: {} }, last_at: '2026-12-01T10:00:00.000Z' }),
  row({ agent: 'adaptation', label: 'Adaptation', title: 'Plans the work', session_id: 'cs_bbbbbbbbbbbb', state: 'running', live: true }),
]
const LIST = 'GET /api/teams/d_1/agents'
const COUNTERS = 'GET /api/agent-counters?dept=d_1'
// an open dialog reads its own row again, in the run of the row
const ROW = 'GET /api/teams/d_1/agents?run=j2-1'

let h: Harness | null = null
afterEach(() => {
  cleanup()
  expect(h?.unmatched() ?? []).toEqual([])
  h?.restore()
  h = null
})

const cardOf = async (key: string): Promise<HTMLElement> => {
  const cards = await screen.findAllByRole('listitem')
  return cards.find((c) => c.getAttribute('data-agent') === key) as HTMLElement
}
const facts = (el: HTMLElement): string[] => Array.from(el.querySelectorAll('.agf-row')).map((r) => r.textContent ?? '')

describe('TeamAgents: the page', () => {
  it('reads GET /api/teams/d_1/agents and the run’s counts, and lists the five functions first, then the steps, the live one marked', async () => {
    h = routeFetch({ [LIST]: ROWS, [COUNTERS]: NO_COUNTS })
    render(<TeamAgents deptId="d_1" />)
    await screen.findByRole('heading', { name: 'The five agents' })
    expect(screen.getByRole('heading', { name: 'Steps' })).toBeInTheDocument()
    const cards = screen.getAllByRole('listitem')
    expect(cards.map((c) => c.querySelector('.team-ag-label')?.textContent)).toEqual(['Identity', 'Adaptation', 'W-3 Builder'])
    expect(cards.map((c) => c.getAttribute('data-live'))).toEqual(['0', '1', '0'])
    expect(within(cards[1]).getByText('Running')).toBeInTheDocument()
    expect(within(cards[2]).getByText('done')).toBeInTheDocument()
    await waitFor(() => expect(h!.calls().map((c) => `${c.method} ${c.url}`).sort()).toEqual([`${COUNTERS}`, `${LIST}`]))
  })

  it('draws a card each: a letter badge in the agent’s own colour, its name, and what it is for (a function’s role, a step’s title)', async () => {
    h = routeFetch({ [LIST]: ROWS, [COUNTERS]: NO_COUNTS })
    render(<TeamAgents deptId="d_1" />)
    await screen.findByRole('heading', { name: 'The five agents' })
    const cards = screen.getAllByRole('listitem')
    expect(cards.map((c) => c.querySelector('.avatar')?.textContent)).toEqual(['I', 'A', 'W'])
    expect(cards.map((c) => c.querySelector('.team-ag-sub')?.textContent)).toEqual(['Talks with you, keeps the brief', 'Plans the work', 'Build the hero'])
  })

  it('a function’s card says what it is for in the product’s own words; a step’s card says no such sentence', async () => {
    h = routeFetch({ [LIST]: ROWS, [COUNTERS]: NO_COUNTS })
    render(<TeamAgents deptId="d_1" />)
    const id = await cardOf('identity')
    expect(within(id).getByText('The only agent that talks to you. It turns your brief into a charter, asks when something is unclear, decides conflicts, and closes the run.')).toBeInTheDocument()
    expect(within(await cardOf('adaptation')).getByText('Splits the charter into workflows, each with a goal, inputs and a done-test. When Audit sends work back, it proposes the fix.')).toBeInTheDocument()
    expect((await cardOf('W-3')).querySelector('.team-ag-about')).toBeNull()
  })

  it('a function’s card carries the run’s counts (only the ones the files hold); a step’s card the facts of its own row, never a function’s counts', async () => {
    h = routeFetch({ [LIST]: ROWS, [COUNTERS]: { ...COUNTS, adaptation: { workflows_planned: 11, fixes_proposed: null, assumptions: 3 } } })
    render(<TeamAgents deptId="d_1" />)
    await waitFor(async () => expect(facts(await cardOf('identity'))).toEqual(['Charter items12', 'Questions to you1', 'Conflicts decided0']))
    expect(facts(await cardOf('adaptation'))).toEqual(['Workflows planned11', 'Assumptions3'])
    const step = facts(await cardOf('W-3'))
    expect(step.slice(0, 2)).toEqual(['Calls4', 'Spend$0.50'])
    expect(step.join(' ')).not.toMatch(/Charter|Sent back|Workflows planned/)
  })

  it('draws no facts on a function when the counts cannot be read, and the cards stay', async () => {
    h = routeFetch({ [LIST]: ROWS, [COUNTERS]: () => errorEnvelope(500, 'internal', 'the counts are gone') })
    render(<TeamAgents deptId="d_1" />)
    const id = await cardOf('identity')
    await waitFor(() => expect(h!.calls().some((c) => c.url === '/api/agent-counters?dept=d_1')).toBe(true))
    expect(id.querySelector('.agf')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('reads one saved run with ?run=, the counts of that run too', async () => {
    h = routeFetch({ 'GET /api/teams/d_1/agents?run=j2-1': ROWS, 'GET /api/agent-counters?dept=d_1&run=j2-1': COUNTS })
    render(<TeamAgents deptId="d_1" runId="j2-1" />)
    await waitFor(async () => expect(facts(await cardOf('identity'))).toEqual(['Charter items12', 'Questions to you1', 'Conflicts decided0']))
    expect(h.calls().map((c) => c.url).sort()).toEqual(['/api/agent-counters?dept=d_1&run=j2-1', '/api/teams/d_1/agents?run=j2-1'])
  })

  it('a team with no agents says "This team has no agents yet." and asks for no counts', async () => {
    h = routeFetch({ [LIST]: [] })
    render(<TeamAgents deptId="d_1" />)
    expect(await screen.findByText('This team has no agents yet.')).toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
    expect(h.calls()).toEqual([{ method: 'GET', url: '/api/teams/d_1/agents' }])
  })

  it('a team whose agents are all steps has no five-agent group and asks for no counts', async () => {
    h = routeFetch({ [LIST]: [ROWS[1]] })
    render(<TeamAgents deptId="d_1" />)
    await screen.findByRole('heading', { name: 'Steps' })
    expect(screen.queryByRole('heading', { name: 'The five agents' })).toBeNull()
    expect(h.calls()).toEqual([{ method: 'GET', url: '/api/teams/d_1/agents' }])
  })

  it('says why, with Try again, when the agents cannot be read', async () => {
    let n = 0
    h = routeFetch({ [LIST]: () => (++n === 1 ? errorEnvelope(500, 'internal', 'the agents are gone') : ROWS), [COUNTERS]: NO_COUNTS })
    render(<TeamAgents deptId="d_1" />)
    expect(await screen.findByRole('alert')).toHaveTextContent('the agents are gone')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByRole('heading', { name: 'The five agents' })
  })

  it('the close button is only there when the page was given a way to close', async () => {
    h = routeFetch({ [LIST]: ROWS, [COUNTERS]: NO_COUNTS })
    const onClose = vi.fn()
    const { rerender } = render(<TeamAgents deptId="d_1" />)
    await screen.findByRole('heading', { name: 'The five agents' })
    expect(screen.queryByRole('button', { name: 'Close the agent view' })).toBeNull()
    rerender(<TeamAgents deptId="d_1" onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: 'Close the agent view' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('TeamAgents: the steps are paged', () => {
  const STEPS = Array.from({ length: 14 }, (_, i) => row({ agent: `W-${i + 1}`, label: `W-${i + 1} Builder`, kind: 'step', title: `Step ${i + 1}`, session_id: `cs_step${i + 1}` }))

  it('shows 12 steps to a page with the shared pager, and the next page the rest; the five functions are never paged', async () => {
    h = routeFetch({ [LIST]: [...ROWS.slice(0, 1), ...STEPS], [COUNTERS]: NO_COUNTS })
    render(<TeamAgents deptId="d_1" />)
    await screen.findByRole('heading', { name: 'Steps' })
    const labels = () => screen.getAllByRole('listitem').map((c) => c.querySelector('.team-ag-label')?.textContent)
    expect(labels()).toEqual(['Identity', ...STEPS.slice(0, 12).map((s) => s.label)])
    expect(screen.getByRole('navigation', { name: 'Steps pages' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Next/ }))
    await waitFor(() => expect(labels()).toEqual(['Identity', 'W-13 Builder', 'W-14 Builder']))
  })

  it('has no pager for 12 steps or fewer', async () => {
    h = routeFetch({ [LIST]: STEPS.slice(0, 12) })
    render(<TeamAgents deptId="d_1" />)
    await screen.findByRole('heading', { name: 'Steps' })
    expect(screen.queryByRole('navigation', { name: 'Steps pages' })).toBeNull()
    expect(screen.getAllByRole('listitem')).toHaveLength(12)
  })
})

describe('TeamAgents: See everything it did', () => {
  const ACTIVITY = (who: string) => ({ schema: 'activity/1', who, found: false, events: [] })

  it('opens that agent’s record: its own session, in the run of its row', async () => {
    h = routeFetch({ [LIST]: ROWS, [COUNTERS]: NO_COUNTS, [ROW]: ROWS, 'GET /api/activity?dept=d_1&run=j2-1&who=W-3': ACTIVITY('W-3') })
    render(<TeamAgents deptId="d_1" />)
    fireEvent.click(within(await cardOf('W-3')).getByRole('button', { name: 'See everything it did' }))
    const dialog = await screen.findByRole('dialog', { name: 'W-3 Builder session' })
    expect(within(dialog).getByTestId('agent-session')).toHaveAttribute('data-sid', 'cs_cccccccccccc')
    // a step has no counts of its own: the dialog asks for none, only the page does (for its functions)
    expect(h.calls().filter((c) => c.url.startsWith('/api/agent-counters')).map((c) => c.url)).toEqual(['/api/agent-counters?dept=d_1'])
  })

  it('a function’s record shows the same counts, read for its run, beside what it is for', async () => {
    h = routeFetch({
      [LIST]: ROWS,
      [COUNTERS]: COUNTS,
      [ROW]: ROWS,
      'GET /api/agent-counters?dept=d_1&run=j2-1': COUNTS,
      'GET /api/activity?dept=d_1&run=j2-1&who=identity': ACTIVITY('identity'),
    })
    render(<TeamAgents deptId="d_1" />)
    fireEvent.click(within(await cardOf('identity')).getByRole('button', { name: 'See everything it did' }))
    const dialog = await screen.findByRole('dialog', { name: 'Identity session' })
    await waitFor(() => expect(facts(dialog)).toEqual(['Charter items12', 'Questions to you1', 'Conflicts decided0']))
    expect(within(dialog).getByText('Talks with you, keeps the brief')).toBeInTheDocument()
  })

  it('a team with only a step reads no counts at all, the page’s or the record’s', async () => {
    h = routeFetch({ [LIST]: [ROWS[1]], [ROW]: [ROWS[1]], 'GET /api/activity?dept=d_1&run=j2-1&who=W-3': ACTIVITY('W-3') })
    render(<TeamAgents deptId="d_1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'See everything it did' }))
    await screen.findByRole('dialog', { name: 'W-3 Builder session' })
    expect(h.calls().some((c) => c.url.startsWith('/api/agent-counters'))).toBe(false)
  })
})

describe('the team page: the Agent view replaces the columns', () => {
  const READY = { ...fixture, status: 'idle', outcome: 'Done: the site is ready', versions: 1, doc: false, paused: null, error: null }
  const READS = {
    ...TEAM_NEIGHBOURS,
    'GET /api/departments/web-design': { id: 'web-design', name: 'sutra-pulse', session_id: 'cs_27a6fc733411', live_task_id: null },
    'GET /api/state?dept=web-design&since=0': READY,
    'GET /api/artifacts?dept=web-design': { deliverables: [], records: [] },
    'GET /api/teams/web-design/agents': ROWS,
    'GET /api/agent-counters?dept=web-design': COUNTS,
  }
  let where = ''
  function Where(): null {
    const l = useLocation()
    where = l.pathname + l.search
    return null
  }
  const mount = (path: string) =>
    render(
      <MemoryRouter initialEntries={[path]}>
        <Where />
        <Routes>
          <Route path="/team/:deptId" element={<TeamScreen />} />
        </Routes>
      </MemoryRouter>,
    )

  it('?agent=all is a page: the cards fill the width of the page and the crew, the plan, the centre and the side column are not drawn', async () => {
    h = routeFetch(READS)
    const { container } = mount('/team/web-design?agent=all')
    await screen.findByRole('heading', { name: 'The five agents' })
    const body = container.querySelector('.team-body') as HTMLElement
    expect(body.className).toBe('team-body is-page')
    expect(body.querySelector('.team-ag')).not.toBeNull()
    expect(screen.queryByRole('region', { name: 'Your team' })).toBeNull()
    expect(screen.queryByRole('complementary', { name: 'Your team and the plan' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'The work' })).toBeNull()
    expect(container.querySelector('.team-side')).toBeNull()
    // the header stays, with its Agent view pressed
    expect(screen.getByRole('button', { name: 'Agent view' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('heading', { level: 1, name: 'Take the decisions for me' })).toBeInTheDocument()
    await waitFor(async () => expect(facts(await cardOf('identity'))).toEqual(['Charter items12', 'Questions to you1', 'Conflicts decided0']))
  })

  it('the header button opens the page, writes ?agent=all, and a second click brings the columns back and clears it', async () => {
    h = routeFetch(READS)
    const { container } = mount('/team/web-design')
    await screen.findByRole('heading', { level: 1, name: 'Take the decisions for me' })
    expect(container.querySelector('.team-ag')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Agent view' }))
    await screen.findByRole('heading', { name: 'The five agents' })
    expect(where).toBe('/team/web-design?agent=all')
    fireEvent.click(screen.getByRole('button', { name: 'Close the agent view' }))
    await waitFor(() => expect(container.querySelector('.team-ag')).toBeNull())
    expect(where).toBe('/team/web-design')
    expect(screen.getByRole('region', { name: 'Your team' })).toBeInTheDocument()
  })

  it('one agent is still a side panel: ?agent=identity keeps the columns and opens that session beside them', async () => {
    h = routeFetch(READS)
    const { container } = mount('/team/web-design?agent=identity')
    await screen.findByTestId('agent-session')
    expect((container.querySelector('.team-body') as HTMLElement).className).toBe('team-body has-side')
    expect(container.querySelector('.team-ag')).toBeNull()
    expect(screen.getByRole('region', { name: 'Your team' })).toBeInTheDocument()
  })

  it('has no link to /d/ anywhere (the agent view open, a finished run)', async () => {
    h = routeFetch(READS)
    const { container } = mount('/team/web-design?agent=all')
    await screen.findByRole('heading', { name: 'Agent view' })
    await screen.findByText('W-3 Builder')
    const hrefs = Array.from(container.querySelectorAll('a[href]')).map((a) => a.getAttribute('href'))
    expect(hrefs.filter((x) => /^\/(d|console)\b|^\/\?pane=/.test(x ?? ''))).toEqual([])
    // the one server link is the run's own output, a new tab, never a team page
    const site = screen.getByRole('link', { name: 'Open the site' })
    expect(site).toHaveAttribute('href', '/site/latest?dept=web-design')
    expect(site).toHaveAttribute('target', '_blank')
  })
})
