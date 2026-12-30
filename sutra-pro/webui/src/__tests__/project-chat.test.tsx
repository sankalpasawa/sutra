/** The right column of a project: the chat with one of its teams, and whatever waits for you at its foot, from whichever team it comes. An answer goes to the
 *  route that takes it, once, with the exact words; nothing is answered by putting it off. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ProjectSnapshot } from '../api/project'
import { LAUNCH, MESSAGES, PAGES, PID, TEAM, WORDS, projectSnapshot, teamState, withNodes } from '../test/fixtures/project/wire'
import { errorEnvelope } from '../test/liveHarness'
import type { RouteTable } from '../test/liveHarness'
import { closeProject, openProject, press, where, writes } from '../test/openProject'

vi.mock('../three/nest/NestCanvas', () => ({ default: () => null }))
vi.mock('../lib/theme', async (real) => ({ ...(await real<typeof import('../lib/theme')>()), useMotion: () => 'none' }))

afterEach(() => {
  cleanup()
  closeProject()
})
const P = `/api/projects/${PID}`
const QUESTION = { message_id: 41, session_id: 'cs_ask1', node_id: PAGES, text: 'Which picture stands at the top?', options: ['The studio', 'A class'] }
const CARD = { approval_id: 'apr_1', node_id: PAGES, kind: 'permission', question: 'May Pages use the web?', options: ['allow_once', 'allow_project', 'deny'], item: 'web' }
const SYSTEM = { approval_id: 'apr_2', item: 'folder', label: 'full disk access', platform: 'macos', steps: ['Open the settings.', 'Switch it on.'], affects: ['Pages'] }
const asks = (over: Partial<ProjectSnapshot>): RouteTable => ({ [`GET ${P}`]: projectSnapshot({}, over) })
const chatSide = (): HTMLElement => screen.getByRole('complementary', { name: /^Chat/ })
const card = (): Promise<HTMLElement> => screen.findByRole('article')

describe('a question of a team', () => {
  it('stands at the foot of the chat with the name of the team, and an option is sent by its number, once', async () => {
    const h = await openProject('', { ...asks({ questions: [QUESTION] }), [`POST ${P}/questions/41/answer`]: { delivered: 'chat' } })
    const q = await card()
    expect(q).toHaveTextContent('Which picture stands at the top?')
    expect(q).toHaveTextContent('Pages')
    fireEvent.click(within(q).getByRole('radio', { name: /A class/ }))
    fireEvent.click(within(q).getByRole('button', { name: /^(Send|Answer)/ }))
    await waitFor(() => expect(writes(h)).toEqual([`POST ${P}/questions/41/answer {"option":2}`]))
  })
  it('names the workflow that waits for it, and shows it in the map', async () => {
    const pages = { ...TEAM.pages, state: { ...TEAM.pages.state, paused: { kind: 'fact', msg: 41, workflow: 'W-2', questions: [{ question: QUESTION.text, options: [] }] } } }
    await openProject('tab=plan', { ...asks({ questions: [QUESTION] }), 'GET /api/state?dept=pages&since=0': teamState(pages) })
    const q = await card()
    await waitFor(() => expect(q).toHaveTextContent(/W2\s*Sections/))
    expect(q).toHaveTextContent('Builder 1 waits for this.')
    fireEvent.click(within(q).getByRole('button', { name: /^Show/ }))
    expect(where()).toContain(`at=${PAGES}%2FW-2`)
    expect(screen.getByRole('tab', { name: 'Map' })).toHaveAttribute('aria-selected', 'true')
  })
  it('your own words go to the chat that asked', async () => {
    const h = await openProject('', { ...asks({ questions: [QUESTION] }), 'POST /api/chats/cs_ask1/messages': { id: 42 } })
    const q = await card()
    fireEvent.change(within(q).getByRole('textbox'), { target: { value: 'The garden' } })
    fireEvent.click(within(q).getByRole('button', { name: /^(Send|Answer)/ }))
    await waitFor(() => expect(writes(h)).toEqual(['POST /api/chats/cs_ask1/messages {"text":"The garden","answers":41}']))
  })
  it('an answer that is refused says why and can be sent again', async () => {
    await openProject('', { ...asks({ questions: [QUESTION] }), [`POST ${P}/questions/41/answer`]: () => errorEnvelope(409, 'conflict', 'That was answered already.') })
    const q = await card()
    fireEvent.click(within(q).getByRole('radio', { name: /A class/ }))
    fireEvent.click(within(q).getByRole('button', { name: /^(Send|Answer)/ }))
    expect(await within(q).findByRole('alert')).toHaveTextContent('That was answered already.')
  })
  it('stays open when another team asks something, and says how many wait; the arrows turn to the others', async () => {
    let more = false
    const h = await openProject('', { [`GET ${P}`]: () => projectSnapshot({}, { cards: [CARD], questions: more ? [QUESTION] : [] }), [`POST ${P}/approvals/apr_1`]: {} })
    fireEvent.click(within(await card()).getByRole('radio', { name: /No/ }))
    expect(chatSide()).not.toHaveTextContent('that wait for you')
    more = true
    act(() => h.emit('project.updated', { id: PID }))
    expect(await screen.findByText('2 of 2 that wait for you')).toBeInTheDocument()
    const q = await card()
    expect(q).toHaveTextContent('May Pages use the web?')
    expect(q).toHaveTextContent('The team waits.')
    expect(within(q).getByRole('radio', { name: /No/ })).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'The next one' }))
    expect(await card()).toHaveTextContent('Which picture stands at the top?')
    fireEvent.click(screen.getByRole('button', { name: 'The one before' }))
    expect(await card()).toHaveTextContent('May Pages use the web?')
    expect(writes(h)).toEqual([])
  })
  it('Later puts it off without an answer, says that it waits, and brings it back', async () => {
    const h = await openProject('', asks({ questions: [QUESTION] }))
    fireEvent.click(within(await card()).getByRole('button', { name: 'Later' }))
    expect(screen.queryByRole('article')).toBeNull()
    expect(screen.getByText('One question waits for you.')).toBeInTheDocument()
    press('Answer')
    expect(await card()).toHaveTextContent('Which picture stands at the top?')
    expect(writes(h)).toEqual([])
  })
})

describe('a permission', () => {
  it('is answered with the word that the server takes', async () => {
    const h = await openProject('', { ...asks({ cards: [CARD] }), [`POST ${P}/approvals/apr_1`]: projectSnapshot() })
    const q = await card()
    fireEvent.click(within(q).getByRole('radio', { name: 'Yes, always in this project' }))
    fireEvent.click(within(q).getByRole('button', { name: /^(Send|Answer)/ }))
    await waitFor(() => expect(writes(h)).toEqual([`POST ${P}/approvals/apr_1 {"decision":"allow_project"}`]))
  })
  it('one that only the computer can give shows its steps, checks again, and goes on without it', async () => {
    const h = await openProject('', { ...asks({ system_cards: [SYSTEM] }), [`POST ${P}/system/folder/check`]: projectSnapshot(), [`POST ${P}/system/folder/skip`]: projectSnapshot() })
    const q = await screen.findByRole('article', { name: 'Only you can allow this, in macOS.' })
    expect(within(q).getAllByRole('listitem').map((x) => x.textContent)).toEqual(SYSTEM.steps)
    expect(q).toHaveTextContent('Waiting for it: Pages.')
    fireEvent.click(within(q).getByRole('button', { name: 'Check again' }))
    await waitFor(() => expect(writes(h)).toEqual([`POST ${P}/system/folder/check {}`]))
    await waitFor(() => expect(within(q).getByRole('button', { name: 'Go on without it' })).toBeEnabled())
    fireEvent.click(within(q).getByRole('button', { name: 'Go on without it' }))
    await waitFor(() => expect(writes(h)[1]).toBe(`POST ${P}/system/folder/skip {}`))
  })
})

describe('the chat', () => {
  it('is that of a team at work, and another can be chosen', async () => {
    await openProject()
    expect(await screen.findByPlaceholderText('Ask anything, or tell Pages a change…')).toBeInTheDocument()
    fireEvent.click(within(chatSide()).getByRole('button', { name: /^Chief of Staff/ }))
    fireEvent.click(await screen.findByRole('menuitem', { name: /The chat of a team/ }))
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Words' }))
    await waitFor(() => expect(chatSide()).toHaveTextContent('Words is done'))
    // its part is over while the plan goes on: words would begin work that no other team waits for
    expect(within(chatSide()).queryByRole('textbox')).toBeNull()
    expect(within(chatSide()).getByText('Words is not at work now. You can ask it for a change when the whole project is finished.')).toBeInTheDocument()
  })
  it('takes a change again when the project is finished, and says where that work goes on', async () => {
    const s = withNodes(projectSnapshot({ status: 'done' }), { [PAGES]: { state: 'done' }, [LAUNCH]: { state: 'done' } })
    await openProject('', { [`GET ${P}`]: s })
    await waitFor(() => expect(chatSide()).toHaveTextContent('Words is done'))
    expect(await within(chatSide()).findByPlaceholderText('Ask anything, or tell Words a change…')).toBeInTheDocument()
    expect(within(chatSide()).getByRole('link', { name: 'its own page' })).toHaveAttribute('href', '/team/words')
  })
  it('of a project that was stopped is written to after Go on', async () => {
    const s = withNodes(projectSnapshot({ status: 'stopped' }), { [PAGES]: { state: 'cancelled' } })
    await openProject('', { [`GET ${P}`]: s })
    expect(await screen.findByText('Words is not at work. Go on with the project, and you can write to it again.')).toBeInTheDocument()
  })
  it('before any team has begun it says what you asked for', async () => {
    const s = projectSnapshot({}, { nodes: [{ ...projectSnapshot().nodes[0]!, state: 'running' }] })
    await openProject('', { [`GET ${P}`]: s })
    expect(await screen.findByText('The chat of each team stands here as soon as it begins.')).toBeInTheDocument()
    expect(within(chatSide()).getByText(/^Build a one-page site for the launch notes\./)).toBeInTheDocument()
    expect(screen.queryByText(/Write the first line/)).toBeNull()
  })
})

describe('what stands beside the page', () => {
  it('all activity tells the project and its teams together, and Decisions what was decided without you', async () => {
    await openProject('side=activity', { [`GET ${P}/audit?after=0&limit=500`]: [
      { seq: 1, at: '2026-11-02T09:00:05Z', action: 'project.created', actor: 'owner', node_id: null, reason: '', decision: 'n/a' },
      { seq: 2, at: '2026-11-02T09:02:00Z', action: 'gate.decided', actor: 'conductor', node_id: PAGES, reason: 'decided_by rule:decide_for_me: scope_wide_or_missing: a step that changes several places is allowed', decision: 'allow' },
      { seq: 3, at: '2026-11-02T09:03:00Z', action: 'project.decide_for_me', actor: 'owner', node_id: null, reason: 'Decide for me was turned on', decision: 'n/a' },
      { seq: 4, at: '2026-11-02T09:04:00Z', action: 'project.decide_for_me', actor: 'owner', node_id: null, reason: 'Decide for me was turned off', decision: 'n/a' },
    ] })
    const p = await screen.findByRole('complementary', { name: 'All activity' })
    expect(p).toHaveTextContent('Project started.')
    expect(p).toHaveTextContent('Sutra Pro answered for you: Yes, Pages may change several places of your folder.')
    for (const said of ['You turned Decide for me on.', 'You turned Decide for me off.']) expect(within(p).getByText(said)).toBeInTheDocument()
    expect(p).not.toHaveTextContent('was turned')
    fireEvent.click(within(p).getByRole('radio', { name: /^Decisions/ }))
    expect(where()).toContain('side=decisions')
    const answered = await screen.findByText('Answered for you')
    expect(answered.closest('section')).toHaveTextContent('Yes, Pages may change several places of your folder.')
  })
  it('every line of a team begins with its name, a question stands once, and what a team changed leads to Files', async () => {
    const run_id = 'j2-20261102-090600', chat = [{ id: 1, who: 'adaptation', text: 'The plan is ready.', t: '09:10:00', to_user: true }, { id: 2, who: 'identity', text: 'Which picture opens the first page?', t: '09:20:00', pause: true }]
    await openProject('side=activity', {
      [`GET ${P}`]: withNodes(projectSnapshot(), { [PAGES]: { run_id } }),
      'GET /api/state?dept=pages&since=0': teamState({ ...TEAM.pages, state: { ...TEAM.pages.state, run_id, chat, total: 2 } }),
      [`GET ${P}/messages?after=0&limit=500`]: MESSAGES.map((m) => ({ ...m, body: { ...(m.body as object), changes: ['a.md', 'b.md', 'c.md', 'd.md'] } })),
    })
    const p = await screen.findByRole('complementary', { name: 'All activity' })
    await waitFor(() => expect(p).toHaveTextContent('Pages asked you: “Which picture opens the first page?”'))
    expect(within(p).getAllByText(/Which picture opens the first page/)).toHaveLength(1)
    expect(p).toHaveTextContent('Pages: the Planner wrote: “The plan is ready.”')
    fireEvent.click(within(p).getByRole('button', { name: 'See them in Files' }))
    expect(where()).toContain('tab=files')
  })
  it('a detail closes with Escape and gives the focus back', async () => {
    await openProject()
    await screen.findByRole('heading', { level: 1 })
    const more = screen.getByRole('button', { name: /^More for / })
    more.focus()
    fireEvent.click(more)
    fireEvent.click(await screen.findByRole('menuitem', { name: /All activity/ }))
    const p = await screen.findByRole('complementary', { name: 'All activity' })
    fireEvent.keyDown(p, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'All activity' })).toBeNull())
    expect(where()).not.toContain('side=activity')
  })
  it('a workflow is read from its own team', async () => {
    const h = await openProject(`side=workflow&of=${WORDS}/W-2`, { 'GET /api/workflow?dept=words&id=W-2': { id: 'W-2', checks: [] } })
    await screen.findByRole('complementary', { name: /W2 Notes/ })
    expect(h.calls().some((c) => c.url.includes('dept=pages') && c.url.includes('W-2'))).toBe(false)
  })
})

it('a team without a run has no chat in the menu, and nothing asks for one', async () => {
  const s = withNodes(projectSnapshot(), { [WORDS]: { state: 'planned', run_id: null } })
  const h = await openProject('', { [`GET ${P}`]: s })
  await waitFor(() => expect(h.calls().some((c) => c.url.includes('/api/chats/cs_dept_pages/messages'))).toBe(true))
  fireEvent.click(within(chatSide()).getByRole('button', { name: /^Chief of Staff/ }))
  await screen.findAllByRole('menuitem')
  expect(screen.queryByRole('menuitem', { name: /The chat of a team/ })).toBeNull()
  expect(h.unmatched()).toEqual([])
})

describe('Decide for me', () => {
  const sw = (): Promise<HTMLElement> => screen.findByRole('switch', { name: 'Decide for me' })
  const deciding = teamState({ ...TEAM.pages, state: { ...TEAM.pages.state, decide_for_me: true } })
  it('is one switch for every team of the project', async () => {
    const h = await openProject('', { [`POST ${P}/decide`]: { id: PID, decide_for_me: true } })
    const hint = (await sw()).closest('[title]')?.getAttribute('title')
    for (const gives of ['it begins a large plan that has no budget', 'its work is set aside', 'It never raises a budget']) expect(hint).toContain(gives)
    fireEvent.click(await sw())
    await waitFor(() => expect(writes(h)).toEqual([`POST ${P}/decide {"on":true}`]))
    expect(await sw()).toBeChecked()
  })
  it('is off while one team still asks, and says who does what', async () => {
    await openProject('', { 'GET /api/state?dept=pages&since=0': deciding })
    await waitFor(async () => expect((await sw()).closest('[title]')).toHaveAttribute('title', expect.stringContaining('Pages decides without you now, Launch asks you.')))
    expect(await sw()).not.toBeChecked()
  })
  it('is on when all of them decide, and says which permissions it gives away', async () => {
    await openProject('', { [`GET ${P}`]: projectSnapshot({ decide_for_me: true }), 'GET /api/state?dept=pages&since=0': deciding })
    await waitFor(async () => expect(await sw()).toBeChecked())
    expect((await sw()).closest('[title]')).toHaveAttribute('title', expect.stringMatching(/^For the whole project.*says yes for you when a team wants to read your GitHub/))
  })
})

it('the line under the name says "Nothing needs you" whole, and names the team only when it speaks of that team alone', async () => {
  await openProject('')
  await waitFor(() => expect(chatSide()).toHaveTextContent('Nothing needs you'))
  expect(chatSide()).not.toHaveTextContent(/: nothing needs you/i)
})

it('after a stop nobody waits: a question that was the last word is no "Waits for you"', async () => {
  const asking = teamState({ ...TEAM.pages, state: { status: 'waiting', step: 6, paused: { kind: 'fact', msg: 41, workflow: 'W-2', questions: [{ question: QUESTION.text, options: [] }] } } })
  await openProject('', { [`GET ${P}`]: withNodes(projectSnapshot({ status: 'stopped' }), { [PAGES]: { state: 'cancelled', failure_reason: 'stopped by you' }, [LAUNCH]: { state: 'cancelled' } }), 'GET /api/state?dept=pages&since=0': asking })
  await screen.findByRole('heading', { level: 1 })
  fireEvent.click(await within(chatSide()).findByRole('button', { name: /^Chief of Staff/ }))
  fireEvent.click(await screen.findByRole('menuitem', { name: /The chat of a team/ }))
  fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Pages' }))
  await waitFor(() => expect(chatSide()).toHaveTextContent('Pages stopped'))
  expect(chatSide()).not.toHaveTextContent(/waits for you/i)
})
