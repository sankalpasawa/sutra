/** The Agents tab of the chat column: each row has a "Session" action that opens the agent panel for THAT ROW's session
 *  (the transcript URL carries the row's `session_id`, never the chat that is open behind it). Exact URLs; every call is a GET. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'

vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())

import { AgentsTab } from '../components/chat/AgentsTab'
import type { TeamAgent } from '../api/chat'
import { GOLDEN, tailUrl } from '../test/sessionKit'

let h: Harness

const row = (agent: string, label: string, sid: string): TeamAgent => ({
  agent,
  label,
  kind: 'function',
  title: label,
  session_id: sid,
  node_id: `n-${agent}`,
  run_id: 'run-1',
  task_id: null,
  state: 'idle',
  live: false,
  status: 'active',
  own: null,
  effective: { provider: 'claude', model: 'sonnet' },
  usage: { calls: 2, usd: 0.1, tokens_in: 100, tokens_out: 50, by_purpose: {} },
  last_at: '2026-12-01T10:00:12.000Z',
})

const AGENTS = [row('writer', 'Writer', 'cs_writer'), row('audit', 'Audit', 'cs_audit')]

afterEach(() => {
  h?.restore()
  expect(h?.unmatched() ?? []).toEqual([])
})

async function mount(): Promise<void> {
  h = routeFetch({
    'GET /api/teams/web-design/agents': AGENTS,
    // the open panel reads its own row again (in the run of the row)
    'GET /api/teams/web-design/agents?run=run-1': AGENTS,
    [tailUrl('cs_audit')]: { ...GOLDEN, session_id: 'cs_audit' },
    [tailUrl('cs_writer')]: { ...GOLDEN, session_id: 'cs_writer' },
  })
  render(<AgentsTab deptId="web-design" activeSid="cs_open_behind" onOpen={() => {}} />)
  await screen.findByRole('button', { name: 'Session of Audit' })
}

const transcripts = (): string[] => h.calls().filter((c) => c.url.includes('/transcript')).map((c) => `${c.method} ${c.url}`)

describe('AgentsTab: Session per row', () => {
  it('opens the panel with that row\'s session_id, not the active chat', async () => {
    await mount()
    expect(transcripts()).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Session of Audit' }))
    expect(await screen.findByRole('dialog', { name: 'Audit session' })).toBeInTheDocument()
    await screen.findByText('I will read the page first.')
    expect(transcripts()).toEqual(['GET /api/chats/cs_audit/transcript?limit=100'])
  })

  it('each row opens its own: a second row reads its own session', async () => {
    await mount()
    fireEvent.click(screen.getByRole('button', { name: 'Session of Writer' }))
    await screen.findByRole('dialog', { name: 'Writer session' })
    await waitFor(() => expect(transcripts()).toEqual(['GET /api/chats/cs_writer/transcript?limit=100']))
  })

  it('Esc closes the panel and the list stays', async () => {
    await mount()
    fireEvent.click(screen.getByRole('button', { name: 'Session of Audit' }))
    const dialog = await screen.findByRole('dialog', { name: 'Audit session' })
    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('button', { name: 'Session of Audit' })).toBeInTheDocument()
  })
})
