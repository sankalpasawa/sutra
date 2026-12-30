import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { errorEnvelope } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { change, closeAttention, finished, openAttention, posts, question, stopped, where } from '../test/openAttention'

/** What is open on Attention stays open under your hands, an answer goes to the question that you read, and a key that is held or pressed twice answers
 *  nothing. */

afterEach(() => {
  vi.restoreAllMocks()
  closeAttention()
})

const ANSWER = 'POST /api/chats/cs_dept_inbox/messages'
const second = (over: Record<string, unknown> = {}) => question({ message_id: 43, text: 'Delete the old pages?\nOption 1: Yes\nOption 2: No', options: ['Yes (recommended)', 'No'], waiting_s: 5, ...over })
const card = (name: string | RegExp) => screen.findByRole('article', { name })
const own = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: /your own answer/i })
const press = (name: string | RegExp): void => void fireEvent.click(screen.getByRole('button', { name }))
/** The stream says that what waits has changed. */
const told = (h: Harness): Promise<void> => act(async () => h.emit('needs_you.changed', {}))

describe('what is open stays open', () => {
  it('a newer question stands in the list and does not take the place of the open one, nor its words', async () => {
    let needs = [question()]
    const h = await openAttention(() => needs, [], { [ANSWER]: {} })
    await card(/Keep working/)
    fireEvent.change(own(), { target: { value: 'Only until noon' } })
    needs = [question(), second()]
    await told(h)
    expect(await screen.findByRole('heading', { level: 1, name: '2 things need you.' })).toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'What is on Attention' })).getByText('Delete the old pages?')).toBeInTheDocument()
    expect(own()).toHaveValue('Only until noon')
    fireEvent.keyDown(own(), { key: 'Enter' })
    await waitFor(() => expect(posts(h).map((p) => p.body)).toEqual([{ text: 'Only until noon', answers: 42 }]))
  })

  it('the words of a question are there again when you come back to it, and are gone once it is answered', async () => {
    let needs = [question(), second()]
    await openAttention(() => needs, [], { [ANSWER]: () => ((needs = needs.slice(1)), {}) }, '/attention?open=q42')
    await card(/Keep working/)
    fireEvent.change(own(), { target: { value: 'Only until noon' } })
    press('Later')
    await card(/Delete the old pages/)
    expect(own()).toHaveValue('')
    fireEvent.click(screen.getByRole('button', { name: /^needs you Keep working/ }))
    expect(own()).toHaveValue('Only until noon')
    expect(JSON.stringify(localStorage)).toContain('Only until noon')
    press('Answer')
    await card(/Delete the old pages/)
    expect(JSON.stringify(localStorage)).not.toContain('Only until noon')
  })

  it('one that was settled somewhere else says so, keeps what you typed, and opens the next one only when you ask', async () => {
    let needs = [question(), second()]
    const h = await openAttention(() => needs, [], {}, '/attention?open=q42')
    await card(/Keep working/)
    fireEvent.change(own(), { target: { value: 'Only until noon' } })
    needs = [second()]
    await told(h)
    expect(await screen.findByRole('heading', { name: 'This one is settled' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'What you had typed' })).toHaveTextContent('Only until noon')
    expect(screen.queryByRole('article')).toBeNull()
    press('Open the next one')
    expect(await card(/Delete the old pages/)).toBeInTheDocument()
    expect(where()).toBe('/attention?open=q43')
  })

  it('a link to a finished run waits until the results were read, before it says that it is over', async () => {
    let results: (rows: unknown[]) => void = () => undefined
    const late = new Promise<unknown[]>((r) => (results = r))
    await openAttention([question()], [], { 'GET /api/results': () => late }, '/attention?open=ttsk_00000000000a')
    await screen.findByRole('heading', { level: 1, name: '1 thing needs you.' })
    expect(within(screen.getByRole('region', { name: 'The open one' })).getByRole('status')).toBeInTheDocument()
    await act(async () => results([]))
    expect(await screen.findByRole('heading', { name: 'This one is over' })).toBeInTheDocument()
  })
})

describe('a key that is held or pressed twice', () => {
  it('Enter takes no suggestion that nobody touched; the button does', async () => {
    const h = await openAttention([second()], [], { [ANSWER]: {} })
    const q = await card(/Delete the old pages/)
    expect(within(q).getByRole('radio', { name: /^Yes/ })).toBeChecked()
    fireEvent.keyDown(document.body, { key: 'Enter' })
    expect(posts(h)).toEqual([])
    press('Answer')
    await waitFor(() => expect(posts(h).map((p) => p.body)).toEqual([{ text: 'Option 1', answers: 43 }]))
  })

  it('an Enter that repeats answers neither this question nor the next', async () => {
    let needs = [question(), second()]
    const h = await openAttention(() => needs, [], { [ANSWER]: () => ((needs = needs.slice(1)), {}) }, '/attention?open=q42')
    await card(/Keep working/)
    fireEvent.keyDown(document.body, { key: '1' })
    fireEvent.keyDown(document.body, { key: 'Enter', repeat: true })
    expect(posts(h)).toEqual([])
    fireEvent.keyDown(document.body, { key: 'Enter' })
    await card(/Delete the old pages/)
    fireEvent.keyDown(document.body, { key: 'Enter', repeat: true })
    fireEvent.keyDown(document.body, { key: 'Enter' })
    expect(posts(h).map((p) => p.body)).toEqual([{ text: 'Option 1', answers: 42 }])
  })

  it.each([['the mouse', false], ['an arrow', true]])('a question that was opened with %s has the focus, so Enter answers what is marked', async (_with, arrow) => {
    const h = await openAttention([question(), second()], [], { [ANSWER]: {} }, '/attention?open=q42')
    await card(/Keep working/)
    const row = screen.getByRole('button', { name: arrow ? /^needs you Keep working/ : /^needs you Delete the old pages/ })
    row.focus()
    fireEvent.click(row)
    if (arrow) fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    await card(/Delete the old pages/)
    expect(screen.getByRole('region', { name: 'The open one' })).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: '2' })
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' })
    await waitFor(() => expect(posts(h).map((p) => p.body)).toEqual([{ text: 'Option 2', answers: 43 }]))
  })

  it('the second half of a double click does not answer the next question', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(10_000)
    let needs = [question({ waiting_s: 5 }), second({ waiting_s: 240 })]
    const h = await openAttention(() => needs, [], { [ANSWER]: () => ((needs = needs.slice(1)), {}) }, '/attention?open=q42')
    fireEvent.click(await screen.findByRole('radio', { name: /Keep working/ }))
    press('Answer')
    await card(/Delete the old pages/)
    press('Answer')
    expect(posts(h)).toHaveLength(1)
    now.mockReturnValue(10_700)
    press('Answer')
    await waitFor(() => expect(posts(h).map((p) => p.body)).toEqual([{ text: 'Option 1', answers: 42 }, { text: 'Option 1', answers: 43 }]))
  })
})

it('an answer that comes too late sends nothing twice: the lists are read again, and the page says that it is settled', async () => {
  let needs = [question(), change()]
  const h = await openAttention(() => needs, [stopped(), finished(1)], { [ANSWER]: () => ((needs = [change()]), errorEnvelope(409, 'busy', 'That question is not open any more')) }, '/attention?open=q42')
  fireEvent.click(await screen.findByRole('radio', { name: /Keep working/ }))
  press('Answer')
  expect(await screen.findByRole('heading', { name: 'This question was settled before your answer came.' })).toBeInTheDocument()
  expect(screen.getByText('Your answer did not count.')).toBeInTheDocument()
  expect(posts(h)).toHaveLength(1)
  expect(where()).toBe('/attention?open=q42')
})

it('what was typed for an answer that comes too late stands in the message box of its chat, and the page leads there', async () => {
  let needs = [question(), second()]
  const h = await openAttention(() => needs, [], { [ANSWER]: () => ((needs = [second()]), errorEnvelope(409, 'busy', 'That question is not open any more')) }, '/attention?open=q42')
  await card(/Keep working/)
  fireEvent.change(own(), { target: { value: 'Only until noon' } })
  press('Answer')
  expect(await screen.findByText('Your answer did not count. What you typed stands in the message box of its chat, and is not sent.')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Open its chat' })).toHaveAttribute('href', '/team/inbox')
  expect(localStorage.getItem('sutra:draft:cs_dept_inbox')).toContain('Only until noon')
  expect(posts(h)).toHaveLength(1)
  press('Open the next one')
  expect(await card(/Delete the old pages/)).toBeInTheDocument()
})
