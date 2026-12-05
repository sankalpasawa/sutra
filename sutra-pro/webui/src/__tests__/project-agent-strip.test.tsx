import { render, screen, within } from '@testing-library/react'
import { AgentStrip, agentCards } from '../screens/project/AgentStrip'
import type { ProjectSnapshot } from '../api/project'

/* The agent strip above the file tree (project_view.js `stepsHtml` + `usedHtml` → React),
 * built from the live snapshot GET /api/projects/{id} already loads
 * (sutra_app/orchestrator/api/projects.py:171; the per-node usage is projects.py `_with_usage`,
 * :924). Pure render — no fetch, no server, no model quota. */

const PID = 'prj_abc123def456'

const SNAP: ProjectSnapshot = {
  project: { id: PID, title: 'Inbox digest agent', status: 'running', paused: false, stop_reason: '' },
  nodes: [
    // the planner is plumbing, not an agent: it must never reach the strip
    { id: 'nd_000000000001', project_id: PID, role: 'planner', state: 'done', calls: 2, usd: 0.1, minutes: 1 },
    {
      id: 'nd_000000000002',
      project_id: PID,
      role: 'worker',
      title: 'Read Gmail',
      state: 'done',
      attempt: 1,
      calls: 6,
      usd: 0.82,
      minutes: 3.4,
      scope: ['digest/'],
    },
    {
      id: 'nd_000000000003',
      project_id: PID,
      role: 'worker',
      title: 'Build the digest',
      state: 'running',
      attempt: 2,
      calls: 9,
      usd: 1.41,
      minutes: 5.1,
      depends_on: ['nd_000000000002'],
    },
    {
      id: 'nd_000000000004',
      project_id: PID,
      role: 'worker',
      title: 'Send it on Slack',
      state: 'queued',
      attempt: 1,
      calls: null,
      usd: null,
      minutes: null,
      depends_on: ['nd_000000000003'],
    },
    {
      id: 'nd_000000000005',
      project_id: PID,
      role: 'reviewer',
      plan_ref: 'rev',
      state: 'failed',
      attempt: 1,
      calls: 3,
      usd: null,
      minutes: 0.4,
      failure_reason: 'stopped: stopped by you',
    },
  ],
  edges: [],
  caps: { plan: [{ ref: 'a1', dept: 'pulse' }] },
  spend: { calls: 18, usd: 2.33 },
  approvals: [],
  cards: [],
  system_cards: [],
  questions: [],
  request: 'Read my Gmail and send a short Slack digest.',
  last_message_seq: 0,
}

const strip = (): HTMLElement => screen.getByRole('group', { name: 'The agents on this project' })
const cardOf = (nodeId: string): HTMLElement => {
  const el = strip().querySelector(`[data-node="${nodeId}"]`)
  if (!el) throw new Error(`no card for ${nodeId}`)
  return el as HTMLElement
}

describe('the agent strip is the project’s real agents', () => {
  it('draws one card per agent of the snapshot, and never the planner', () => {
    render(<AgentStrip snapshot={SNAP} />)
    const cards = strip().querySelectorAll('.agent-card')
    expect(cards).toHaveLength(4)
    expect(strip().querySelector('[data-node="nd_000000000001"]')).toBeNull()
    expect(agentCards(SNAP).map((c) => c.id)).toEqual([
      'nd_000000000002',
      'nd_000000000003',
      'nd_000000000004',
      'nd_000000000005',
    ])
  })

  it('each card carries who it is, its state, what it is doing and what it used', () => {
    render(<AgentStrip snapshot={SNAP} />)

    // who + state + what it may change + its usage (project_view.js `usedHtml`)
    const read = cardOf('nd_000000000002')
    expect(within(read).getByText('Read Gmail')).toBeInTheDocument()
    expect(within(read).getByText('Done')).toBeInTheDocument()
    expect(within(read).getByText('May change: digest/')).toBeInTheDocument()
    expect(within(read).getByText('Used: 6 calls, 3.4 minutes, about $0.82')).toBeInTheDocument()
    expect(read).toHaveAttribute('data-state', 'done')

    // a working step says so, carries its try number and what it starts after
    const build = cardOf('nd_000000000003')
    expect(within(build).getByText('Working')).toBeInTheDocument()
    expect(within(build).getByText('(try 2)')).toBeInTheDocument()
    expect(within(build).getByText('Starts after: Read Gmail')).toBeInTheDocument()
    expect(within(build).getByText('Used: 9 calls, 5.1 minutes, about $1.41')).toBeInTheDocument()
    expect(build.className).toContain('working')

    // a step that has made no call says so — never "$0.00"
    const send = cardOf('nd_000000000004')
    expect(within(send).getByText('Waiting to start')).toBeInTheDocument()
    expect(within(send).getByText('Nothing used yet')).toBeInTheDocument()

    // the reviewer: its own name, why it did not finish, and calls with no price
    const reviewer = cardOf('nd_000000000005')
    expect(within(reviewer).getByText('The reviewer')).toBeInTheDocument()
    expect(within(reviewer).getByText('Did not finish')).toBeInTheDocument()
    expect(within(reviewer).getByText('You stopped it.')).toBeInTheDocument()
    expect(within(reviewer).getByText('Used: 3 calls, under a minute, no price yet')).toBeInTheDocument()
  })

  it('every card has one "See everything it did" button, and nothing is read before it is pressed', () => {
    render(<AgentStrip snapshot={SNAP} />)
    const buttons = within(strip()).getAllByRole('button', { name: 'See everything it did' })
    expect(buttons).toHaveLength(4)
    for (const id of ['nd_000000000002', 'nd_000000000003', 'nd_000000000004', 'nd_000000000005']) {
      expect(within(cardOf(id)).getAllByRole('button', { name: 'See everything it did' })).toHaveLength(1)
    }
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a step whose own engine asked a question says it waits for the owner', () => {
    const asked: ProjectSnapshot = {
      ...SNAP,
      questions: [
        { node_id: 'nd_000000000003', message_id: 42, text: 'Keep working?', options: ['Yes', 'No'] },
      ],
    }
    render(<AgentStrip snapshot={asked} />)
    expect(within(cardOf('nd_000000000003')).getByText('Waiting for your answer')).toBeInTheDocument()
    // only that step — the others keep their own state
    expect(within(cardOf('nd_000000000002')).getByText('Done')).toBeInTheDocument()
  })

  it('draws nothing at all while the plan has no step — never an invented agent', () => {
    const { container } = render(<AgentStrip snapshot={{ ...SNAP, nodes: [SNAP.nodes[0]] }} />)
    expect(container.querySelector('.agent-strip')).toBeNull()
    expect(screen.queryByRole('group', { name: 'The agents on this project' })).toBeNull()
  })
})
