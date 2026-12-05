/** Raw AI chat: "This call" (the exact SYSTEM / PROMPT / RAW REPLY of one call) and "Whole session" (the agent's whole Claude session,
 *  drawn by the shared AgentSession in raw mode). The agent comes from the picked call's `fn`; the session is that agent's, NOT the team's chat.
 *
 *  Every request is an EXACT `METHOD path?query` (src/test/liveHarness.ts). Nothing here starts a run or a model call. */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { callRow, callsPage, closeRaw, fullCall, openRaw } from '../test/openRaw'
import { GOLDEN, page, tailUrl } from '../test/sessionKit'
import screenSource from '../screens/RawChatScreen.tsx?raw'
import railStyles from '../styles/rawchat.css?raw'

afterEach(() => {
  cleanup()
  closeRaw()
})

const agentRow = (agent: string, sid: string): Record<string, unknown> => ({
  agent, label: agent, kind: 'builder', title: agent, session_id: sid, node_id: 'n', run_id: 'r_1', task_id: null, state: 'done',
  live: false, status: 'active', own: null, effective: {}, usage: { calls: 0, usd: 0, tokens_in: 0, tokens_out: 0, by_purpose: {} }, last_at: null,
})

const TABLE = {
  'GET /api/departments': [{ id: 'd_1', name: 'Web' }],
  'GET /api/runlist?dept=d_1': { live: 'r_1', runs: [{ id: 'r_1', title: 'Launch', status: 'done' }] },
  'GET /api/calls?dept=d_1&run=r_1&offset=0&limit=50': callsPage([callRow(1, { fn: 'W-3' })], { run: 'r_1' }),
  'GET /api/call?dept=d_1&run=r_1&id=1': fullCall(1, { fn: 'W-3' }),
}
const ENTRY = '/raw?team=d_1&run=r_1'

async function pickCall(): Promise<void> {
  fireEvent.click((await screen.findByText('#1')).closest('button') as HTMLButtonElement)
  await screen.findByText('RAW REPLY')
}

describe('Whole session', () => {
  it('reads that call\'s AGENT session: the team\'s agent list for the run, then that session\'s newest 100 events', async () => {
    const h = await openRaw(
      {
        ...TABLE,
        'GET /api/teams/d_1/agents?run=r_1': [agentRow('identity', 'cs_other'), agentRow('W-3', GOLDEN.session_id)],
        [tailUrl(GOLDEN.session_id)]: GOLDEN,
      },
      ENTRY,
    )
    await pickCall()
    fireEvent.click(screen.getByRole('button', { name: 'Whole session' }))

    await screen.findByRole('list', { name: 'Every event of the session' })
    const tail = h.calls().map((c) => `${c.method} ${c.url}`)
    const at = tail.indexOf('GET /api/teams/d_1/agents?run=r_1')
    expect(at).toBeGreaterThan(-1)
    expect(tail[at + 1]).toBe(tailUrl(GOLDEN.session_id)) // the agent's session, and nothing about the team chat
    expect(tail.filter((u) => u.includes('/api/chats/'))).toEqual([tailUrl(GOLDEN.session_id)])
    expect(h.unmatched()).toEqual([])
  })

  it('says so when the call\'s agent has no session yet, and switching back to This call shows the call again', async () => {
    await openRaw({ ...TABLE, 'GET /api/teams/d_1/agents?run=r_1': [agentRow('identity', 'cs_other')] }, ENTRY)
    await pickCall()
    fireEvent.click(screen.getByRole('button', { name: 'Whole session' }))
    await screen.findByText('That agent has not started yet.')
    expect(screen.queryByText('RAW REPLY')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'This call' }))
    expect(screen.getByText('RAW REPLY')).toBeInTheDocument()
  })

  it('a live agent row gets the same switch: its session is read by the agent\'s name', async () => {
    const h = await openRaw(
      {
        ...TABLE,
        'GET /api/calls?dept=d_1&run=r_1&offset=0&limit=50': callsPage([], { run: 'r_1', live: true }),
        'GET /api/agent-live?dept=d_1&run=r_1': { at: 1, run: 'r_1', live: true, agents: { 'W-2': { call: 7, text: 'drafting the brief', tools: 0 } } },
        'GET /api/teams/d_1/agents?run=r_1': [agentRow('W-2', GOLDEN.session_id)],
        [tailUrl(GOLDEN.session_id)]: page({ session_id: GOLDEN.session_id, events: GOLDEN.events }),
      },
      ENTRY,
    )
    fireEvent.click((await screen.findByText('writing now', {}, { timeout: 4000 })).closest('button') as HTMLButtonElement)
    fireEvent.click(screen.getByRole('button', { name: 'Whole session' }))
    await screen.findByRole('list', { name: 'Every event of the session' })
    expect(h.calls().some((c) => c.url === tailUrl(GOLDEN.session_id).replace('GET ', ''))).toBe(true)
    expect(h.unmatched()).toEqual([])
  }, 10000)
})

describe('This call', () => {
  it('still shows SYSTEM PROMPT, PROMPT and RAW REPLY with their text and a Copy button each', async () => {
    await openRaw(TABLE, ENTRY)
    await pickCall()
    const chat = screen.getByRole('article', { name: 'The picked call' })
    expect(within(chat).getByText('SYSTEM PROMPT')).toBeInTheDocument()
    expect(within(chat).getByText('PROMPT')).toBeInTheDocument()
    expect(within(chat).getByText('RAW REPLY')).toBeInTheDocument()
    expect(within(chat).getByText('Asha says: done')).toBeInTheDocument()
    expect(within(chat).getByText('Ask asha for the next step')).toBeInTheDocument()
    expect(within(chat).getAllByRole('button', { name: /^Copy the / })).toHaveLength(3)
    expect(screen.getByRole('button', { name: 'This call' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('has no switch until a call is picked', async () => {
    await openRaw(TABLE, ENTRY)
    await screen.findByText('#1')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Whole session' })).toBeNull())
  })
})

describe('the copy button is the shared one', () => {
  it('RawChatScreen.tsx defines no CopyButton of its own and imports components/ui/CopyButton', () => {
    expect(screenSource).not.toMatch(/function\s+CopyButton|const\s+CopyButton/)
    expect(screenSource).toMatch(/from '\.\.\/components\/ui\/CopyButton'/)
  })

  it('the "Show more" button and its .rc-more rule are gone', () => {
    expect(screenSource).not.toMatch(/Show more|loadMore|rc-more/)
    expect(railStyles).not.toMatch(/\.rc-more/)
  })
})
