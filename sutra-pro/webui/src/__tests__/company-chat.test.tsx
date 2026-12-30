/** The chat with the Chief of Staff about every project, beside Start (`?chat=1`): what it reads, what it sends, and what it says when it cannot. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { StartScreen } from '../screens/StartScreen'
import { sendOrgMessage } from '../api/orgChat'
import { errorEnvelope } from '../test/liveHarness'
import type { Json, RouteTable } from '../test/liveHarness'
import { sessionWire } from '../test/fixtures/chatWire'
import { engine, here, openPage } from '../test/startKit'
import type { Page } from '../test/startKit'

const SESSION = 'GET /api/chats/cs_org'
const MESSAGES = 'GET /api/chats/cs_org/messages?after=0&limit=200'
const SEND = 'POST /api/chats/cs_org/messages'
let p: Page
const open = async (over: RouteTable = {}): Promise<HTMLElement> => {
  p = openPage(<StartScreen />, over, '/?chat=1')
  return screen.findByRole('complementary')
}
const box = (): Promise<HTMLElement> => screen.findByPlaceholderText('Ask anything, or tell the team a change…')

beforeEach(() => localStorage.clear())
afterEach(async () => {
  await act(async () => {})
  const stray = p.net.unmatched()
  cleanup()
  p.close()
  expect(stray).toEqual([])
})

it('opens from Start, is in the address, and folds away again', async () => {
  p = openPage(<StartScreen />)
  expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Company chat' }))
  expect(await screen.findByRole('complementary')).toBeInTheDocument()
  expect(here()).toBe('/?chat=1')
  await box()
  expect(p.writes()).toEqual([])
})

it('is the one chat of the company: its menu offers no other, and no list of chats is read for it', async () => {
  const chat = await open({ 'GET /api/chats/cs_org/providers': { providers: [], chosen: null, effective: { provider: 'claude', model: 'opus', effort: 'high' } } as unknown as Json })
  await box()
  fireEvent.click(within(chat).getByRole('button', { name: /^Chief of Staff/ }))
  expect((await screen.findAllByRole('menuitem')).map((i) => i.textContent)).toEqual(['Look something up in this chat', 'Every word of itits raw session, step by step'])
  expect(p.net.calls().filter((c) => /\/api\/chats(\?|$)/.test(c.url))).toEqual([])
})

it('shows what was said, and sends a line to the team', async () => {
  const chat = await open({
    [MESSAGES]: { messages: [{ id: 1, session_id: 'cs_org', role: 'agent', kind: 'text', state: 'ok', text: 'It is with the Web team.', created_at: '2026-05-12T10:00:00Z' }], next_after: 1 },
    'GET /api/chats/cs_org/messages?after=1&limit=200': { messages: [], next_after: 1 },
    [SEND]: { message_id: 7, turn: 'started' },
  })
  expect(await within(chat).findByText('It is with the Web team.')).toBeInTheDocument()
  const line = await box()
  fireEvent.change(line, { target: { value: 'ship the menu' } })
  fireEvent.submit(line.closest('form')!)
  await waitFor(() => expect(p.writes()).toEqual([[SEND, { text: 'ship the menu' }]]))
  expect(within(chat).getByText('ship the menu')).toBeInTheDocument()
})

it('says that it cannot be read, with a way to try again, and sends nothing then', async () => {
  const down = () => errorEnvelope(503, 'unavailable', 'The chat store is down.')
  const chat = await open({ [SESSION]: down, [MESSAGES]: down })
  const said = await within(chat).findByRole('alert')
  expect(said).toHaveTextContent('This chat could not be read. Try again')
  expect(said).toHaveAttribute('title', 'The chat store is down.')
  const line = await box()
  fireEvent.change(line, { target: { value: 'ship the menu' } })
  fireEvent.submit(line.closest('form')!)
  expect(p.writes()).toEqual([])
  expect(line).toHaveValue('ship the menu')
})

it('that was archived can be read only', async () => {
  const chat = await open({ [SESSION]: sessionWire({ id: 'cs_org', writable: false, status: 'archived' }) })
  expect(await within(chat).findByText('This chat can be read, not written in.')).toBeInTheDocument()
})

it('Decide for me there is the usual choice for every team, and goes back when it was not kept', async () => {
  let no = false
  const chat = await open({ 'PUT /api/engine/settings': () => (no ? errorEnvelope(500, 'internal', 'x') : new Response(JSON.stringify(engine({ decide_for_me: true })), { headers: { 'Content-Type': 'application/json' } })) })
  const flip = await within(chat).findByRole('switch', { name: 'Decide for me' })
  fireEvent.click(flip)
  await waitFor(() => expect(flip).toBeChecked())
  expect(p.writes()[0]).toEqual(['PUT /api/engine/settings', { set: { decide_for_me: true }, unset: [] }])
  no = true
  fireEvent.click(flip)
  await waitFor(() => expect(p.writes()).toHaveLength(2))
  await waitFor(() => expect(flip).toBeChecked())
})

it('a line carries files, dollars, the kind of result and Decide for me only when they were chosen', async () => {
  await open({ [SEND]: { message_id: 7, turn: 'started' } })
  await sendOrgMessage('a page', [{ id: 'f1', name: 'brief.txt' }], 25, 'website', true)
  await sendOrgMessage('a page', [], null, 'auto', false)
  expect(p.writes().map(([, body]) => body)).toEqual([{ text: 'a page', files: [{ id: 'f1', name: 'brief.txt' }], usd_budget: 25, output: 'website', decide_for_me: true }, { text: 'a page' }])
})
