/** The menu under the name of a chat: whom to talk to, the raw session, where the words go, and the other chats of the app. Every URL is exact. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import type { TeamAgent } from '../api/chat'
import { ChatPage } from '../components/chat/ChatPage'
import { LiveChat } from '../components/chat/LiveChat'
import type { LiveChatProps } from '../components/chat/LiveChat'
import { sessionWire, wire } from '../test/fixtures/chatWire'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Handler, Harness, Json, RouteTable } from '../test/liveHarness'
import { GOLDEN, tailUrl } from '../test/sessionKit'

const TEAM = 'cs_team'
const BUILDER = 'cs_builder'
const AGENTS = 'GET /api/teams/web-design/agents'
const WORDS = 'I will read the page first.' // the first line of the recorded session
const agent = (over: Partial<TeamAgent>): Json =>
  ({ agent: 'W-1', label: 'W-1', kind: 'step', title: 'The menu page', session_id: BUILDER, node_id: 'w1', run_id: 'run-1', task_id: null, state: 'working', live: true, status: 'active', own: null, effective: {}, ...over }) as unknown as Json
const LIST = [agent({ agent: 'audit', label: 'Audit', kind: 'function', title: '', session_id: 'cs_audit', node_id: 'audit', live: false }), agent({})] as Json
const chatOf = (sid: string, over: Parameters<typeof sessionWire>[0] = {}, said = ''): RouteTable => ({
  [`GET /api/chats/${sid}`]: sessionWire({ id: sid, kind: 'department', node_id: 'web-design', title: 'Web Design', ...over }) as unknown as Json,
  [`GET /api/chats/${sid}/messages?after=0&limit=200`]: { messages: said ? [wire({ id: 1, session_id: sid, text: said })] : [], next_after: said ? 1 : 0 } as unknown as Json,
  [`GET /api/chats/${sid}/providers`]: { providers: [], chosen: null, effective: {} },
})
const session = (sid: string): RouteTable => ({
  [tailUrl(sid)]: { ...GOLDEN, session_id: sid } as unknown as Json,
  [`GET /api/chats/${sid}/transcript?after=${GOLDEN.next_after}&limit=100`]: { ...GOLDEN, session_id: sid, events: [] } as unknown as Json,
})

let h: Harness
const open = async (props: Partial<LiveChatProps> = {}, over: RouteTable = {}): Promise<void> => {
  h = routeFetch({ ...chatOf(TEAM, {}, 'The plan is ready.'), [AGENTS]: LIST, ...over })
  render(<LiveChat sid={TEAM} who="Chief of Staff" deptId="web-design" numbers={{ 'W-1': 1 }} {...props} />, { wrapper: MemoryRouter })
  await screen.findByText('The plan is ready.')
}
const menu = (): HTMLElement => {
  fireEvent.click(screen.getByRole('button', { expanded: false }))
  return screen.getByRole('menu', { name: 'This chat' })
}
const pick = (name: RegExp | string): void => void fireEvent.click(within(menu()).getByRole(/Builder|Reviewer|Chief/.test(String(name)) ? 'menuitemradio' : 'menuitem', { name }))
const reads = (part: string): string[] => h.calls().filter((c) => c.url.includes(part)).map((c) => `${c.method} ${c.url}`)
const box = (): HTMLElement | null => screen.queryByRole('textbox', { name: /^Message / })

beforeEach(() => localStorage.clear())
afterEach(async () => {
  await act(async () => {})
  const stray = h.unmatched()
  cleanup()
  h.restore()
  expect(stray).toEqual([])
})

describe('whom to talk to', () => {
  it('of a run that is over takes no note', async () => {
    await open({}, chatOf(BUILDER, { kind: 'step', node_id: 'w1', title: 'W-1 · The menu page', writable: false }, 'The page has its colours.'))
    pick(/Builder 1/)
    expect(await screen.findByText('A note reaches it only while its run works.')).toBeInTheDocument()
    expect(box()).toBeNull()
  })

  it('opens the chat of an agent in the same column, where the words are a note, and leads back', async () => {
    await open({ words: 'team' }, chatOf(BUILDER, { kind: 'step', node_id: 'w1', title: 'W-1', writable: false }, 'The page has its colours.'))
    pick(/Builder 1/)
    expect(await screen.findByText('The page has its colours.')).toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: 'Chat with the Builder 1' })).toBeInTheDocument()
    expect(await screen.findByPlaceholderText('A note for the Builder 1, read at the next step…')).toBeInTheDocument()
    pick(/Chief of Staff/)
    expect(await screen.findByText('The plan is ready.')).toBeInTheDocument()
  })
})

describe('every word of it', () => {
  it('is read only when it is asked for, takes the place of the message box, and gives it back', async () => {
    await open({}, session(TEAM))
    expect(reads('/transcript')).toEqual([])
    pick(/Every word of it/)
    expect(await screen.findByText(WORDS)).toBeInTheDocument()
    expect(reads('/transcript')).toEqual([tailUrl(TEAM)])
    expect(box()).toBeNull()
    expect(screen.queryByRole('button', { name: 'Open wide' })).not.toBeInTheDocument() // this chat is no agent's
    fireEvent.click(screen.getByRole('button', { name: 'Back to the chat' }))
    expect(screen.queryByText(WORDS)).not.toBeInTheDocument()
    expect(box()).toBeInTheDocument()
  })

  it('reads on from where it was when the chat moves', async () => {
    await open({}, session(TEAM))
    pick(/Every word of it/)
    await screen.findByText(WORDS)
    act(() => h.emit('chat.live', { v: 1, conversation_id: TEAM, generation_id: 'gen-1', message_id: 5, attempt: 1, seq: 1, ts: '2026-05-12T10:00:00.000Z', type: 'turn.accepted', payload: { attempt_no: 1 } }))
    await waitFor(() => expect(reads('/transcript')).toEqual([tailUrl(TEAM), `GET /api/chats/${TEAM}/transcript?after=${GOLDEN.next_after}&limit=100`]))
  })

  it('of an agent opens wide, and Escape gives the focus back', async () => {
    await open({}, { ...chatOf(BUILDER, { kind: 'step', node_id: 'w1', title: 'W-1', writable: false }), ...session(BUILDER), [`${AGENTS}?run=run-1`]: LIST })
    pick(/Builder 1/)
    await screen.findByRole('complementary', { name: 'Chat with the Builder 1' })
    pick(/Every word of it/)
    await screen.findByText(WORDS)
    const wide = screen.getByRole('button', { name: 'Open wide' })
    wide.focus()
    fireEvent.click(wide)
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(wide).toHaveFocus()
  })
})

describe('where the words go', () => {
  const ONLY_ASKED = 'POST /api/chats/cs_team/direct'
  const TO_THE_TEAM = 'POST /api/chats/cs_team/messages'
  const send = (text: string): void => {
    fireEvent.change(box()!, { target: { value: text } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  }
  /** Every write, and what it says that it is. */
  const sent = (): Array<[string, unknown]> =>
    h.calls().filter((c) => c.method === 'POST').map((c) => {
      const b = c.body as { mode?: string; aside?: boolean; start?: boolean }
      return [`${c.method} ${c.url}`, b.mode ?? (b.aside ? 'aside' : b.start ? 'start' : undefined)]
    })
  const ANSWERS: RouteTable = { [ONLY_ASKED]: { message_id: 7, turn: 'started' }, [TO_THE_TEAM]: { message_id: 7, turn: 'started' }, [`GET /api/chats/${TEAM}/providers`]: { providers: [], chosen: null, effective: {}, ask: true } }

  const toTeam = (): HTMLElement | null => screen.queryByRole('button', { name: 'Let the team do it' })

  it('where nothing runs, to the chat itself: a question starts no run, only the button does', async () => {
    await open({}, ANSWERS)
    await waitFor(() => expect(reads('/api/chats/cs_team')).toContain(`GET /api/chats/${TEAM}`))
    expect(toTeam()).toBeNull()
    send('What did this cost?')
    await waitFor(() => expect(sent()).toEqual([[ONLY_ASKED, undefined]]))
    fireEvent.change(box()!, { target: { value: 'Make a page for the prices' } })
    fireEvent.click(toTeam()!)
    await waitFor(() => expect(sent()).toEqual([[ONLY_ASKED, undefined], [TO_THE_TEAM, 'start']]))
    expect(box()).toHaveValue('')
  })

  it('with "Ask only" to the chat, which then changes nothing', async () => {
    await open({}, ANSWERS)
    fireEvent.click(await within(menu()).findByRole('switch', { name: 'Ask only, change nothing' }))
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(box()).toHaveAttribute('placeholder', 'Ask a question. Nothing is changed…')
    fireEvent.change(box()!, { target: { value: 'how far is it?' } })
    expect(toTeam()).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(sent()).toEqual([[ONLY_ASKED, 'ask']]))
  })

  it('to the team while it works; to the chat while the team waits for an answer of its own', async () => {
    await open({ words: 'team' }, ANSWERS)
    fireEvent.change(box()!, { target: { value: 'make it blue' } })
    expect(toTeam()).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(sent()).toEqual([[TO_THE_TEAM, 'aside']]))
    cleanup()
    h.restore()
    await open({ words: 'chat' }, ANSWERS)
    fireEvent.change(box()!, { target: { value: 'what does it mean?' } })
    expect(toTeam()).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(sent()).toEqual([[ONLY_ASKED, undefined]]))
  })

  it.each([
    ['Ask the chat', ONLY_ASKED, undefined],
    ['Let the team do it', TO_THE_TEAM, 'start'],
  ])('what a team did not get any more stays in its line, with the two ways on: %s', async (press, to, what) => {
    const team: Handler = (c) =>
      String(c.body).includes('aside') ? errorEnvelope(409, 'not_working', 'The team has finished, so this did not go to it.') : { message_id: 7, delivered: 'follow_up', task_id: 't' }
    await open({ words: 'team' }, { ...ANSWERS, [TO_THE_TEAM]: team })
    send('leave the colour')
    const said = await screen.findByRole('alert')
    expect(said).toHaveTextContent('The team has finished, so this did not go to it.')
    expect(within(said).queryByRole('button', { name: 'Try again' })).toBeNull()
    expect(within(said).getByRole('button', { name: 'Take it out' })).toBeInTheDocument()
    expect(screen.getByText('leave the colour')).toBeInTheDocument()
    expect(sent()).toEqual([[TO_THE_TEAM, 'aside']]) // nothing went out by itself
    fireEvent.click(within(said).getByRole('button', { name: press }))
    await waitFor(() => expect(sent()).toEqual([[TO_THE_TEAM, 'aside'], [to, what]]))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })

  it("a team's chat that opens in the column of the company's gives no words to the team without its button", async () => {
    const hit = { session_id: TEAM, message_id: 1, node_id: 'web-design', kind: 'department', title: 'Web Design', status: 'active', who: 'Identity', at: '', snippet: 'the shipping plan' }
    await open({ sid: 'cs_org' }, { ...ANSWERS, ...chatOf('cs_org', { kind: 'org', title: 'Company' }, 'The plan is ready.'), ...chatOf(TEAM, {}, 'We ship on Monday.'), 'GET /api/chats/search?q=shipping&scope=dept%3Aweb-design&include=archived': { results: [hit] }, 'GET /api/chats/search?q=shipping&scope=all&include=archived': { results: [hit] } })
    pick('Look something up in this chat')
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Look something up' }), { target: { value: 'shipping' } })
    fireEvent.click(await screen.findByRole('button', { name: /the shipping plan/ }))
    await screen.findByText('We ship on Monday.')
    await waitFor(() => expect(box()).toBeInTheDocument())
    fireEvent.change(box()!, { target: { value: 'what does it cost?' } })
    expect(await screen.findByRole('button', { name: 'Let the team do it' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(sent()).toEqual([[ONLY_ASKED, undefined]]))
  })

  it('a server that cannot only answer does not offer it', async () => {
    await open()
    expect(await within(menu()).findByRole('combobox', { name: 'Model of this chat' })).toBeInTheDocument()
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
  })

  it('how hard it thinks is sent with the model it is for', async () => {
    const pill = { name: 'claude', ready: true, model: 'opus', chat_model: 'opus', can_pick: true, model_options: [{ slug: 'opus', label: 'Opus', efforts: ['low', 'high'] }] }
    await open({}, { [`GET /api/chats/${TEAM}/providers`]: { providers: [pill], chosen: null, effective: { provider: 'claude' } } as unknown as Json, [`PUT /api/chats/${TEAM}/choice`]: { session_id: TEAM, provider: 'claude' } })
    fireEvent.change(await within(menu()).findByRole('combobox', { name: 'Effort of this chat' }), { target: { value: 'high' } })
    await waitFor(() => expect(h.calls().filter((c) => c.method === 'PUT').map((c) => [c.url, c.body])).toEqual([[`/api/chats/${TEAM}/choice`, { provider: 'claude', effort: 'high' }]]))
  })

  it('a model that was chosen and not kept says so beside the choice', async () => {
    const pill = { name: 'claude', ready: true, model: 'opus', chat_model: 'opus', can_pick: true, model_options: [{ slug: 'opus', label: 'Opus' }, { slug: 'sonnet', label: 'Sonnet' }] }
    await open({}, { [`GET /api/chats/${TEAM}/providers`]: { providers: [pill], chosen: null, effective: { provider: 'claude' } } as unknown as Json, [`PUT /api/chats/${TEAM}/choice`]: () => errorEnvelope(500, 'internal', 'x') })
    const model = await within(menu()).findByRole('combobox', { name: 'Model of this chat' })
    fireEvent.change(model, { target: { value: 'claude|sonnet' } })
    expect(await screen.findByRole('alert')).toHaveTextContent('That was not kept. Try again.')
  })
})

describe('the column', () => {
  it('folds to a strip that says who and what, and opens again', async () => {
    const onFold = vi.fn()
    await open({ fold: { folded: false, onFold }, status: 'Works on the plan' })
    fireEvent.click(screen.getByRole('button', { name: 'Fold the chat' }))
    expect(onFold).toHaveBeenLastCalledWith(true)
    cleanup()
    render(<LiveChat sid={TEAM} who="Chief of Staff" status="Works on the plan" fold={{ folded: true, onFold }} />, { wrapper: MemoryRouter })
    expect(screen.getByText('Works on the plan')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Open the chat' }))
    expect(onFold).toHaveBeenLastCalledWith(false)
  })
})

describe('a chat as a page', () => {
  function Here(): JSX.Element {
    return <i data-testid="here">{useLocation().pathname}</i>
  }
  it('has every other open chat in its menu, the company first, with a mark at the ones that wait for you', async () => {
    const s = (id: string, title: string, over: Parameters<typeof sessionWire>[0] = {}) => sessionWire({ id, title, kind: 'department', node_id: id, ...over })
    h = routeFetch({
      ...chatOf(TEAM, {}, 'The plan is ready.'),
      ...chatOf('cs_web', { title: 'Web' }, 'Hello from Web.'),
      'GET /api/chats?own=true': [s('cs_web', 'Web'), s('cs_atlas', 'Atlas'), s(TEAM, 'Web Design'), s('cs_org', 'Sutra', { kind: 'org' })] as unknown as Json,
      'GET /api/needs-you': [{ message_id: 4, session_id: 'cs_web', kind: 'question', text: 'Which colour?' }],
    })
    render(
      <MemoryRouter initialEntries={[`/chat/${TEAM}`]}>
        <Routes>
          <Route path="/chat/:sid" element={<ChatPage />} />
        </Routes>
        <Here />
      </MemoryRouter>,
    )
    await screen.findByText('The plan is ready.')
    await waitFor(() => expect(h.calls().some((c) => c.url === '/api/needs-you')).toBe(true))
    pick(/Another chat/)
    const chats = await screen.findByRole('menu', { name: 'Chats' })
    const rows = within(chats).getAllByRole('menuitem')
    expect(rows.map((r) => r.textContent)).toEqual(['Company', 'Atlas', 'Web'])
    expect(rows.map((r) => r.querySelector('[data-state="ask"]') !== null)).toEqual([false, false, true])
    fireEvent.click(rows[2])
    expect(screen.getByTestId('here')).toHaveTextContent('/chat/cs_web')
    expect(await screen.findByText('Hello from Web.')).toBeInTheDocument()
  })
})
