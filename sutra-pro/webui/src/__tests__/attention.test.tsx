import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { bootServed, errorEnvelope, routeFetch, type Harness } from '../test/liveHarness'

/** The Attention front door, served: every card is what GET /api/needs-you and GET /api/heads-up sent, in their wire shape; a failed
 *  read is an honest error and an empty answer is "All clear" — never a sample card. */

const QUESTION = {
  message_id: 42,
  session_id: 'cs_dept_inbox',
  kind: 'question',
  dept_id: 'inbox',
  dept_name: 'Inbox digest',
  text: 'The digest reads cleanly, but two threads looked urgent. Keep working on it, or take it as it is?',
  options: ['Keep working', 'Take it as it is'],
  asked_at: '2026-12-04T09:00:00Z',
  waiting_s: 240,
  stale: false,
  change_id: null,
  adds: [],
}
const APPROVAL = {
  message_id: 60,
  session_id: 'cs_org',
  kind: 'approval',
  dept_id: null,
  dept_name: '',
  text: 'Add a new team, Pulse, to your org?',
  options: ['Approve', 'Not now'],
  asked_at: '2026-12-03T09:00:00Z',
  waiting_s: 90000,
  stale: true,
  change_id: 'chg-1042',
  adds: [],
}
const head = (over: Record<string, unknown>): Record<string, unknown> => ({
  kind: 'problem',
  tone: 'err',
  task_id: 'tsk_0a1b2c3d4e5f',
  dept_id: 'sorting',
  dept_name: 'Sorting',
  title: 'Sort the inbox by sender',
  status: 'crashed',
  text: 'Sorting ran into a problem on "Sort the inbox by sender"',
  outcome: 'the test failed twice in a row',
  at: '2026-12-04T07:30:00Z',
  since_s: 7200,
  retry: true,
  project_id: null,
  ...over,
})
const QUIET = head({
  kind: 'quiet',
  tone: 'warn',
  task_id: 'tsk_1a2b3c4d5e6f',
  dept_id: 'research',
  dept_name: 'Research',
  title: 'Find a Slack webhook',
  status: 'running',
  text: 'Research has gone quiet on "Find a Slack webhook": no sign of work for 15m',
  outcome: '',
  since_s: 900,
  retry: false,
})
const FINISHED = head({
  kind: 'finished',
  tone: 'ok',
  task_id: 'tsk_2a3b4c5d6e7f',
  dept_id: 'digest',
  dept_name: 'Inbox digest',
  title: 'Build the digest',
  status: 'done',
  text: 'Inbox digest finished "Build the digest"',
  outcome: '',
  since_s: 12600,
  retry: false,
  project_id: 'prj_9f8e7d6c5b4a',
})

const SIDE_READS = { 'GET /api/ops/attention': { quiet_hours: null, nudges_per_hour: 0 }, 'GET /api/limits': {} }

let net: Harness
let unboot: () => void

async function mount(table: Record<string, unknown>): Promise<void> {
  net = routeFetch({ ...SIDE_READS, ...table } as Parameters<typeof routeFetch>[0])
  unboot = bootServed()
  vi.resetModules()
  const { AttentionScreen } = await import('../screens/AttentionScreen')
  render(
    <MemoryRouter>
      <AttentionScreen />
    </MemoryRouter>,
  )
}

afterEach(() => {
  net?.restore()
  unboot?.()
  vi.resetModules()
})

describe('AttentionScreen (served)', () => {
  it('shows the Needs you cards with their question text and options as buttons', async () => {
    await mount({ 'GET /api/needs-you': [QUESTION, APPROVAL], 'GET /api/heads-up': [] })
    expect(await screen.findByText(/two threads looked urgent/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Attention', level: 1 })).toBeInTheDocument()

    // a team question, answered IN PLACE (no navigation) — its options are buttons on the card
    expect(screen.getByRole('button', { name: 'Keep working' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Take it as it is' })).toBeInTheDocument()

    // an approval card shows its own decision options
    expect(screen.getByText('Add a new team, Pulse, to your org?')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Not now' })).toBeInTheDocument()

    // the two feeds are read once each, at their exact URLs
    const gets = net.calls().map((c) => `${c.method} ${c.url}`)
    expect(gets.filter((k) => k === 'GET /api/needs-you')).toHaveLength(1)
    expect(gets.filter((k) => k === 'GET /api/heads-up')).toHaveLength(1)
    expect(net.unmatched()).toEqual([])
  })

  it('shows the heads-up and finished lanes', async () => {
    await mount({ 'GET /api/needs-you': [], 'GET /api/heads-up': [head({}), QUIET, FINISHED] })
    expect(await screen.findByRole('heading', { name: 'Heads up' })).toBeInTheDocument()
    expect(screen.getByText(/Sorting ran into a problem/)).toBeInTheDocument()
    expect(screen.getByText(/Research has gone quiet/)).toBeInTheDocument()
    // the finished lane lists each team's completed task by its title
    fireEvent.click(screen.getByRole('button', { name: /^Finished lately \(\d+\)$/ }))
    expect(screen.getByText('Build the digest')).toBeInTheDocument()
  })

  it('says "All clear" when nothing waits, and draws no card', async () => {
    await mount({ 'GET /api/needs-you': [], 'GET /api/heads-up': [] })
    expect(await screen.findByRole('heading', { name: 'Nothing needs you right now' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Keep working' })).not.toBeInTheDocument()
    expect(screen.queryByText(/two threads looked urgent/)).not.toBeInTheDocument()
  })

  it('says it could not load when GET /api/needs-you fails, and shows no sample card', async () => {
    await mount({
      'GET /api/needs-you': () => errorEnvelope(500, 'internal', 'needs-you is down'),
      'GET /api/heads-up': [],
    })
    expect(await screen.findByRole('heading', { name: 'Attention is not available right now' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(screen.queryByText(/two threads looked urgent/)).not.toBeInTheDocument()
    expect(screen.queryByText('Nothing needs you right now')).not.toBeInTheDocument()
  })
})
