import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { AuditRow, ProjectSnapshot } from '../api/project'
import { FunctionStrip } from '../screens/project/FunctionStrip'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'
import { COUNTS, FIVE, NO_COUNTS, QUIET_STATE, fnRow, stripRoutes } from '../test/stripKit'

/* The five agents of the team on The work tab: five cards (letter badge, name, role, state pill, the run's counts for it, what it said last, About), a
 * rework line only when the audit rows record a send-back, and "See everything it did" opening the agent's record with its counts and its log. Every URL is
 * matched exactly; nothing reaches a server and nothing starts a run. */

// the session itself is stood in for: this file is about the cards and the log beside it
vi.mock('../components/session/AgentSession', () => ({ AgentSession: (p: { sessionId?: string }) => <div data-testid="agent-session" data-sid={p.sessionId ?? ''} /> }))

const DEPT = 'pulse'
const SNAP = (state = 'running'): ProjectSnapshot =>
  ({
    project: { id: 'prj_1', title: 'Digest', status: 'running', paused: false, caps: { plan: [{ ref: 'a1', dept: DEPT }] } },
    nodes: [{ id: 'nd_2', project_id: 'prj_1', role: 'worker', title: 'Build the digest', state, attempt: 2 }],
    caps: { plan: [{ ref: 'a1', dept: DEPT }] },
    edges: [],
    questions: [],
  }) as unknown as ProjectSnapshot
const REWORK: AuditRow = { seq: 4, at: '2026-12-01T10:00:00Z', action: 'node.rework', node_id: 'nd_2', reason: 'the reviewer asked for changes' }

const AGENTS = [
  fnRow('identity', { usage: { calls: 3, usd: 0.21, tokens_in: 1, tokens_out: 1, by_purpose: {} } }),
  fnRow('adaptation'),
  fnRow('priority', { live: true, state: 'running' }),
  fnRow('coordination'),
  fnRow('audit'),
]
const STATE = {
  ...QUIET_STATE,
  status: 'running',
  chat: [
    { id: 1, who: 'identity', t: '09:00:01', text: 'Turned your brief into a charter: 12 must-haves.' },
    { id: 2, who: 'adaptation', t: '09:00:09', text: 'Planned 11 workflows.' },
    { id: 3, who: 'priority', t: '09:00:20', text: 'Priced the fix at $1.40.' },
  ],
}

let h: Harness | null = null
beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  const missed = h?.unmatched() ?? []
  h?.restore()
  h = null
  vi.restoreAllMocks()
  expect(missed).toEqual([])
})

function mount(table: RouteTable, snapshot = SNAP(), audit: AuditRow[] = []): void {
  h = routeFetch(table)
  render(<FunctionStrip snapshot={snapshot} audit={audit} />)
}
const card = async (key: string): Promise<HTMLElement> => {
  const cards = await screen.findAllByRole('listitem')
  return cards.find((c) => c.getAttribute('data-agent') === key) as HTMLElement
}

describe('the five cards', () => {
  it('reads the team’s agents, the run’s state and the run’s counts by their exact URLs, and draws the five in order with their roles', async () => {
    mount(stripRoutes(DEPT, AGENTS, STATE))
    await screen.findByRole('heading', { name: 'The five agents' })
    expect(h!.calls().map((c) => `${c.method} ${c.url}`).sort()).toEqual(['GET /api/agent-counters?dept=pulse', 'GET /api/state?dept=pulse&since=0', 'GET /api/teams/pulse/agents'])
    const cards = screen.getAllByRole('listitem')
    expect(cards.map((c) => c.getAttribute('data-agent'))).toEqual(['identity', 'adaptation', 'priority', 'coordination', 'audit'])
    expect(within(cards[0]).getByText('Talks with you, keeps the brief')).toBeInTheDocument()
    expect(within(cards[4]).getByText('Checks every result')).toBeInTheDocument()
  })

  it('each pill and line comes from the rows: Working for the live agent, what each said last, Waiting for one that has said nothing', async () => {
    mount(stripRoutes(DEPT, AGENTS, STATE))
    const id = await card('identity')
    expect(within(id).getByText('Turned your brief into a charter: 12 must-haves.')).toBeInTheDocument()
    expect(within(id).getByText('Waiting')).toBeInTheDocument()
    const pr = await card('priority')
    expect(pr).toHaveAttribute('data-state', 'working')
    expect(within(pr).getByText('Working')).toBeInTheDocument()
    expect(within(pr).getByText('Priced the fix at $1.40.')).toBeInTheDocument()
    const co = await card('coordination')
    expect(within(co).getByText('Waiting')).toBeInTheDocument()
    expect(co.querySelector('.fs-line')).toBeNull() // it has said nothing, so there is no line to invent
  })

  it('the agent that holds the open question of a paused run is Needs you', async () => {
    const paused = { ...STATE, status: 'waiting', paused: { kind: 'question' }, chat: [{ id: 9, who: 'identity', t: '09:05:00', text: 'How should I finish?', pause: true }] }
    mount(stripRoutes(DEPT, AGENTS, paused))
    expect(within(await card('identity')).getByText('Needs you')).toBeInTheDocument()
  })

  it('draws nothing and reads nothing for a project with no team', () => {
    h = routeFetch({})
    const { container } = render(<FunctionStrip snapshot={{ ...SNAP(), caps: {} } as unknown as ProjectSnapshot} audit={[]} />)
    expect(container).toBeEmptyDOMElement()
    expect(h.calls()).toEqual([])
  })

  it('says so, with Try again, when the agents cannot be read', async () => {
    let n = 0
    mount({
      ...stripRoutes(DEPT, AGENTS, STATE),
      'GET /api/teams/pulse/agents': () => (++n === 1 ? errorEnvelope(500, 'internal', 'the agents are gone') : AGENTS),
    })
    expect(await screen.findByRole('alert')).toHaveTextContent('the agents are gone')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByRole('heading', { name: 'The five agents' })
  })
})

describe('the run’s counts on a card (D578)', () => {
  const rows = async (key: string): Promise<string[]> => Array.from((await card(key)).querySelectorAll('.fs-facts .agf-row')).map((r) => r.textContent ?? '')

  it('Identity, Adaptation and Audit say what they did in numbers, in the order of the deck; Priority and Coordination have none', async () => {
    mount(stripRoutes(DEPT, AGENTS, STATE, COUNTS))
    expect(await rows('identity')).toEqual(['Charter items12', 'Questions to you1', 'Conflicts decided0'])
    expect(await rows('adaptation')).toEqual(['Workflows planned11', 'Fixes proposed2', 'Assumptions3'])
    expect(await rows('audit')).toEqual(['Sent back2'])
    expect(await rows('priority')).toEqual([])
    expect(await rows('coordination')).toEqual([])
    expect((await card('priority')).querySelector('.fs-facts')).toBeNull()
  })

  it('a zero the files hold is drawn as 0, and a count they do not hold (null) is not drawn at all', async () => {
    mount(stripRoutes(DEPT, AGENTS, STATE, { ...COUNTS, identity: { charter_items: 0, questions: null, conflicts_decided: 0 }, audit: { sent_back: null } }))
    expect(await rows('identity')).toEqual(['Charter items0', 'Conflicts decided0'])
    expect((await card('audit')).querySelector('.fs-facts')).toBeNull()
  })

  it('a run that holds nothing countable draws no facts on any card', async () => {
    mount(stripRoutes(DEPT, AGENTS, STATE, NO_COUNTS))
    await card('identity')
    expect(document.querySelector('.fs-facts')).toBeNull()
  })

  it('a count that is not a whole number of 0 or more is not a count', async () => {
    mount(stripRoutes(DEPT, AGENTS, STATE, { identity: { charter_items: -1, questions: 1.5, conflicts_decided: '3' }, adaptation: { workflows_planned: true, fixes_proposed: NaN, assumptions: 4 }, audit: {} }))
    expect(await rows('identity')).toEqual([])
    expect(await rows('adaptation')).toEqual(['Assumptions4'])
  })

  it('the cards are still drawn, without facts and without an alert, when the counts cannot be read', async () => {
    mount({ ...stripRoutes(DEPT, AGENTS, STATE), 'GET /api/agent-counters?dept=pulse': () => errorEnvelope(500, 'internal', 'the counts are gone') })
    expect(within(await card('identity')).getByText('Talks with you, keeps the brief')).toBeInTheDocument()
    expect(document.querySelector('.fs-facts')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('every card has an About that is closed until clicked, and then says what the agent is for in the product’s own words', async () => {
    mount(stripRoutes(DEPT, AGENTS, STATE))
    const id = await card('identity')
    const toggle = within(id).getByRole('button', { name: 'About' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(within(id).queryByText(/^The only agent that talks to you/)).toBeNull()
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(await within(id).findByText('The only agent that talks to you. It turns your brief into a charter, asks when something is unclear, decides conflicts, and closes the run.')).toBeInTheDocument()
    const abouts = screen.getAllByRole('button', { name: 'About' })
    expect(abouts).toHaveLength(5)
    expect(abouts.filter((b) => b.getAttribute('aria-expanded') === 'true')).toHaveLength(1)
  })
})

describe('the strip stays current', () => {
  it('reads again every 10 s while it is on screen, and a failed refresh keeps the cards it has', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    try {
      let n = 0
      mount({
        ...stripRoutes(DEPT, AGENTS, STATE),
        'GET /api/teams/pulse/agents': () => {
          n += 1
          if (n === 1) return AGENTS
          if (n === 2) return [fnRow('identity'), fnRow('adaptation'), fnRow('priority'), fnRow('coordination', { live: true }), fnRow('audit')]
          return errorEnvelope(500, 'internal', 'busy')
        },
      })
      const pr = await card('priority')
      expect(pr).toHaveAttribute('data-state', 'working')
      await act(async () => {
        vi.advanceTimersByTime(10_000)
      })
      await waitFor(async () => expect(await card('coordination')).toHaveAttribute('data-state', 'working'))
      await act(async () => {
        vi.advanceTimersByTime(10_000)
      })
      await waitFor(() => expect(n).toBe(3))
      expect(screen.queryByRole('alert')).toBeNull() // the failed third read changed nothing
      expect(await card('coordination')).toHaveAttribute('data-state', 'working')
    } finally {
      vi.useRealTimers()
    }
  })

  it('the counts follow the run: read again every 10 s, and a failed refresh keeps the counts it has', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    try {
      let n = 0
      mount({
        ...stripRoutes(DEPT, AGENTS, STATE),
        'GET /api/agent-counters?dept=pulse': () => {
          n += 1
          if (n === 1) return COUNTS
          if (n === 2) return { ...COUNTS, audit: { sent_back: 3 } }
          return errorEnvelope(500, 'internal', 'busy')
        },
      })
      const sentBack = async (): Promise<string | undefined> => (await card('audit')).querySelector('.fs-facts .agf-row')?.textContent ?? undefined
      await waitFor(async () => expect(await sentBack()).toBe('Sent back2'))
      await act(async () => {
        vi.advanceTimersByTime(10_000)
      })
      await waitFor(async () => expect(await sentBack()).toBe('Sent back3'))
      await act(async () => {
        vi.advanceTimersByTime(10_000)
      })
      await waitFor(() => expect(n).toBe(3))
      expect(await sentBack()).toBe('Sent back3') // the failed third read blanked nothing
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('Audit sending a step back', () => {
  it('shows no rework line unless the audit rows record a send-back', async () => {
    mount(stripRoutes(DEPT, AGENTS, STATE), SNAP(), [{ seq: 1, at: 'x', action: 'node.retry', node_id: 'nd_2' }])
    await card('audit')
    expect(screen.queryByText(/sent .* back/)).toBeNull()
  })

  it('names the step and where it stands, and Audit’s pill says Sent back while the step is not handed in again', async () => {
    mount(stripRoutes(DEPT, AGENTS, STATE), SNAP('running'), [REWORK])
    expect(await screen.findByText('Audit sent Build the digest back. It is being redone (try 2).')).toBeInTheDocument()
    expect(within(await card('audit')).getByText('Sent back')).toBeInTheDocument()
  })

  it('once the step is handed in again the line stays, and Audit is no longer Sent back', async () => {
    mount(stripRoutes(DEPT, AGENTS, STATE), SNAP('done'), [REWORK])
    expect(await screen.findByText('Audit sent Build the digest back. It was redone and handed in again (try 2).')).toBeInTheDocument()
    expect(within(await card('audit')).queryByText('Sent back')).toBeNull()
  })
})

describe('See everything it did', () => {
  // an open dialog reads its own row again, in the run of the row
  const OPEN_ROW = { 'GET /api/teams/pulse/agents?run=run_1': [fnRow('audit')], 'GET /api/agent-counters?dept=pulse&run=run_1': COUNTS }
  const ACTIVITY = (n: number) => ({
    schema: 'activity/1',
    who: 'audit',
    found: true,
    events: Array.from({ length: n }, (_, i) => ({
      kind: 'judge',
      t: `09:${String(10 + i).padStart(2, '0')}:00`,
      title: i === 0 ? 'Judged W-7: 0.62, below the gate' : `Judged W-${8 + i}: 0.91`,
      text: i === 0 ? 'misses forwarded replies' : '',
      items: [],
    })),
  })

  it('is only on a card whose agent has a row, and opens that agent’s record: its role, about, and what it did newest first, 12 to a page', async () => {
    mount({ ...stripRoutes(DEPT, [fnRow('audit')], STATE), ...OPEN_ROW, 'GET /api/activity?dept=pulse&run=run_1&who=audit': ACTIVITY(14) })
    expect(within(await card('identity')).queryByRole('button', { name: 'See everything it did' })).toBeNull()
    fireEvent.click(within(await card('audit')).getByRole('button', { name: 'See everything it did' }))

    const dialog = await screen.findByRole('dialog', { name: 'Audit session' })
    expect(within(dialog).getByTestId('agent-session')).toHaveAttribute('data-sid', 'cs_audit')
    // the record's head: the agent's letter badge beside its name
    expect(dialog.querySelector('.as-facts-head .avatar')?.textContent).toBe('A')
    expect(within(dialog).getByRole('heading', { name: 'Audit' })).toBeInTheDocument()
    expect(within(dialog).getByText('Reads each result in full, scores it against its done-test and the charter, runs the tests on a clean copy, and sends back what falls short.')).toBeInTheDocument()
    expect(await within(dialog).findByRole('heading', { name: 'What it did, newest first' })).toBeInTheDocument()
    const rows = await within(dialog).findAllByRole('listitem')
    expect(rows).toHaveLength(12)
    // newest first: the last event the engine wrote is the first row, the first (below the gate, a cross) the last one on page 2
    expect(rows[0]).toHaveTextContent('09:23')
    expect(rows[0]).toHaveTextContent('Judged W-21: 0.91')
    fireEvent.click(within(dialog).getByRole('button', { name: /^Next/ }))
    const second = await within(dialog).findAllByRole('listitem')
    expect(second).toHaveLength(2)
    expect(second[1]).toHaveTextContent('Judged W-7: 0.62, below the gate')
    expect(second[1]).toHaveTextContent('misses forwarded replies')
    expect(within(second[1]).getByRole('img', { name: 'Fell short' })).toHaveTextContent('✗')
    expect(h!.calls().filter((c) => c.url.startsWith('/api/activity'))).toEqual([{ method: 'GET', url: '/api/activity?dept=pulse&run=run_1&who=audit' }])
  })

  it('the record shows the same counts the card does, read for the run of the row: GET /api/agent-counters?dept=pulse&run=run_1', async () => {
    mount({ ...stripRoutes(DEPT, [fnRow('audit')], STATE), ...OPEN_ROW, 'GET /api/activity?dept=pulse&run=run_1&who=audit': { schema: 'activity/1', who: 'audit', found: false, events: [] } })
    fireEvent.click(within(await card('audit')).getByRole('button', { name: 'See everything it did' }))
    const dialog = await screen.findByRole('dialog', { name: 'Audit session' })
    await waitFor(() => expect(Array.from(dialog.querySelectorAll('.ar-facts .agf-row')).map((r) => r.textContent)).toEqual(['Sent back2']))
    expect(h!.calls().filter((c) => c.url.startsWith('/api/agent-counters')).map((c) => c.url)).toContain('/api/agent-counters?dept=pulse&run=run_1')
  })

  it('an agent that belongs to no run has no log to read: the record says so and asks for nothing', async () => {
    mount({ ...stripRoutes(DEPT, [fnRow('audit', { run_id: null })], { ...QUIET_STATE, run_id: '' }) })
    fireEvent.click(within(await card('audit')).getByRole('button', { name: 'See everything it did' }))
    const dialog = await screen.findByRole('dialog', { name: 'Audit session' })
    expect(within(dialog).getByText('This agent has no run yet, so nothing is logged.')).toBeInTheDocument()
    expect(h!.calls().some((c) => c.url.startsWith('/api/activity'))).toBe(false)
    expect(h!.calls().filter((c) => c.url.includes('run=')).map((c) => c.url)).toEqual([]) // and no count of a run it does not have
  })

  it('says when the run recorded nothing for the agent, and when the log cannot be read', async () => {
    mount({ ...stripRoutes(DEPT, [fnRow('audit')], STATE), ...OPEN_ROW, 'GET /api/activity?dept=pulse&run=run_1&who=audit': { schema: 'activity/1', who: 'audit', found: false, events: [] } })
    fireEvent.click(within(await card('audit')).getByRole('button', { name: 'See everything it did' }))
    expect(await screen.findByText('This run recorded nothing for it yet.')).toBeInTheDocument()
    cleanup()
    h!.restore()
    mount({ ...stripRoutes(DEPT, [fnRow('audit')], STATE), ...OPEN_ROW, 'GET /api/activity?dept=pulse&run=run_1&who=audit': () => errorEnvelope(500, 'internal', 'the log is unreadable') })
    fireEvent.click(within(await card('audit')).getByRole('button', { name: 'See everything it did' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('the log is unreadable'))
  })
})

describe('the strip when there are the rows of five', () => {
  it('uses FIVE for the quiet state: every agent Waiting, and a button to open each', async () => {
    mount(stripRoutes(DEPT, FIVE, QUIET_STATE))
    const cards = await screen.findAllByRole('listitem')
    expect(cards.map((c) => within(c).getByText('Waiting').textContent)).toEqual(Array(5).fill('Waiting'))
    expect(screen.getAllByRole('button', { name: 'See everything it did' })).toHaveLength(5)
  })
})
