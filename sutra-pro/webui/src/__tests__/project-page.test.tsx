/** The page of a project of several teams, mounted against the routes that it reads: what it says, its map, its plan, its files, and every way in which there
 *  is nothing to show. Every URL is exact. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LAUNCH, MESSAGES, PAGES, PID, TEAM, WORDS, projectSnapshot, teamRoutes, teamState, withNodes } from '../test/fixtures/project/wire'
import { errorEnvelope } from '../test/liveHarness'
import { closeProject, openProject, press, where, writes } from '../test/openProject'

vi.mock('../three/nest/NestCanvas', () => ({ default: () => null }))
vi.mock('../lib/theme', async (real) => ({ ...(await real<typeof import('../lib/theme')>()), useMotion: () => 'none' }))

afterEach(() => {
  cleanup()
  closeProject()
})
const READ = `GET /api/projects/${PID}`
const text = (body: string) => (): Response => new Response(body, { status: 200, headers: { 'Content-Type': 'text/plain' } })
const headline = (): Promise<HTMLElement> => screen.findByRole('heading', { level: 1 })
const tab = (name: string): HTMLElement => screen.getByRole('tab', { name })

describe('nothing to show', () => {
  it('a project that is not there says so and leads to all projects', async () => {
    await openProject('', { [READ]: () => errorEnvelope(404, 'not_found', 'no such project') })
    expect(await screen.findByText('There is no such project')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'See all projects' })).toHaveAttribute('href', '/work')
  })
  it('a read that fails is said, and is made again when asked', async () => {
    let ok = false
    await openProject('', { [READ]: () => (ok ? projectSnapshot() : errorEnvelope(500, 'internal', 'The engine did not answer.')) })
    expect(await screen.findByText('This project could not be read')).toBeInTheDocument()
    ok = true
    press('Try again')
    expect(await headline()).toHaveTextContent('2 builders are at work.')
  })
  it('a project that is still being planned has no team, no plan and no files yet', async () => {
    const planning = projectSnapshot({}, { nodes: [{ ...projectSnapshot().nodes[0]!, state: 'running' }], edges: [] })
    await openProject('tab=plan', { [READ]: planning })
    expect(await headline()).toHaveTextContent('Planning the work.')
    expect(await screen.findByText('No plan yet')).toBeInTheDocument()
  })
  it('says nothing of the project before its teams are read', async () => {
    let read: (state: object) => void = () => undefined
    await openProject('', { 'GET /api/state?dept=words&since=0': () => new Promise<object>((done) => (read = done)) })
    expect(await screen.findByRole('status', { name: 'Loading what the teams did' })).toBeInTheDocument()
    expect(screen.queryByRole('heading')).toBeNull()
    expect(screen.queryByRole('tab')).toBeNull()
    await act(async () => read(teamState(TEAM.words) as object))
    expect(await headline()).toHaveTextContent('2 builders are at work.')
  })
  it('a team that cannot be read leaves the others: its circle stands as the project knows it', async () => {
    await openProject('', { 'GET /api/state?dept=words&since=0': () => errorEnvelope(500, 'internal', 'boom') })
    const card = await screen.findByRole('region', { name: /part by part/ })
    expect(within(card).getByRole('button', { name: /Words/ })).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: /Pages 1 of 4/ })).toBeInTheDocument()
  })
})

describe('the page', () => {
  it('reads each team by exact addresses, and writes nothing', async () => {
    const h = await openProject()
    expect(await headline()).toHaveTextContent('2 builders are at work.')
    await screen.findByRole('region', { name: /part by part/ })
    expect(h.unmatched()).toEqual([])
    expect(writes(h)).toEqual([])
  })
  it('the map has a circle for each team; a team steps in, and a workflow of it is its own, not that of the same number elsewhere', async () => {
    await openProject()
    const card = await screen.findByRole('region', { name: /part by part/ })
    expect(within(card).getByRole('button', { name: /Words/ })).toHaveTextContent('2 of 2')
    expect(within(card).getByRole('button', { name: /Launch/ })).toHaveTextContent('waits for Pages')
    fireEvent.click(within(card).getByRole('button', { name: /Pages 1 of 4/ }))
    expect(where()).toContain(`at=${PAGES}`)
    const inside = await screen.findByRole('region', { name: /^Pages, part by part/ })
    expect(within(inside).getByRole('button', { name: /W1 Frame/ })).toBeInTheDocument()
    expect(within(inside).queryByRole('button', { name: /Voice/ })).toBeNull()
  })
  it('the paper beside the circles is the Charter of one team, and with several it leads to the list of all of them', async () => {
    const map = (id: 'words' | 'pages'): object => ({ ...(teamRoutes(TEAM[id])[`GET /api/map?dept=${id}`] as object), nodes: [{ id: 'work:charter', kind: 'work', label: 'Charter', file: 'goal.json' }] })
    const listed = (id: string): object => ({ deliverables: [], records: [{ name: 'goal.json', label: 'Charter', form: 'doc', file: 'goal.json', type: '' }], id })
    await openProject('', { 'GET /api/map?dept=words': map('words') })
    expect(await screen.findByRole('button', { name: 'The Charter: the plan every workflow reads' })).toBeInTheDocument()
    cleanup()
    closeProject()
    await openProject('', { 'GET /api/map?dept=words': map('words'), 'GET /api/map?dept=pages': map('pages'), 'GET /api/artifacts?dept=words': listed('words'), 'GET /api/artifacts?dept=pages': listed('pages'), 'GET /api/artifact?name=goal.json&dept=words': text('{"statement":"Say it plainly."}') })
    fireEvent.click(await screen.findByRole('button', { name: 'The Charters: the plan of each team, which its workflows read' }))
    expect(where()).toContain('tab=files')
    const papers = await screen.findByRole('button', { name: /^Plan papers/, expanded: true })
    expect(papers).toHaveTextContent('2')
  })
  it('offers Page only when a team made one', async () => {
    await openProject('', teamRoutes({ ...TEAM.pages, flows: [['W-1', 'Frame', 'done', ['frame.css']]] }))
    await headline()
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Map', 'Plan', 'Files'])
    closeProject()
    cleanup()
    await openProject() // one of its teams wrote an index.html
    await headline()
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Map', 'Page', 'Plan', 'Files'])
  })
  it('two teams with a page: a choice stands over it, and the frame shows the page of the chosen team', async () => {
    const page = (id: 'words' | 'pages', file: string) => teamRoutes({ ...TEAM[id], flows: [['W-1', 'Page', 'done', [file]]], page: file })
    await openProject('tab=page', {
      ...page('words', 'notes.html'), ...page('pages', 'index.html'),
      'GET /api/artifact?name=notes.html&dept=words': text('<h1>Notes</h1>'), 'GET /api/artifact?name=index.html&dept=pages': text('<h1>Site</h1>'),
    })
    expect(await screen.findByTitle('notes.html')).toHaveAttribute('src', '/view?name=notes.html&dept=words')
    fireEvent.change(screen.getByRole('combobox', { name: 'Whose page' }), { target: { value: PAGES } })
    expect(await screen.findByTitle('index.html')).toHaveAttribute('src', '/view?name=index.html&dept=pages')
    expect(where()).toContain(`at=${PAGES}`)
  })
  it('says beside its address how many parts are not built yet; the hint has who has each, and the press leads to the plan of the team', async () => {
    const page = { deliverables: [{ name: 'index.html', label: 'index.html', form: 'page', file: 'index.html', type: '', workflows: ['W-1'] }], records: [] }
    await openProject('tab=page', { 'GET /api/artifacts?dept=pages': page })
    const parts = await screen.findByRole('button', { name: '3 parts to go' })
    expect(parts.title).toMatch(/^W2 Sections \(Builder \d\)\nW3 Contact \(Builder \d\)\nW4 On a phone \(waits for W2 and W3\)$/)
    fireEvent.click(parts)
    expect(where()).toContain('tab=plan')
    expect(where()).toContain(`at=${PAGES}`)
  })
  it('a team that cannot be read is named, is in no number, and is read again', async () => {
    let ok = false
    await openProject('', { 'GET /api/state?dept=pages&since=0': () => (ok ? teamState(TEAM.pages) : errorEnvelope(500, 'internal', 'boom')), 'GET /api/departments': [{ id: 'pages', name: 'Pages', node_status: 'running' }] })
    await screen.findByRole('alert')
    expect(await headline()).toHaveTextContent('Pages is at work.')
    expect(screen.getByRole('alert')).toHaveTextContent('Pages could not be read. The numbers here are without it.')
    expect(within(screen.getByRole('region', { name: /part by part/ })).getByRole('button', { name: 'Pages could not be read' })).toBeInTheDocument()
    ok = true
    press('Try again')
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(await headline()).toHaveTextContent('2 builders are at work.')
  })
  it('an older address leads to the same thing', async () => {
    await openProject('tab=work')
    await headline()
    expect(tab('Map')).toHaveAttribute('aria-selected', 'true')
  })
  it('an event of the server brings the new state without a press', async () => {
    let now = projectSnapshot()
    const h = await openProject('', { [READ]: () => now })
    expect(await headline()).toHaveTextContent('2 builders are at work.')
    now = projectSnapshot({ status: 'stopped', stop_reason: 'stopped by you' })
    act(() => h.emit('project.updated', { id: PID }))
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('You stopped it.'), { timeout: 2000 })
  })
})

describe('the plan', () => {
  it('shows who waits for whom, and for every team how far it is, what it begins after, reads, may change and has spent', async () => {
    await openProject('tab=plan')
    const flow = await screen.findByRole('group', { name: 'Which team waits for which' })
    expect(within(flow).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Words: 2 of 2 built', 'Pages: 1 of 4 built', 'Launch: waits for Pages'])
    const row = within(screen.getByRole('table', { name: 'Every team' })).getByRole('row', { name: /Pages.*1 of 4/ })
    for (const said of ['Words', 'what Words made', 'site/', '$1.41']) expect(row).toHaveTextContent(said)
    expect(screen.getByText('A team that fails stops only the teams after it.')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Your request' })).toHaveTextContent('Build a one-page site for the launch notes.')
  })
  it('says what a team may change that names no place: everything, nothing, or only its own files', async () => {
    const s = withNodes(projectSnapshot(), { [WORDS]: { scope: [], grants: { folder: 'edit' } }, [PAGES]: { scope: [], grants: { folder: 'read' } }, [LAUNCH]: { scope: [], grants: { folder: 'none' } } })
    await openProject('tab=plan', { [READ]: s })
    const table = await screen.findByRole('table', { name: 'Every team' })
    expect(within(table).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[4]?.textContent)).toEqual(['everything in your folder', 'nothing, it only reads', 'only its own files'])
  })
  it('counts time and money as the server does, and says when calls came without a price', async () => {
    const s = withNodes(projectSnapshot({}, { minutes: 74, spend: { calls: 15, usd: 2.23, unpriced: 4 } }), { [PAGES]: { unpriced: 4 } })
    await openProject('tab=plan', { [READ]: s })
    expect(await screen.findByText('$2.23 or more of $20')).toBeInTheDocument()
    expect(screen.getAllByTitle(/4 calls came without a price/)).not.toHaveLength(0)
    expect(screen.getByText('74 min')).toBeInTheDocument()
    const table = screen.getByRole('table', { name: 'Every team' })
    expect(within(table).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[5]?.textContent)).toEqual(['$0.82', '$1.41+', '$0.00'])
  })
  it('says when two teams may change the same files', async () => {
    const s = projectSnapshot({}, { edges: [{ from: PAGES, to: LAUNCH, kind: 'conflict' }] })
    await openProject('tab=plan', { [READ]: s })
    expect(await screen.findByText('Pages and Launch may change the same files, so one waits for the other.')).toBeInTheDocument()
  })
  it('a team opens as its own plan, with why it stopped, its try and what it took, and leads back', async () => {
    const s = withNodes(projectSnapshot(), { [PAGES]: { state: 'failed', failure_reason: 'its results were not accepted: the check failed twice', attempt: 2 } })
    await openProject('tab=plan', { [READ]: s })
    fireEvent.click(await screen.findByRole('button', { name: 'Pages: 1 of 4 built' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Pages' })).toBeInTheDocument()
    expect(screen.getByText('Its results were not accepted: the check failed twice.')).toBeInTheDocument()
    expect(screen.getByText('This is try 2.')).toBeInTheDocument()
    expect(screen.getByText(/^9 calls, .*\$1\.41$/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Its own page' })).toHaveAttribute('href', '/team/pages?run=j2-pages')
    expect(await screen.findByText('The plan was not given a score.')).toBeInTheDocument()
    press('On the map')
    await waitFor(() => expect(where()).toContain(`at=${PAGES}`))
    expect(where()).not.toContain('tab=plan')
    cleanup()
    closeProject()
    await openProject(`tab=plan&at=${PAGES}`, { [READ]: s })
    fireEvent.click(await screen.findByRole('button', { name: 'All teams' }))
    expect(await screen.findByRole('table', { name: 'Every team' })).toBeInTheDocument()
  })
  it('a team that has not begun says what it waits for', async () => {
    await openProject(`tab=plan&at=${LAUNCH}`)
    expect(await screen.findByText('It has not begun')).toBeInTheDocument()
    expect(screen.getByText('Waits for Pages.')).toBeInTheDocument()
  })
  it('its part ends with a dot-dot-dot when the server cut it, and stays as it is when it is whole', async () => {
    const s = (title: string): object => withNodes(projectSnapshot(), { [WORDS]: { title } })
    await openProject(`tab=plan&at=${WORDS}`, { [READ]: s('Build a one-page site for the launch notes. Keep it to') })
    expect(await screen.findByText('Build a one-page site for the launch notes. Keep it to…')).toBeInTheDocument()
    cleanup()
    closeProject()
    await openProject(`tab=plan&at=${WORDS}`, { [READ]: s('Write the words of the page') })
    expect(await screen.findByText('Write the words of the page')).toBeInTheDocument()
  })
  it('how a team was judged: the plan against its bar, and each workflow', async () => {
    await openProject(`tab=plan&at=${WORDS}`, {
      'GET /api/audit-scores?dept=words': { workflow: { score: 0.91, gate: 0.8, passed: true }, steps: [{ ref: 'W-1', name: 'Voice', score: 0.74, passed: false, verdict: 'NEEDS_REVISION', verdict_passed: false }], files: [] },
    })
    expect(await screen.findByText('above 0.80, which it has to reach')).toBeInTheDocument()
    press('Each workflow (1)')
    expect(within(screen.getByRole('table', { name: 'The score of each workflow' })).getByText('Needs revision')).toBeInTheDocument()
  })
})

describe('the files', () => {
  it('stand in a folder for each team, and one opens with the name of the team that made it', async () => {
    await openProject(`tab=files&file=${WORDS}/notes.md`, { 'GET /api/artifact?name=notes.md&dept=words': text('# The notes\n\nHere they are.') })
    expect(await screen.findByText('Here they are.')).toBeInTheDocument()
    expect(screen.getByText('Made by the teams')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Words/, expanded: true })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Pages/, expanded: false }))
    expect(screen.getByRole('button', { name: /index\.html/ })).toBeInTheDocument()
  })
  it('the earlier versions beside an open file are those of the team that made it', async () => {
    await openProject(`tab=files&file=${WORDS}/notes.md&side=earlier`, { 'GET /api/artifact?name=notes.md&dept=words': text('Here they are.') })
    expect(await screen.findByRole('combobox', { name: 'Which team' })).toHaveValue(WORDS)
  })
  it('one team that cannot be read leaves the files of the others, is named, and is read again', async () => {
    let ok = false
    const list = { deliverables: [], records: [] }
    await openProject('tab=files', { 'GET /api/artifacts?dept=pages': () => (ok ? list : errorEnvelope(500, 'internal', 'boom')), 'GET /api/artifact?name=voice.md&dept=words': text('Voice') })
    expect(await screen.findByText('The files of Pages could not be read.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Words/, expanded: true })).toBeInTheDocument()
    ok = true
    press('Try again')
    await waitFor(() => expect(screen.queryByText('The files of Pages could not be read.')).toBeNull())
  })
  it('the record of the tests that fails takes no file away', async () => {
    await openProject('tab=files', { 'GET /api/artifact?name=receipts.jsonl&dept=pages': errorEnvelope(500, 'internal', 'boom'), 'GET /api/artifact?name=voice.md&dept=words': text('Voice'), 'GET /api/artifact?name=index.html&dept=pages': text('<h1>Site</h1>') })
    expect(await screen.findAllByRole('button', { name: /^Pages/ })).not.toHaveLength(0)
    expect(screen.queryByText(/could not be read/)).toBeNull()
  })
  it('every file of your own folder that a team changed stands in the list, by team, and is found by its name', async () => {
    const changes = Array.from({ length: 9 }, (_, i) => `site/part-${i + 1}.html`)
    const read = `GET /api/projects/${PID}/messages?after=0&limit=500`
    await openProject('tab=files', { [read]: [{ ...MESSAGES[0], body: { node_id: WORDS, status: 'done', files: [], changes, changes_more: 2 } }], 'GET /api/artifact?name=voice.md&dept=words': text('Voice'), 'GET /api/artifact?name=index.html&dept=pages': text('<h1>Site</h1>') })
    expect(await screen.findByText('Changed in your folder')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Words 11' }))
    const list = screen.getByRole('list', { name: 'What Words changed' })
    expect(within(list).getAllByRole('listitem').map((n) => n.textContent)).toEqual([...changes, 'and 2 more, which its record does not name'])
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a file' }), { target: { value: 'part-7' } })
    expect(within(screen.getByRole('list', { name: 'What Words changed' })).getAllByRole('listitem')[0]).toHaveTextContent('site/part-7.html')
  })
})
