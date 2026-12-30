/** "Whole session" of Raw chat: the session of the agent that made the open call, never the chat of the team. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { callRow, calls, callsPage, callsUrl, closeRaw, ENTRY, fullCall, openRaw, pane, WEB, where } from '../test/openRaw'
import { GOLDEN, engineCall, page, tailUrl } from '../test/sessionKit'
import type { RouteTable } from '../test/liveHarness'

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
  expect(await within(pane()).findByRole('radio', { name: 'Conversation' })).toBeChecked()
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

describe('the head of the whole session', () => {
  const SID = 'cs_w3'
  const builder = [callRow(2, { fn: 'W-3' }), callRow(1)]
  const says = (n: number) => engineCall(n, 'W-3', { t: '10:00:01' })
  const table = (session: RouteTable): RouteTable => ({
    ...WEB,
    [callsUrl()]: callsPage(builder, { fns: [{ fn: 'W-3', calls: 23, usd: 0.74, unkept: 2 }, { fn: 'identity', calls: 1, usd: 0.1, unkept: 0 }] }),
    'GET /api/call?dept=web&run=r1&id=2': fullCall(2, { fn: 'W-3' }),
    [AGENTS]: [agentRow('W-3', SID)],
    ...session,
  })
  const tail = (events: ReturnType<typeof says>[], before: number | null, over = {}) => page({ session_id: SID, source: 'engine', agent: { name: 'W-3', kind: 'step', run_id: 'r1', task_id: 't' }, events, prev_before: before, next_after: 900, ...over })

  it('it opens at the first word: all that came before is read by itself; the head says since when, and what the calls cost', async () => {
    await openRaw(
      table({
        [tailUrl(SID)]: tail([says(7), says(8)], 700),
        [`GET /api/chats/${SID}/transcript?before=700&limit=100`]: tail([says(4), says(5)], 400),
        [`GET /api/chats/${SID}/transcript?before=400&limit=100`]: tail([says(1)], null),
      }),
      ENTRY,
    )
    await screen.findByRole('heading', { name: 'Answer 2' })
    whole()
    const head = await within(pane()).findByRole('heading', { name: 'Builder, from the first word on' })
    expect(head.parentElement).toHaveTextContent(/W3.*, since .+\. 23 calls, \$0\.74\. 2 of them were not kept word for word/)
    const talk = within(pane()).getByRole('region', { name: 'Conversation' })
    expect(talk.textContent!.indexOf('reply of call 1')).toBeLessThan(talk.textContent!.indexOf('reply of call 8'))
    expect(talk.scrollTop).toBe(0)
    expect(screen.queryByRole('button', { name: 'Show what came before' })).toBeNull()
    // the faces and names of the page: a turn is Builder's, never "W-3"
    expect(within(talk).getAllByRole('region', { name: /^Builder/ }).length).toBeGreaterThan(0)
  })

  it('one that is longer than can be held at once says that it shows the newest part', async () => {
    const many = (from: number) => Array.from({ length: 100 }, (_, i) => says(from + i))
    const pages = Object.fromEntries([500, 400, 300, 200].map((from) => [`GET /api/chats/${SID}/transcript?before=${(from + 100) * 100}&limit=100`, tail(many(from), from * 100)]))
    await openRaw(table({ [tailUrl(SID)]: tail(many(600), 60000), ...pages }), ENTRY)
    await screen.findByRole('heading', { name: 'Answer 2' })
    whole()
    await within(pane()).findByRole('heading', { name: 'Builder, the newest part' }, { timeout: 8000 })
    expect(screen.getByRole('button', { name: 'Show what came before' })).toBeInTheDocument()
  }, 20_000)
})
