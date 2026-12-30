import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import stateOfTeam from '../test/fixtures/teamState.web-design.json'
import { errorEnvelope } from '../test/liveHarness'
import { closeAttention, finished, openAttention, posts, question, stopped, where } from '../test/openAttention'

/** What needs no answer but should be known: a run that stopped, one that went quiet, a limit, and finished work with the ways on from it. */

afterEach(closeAttention)

const PLAN = 'prj_0123456789ab'
const TASK = 'tsk_0a1b2c3d4e5f'
const press = (name: string | RegExp): void => void fireEvent.click(screen.getByRole('button', { name }))

describe('a run that stopped', () => {
  it('goes on from where it stopped', async () => {
    const h = await openAttention([], [stopped()], { [`POST /api/tasks/${TASK}/continue`]: {} })
    fireEvent.click(await screen.findByRole('button', { name: 'Continue from where it stopped' }))
    expect(await screen.findByText('Sorting goes on from where it stopped.')).toBeInTheDocument()
    expect(posts(h).map((p) => p.url)).toEqual([`/api/tasks/${TASK}/continue`])
  })

  it('one that stopped before it had a plan says that the plan is made again', async () => {
    const state = { ...stateOfTeam, status: 'waiting', outcome: 'Stopped: the connection was lost' }
    await openAttention([], [stopped()], { 'GET /api/state?dept=sorting&since=1000000000': state, 'GET /api/map?dept=sorting': { schema: 'map/1', nodes: [], edges: [], groups: [], workflows: [] }, [`POST /api/tasks/${TASK}/continue`]: {} })
    fireEvent.click(await screen.findByRole('button', { name: 'Plan again' }))
    expect(screen.getByText('The plan was not finished. It can be made again, from your request and what you have answered.')).toBeInTheDocument()
    expect(await screen.findByText('Sorting plans again.')).toBeInTheDocument()
  })

  it('can start over instead', async () => {
    const h = await openAttention([], [stopped()], { [`POST /api/tasks/${TASK}/retry`]: {} })
    fireEvent.click(await screen.findByRole('button', { name: 'Start over' }))
    await waitFor(() => expect(posts(h).map((p) => p.url)).toEqual([`/api/tasks/${TASK}/retry`]))
  })

  it('says why, in the words of its record', async () => {
    await openAttention([], [stopped({ outcome: 'Claude is not signed in: run `claude auth login`' })])
    expect(await screen.findByRole('heading', { name: 'It stopped: Claude was signed out.' })).toBeInTheDocument()
  })

  it('says once that the app was closed, not also the words of the engine', async () => {
    await openAttention([], [stopped({ outcome: 'Stopped: stopped on request', text: 'Sorting was working on "Sort the inbox by sender" when the app closed' })])
    expect(await screen.findByRole('heading', { name: 'It stopped: the app was closed.' })).toBeInTheDocument()
    expect(screen.queryByText('What it said')).toBeNull()
    expect(screen.queryByText(/stopped on request/)).toBeNull()
  })

  it('says so when it cannot go on', async () => {
    await openAttention([], [stopped()], { [`POST /api/tasks/${TASK}/continue`]: () => errorEnvelope(500, 'internal', 'the disk is full') })
    fireEvent.click(await screen.findByRole('button', { name: 'Continue from where it stopped' }))
    expect(await screen.findByRole('alert')).not.toBeEmptyDOMElement()
  })

  it('says what it had asked when it ended, in words and without the choices', async () => {
    await openAttention([], [stopped({ asked: '**Q1.** Which colours?' })])
    expect((await screen.findByText('It had asked')).nextElementSibling).toHaveTextContent('Which colours?')
  })

  it('a question in several parts is called by the words before them, and has them under each other', async () => {
    const parts = '1. Who is it for?\n2. What must it contain?\n3. Any rules?'
    await openAttention([], [stopped({ outcome: 'the app was closed while it ran', asked: `Before we start, a few quick questions.\nPlease send these:\n${parts}` })])
    expect(within(await screen.findByRole('navigation', { name: 'What is on Attention' })).getByText('Before we start, a few quick questions.')).toBeInTheDocument()
    expect((await screen.findByText('It had asked')).nextElementSibling!.textContent).toContain(parts)
  })

  it('leaves the list when it was started again, and the next one opens', async () => {
    let heads = [stopped(), stopped({ task_id: 'tsk_0000000000aa', dept_name: 'Books', title: 'Close the books' })]
    await openAttention([], () => heads, { [`POST /api/tasks/${TASK}/continue`]: () => ((heads = heads.slice(1)), {}) })
    expect(await screen.findByText('Sort the inbox by sender')).toBeInTheDocument()
    press('Continue from where it stopped')
    expect(await screen.findByText('Close the books')).toBeInTheDocument()
    expect(where()).toBe('/attention?open=ttsk_0000000000aa')
    expect(screen.queryByText('This one is over')).toBeNull()
  })

  it('one that had asked when the app was closed still waits for you, and one press lets all of them go on', async () => {
    const closed = { outcome: 'the app was closed while it ran', text: 'It was at work when the app closed', asked: 'Which colours?\nOption 1: Red\nOption 2: Blue' }, BOOKS = 'tsk_0000000000aa'
    let heads = [stopped(closed), stopped({ ...closed, task_id: BOOKS, dept_name: 'Books', asked: 'Which year?' }), stopped({ task_id: 'tsk_0000000000bb', dept_name: 'Shop' })]
    const on = (id: string) => () => ((heads = heads.filter((x) => x.task_id !== id)), {})
    const h = await openAttention([], () => heads, { [`POST /api/tasks/${TASK}/continue`]: on(TASK), [`POST /api/tasks/${BOOKS}/continue`]: on(BOOKS) })
    expect(await screen.findByRole('heading', { level: 1, name: '2 projects wait for your answer.' })).toBeInTheDocument()
    expect(screen.getByText('The app was closed before you answered. They ask again as soon as they go on.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'The app was closed before you answered.' })).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'What is on Attention' })
    expect(nav.textContent!.indexOf('Which year?')).toBeLessThan(nav.textContent!.indexOf('Heads up'))
    press('Let all 2 go on')
    expect(await screen.findByText('2 projects go on and ask you again.')).toBeInTheDocument()
    expect(posts(h).map((p) => p.url)).toEqual([`/api/tasks/${TASK}/continue`, `/api/tasks/${BOOKS}/continue`])
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Nothing needs you.'))
  })

  it('the oldest that waits can be one that the closed app cut off', async () => {
    await openAttention([question({ waiting_s: 300 })], [stopped({ outcome: 'the app was closed while it ran', asked: 'Which colours?', since_s: 14 * 3600 })])
    expect(await screen.findByRole('heading', { level: 1, name: '2 things need you.' })).toBeInTheDocument()
    expect(screen.getByText(/^The oldest has waited 14 h/)).toBeInTheDocument()
  })

  it('says which project did not go on with the others', async () => {
    const closed = { outcome: 'the app was closed while it ran', asked: 'Which colours?' }, BOOKS = 'tsk_0000000000aa'
    await openAttention([], [stopped(closed), stopped({ ...closed, task_id: BOOKS, dept_name: 'Books' })], { [`POST /api/tasks/${TASK}/continue`]: {}, [`POST /api/tasks/${BOOKS}/continue`]: () => errorEnvelope(409, 'conflict', 'no') })
    fireEvent.click(await screen.findByRole('button', { name: 'Let all 2 go on' }))
    expect(await screen.findByText(/^1 project goes on and asks you again\. Books did not go on\. That run cannot be continued/)).toBeInTheDocument()
  })

  it('a step of a larger project is not started from here', async () => {
    await openAttention([], [stopped({ retry: false, project_id: PLAN })])
    expect(await screen.findByRole('link', { name: 'Open it' })).toHaveAttribute('href', `/project/${PLAN}`)
    expect(screen.queryByRole('button', { name: /Continue|Start over/ })).toBeNull()
  })

  it('"Let it be" puts it aside, and it can be put back', async () => {
    await openAttention([question()], [stopped()], {}, `/attention?open=t${TASK}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Let it be' }))
    expect(screen.queryByText('Heads up')).toBeNull()
    press(/^Put aside/)
    const nav = screen.getByRole('navigation', { name: 'What is on Attention' })
    fireEvent.click(within(nav).getByRole('button', { name: /it stopped/ }))
    press('Put it back')
    expect(screen.getByText('Heads up')).toBeInTheDocument()
  })
})

it('a run without a sign of work says how long, and only opens', async () => {
  await openAttention([], [stopped({ kind: 'quiet', tone: 'warn', status: 'running', since_s: 900, retry: false, outcome: '' })])
  expect(await screen.findByText(/no sign of work for 15 min/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Open it' })).toHaveAttribute('href', '/team/sorting')
})

it('a limit that holds new runs back can be let go here', async () => {
  const held = { spend: null, guard: { enabled: true, level: 'hold', holding: true, top: null, line: '92% of the 5-hour window is used', windows: [] } }
  const h = await openAttention([], [], { 'GET /api/limits': held, 'POST /api/limits/continue': held }, '/attention?open=limit')
  expect(await screen.findByRole('heading', { name: 'New runs wait for a limit.' })).toBeInTheDocument()
  press('Let them go on')
  await waitFor(() => expect(posts(h).map((p) => p.url)).toEqual(['/api/limits/continue']))
})

it('a month that is used up says what to do about it, and no press lets work go on', async () => {
  await openAttention([], [], { 'GET /api/limits': { spend: { limit: 400, spent: 401.2, pct: 1.003, level: 'over' }, guard: { enabled: true, level: 'ok', holding: false } } }, '/attention?open=limit')
  expect(await screen.findByRole('heading', { name: 'The limit of this month is used up. New work waits.' })).toBeInTheDocument()
  expect(screen.getByText('$401 of $400 are used this month. Raise the limit, or wait for the next month.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Let them go on' })).toBeNull()
  expect(screen.getByRole('link', { name: 'Open the limits' })).toHaveAttribute('href', '/settings?group=usage')
})

describe('finished work', () => {
  const open = (over: Record<string, unknown> = {}, more = {}) => openAttention([], [finished(1, over)], more, '/attention?open=ttsk_000000000001')

  it('opens its result: a run on the page of its project, a step on the page of the larger project', async () => {
    await open()
    expect((await screen.findByRole('link', { name: 'Open the result' })).getAttribute('href')).toMatch(/^\/team\/team-1\b/)
    closeAttention()
    document.body.replaceChildren()
    await open({ project_id: PLAN })
    expect((await screen.findByRole('link', { name: 'Open the result' })).getAttribute('href')).toMatch(new RegExp(`^/project/${PLAN}`))
  })

  it('starts again from the result, with what should be different', async () => {
    const h = await open({}, { 'POST /api/tasks': { id: 'tsk_0000000000ff', dept_id: 'team-1', status: 'running' } })
    fireEvent.change(await screen.findByRole('textbox', { name: 'What should be different' }), { target: { value: 'make it bolder' } })
    press('Start')
    await waitFor(() => expect(posts(h).map((p) => p.body)).toEqual([{ dept_id: 'team-1', text: 'make it bolder', follows: 'tsk_000000000001' }]))
    expect(await screen.findByText('Team 1 is at work again.')).toBeInTheDocument()
  })

  it('starts without looking back, and says so when the work before it is not over', async () => {
    const h = await open({}, { 'POST /api/tasks': { id: 'tsk_0000000000ff', dept_id: 'team-1', status: 'queued' } })
    fireEvent.change(await screen.findByRole('textbox', { name: 'What should be different' }), { target: { value: 'something else' } })
    press('Start without it')
    await waitFor(() => expect(posts(h).map((p) => p.body)).toEqual([{ dept_id: 'team-1', text: 'something else' }]))
    expect(await screen.findByText('Team 1 starts it as soon as the work before it is over.')).toBeInTheDocument()
  })

  it('opens the recipe that it was made with; one that is not there any more is said', async () => {
    const card = (id: string, title: string) => ({ id, title, kind: 'own', status: 'active', version: 1, overview: '', updated_at: null, used: 1, last_used: null })
    let kept = [card('rcp_00000000000a', 'Something else')]
    await open({}, {
      'GET /api/diagnostics/runs/tsk_000000000001': { totals: {}, run: { request: 'Use my recipe “Pay of a month”. The pay of May.' } },
      'GET /api/recipes': () => kept,
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Its recipe' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No recipe is called “Pay of a month” any more.')
    kept = [...kept, card('rcp_00000000000b', 'Pay of a month')]
    press('Its recipe')
    await waitFor(() => expect(where()).toBe('/recipes?recipe=rcp_00000000000b'))
  })

  it('says what the team decided without asking, and what it cost', async () => {
    await open({}, {
      'GET /api/decisions?dept=team-1': { decisions: [{ id: 'D-1', kind: 'fact', t: '', text: 'Amounts are rounded at the end.', about: 'Nobody had said it', workflow: 'Pay' }] },
      'GET /api/diagnostics/runs/tsk_000000000001': { totals: { usd: 6.4, wall_seconds: 1860 }, run: {} },
    })
    expect(await screen.findByText('Amounts are rounded at the end.')).toBeInTheDocument()
    expect(await screen.findByText(/\$6\.40, 31 min/)).toBeInTheDocument()
  })

  it('leaves for the page of a chosen line only by its own button', async () => {
    await openAttention([], [finished(1), finished(2)])
    fireEvent.click(await screen.findByRole('button', { name: /Work 2/ }))
    expect(where()).toBe('/attention?open=ttsk_000000000002')
  })
})
