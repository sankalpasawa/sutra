/** The menu under the name of a chat: whom to talk to, the raw session, where the words go, and the other chats of the app. Every URL is exact. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import type { TeamAgent } from '../api/chat'
import { ChatPage } from '../components/chat/ChatPage'
import { LiveChat } from '../components/chat/LiveChat'
import type { LiveChatProps } from '../components/chat/LiveChat'
import { sessionWire, wire } from '../test/fixtures/chatWire'
import { routeFetch } from '../test/liveHarness'
import type { Harness, Json, RouteTable } from '../test/liveHarness'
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
  it('opens the chat of an agent in the same column, where the words are a note, and leads back', async () => {
    await open({}, chatOf(BUILDER, { kind: 'step', node_id: 'w1', title: 'W-1', writable: false }, 'The page has its colours.'))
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
  const HERE = 'POST /api/chats/cs_team/direct?mode=do'
  const RUN = 'POST /api/chats/cs_team/messages'
  const send = (text: string): void => {
    fireEvent.change(box()!, { target: { value: text } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  }
  const sent = (): string[] => h.calls().filter((c) => c.method === 'POST').map((c) => `${c.method} ${c.url}`)
  const ANSWERS: RouteTable = { [HERE]: { message_id: 7, turn: 'started' }, [RUN]: { message_id: 7, turn: 'started' } }

  it('is answered here, or by the team when that was chosen, and the choice is kept for this chat', async () => {
    await open({}, ANSWERS)
    send('how far is it?')
    await waitFor(() => expect(sent()).toEqual([HERE]))
    fireEvent.click(within(menu()).getByRole('radio', { name: 'To the team' }))
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    send('make it blue')
    await waitFor(() => expect(sent()).toEqual([HERE, RUN]))
    cleanup()
    h.restore()
    await open({}, ANSWERS)
    expect(within(menu()).getByRole('radio', { name: 'To the team' })).toBeChecked()
  })

  it('is no choice while the team works: every word goes to the run (D698)', async () => {
    await open({ teamWorking: true }, ANSWERS)
    expect(within(menu()).queryByRole('radiogroup', { name: 'Where your words go' })).not.toBeInTheDocument()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    send('how far is it?')
    await waitFor(() => expect(sent()).toEqual([RUN]))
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
      'GET /api/chats': [s('cs_web', 'Web'), s('cs_atlas', 'Atlas'), s(TEAM, 'Web Design'), s('cs_gone', 'Retired', { status: 'archived' }), s('cs_org', 'Sutra', { kind: 'org' })] as unknown as Json,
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
