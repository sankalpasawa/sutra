import type { ReactNode } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import fixture from '../test/fixtures/teamState.web-design.json'
import { TEAM_NEIGHBOURS, docReads } from '../test/fixtures/teamNeighbours'
import { errorEnvelope, routeFetch, type Harness } from '../test/liveHarness'
import { TeamScreen } from '../screens/TeamScreen'

// the chat is replaced IN THIS TEST ONLY: it records what the team page hands it (the status under the name, the control above the box)
vi.mock('../components/session/AgentSession', () => ({ AgentSession: () => <div data-testid="agent-session" /> }))
vi.mock('../components/chat/LiveChat', () => ({
  LiveChat: (p: { blurb?: string; children?: ReactNode; controls?: ReactNode }) => (
    <div data-testid="live-chat" data-blurb={p.blurb ?? ''}>
      {p.children}
      <div data-testid="chat-controls">{p.controls}</div>
    </div>
  ),
}))

const SID = 'cs_27a6fc733411'
const TASK = 'tsk_0123456789ab'
const DEPT_ROW = { id: 'web-design', name: 'sutra-pulse', purpose: '', node_status: 'running', session_id: SID, live_task_id: TASK }
const STATE = 'GET /api/state?dept=web-design&since=0'
const ARTS = 'GET /api/artifacts?dept=web-design'
const ASK_URL = 'POST /api/chats/cs_ask000000001/messages'
const WAITING = { ...fixture, status: 'waiting', step: 4 }
const ROW = (over: object = {}) => ({
  message_id: 41,
  session_id: 'cs_ask000000001',
  kind: 'question',
  dept_id: 'web-design',
  dept_name: 'sutra-pulse',
  text: 'Which colour should the site lean on?',
  options: ['Blue (recommended)', 'Green'],
  asked_at: '2026-12-01T09:00:00Z',
  waiting_s: 120,
  stale: false,
  ...over,
})
const reads = (over: Record<string, unknown> = {}) => ({ ...TEAM_NEIGHBOURS, 'GET /api/departments/web-design': DEPT_ROW, [STATE]: WAITING, [ARTS]: { deliverables: [], records: [] }, ...over })

let h: Harness | null = null
afterEach(() => {
  cleanup()
  expect(h?.unmatched() ?? []).toEqual([])
  h?.restore()
  h = null
})

function Where(): null {
  const l = useLocation()
  ;(globalThis as { __where?: string }).__where = l.pathname + l.search
  return null
}
const where = (): string => (globalThis as { __where?: string }).__where ?? ''
function mount(path = '/team/web-design?chat=1') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Where />
      <Routes>
        <Route path="/team/:deptId" element={<TeamScreen />} />
      </Routes>
    </MemoryRouter>,
  )
}
const posts = () => h!.calls().filter((c) => c.method === 'POST')

describe('Asha\'s question as a decision card', () => {
  it('"Asha needs you", the question, the recommended option highlighted and not carrying its mark, and the options as buttons', async () => {
    h = routeFetch(reads({ 'GET /api/needs-you': [ROW()], [ASK_URL]: { id: 1 } }))
    mount()
    const card = (await screen.findByText('Which colour should the site lean on?')).closest('[data-ask-card]') as HTMLElement
    expect(within(card).getByText('Asha needs you')).toBeInTheDocument()
    const blue = within(card).getByRole('button', { name: 'Blue Recommended' })
    expect(blue).toHaveClass('recommended')
    expect(within(card).getByRole('button', { name: 'Green' })).not.toHaveClass('recommended')
    expect(card.textContent).not.toContain('(recommended)')
    fireEvent.click(blue)
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()).toEqual([{ method: 'POST', url: '/api/chats/cs_ask000000001/messages', body: { text: 'Option 1' } }])
  })

  it('a budget option says what it adds, from the engine\'s own tail, and still sends its own number', async () => {
    h = routeFetch(reads({ 'GET /api/needs-you': [ROW({ options: ['Add and keep going [adds $5]', 'Stop here'] })], [ASK_URL]: { id: 1 } }))
    mount()
    const add = await screen.findByRole('button', { name: /Add and keep going/ })
    expect(within(add).getByText('Adds $5 to the budget')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Stop here' }).querySelector('small')).toBeNull()
    fireEvent.click(add)
    await waitFor(() => expect(posts()).toEqual([{ method: 'POST', url: '/api/chats/cs_ask000000001/messages', body: { text: 'Option 1' } }]))
  })

  it('an approval says what a yes would start, and its buttons answer the card, not the chat', async () => {
    h = routeFetch(
      reads({
        'GET /api/needs-you': [ROW({ kind: 'approval', text: 'Start the Pulse site?', options: [], adds: [{ ref: '$a', name: 'Pulse site' }], change_id: 'chg-1' })],
        'POST /api/chats/cs_ask000000001/messages': { id: 3 },
      }),
    )
    mount()
    expect(await screen.findByText('A yes starts Pulse site.')).toBeInTheDocument()
    expect(within(screen.getByText('A yes starts Pulse site.').closest('[data-ask-card]') as HTMLElement).getByText('Needs your OK')).toBeInTheDocument()
    expect(screen.queryByLabelText('Your answer')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(posts()).toEqual([{ method: 'POST', url: '/api/chats/cs_ask000000001/messages', body: { text: 'Yes', choice: { message_id: 41, option: 'Yes' } } }]))
  })

  it('"Answer later" folds the card to one line and sends nothing; "Answer" opens it again', async () => {
    h = routeFetch(reads({ 'GET /api/needs-you': [ROW()] }))
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Answer later' }))
    expect(screen.queryByRole('button', { name: 'Green' })).toBeNull()
    expect(screen.getByText('Which colour should the site lean on?')).toBeInTheDocument()
    expect(posts()).toEqual([])
    fireEvent.click(within(document.querySelector('[data-ask-card]') as HTMLElement).getByRole('button', { name: 'Answer' }))
    expect(screen.getByRole('button', { name: 'Green' })).toBeInTheDocument()
    expect(posts()).toEqual([])
  })

  it('"or type your own answer" posts the words to the chat of the question', async () => {
    h = routeFetch(reads({ 'GET /api/needs-you': [ROW({ options: [] })], [ASK_URL]: { id: 2 } }))
    mount()
    const box = await screen.findByLabelText('Your answer')
    expect(box).toHaveAttribute('placeholder', 'Or type your own answer…')
    fireEvent.change(box, { target: { value: 'Warm yellow' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(posts()).toEqual([{ method: 'POST', url: '/api/chats/cs_ask000000001/messages', body: { text: 'Warm yellow' } }]))
  })

  it('a refused answer says so on the card and keeps it open', async () => {
    h = routeFetch(reads({ 'GET /api/needs-you': [ROW()], [ASK_URL]: () => errorEnvelope(409, 'conflict', 'That question was already answered.') }))
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Green' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('That question was already answered.')
    expect(screen.getByRole('button', { name: 'Green' })).toBeEnabled()
  })
})

describe('the waiting banner', () => {
  it('says the team waits and is a status; "Answer" opens the chat on the question and puts focus on its card', async () => {
    h = routeFetch(reads({ 'GET /api/needs-you': [ROW()] }))
    mount('/team/web-design')
    const banner = await screen.findByText('Asha has a question for you.')
    expect(banner.closest('[role="status"]')).toHaveTextContent('Asha has a question for you. The team waits on your answer.')
    expect(screen.queryByTestId('live-chat')).toBeNull()
    fireEvent.click(within(banner.closest('[role="status"]') as HTMLElement).getByRole('button', { name: 'Answer' }))
    expect(where()).toBe('/team/web-design?chat=1')
    await waitFor(() => expect(document.activeElement).toBe(document.querySelector('[data-ask-card]')))
  })

  it('"Answer" on a folded card opens it', async () => {
    h = routeFetch(reads({ 'GET /api/needs-you': [ROW()] }))
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Answer later' }))
    expect(screen.queryByRole('button', { name: 'Green' })).toBeNull()
    const banner = screen.getByText('Asha has a question for you.').closest('[role="status"]') as HTMLElement
    fireEvent.click(within(banner).getByRole('button', { name: 'Answer' }))
    expect(await screen.findByRole('button', { name: 'Green' })).toBeInTheDocument()
  })

  it('is there too while the run is still running with a question open, as the header\'s line says', async () => {
    h = routeFetch(reads({ [STATE]: { ...fixture, status: 'running', step: 6 }, 'GET /api/needs-you': [ROW()] }))
    mount('/team/web-design')
    expect(await screen.findByText('Asha has a question for you.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Waiting for your answer' })).toBeInTheDocument()
  })

  it('asks for an OK when the open item is an approval', async () => {
    h = routeFetch(reads({ 'GET /api/needs-you': [ROW({ kind: 'approval', options: [] })] }))
    mount('/team/web-design')
    expect(await screen.findByText('Asha needs your OK.')).toBeInTheDocument()
    expect(screen.getByText('The team waits on it.')).toBeInTheDocument()
  })

  it('is not there while nothing waits, nor on a saved run', async () => {
    h = routeFetch(reads({ [STATE]: fixture }))
    mount('/team/web-design')
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByRole('button', { name: 'Answer' })).toBeNull()
    cleanup()
    h.restore()
    h = routeFetch(
      reads({
        ...docReads('web-design', 'j2-20261101-100000-aaaa'),
        'GET /api/needs-you': [ROW()],
        'GET /api/state?dept=web-design&since=0&run=j2-20261101-100000-aaaa': { ...WAITING, saved: 'j2-20261101-100000-aaaa', paused: { kind: 'fact', msg: '7', questions: [{ question: 'Which colours?', options: [] }], label: 'a fact' } },
        'GET /api/artifacts?dept=web-design&run=j2-20261101-100000-aaaa': { deliverables: [], records: [] },
      }),
    )
    mount('/team/web-design?run=j2-20261101-100000-aaaa')
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByText('Asha has a question for you.')).toBeNull()
  })
})

describe('Asha\'s chat besides the conversation', () => {
  it('her live status is under her name: waiting for you, else the step she is on, else the team at work', async () => {
    h = routeFetch(reads({ 'GET /api/needs-you': [ROW()] }))
    mount()
    expect(await screen.findByTestId('live-chat')).toHaveAttribute('data-blurb', 'Waiting for you')
    cleanup()
    h.restore()
    h = routeFetch(reads({ [STATE]: { ...fixture, status: 'running', step: 3 } }))
    mount()
    expect(await screen.findByTestId('live-chat')).toHaveAttribute('data-blurb', 'Pricing the plan')
    cleanup()
    h.restore()
    h = routeFetch(reads({ [STATE]: { ...fixture, status: 'running', step: 6 } }))
    mount()
    expect(await screen.findByTestId('live-chat')).toHaveAttribute('data-blurb', 'Working with the team')
  })

  it('the people\'s own lines come with their face and the time', async () => {
    const stream = [
      { id: 1, t: '09:38', who: 'mira', role: 'Writer', text: 'Finished hero copy' },
      { id: 2, t: '09:41', who: 'kabir', role: 'Designer', text: 'Finished the layout' },
      { id: 3, t: '09:42', who: '', role: 'Planner', text: 'Backstage note' },
    ]
    h = routeFetch(reads({ [STATE]: { ...fixture, status: 'running', step: 6, studio: { ...fixture.studio, stream } } }))
    mount()
    const list = await screen.findByRole('list', { name: 'What the team did' })
    const rows = within(list).getAllByRole('listitem')
    expect(rows.map((r) => r.textContent)).toEqual(['Mira finished hero copy09:38', 'Kabir finished the layout09:41'])
    expect(rows[1].querySelector('.tav[data-who="kabir"]')).not.toBeNull()
  })

  it('a Stop control sits above the message box while the run runs: it reads the live task again and posts the stop', async () => {
    h = routeFetch(reads({ [STATE]: { ...fixture, status: 'running', step: 6 }, [`POST /api/tasks/${TASK}/stop`]: { id: TASK }, 'GET /api/departments/web-design': DEPT_ROW }))
    mount()
    fireEvent.click(await within(await screen.findByTestId('chat-controls')).findByRole('button', { name: 'Stop' }))
    await waitFor(() => expect(posts()).toEqual([{ method: 'POST', url: `/api/tasks/${TASK}/stop`, body: {} }]))
    expect(await screen.findByText('Stopping. The team will stop in a moment.')).toBeInTheDocument()
  })

  it('no Stop while the team only waits', async () => {
    h = routeFetch(reads())
    mount()
    await screen.findByTestId('live-chat')
    expect(within(screen.getByTestId('chat-controls')).queryByRole('button')).toBeNull()
  })
})
