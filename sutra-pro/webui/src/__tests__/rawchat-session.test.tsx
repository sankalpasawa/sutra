/** "Whole session" of Raw chat: the session of the agent that made the open call, never the chat of the team. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { callRow, calls, callsPage, callsUrl, closeRaw, ENTRY, fullCall, openRaw, pane, WEB, where } from '../test/openRaw'
import { GOLDEN, page, tailUrl } from '../test/sessionKit'

afterEach(closeRaw)

const AGENTS = 'GET /api/teams/web/agents?run=r1'
const agentRow = (agent: string, sid: string): Record<string, unknown> => ({
  agent, label: agent, kind: 'builder', title: agent, session_id: sid, node_id: 'n', run_id: 'r1', task_id: null, state: 'done',
  live: false, status: 'active', own: null, effective: {}, usage: { calls: 0, usd: 0, tokens_in: 0, tokens_out: 0, by_purpose: {} }, last_at: null,
})
const whole = (): void => void fireEvent.click(screen.getByRole('radio', { name: 'Whole session' }))

it('reads the session of the agent of that call, and nothing of the chat of the team', async () => {
  const h = await openRaw({ ...WEB, [AGENTS]: [agentRow('identity', 'cs_other'), agentRow('audit', GOLDEN.session_id)], [tailUrl(GOLDEN.session_id)]: GOLDEN }, ENTRY)
  await screen.findByRole('heading', { name: 'Answer 2' })
  whole()
  await waitFor(() => expect(h.calls().filter((c) => c.url.includes('/api/chats/')).map((c) => `${c.method} ${c.url}`)).toEqual([tailUrl(GOLDEN.session_id)]))
  expect(await within(pane()).findByRole('button', { name: 'Conversation' })).toHaveAttribute('aria-pressed', 'true')
  expect(where()).toBe(`${ENTRY}&call=2&show=session`)
  expect(h.unmatched()).toEqual([])
})

it('an agent without a session yet says so, and "This call" brings the call back', async () => {
  await openRaw({ ...WEB, [AGENTS]: [agentRow('identity', 'cs_other')] }, ENTRY)
  await screen.findByRole('heading', { name: 'Answer 2' })
  whole()
  await screen.findByText(/has not started yet/)
  expect(screen.queryByRole('region', { name: 'Reply' })).toBeNull()
  fireEvent.click(screen.getByRole('radio', { name: 'This call' }))
  expect(await screen.findByRole('region', { name: 'Reply' })).toBeInTheDocument()
})

it('an agent that writes now has the same switch', async () => {
  const h = await openRaw(
    {
      ...WEB,
      [callsUrl()]: callsPage([callRow(1)], { live: true }),
      'GET /api/call?dept=web&run=r1&id=1': fullCall(1),
      'GET /api/agent-live?dept=web&run=r1': { at: 1, agents: { audit: { call: 7, text: 'drafting the brief', tools: 0 } } },
      [AGENTS]: [agentRow('audit', GOLDEN.session_id)],
      [tailUrl(GOLDEN.session_id)]: page({ session_id: GOLDEN.session_id, events: GOLDEN.events }),
    },
    ENTRY,
  )
  await waitFor(() => fireEvent.click(within(calls()).getByTitle('drafting the brief')), { timeout: 4000 })
  whole()
  await waitFor(() => expect(h.calls().some((c) => `${c.method} ${c.url}` === tailUrl(GOLDEN.session_id))).toBe(true))
  expect(h.unmatched()).toEqual([])
}, 10_000)
