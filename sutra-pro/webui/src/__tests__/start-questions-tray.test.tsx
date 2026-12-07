/** The questions tray on Start (S02-TRAY, S05-WAITING): a Disclosure that starts closed, "N questions wait for you"; opened it lists up to three of the
 *  live open questions as the one needs-you card Attention draws, answered by the same code; "Hide" takes one off Home (this browser's memory) with an
 *  Undo note; "See all N in Attention" goes to Attention. Zero questions draw nothing. Every request is by exact method, path and body: the answer POST is
 *  a stub, so no run resumes and no quota is spent. */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { StartScreen } from '../screens/StartScreen'
import { TOAST_MS, waitingWords } from '../screens/start/QuestionsTray'
import { HIDDEN_QUESTIONS_KEY } from '../lib/startPrefs'
import { installMemoryStorage } from '../test/memoryStorage'
import { routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'
import { startReads } from '../test/startKit'

const Q = (id: number, over: Record<string, unknown> = {}) => ({
  message_id: id,
  session_id: `cs_dept_team${id}`,
  kind: 'question',
  dept_id: `team${id}`,
  dept_name: `Team ${id}`,
  text: `Question ${id}: keep working, or take it as it is?\nOption 1: Keep working\nOption 2: Take it as it is`,
  options: ['Keep working', 'Take it as it is'],
  asked_at: '2026-12-04T09:00:00Z',
  waiting_s: 240,
  stale: false,
  ...over,
})
const FOUR = [Q(1), Q(2), Q(3), Q(4)]

let net: Harness
let storage: ReturnType<typeof installMemoryStorage>
beforeEach(() => {
  storage = installMemoryStorage()
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {}) // framer-motion measures a closing fold; jsdom has no scrollTo
})
afterEach(() => {
  vi.useRealTimers()
  const stray = net?.unmatched() ?? []
  net?.restore()
  storage.restore()
  expect(stray).toEqual([])
})

const start = () =>
  render(
    <MemoryRouter>
      <StartScreen />
    </MemoryRouter>,
  )
async function mount(needs: unknown[] = FOUR, over: RouteTable = {}) {
  net = routeFetch(startReads({ 'GET /api/needs-you': needs, ...over }))
  const view = start()
  await screen.findByRole('textbox', { name: /describe what to make/i })
  return view
}
const header = (n: number): Promise<HTMLElement> => screen.findByRole('button', { name: waitingWords(n) })
/** The "Hidden from Home" note (the page has other role=status lines, the output pick's hint among them). */
const toast = (): HTMLElement | null => document.querySelector<HTMLElement>('.stq-toast')
const cards = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('.stq .atc-card'))
const opened = async (n: number): Promise<void> => {
  fireEvent.click(await header(n))
}

describe('waitingWords (pure)', () => {
  it('says one question waits and many wait', () => {
    expect(waitingWords(1)).toBe('1 question waits for you')
    expect(waitingWords(3)).toBe('3 questions wait for you')
  })
})

describe('the questions tray on Start', () => {
  // mutation: make the tray's Disclosure open at first (`open` true) -> the cards are in the page before any click and this goes red
  it('starts closed: the header says how many wait, and no question is in the page until it is opened', async () => {
    await mount()
    const h = await header(4)
    expect(h).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText(/Question 1:/)).toBeNull()
    expect(cards()).toHaveLength(0)
    expect(net.calls().filter((c) => c.method !== 'GET')).toEqual([])
  })

  // mutation: drop `.slice(0, TRAY_ROWS)` in QuestionsTray -> all four cards show and this goes red
  it('lists at most three, each the Attention card: who asked, how long it waited, the question and its buttons; and links to Attention', async () => {
    await mount()
    await opened(4)
    const list = cards()
    expect(list).toHaveLength(3)
    const first = within(list[0])
    expect(first.getByText('Team 1')).toBeInTheDocument()
    expect(list[0].textContent).toContain('needs an answer')
    expect(first.getByText(/Question 1: keep working/)).toBeInTheDocument()
    expect(first.getByRole('button', { name: 'Keep working' })).toBeInTheDocument()
    expect(first.getByRole('button', { name: 'Take it as it is' })).toBeInTheDocument()
    expect(screen.queryByText(/Question 4:/)).toBeNull()
    const all = screen.getByRole('link', { name: 'See all 4 in Attention' })
    expect(all.getAttribute('href')).toBe('/attention')
  })

  // mutation: make the tray's onOption answer the wrong session (swap `item.sessionId` for 'cs_org') -> the exact POST differs and this goes red
  it('answers an option in place with the same POST Attention sends, and re-reads the open list', async () => {
    let open = FOUR
    await mount(FOUR, {
      'GET /api/needs-you': () => open,
      'POST /api/chats/cs_dept_team1/messages': () => {
        open = FOUR.slice(1)
        return { message_id: 90, turn: 1 }
      },
    })
    await opened(4)
    fireEvent.click(within(cards()[0]).getByRole('button', { name: 'Keep working' }))
    await waitFor(() => expect(net.calls().filter((c) => c.method === 'POST')).toEqual([{ method: 'POST', url: '/api/chats/cs_dept_team1/messages', body: { text: 'Option 1' } }]))
    // the answered question is gone from the open list: three wait, and the tray shows them
    await header(3)
    await waitFor(() => expect(screen.queryByText(/Question 1:/)).toBeNull())
  })

  // mutation: remove the textarea branch in NeedsCard (always draw buttons) -> there is no box to type in and this goes red
  it('takes a typed answer for a question with no options', async () => {
    const free = Q(7, { text: 'Which Slack channels should the digest read?', options: [] })
    await mount([free], { 'POST /api/chats/cs_dept_team7/messages': { message_id: 91, turn: 1 } })
    await opened(1)
    const box = screen.getByRole('textbox', { name: 'Your answer to Team 7' })
    fireEvent.change(box, { target: { value: 'general and ops' } })
    fireEvent.click(within(cards()[0]).getByRole('button', { name: /Send/ }))
    await waitFor(() => expect(net.calls().filter((c) => c.method === 'POST')).toEqual([{ method: 'POST', url: '/api/chats/cs_dept_team7/messages', body: { text: 'general and ops' } }]))
  })

  // mutation: make `hide` skip writeIds -> the next visit shows the question again and this goes red
  it('hides one from Home with an Undo note, remembers it in this browser, and Undo brings it back', async () => {
    const view = await mount()
    await opened(4)
    fireEvent.click(within(document.querySelectorAll<HTMLElement>('.stq-item')[0]).getByRole('button', { name: 'Hide' }))
    expect(toast()).toHaveTextContent('Hidden from Home. You will still find it in Attention.')
    await header(3)
    expect(screen.getByText(/Question 4:/)).toBeInTheDocument() // the fourth takes the empty place
    expect(screen.queryByText(/Question 1:/)).toBeNull()
    expect(JSON.parse(storage.store.getItem(HIDDEN_QUESTIONS_KEY) ?? '[]')).toEqual(['1'])
    expect(net.calls().filter((c) => c.method !== 'GET')).toEqual([]) // hiding writes nothing to the server

    // another visit: still hidden
    view.unmount()
    start()
    await header(3)

    // Undo (the note belongs to the visit that hid it, so hide again and undo at once)
    await opened(3)
    fireEvent.click(within(document.querySelectorAll<HTMLElement>('.stq-item')[0]).getByRole('button', { name: 'Hide' }))
    await header(2)
    fireEvent.click(within(toast() as HTMLElement).getByRole('button', { name: 'Undo' }))
    await header(3)
    expect(JSON.parse(storage.store.getItem(HIDDEN_QUESTIONS_KEY) ?? '[]')).toEqual(['1'])
    expect(toast()).toBeNull()
  })

  // mutation: change the toast's timer to never fire (clearTimeout at once) -> the note stays and this goes red
  it('lets the note go by itself', async () => {
    await mount()
    await opened(4)
    vi.useFakeTimers()
    fireEvent.click(within(document.querySelectorAll<HTMLElement>('.stq-item')[0]).getByRole('button', { name: 'Hide' }))
    expect(toast()).not.toBeNull()
    act(() => {
      vi.advanceTimersByTime(TOAST_MS - 1)
    })
    expect(toast()).not.toBeNull()
    act(() => {
      vi.advanceTimersByTime(2)
    })
    expect(toast()).toBeNull()
  })

  // mutation: forget the prune (keep a hidden id whose question is gone) -> the stale id stays in storage and this goes red
  it('forgets a hidden question that is no longer open', async () => {
    storage.store.setItem(HIDDEN_QUESTIONS_KEY, JSON.stringify(['2', '99']))
    await mount()
    await header(3) // four open, one hidden
    await waitFor(() => expect(JSON.parse(storage.store.getItem(HIDDEN_QUESTIONS_KEY) ?? '[]')).toEqual(['2']))
  })

  it('draws nothing with no question', async () => {
    await mount([])
    expect(screen.queryByRole('region', { name: 'Questions waiting for you' })).toBeNull()
    expect(screen.queryByText(/wait for you|waits for you/)).toBeNull()
  })
})
