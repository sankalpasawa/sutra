/** The chat at the right of a project: who it is with, what they do now, the open question at its foot, the other chats of the project, and what a
 *  saved run shows. The chat itself (LiveChat) is the real one. */
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { RunSide } from '../screens/team/side/RunSide'
import type { ChatSessionOut } from '../api/chat'
import { sessionWire, userWire, wire } from '../test/fixtures/chatWire'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'
import { TEAM, ask, mountRun, said } from '../test/runKit'
import type { Given, Mounted } from '../test/runKit'

const SID = 'cs_27a6fc733411'
const OLD = 'cs_000000000abc'
const ASK_URL = 'POST /api/chats/cs_ask000000001/messages'
const chatReads = (sid: string, messages: object[] = [], over: Partial<ChatSessionOut> = {}): RouteTable => ({
  [`GET /api/chats/${sid}`]: sessionWire({ id: sid, title: 'sutra-pulse', ...over }),
  [`GET /api/chats/${sid}/messages?after=0&limit=200`]: { messages, next_after: 0 },
  // what it can run on: read when the menu under the name opens
  [`GET /api/chats/${sid}/providers`]: { providers: [], effective: { provider: 'claude', model: 'sonnet', effort: 'high' } },
})

let h: Harness | null = null
afterEach(() => {
  cleanup()
  expect(h?.unmatched() ?? []).toEqual([])
  h?.restore()
  h = null
})
function open(given: Given = {}, routes: RouteTable = {}): Mounted {
  h = routeFetch({ 'GET /api/chats?include=archived': [], 'GET /api/teams/web-design/agents': [], ...chatReads(SID), ...routes })
  return mountRun(<RunSide />, { state: { status: 'waiting', step: 4 }, ...given })
}
const chat = (): Promise<HTMLElement> => screen.findByRole('complementary', { name: 'Chat with the Chief of Staff' })
const posts = () => h!.calls().filter((c) => c.method === 'POST')
const card = async (q = 'Which colour should the site lean on?'): Promise<HTMLElement> => screen.findByRole('article', { name: q })

describe('who the chat is with', () => {
  it('the Chief of Staff, on the project’s own chat, with what they do now under the name', async () => {
    const page = open({ state: { status: 'running', step: 6 } })
    const c = await chat()
    expect(within(c).getByRole('button', { name: /^Chief of Staff/ })).toHaveTextContent('Nothing needs you')
    expect(within(c).getByRole('switch', { name: 'Decide for me' })).toBeChecked()
    await waitFor(() => expect(h!.calls().some((x) => x.url === `/api/chats/${SID}`)).toBe(true))
    page.now({ asks: [ask()] })
    expect(within(c).getByRole('button', { name: /^Chief of Staff/ })).toHaveTextContent('Waits for you')
  })

  it('a project that has no chat yet says so and offers no box to write in', async () => {
    h = routeFetch({ 'GET /api/chats?include=archived': [], 'GET /api/teams/web-design/agents': [] })
    mountRun(<RunSide />, { dept: { session_id: null }, state: { status: 'waiting' } })
    expect(await screen.findByText('The Chief of Staff has no chat with this project yet. It starts with the first thing you ask for.')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('folds to a strip that still says how it stands, and opens again', async () => {
    const page = open()
    fireEvent.click(within(await chat()).getByRole('button', { name: 'Fold the chat' }))
    expect(page.view()).toMatchObject({ side: '' })
    const strip = await screen.findByRole('complementary', { name: 'Chat with the Chief of Staff, folded' })
    expect(strip).toHaveTextContent('Nothing is running')
    fireEvent.click(within(strip).getByRole('button', { name: 'Open the chat' }))
    expect(page.view().side).toBe('chat')
    await chat()
  })
})

describe('the open question at the foot of the chat', () => {
  it('stands in the place of the message box, with the suggested answer marked and not carrying its mark in words', async () => {
    const page = open({ asks: [ask()] }, { [ASK_URL]: { id: 1 } })
    const q = await card()
    expect(within(q).getByText('The Chief of Staff waits for this.')).toBeInTheDocument()
    const blue = within(q).getByRole('radio', { name: /^Blue/ })
    expect(blue).toBeChecked()
    expect(blue.closest('label')).toHaveTextContent('What the team suggests.')
    expect(within(q).getByRole('radio', { name: 'Green' }).closest('label')).not.toHaveTextContent('suggests')
    expect(q.textContent).not.toContain('(recommended)')
    expect(screen.queryByRole('textbox', { name: /^Message/ })).toBeNull()
    fireEvent.click(within(q).getByRole('radio', { name: 'Green' }))
    expect(posts()).toEqual([]) // a choice is no answer yet
    fireEvent.click(within(q).getByRole('button', { name: 'Answer' }))
    await waitFor(() => expect(posts()).toEqual([{ method: 'POST', url: '/api/chats/cs_ask000000001/messages', body: { text: 'Option 2' } }]))
    expect(await screen.findByText('Your answer is with the team.')).toBeInTheDocument()
    expect(page.asksReload).toHaveBeenCalled()
    expect(page.expect).toHaveBeenCalled()
  })

  it('own words go to the chat that asked', async () => {
    open({ asks: [ask({ options: [] })] }, { [ASK_URL]: { id: 2 } })
    const q = await card()
    fireEvent.change(within(q).getByRole('textbox', { name: 'Your answer' }), { target: { value: 'Warm yellow' } })
    fireEvent.click(within(q).getByRole('button', { name: 'Answer' }))
    await waitFor(() => expect(posts()).toEqual([{ method: 'POST', url: '/api/chats/cs_ask000000001/messages', body: { text: 'Warm yellow' } }]))
  })

  it('money: the Budget Manager asks, an option says what it adds, and it still sends its own number', async () => {
    const text = 'The budget ran out. Raise the budget by $5?'
    open({ asks: [ask({ text, options: ['Add and keep going [adds $5]', 'Stop here'] })] }, { [ASK_URL]: { id: 1 } })
    const q = (await screen.findByRole('radio', { name: /^Add and keep going/ })).closest('article')!
    expect(q.textContent).not.toContain('[adds')
    expect(within(q).getByRole('radio', { name: /^Add and keep going/ }).closest('label')).toHaveTextContent('Adds $5 to the budget')
    fireEvent.click(within(q).getByRole('radio', { name: /^Add and keep going/ }))
    fireEvent.click(within(q).getByRole('button', { name: 'Answer' }))
    await waitFor(() => expect(posts()).toEqual([{ method: 'POST', url: '/api/chats/cs_ask000000001/messages', body: { text: 'Option 1' } }]))
  })

  it('an approval says what a yes would start, has no box for words, and answers the card it belongs to', async () => {
    open({ asks: [ask({ kind: 'approval', text: 'Start the Pulse site?', options: [], adds: [{ ref: '$a', name: 'Pulse site' }] as never, changeId: 'chg-1' })] }, { [ASK_URL]: { id: 3 } })
    const q = await card('Start the Pulse site?')
    expect(q).toHaveTextContent('It starts Pulse site.')
    expect(within(q).queryByRole('textbox')).toBeNull()
    fireEvent.click(within(q).getAllByRole('radio')[0]!)
    fireEvent.click(within(q).getByRole('button', { name: 'Answer' }))
    await waitFor(() => expect(posts()).toEqual([{ method: 'POST', url: '/api/chats/cs_ask000000001/messages', body: { text: 'Yes', choice: { message_id: 41, option: 'Yes' } } }]))
  })

  it('Later puts it away in one line and sends nothing; Answer brings it back', async () => {
    open({ asks: [ask()] })
    fireEvent.click(within(await card()).getByRole('button', { name: 'Later' }))
    expect(screen.queryByRole('article')).toBeNull()
    expect(await screen.findByRole('textbox', { name: 'Message Chief of Staff' })).toBeInTheDocument()
    expect(screen.getByText('One question waits for you.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Answer' }))
    await card()
    expect(posts()).toEqual([])
  })

  it('the second question comes when the first is put off', async () => {
    open({ asks: [ask(), ask({ messageId: 42, text: 'Which font?', options: ['Serif'] })] })
    fireEvent.click(within(await card()).getByRole('button', { name: 'Later' }))
    fireEvent.click(within(await card('Which font?')).getByRole('button', { name: 'Later' }))
    expect(await screen.findByText('2 questions wait for you.')).toBeInTheDocument()
  })

  it('a refused answer says so on the card and keeps it open', async () => {
    open({ asks: [ask()] }, { [ASK_URL]: () => errorEnvelope(409, 'conflict', 'That question was already answered.') })
    const q = await card()
    fireEvent.click(within(q).getByRole('button', { name: 'Answer' }))
    expect(await within(q).findByRole('alert')).toHaveTextContent('That question was already answered.')
    expect(within(q).getByRole('button', { name: 'Answer' })).toBeEnabled()
  })
})

describe('the other chats of the project', () => {
  const chats = [
    sessionWire({ id: SID, node_id: TEAM, title: 'sutra-pulse', last_message_id: 9 }),
    sessionWire({ id: OLD, node_id: TEAM, title: 'The first try', last_message_id: 4 }),
    sessionWire({ id: 'cs_other', node_id: 'another-team', title: 'Not ours', last_message_id: 5 }),
    sessionWire({ id: 'cs_fn', node_id: TEAM, kind: 'function', title: 'Planner', last_message_id: 6 }),
  ]

  it('an earlier chat opens in the same column, without the question and the switch of now, and there is a way back', async () => {
    open({ asks: [ask()] }, { 'GET /api/chats?include=archived': chats, ...chatReads(OLD, [userWire({ id: 1, session_id: OLD, text: 'Something from before' })], { title: 'The first try' }) })
    fireEvent.click(within(await chat()).getByRole('button', { name: /^Chief of Staff/ }))
    fireEvent.click(await screen.findByRole('menuitem', { name: /^Earlier chats/ }))
    const list = await screen.findByRole('menu', { name: 'Earlier chats of this project' })
    expect(within(list).getAllByRole('menuitemradio').map((x) => x.textContent)).toEqual(['The first try'])
    fireEvent.click(within(list).getByRole('menuitemradio'))
    const old = await screen.findByRole('complementary', { name: 'Chat, The first try' })
    expect(await within(old).findByText('Something from before')).toBeInTheDocument()
    expect(old).toHaveTextContent('An earlier chat')
    expect(within(old).queryByRole('switch')).toBeNull()
    expect(screen.queryByRole('article', { name: /Which colour/ })).toBeNull()
    fireEvent.click(within(old).getByRole('button', { name: /^The first try/ }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Back to the chat of now' }))
    await chat()
  })

  it('a hit of the search opens the chat at that message, in the same column', async () => {
    const hit = { message_id: 7, session_id: OLD, title: 'The first try', snippet: 'a warm yellow', at: '2026-12-01T09:00:00Z', archived: true }
    open({}, {
      ...chatReads(OLD, [userWire({ id: 6, session_id: OLD, text: 'Before it' }), userWire({ id: 7, session_id: OLD, text: 'We want a warm yellow' }), wire({ id: 8, session_id: OLD, text: 'After it' })], { title: 'The first try' }),
      ...chatReads(SID, [], { kind: 'department', node_id: TEAM }),
      'GET /api/chats/search?q=yellow&scope=dept%3Aweb-design&include=archived': { results: [hit] },
    })
    fireEvent.click(within(await chat()).getByRole('button', { name: /^Chief of Staff/ }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Look something up in this chat' }))
    fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'yellow' } })
    fireEvent.click(await screen.findByRole('button', { name: /warm yellow/ }))
    const line = (await screen.findByText('We want a warm yellow')).closest('[data-mid]')
    expect(line).toHaveAttribute('aria-current', 'true')
    expect(document.querySelectorAll('[aria-current="true"][data-mid]')).toHaveLength(1)
  })
})

describe('a saved run', () => {
  const RUN = 'j2-20261101-100000-aaaa'
  it('shows what was said in it, asks nothing and takes no words, and leads back to now', async () => {
    h = routeFetch({})
    mountRun(<RunSide />, { run: RUN, asks: [ask()], chat: [said(1, 'user', 'Build a page', '10:00:01'), said(2, 'identity', 'Here is the plan', '10:00:09'), said(3, 'audit', 'A note among the team', '10:01:00', false)] })
    const c = await chat()
    expect(within(c).getByText('Build a page')).toBeInTheDocument()
    expect(within(c).getByText('Here is the plan')).toBeInTheDocument()
    expect(within(c).queryByText('A note among the team')).toBeNull()
    expect(within(c).queryByRole('textbox')).toBeNull()
    expect(within(c).queryByRole('switch')).toBeNull()
    expect(screen.queryByRole('article', { name: /Which colour/ })).toBeNull()
    expect(within(c).getByRole('link', { name: 'go back to now' })).toHaveAttribute('href', `/team/${TEAM}`)
    expect(h.calls()).toEqual([])
  })
})
