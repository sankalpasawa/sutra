import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { errorEnvelope } from '../test/liveHarness'
import { change, closeAttention, openAttention, posts, question, stopped } from '../test/openAttention'

/** What stands beside a question so that it can be decided here, and what the page says after the answer. */

afterEach(closeAttention)

const PROJECT = 'prj_9f8e7d6c5b4a'
const IMPACT = 'GET /api/chart/changes/chg-1042/impact'
const press = (name: string | RegExp): void => void fireEvent.click(screen.getByRole('button', { name }))
const pick = (name: string | RegExp): void => void fireEvent.click(screen.getByRole('radio', { name }))
const permission = (about: Record<string, unknown> = {}, over: Record<string, unknown> = {}) =>
  question({
    message_id: 70, session_id: 'cs_org', kind: 'node_approval', dept_id: null, dept_name: '', text: 'A step wants to read GitHub. Allow it?', options: ['allow_once', 'allow_project', 'deny'],
    approval: { project_id: PROJECT, title: 'Close the books', approval_id: 'apr_1', about: 'tier', item: '', step: 'Banking', until: '2026-12-31T10:06:00', late: false, ...about },
    ...over,
  })

describe('several questions in one', () => {
  it('stand under one another, whole, with one box for all the answers', async () => {
    await openAttention([question({ text: 'A few quick questions first.\nPlease send these:\n1. Who is it for?\n2. What must it do?\n3. Any rules?', options: [] })], [])
    const ask = await screen.findByRole('article', { name: 'A few quick questions first.' })
    expect(within(ask).getAllByRole('listitem').map((l) => l.textContent)).toEqual(['Who is it for?', 'What must it do?', 'Any rules?'])
    expect(within(ask).queryByText(/Please send these/)).toBeNull()
    expect(within(ask).getByRole('textbox', { name: 'Your answers' })).toBeEnabled()
  })
})

describe('a change of the Agent Org', () => {
  it('says what a yes does before you give it', async () => {
    await openAttention([change()], [], { [IMPACT]: { change_id: 'chg-1042', status: 'pending_approval', lines: ['The chat of Leads (4 messages) becomes read-only history under Quotes.'], notes: [] } })
    expect(await screen.findByText(/becomes read-only history under Quotes/)).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Approve/ })).toBeEnabled()
    expect(screen.getByText(/the change is made/)).toBeInTheDocument()
  })

  it('offers no yes that the server would refuse, by hand or by key; the no puts it away', async () => {
    const h = await openAttention([change()], [], { [IMPACT]: { lines: [], notes: ["A yes would be refused now: 'leads' is not in the chart"] }, 'POST /api/chats/cs_org/messages': {} })
    expect(await screen.findByText(/A yes would be refused now/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /another name/ })).toBeNull()
    expect(screen.getByRole('radio', { name: /Approve/ })).toBeDisabled()
    fireEvent.keyDown(document.body, { key: '1' })
    expect(screen.getByRole('button', { name: 'Answer' })).toBeDisabled()
    expect(screen.queryByText(/the change is made/)).toBeNull()
    pick(/Not now/)
    press('Answer')
    await waitFor(() => expect(posts(h).map((p) => p.body)).toEqual([{ text: 'Not now', choice: { message_id: 60, option: 'Not now' } }]))
    expect(await screen.findByText('Your answer is with the Chief of Staff.')).toBeInTheDocument()
  })

  it('leads to the chat of the company when only another name is missing', async () => {
    await openAttention([change()], [], { [IMPACT]: { lines: [], notes: ["Bakery is a name in use, so a yes would be refused now. Write “Call it” and another name in the company's chat, and it is made"] } })
    expect(await screen.findByRole('link', { name: 'Give it another name in the chat' })).toHaveAttribute('href', '/chat/cs_org')
    expect(screen.getByRole('radio', { name: /Approve/ })).toBeDisabled()
  })

  it('says that it could not read what a yes does, and reads it again', async () => {
    let up = false
    await openAttention([change()], [], { [IMPACT]: () => (up ? { lines: ['Nothing is running in Leads.'], notes: [] } : errorEnvelope(500, 'internal', 'boom')) })
    expect(await screen.findByRole('alert')).toHaveTextContent('What a yes does could not be read.')
    up = true
    press('Try again')
    expect(await screen.findByText('Nothing is running in Leads.')).toBeInTheDocument()
  })
})

describe('a question about sending', () => {
  const SEND = question({ dept_id: 'reminders', dept_name: 'Class reminders', text: 'Send the 14 reminders now?\nOption 1: Yes, send them (recommended)\nOption 2: No', options: ['Yes, send them (recommended)', 'No'] })
  const STATE = 'GET /api/state?dept=reminders&since=1000000000', RECORD = 'GET /api/artifact?name=receipts.jsonl&dept=reminders'
  const run = { status: 'running', paused: { kind: 'send_approval', question: 'Send the 14 reminders now?', workflow: 'W-7' } }
  const practice = (preview: unknown) => (): Response => new Response(JSON.stringify({ type: 'real_data_dry_run', workflow: 'W-7', id: 'r1', preview }))
  const PARENTS = practice([{ via: 'Gmail', to: 'parents@school.example', count: 14 }])

  it('names who gets it, and then the suggestion is chosen', async () => {
    await openAttention([SEND], [], { [STATE]: run, [RECORD]: PARENTS })
    expect(await screen.findByText('parents@school.example')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Yes, send them/ })).toBeChecked()
    expect(screen.getByText(/14 messages go/)).toBeInTheDocument()
  })

  it.each([
    ['in the words of the engine', "W-7's real run sends outside Sutra. Its dry run sent nothing and says it would send 14 messages: 13 to parents@school.example (Gmail); 1 to office@school.example (Gmail). It runs for real once, only after your yes.\nSend them for real now?", 2],
    ['in other words', String(SEND.text), 8],
  ])('keeps the place of the list and says that messages go out before anybody was read: %s', async (_, text, lines) => {
    let answer = (): void => undefined
    await openAttention([{ ...SEND, text }], [], { [STATE]: run, [RECORD]: () => new Promise<Response>((done) => (answer = () => done(PARENTS()))) })
    const place = await screen.findByRole('status', { name: 'Reading who gets it' })
    expect(place.querySelectorAll('li')).toHaveLength(lines)
    expect(screen.getByText(/messages go out\. Until then nothing leaves this computer/)).toBeInTheDocument()
    expect(screen.getAllByRole('radio').some((r) => (r as HTMLInputElement).checked)).toBe(false)
    await waitFor(() => (answer(), expect(screen.getByText('parents@school.example')).toBeInTheDocument()))
    expect(screen.queryByRole('status', { name: 'Reading who gets it' })).toBeNull()
  })

  it.each([
    ['the record cannot be read', () => errorEnvelope(500, 'internal', 'boom')],
    ['the record names nobody', practice([])],
  ])('chooses nothing for you while nobody can say who gets it: %s', async (_, broken) => {
    let up = false
    await openAttention([SEND], [], { [STATE]: run, [RECORD]: () => (up ? PARENTS() : broken()) })
    expect(await screen.findByRole('alert')).toHaveTextContent('Who gets it could not be read.')
    expect(screen.getAllByRole('radio').some((r) => (r as HTMLInputElement).checked)).toBe(false)
    expect(screen.getByRole('button', { name: 'Answer' })).toBeDisabled()
    up = true
    press('Try again')
    expect(await screen.findByText('parents@school.example')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Yes, send them/ })).toBeChecked()
  })
})

it('chooses nothing for you while the run behind the question cannot be read, and reads it again', async () => {
  let up = false
  const ASK = question({ options: ['Keep working (recommended)', 'Take it as it is'] })
  await openAttention([ASK], [], { 'GET /api/state?dept=inbox&since=1000000000': () => (up ? { status: 'running' } : errorEnvelope(500, 'internal', 'boom')) })
  expect(await screen.findByRole('alert')).toHaveTextContent('What the team is doing could not be read.')
  expect(screen.getByRole('radio', { name: /Keep working/ })).not.toBeChecked()
  up = true
  press('Try again')
  await waitFor(() => expect(screen.getByRole('radio', { name: /Keep working/ })).toBeChecked())
  expect(screen.queryByRole('alert')).toBeNull()
})

describe('a permission of a project', () => {
  const ANSWER = `POST /api/projects/${PROJECT}/approvals/apr_1`

  it('names the team that asks and its project under it, and what no answer comes to', async () => {
    await openAttention([permission()], [])
    const card = await screen.findByRole('article')
    const team = within(card).getByText('Banking'), project = within(card).getByText('Close the books')
    expect(team.compareDocumentPosition(project) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(project).toHaveClass('k-ell') // one line, however long the request was that named it
    expect(card).not.toHaveTextContent('a step of')
    expect(within(card).getAllByRole('radio').map((r) => r.closest('label')!.textContent)).toEqual(['Yes, this once1', 'Yes, always in this project2', 'No3'])
    expect(screen.getByText(/^No answer until/).parentElement).toHaveTextContent(/10:06 stops the whole project\. So does this computer when it sleeps/)
  })

  it('a review ends the project as it is; a late permission only counts as a no', async () => {
    await openAttention([permission({ about: 'review', step: '' }), permission({ about: 'tier', late: true }, { message_id: 71, waiting_s: 900 })], [])
    expect((await screen.findByText(/^No answer until/)).parentElement).toHaveTextContent('ends the project as it is.')
    press('Later')
    expect(screen.getByText(/^No answer until/).parentElement).toHaveTextContent(/counts as a no\.$/)
  })

  it('asks whether work outside of its place is kept in words that fit', async () => {
    await openAttention([permission({ about: 'scope_violation' }, { options: ['allow_once', 'deny'] })], [])
    expect(await screen.findByRole('radio', { name: /Keep it/ })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Set it aside/ })).toBeInTheDocument()
  })

  it.each([
    ['stopped', 'Close the books is stopped.'],
    ['awaiting_approval', 'Close the books waits for another answer of yours.'],
    ['running', 'Close the books goes on.'],
  ])('says how the project stands after the answer: %s', async (status, words) => {
    let needs = [permission()]
    await openAttention(() => needs, [], { [ANSWER]: () => ((needs = []), { project: { id: PROJECT, title: 'Close the books', status } }) })
    await screen.findByRole('article')
    pick('No 3')
    press('Answer')
    expect(await screen.findByText(`Your answer is with the team. ${words}`)).toBeInTheDocument()
  })

  it('a computer that still says no keeps the question, and says so', async () => {
    const project = { project: { id: PROJECT, title: 'Close the books', status: 'awaiting_approval' }, nodes: [], edges: [], system_cards: [{ item: 'screen', label: 'Screen recording', steps: ['Switch it on'], affects: [] }] }
    await openAttention([permission({ about: 'system', item: 'screen' }, { options: ['check_again', 'skip'] })], [], { [`GET /api/projects/${PROJECT}`]: project, [`POST /api/projects/${PROJECT}/system/screen/check`]: project })
    await screen.findByText('Switch it on')
    pick(/Check again/)
    press('Answer')
    expect(await screen.findByRole('alert')).toHaveTextContent('This computer does not allow it yet.')
    expect(screen.getByRole('heading', { level: 1, name: '1 thing needs you.' })).toBeInTheDocument()
  })
})

it('a project that nobody answered in time says so, and starts over from here with its own request', async () => {
  const snapshot = { project: { id: PROJECT, title: 'Close the books', status: 'stopped', budget_usd: 30 }, request: 'Close the books of November', nodes: [{ id: 'nd_1', dept_id: 'banking' }, { id: 'nd_2', dept_id: 'report' }], edges: [] }
  const h = await openAttention([], [stopped({ dept_name: 'Close the books', title: 'Close the books', project_id: PROJECT, retry: false, status: 'cancelled', outcome: 'the computer went to sleep before you answered' })], {
    [`GET /api/projects/${PROJECT}`]: snapshot,
    'POST /api/projects': { message_id: 5, turn: 'started' },
  })
  expect(await screen.findByRole('heading', { name: 'It was stopped: the computer went to sleep before you answered.' })).toBeInTheDocument()
  expect(screen.getByText(/No answer counts as a no/)).toBeInTheDocument()
  press('Start over')
  const box = await screen.findByRole('textbox', { name: 'Your request' })
  expect(box).toHaveValue('Close the books of November')
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Start over' }))
  await waitFor(() => expect(posts(h).map((p) => p.body)).toEqual([expect.objectContaining({ text: 'Close the books of November', usd_budget: 30 })]))
})

it('a question about money has a number for an amount of your own, and says which answer the team suggests', async () => {
  await openAttention([question({ text: 'This run has used $18 of $20. Add $10?\nOption 1: Go on [adds $10]\nOption 2: Stop here', options: ['Go on (recommended) [adds $10]', 'Stop here'] })], [])
  expect(await screen.findByRole('radio', { name: /^Go on/ })).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: /^Go on/ }).closest('label')).toHaveTextContent('Adds $10 to the budget. What the team suggests.')
  expect(screen.getByRole('radio', { name: /^Stop here/ }).closest('label')).toHaveTextContent('What is built stays.')
  expect(document.querySelector('.at-keys')).toHaveTextContent('123choose, then')
  fireEvent.keyDown(document.body, { key: '2' })
  expect(screen.getByRole('textbox', { name: /Dollars to add/ })).toBeInTheDocument()
  fireEvent.keyDown(document.body, { key: '3' })
  expect(screen.getByRole('radio', { name: /^Stop here/ })).toBeChecked()
})

it('the line of keys promises nothing that does not work: Enter comes after a choice', async () => {
  await openAttention([question()], [])
  await screen.findByRole('article')
  expect(document.querySelector('.at-keys')).toHaveTextContent('↑↓another one,12choose, thenEnteranswers')
})
