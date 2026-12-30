import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { emptyBox } from '../lib/keptRequest'
import { RecipesScreen } from '../screens/RecipesScreen'
import { asksForFile } from '../screens/recipes/words'
import { recipeById, recipeReads } from '../test/fixtures/recipes'
import { errorEnvelope } from '../test/liveHarness'
import type { Json, RouteTable } from '../test/liveHarness'
import { CSV_B64, SETUP, csv, here, openPage } from '../test/startKit'
import type { Page } from '../test/startKit'

/** Starting a recipe: the answers, the project, the money and the whole text, then the way every request goes. Nothing goes out before Start. */
const UPDATE = 'rcp_0a1b2c3d4e5f'
const MONTH = 'Which month (for example November 2026)'
const FILED = { ...recipeById(UPDATE), title: 'Pay', body: { overview: '', procedure: ['Read $1'], needs: [{ label: 'The file with the hours' }] } }
const SENT = { state: 'queued', message_id: 7 }

let page: Page
afterEach(() => {
  page.close()
  emptyBox()
})
const openStart = async (over: RouteTable = {}): Promise<HTMLElement> => {
  page = openPage(<RecipesScreen />, { ...(recipeReads() as RouteTable), ...over }, '/recipes')
  await screen.findByRole('article')
  await waitFor(() => expect(within(screen.getByRole('article')).getByRole('link', { name: 'Landing page' })).toBeInTheDocument())
  const button = screen.getByRole('button', { name: 'Start' })
  button.focus()
  fireEvent.click(button)
  const box = await screen.findByRole('dialog')
  await waitFor(() => expect(within(box).getByRole('combobox', { name: 'Budget' })).toBeEnabled())
  return box
}
const go = (box: HTMLElement): void => void fireEvent.click(within(box).getByRole('button', { name: 'Start' }))

it('shows the whole text with your answer in it, and sends it to the project it came from', async () => {
  const box = await openStart({ 'POST /api/say?dept=p1': SENT })
  fireEvent.change(within(box).getByRole('textbox', { name: MONTH }), { target: { value: 'May' } })
  fireEvent.change(within(box).getByRole('textbox', { name: 'Anything else?' }), { target: { value: 'In euros' } })
  fireEvent.click(within(box).getByRole('button', { name: /What the team gets/ }))
  const gets = within(box).getByRole('region', { name: /What the team gets/ })
  expect(gets).toHaveTextContent('Use my recipe “Monthly investor update”.')
  expect(gets).toHaveTextContent('1. Read the notes and commits from May (read only).')
  expect(gets).toHaveTextContent('This time also: In euros')
  expect(page.writes()).toEqual([])
  const text = gets.querySelector('p')?.textContent
  go(box)
  await waitFor(() => expect(here()).toMatch(/^\/team\/p1/))
  const [[where, body], ...rest] = page.writes()
  expect(where).toBe('POST /api/say?dept=p1')
  expect(body).toEqual({ text, start: true })
  expect(rest).toEqual([])
})

it('keeps what you filled in until it is started, also when the window is closed', async () => {
  const box = await openStart({ 'POST /api/say?dept=p1': SENT })
  expect(box).toHaveTextContent('The team is told what it must never do. What it can do is set by the folders and accounts you allow.')
  fireEvent.change(within(box).getByRole('textbox', { name: MONTH }), { target: { value: 'May' } })
  fireEvent.change(within(box).getByRole('textbox', { name: 'Anything else?' }), { target: { value: 'In euros' } })
  fireEvent.change(within(box).getByRole('combobox', { name: 'Project' }), { target: { value: 'p2' } })
  fireEvent.keyDown(box, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  fireEvent.click(screen.getByRole('button', { name: 'Start' }))
  const again = await screen.findByRole('dialog')
  expect(within(again).getByRole('textbox', { name: MONTH })).toHaveValue('May')
  expect(within(again).getByRole('textbox', { name: 'Anything else?' })).toHaveValue('In euros')
  expect(within(again).getByRole('combobox', { name: 'Project' })).toHaveValue('p2')
  fireEvent.change(within(again).getByRole('combobox', { name: 'Project' }), { target: { value: 'p1' } })
  await waitFor(() => expect(within(again).getByRole('combobox', { name: 'Budget' })).toBeEnabled())
  go(again)
  await waitFor(() => expect(here()).toMatch(/^\/team\/p1/))
  page.close()
  cleanup()
  const next = await openStart()
  expect(within(next).getByRole('textbox', { name: MONTH })).toHaveValue('')
  expect(within(next).getByRole('textbox', { name: 'Anything else?' })).toHaveValue('')
})

it('two quick presses send it once', async () => {
  const box = await openStart({ 'POST /api/say?dept=p1': SENT })
  fireEvent.change(within(box).getByRole('textbox', { name: MONTH }), { target: { value: 'May' } })
  const button = within(box).getByRole('button', { name: 'Start' })
  fireEvent.click(button)
  expect(button).toBeDisabled() // before anybody asked whether a model is there
  fireEvent.click(button)
  await waitFor(() => expect(here()).toMatch(/^\/team\/p1/))
  expect(page.writes()).toHaveLength(1)
})

it.each([
  ['is at work', { 'GET /api/departments': [{ id: 'p1', name: 'Landing page', node_status: 'running', live_task_id: 'tsk_1' }] }],
  ['waits for your answer', { 'GET /api/needs-you': [{ dept_id: 'p1' }] }],
])('a project that %s starts no recipe, and says so where it is chosen', async (why, over: RouteTable) => {
  const box = await openStart(over)
  expect(await within(box).findByText(`Landing page ${why}. Choose another one, or a new project.`)).toBeInTheDocument()
  expect(within(box).getByRole('option', { name: `Landing page (${why})` })).toBeInTheDocument()
  expect(within(box).getByRole('button', { name: 'Start' })).toBeDisabled()
  fireEvent.change(within(box).getByRole('combobox', { name: 'Project' }), { target: { value: '' } })
  expect(within(box).getByRole('button', { name: 'Start' })).toBeEnabled()
})

it('asks for what is missing before anything is sent', async () => {
  const box = await openStart()
  go(box)
  expect(await within(box).findByText('The recipe needs this.')).toBeInTheDocument()
  await waitFor(() => expect(within(box).getByRole('textbox', { name: MONTH })).toHaveFocus())
  expect(page.writes()).toEqual([])
})

it('a file that is asked for goes along, into a new project named after the recipe', async () => {
  const box = await openStart({
    [`GET /api/recipes/${UPDATE}`]: { ...FILED, versions: [{ version: 1, note: 'From Landing page', created_at: '2026-11-02T10:05:00Z', sha256: 'a' }], version: 1, current_version: 1 },
    'POST /api/teams': { team: { id: 'pay', name: 'Pay' }, folder: '~/Documents/Pay', access: 'edit' },
    'POST /api/teams/pay/files': { id: 'f1' },
    'POST /api/say?dept=pay': SENT,
  })
  fireEvent.change(within(box).getByLabelText('Choose: The file with the hours'), { target: { files: [csv('hours.csv')] } })
  fireEvent.change(within(box).getByRole('combobox', { name: 'Project' }), { target: { value: '' } })
  await waitFor(() => expect(within(box).getByRole('combobox', { name: 'Budget' })).toBeEnabled())
  go(box)
  await waitFor(() => expect(here()).toMatch(/^\/team\/pay/))
  expect(page.writes().map(([w]) => w)).toEqual(['POST /api/teams', 'POST /api/teams/pay/files', 'POST /api/say?dept=pay'])
  expect(JSON.stringify(page.writes()[1][1])).toContain(CSV_B64)
  expect(JSON.stringify(page.writes()[2][1])).toContain('Read hours.csv')
})

describe('a recipe about your folder', () => {
  const ABOUT = { ...recipeById(UPDATE), title: 'Explain this folder', body: { overview: 'What is in your folder.', procedure: ['List the main parts of the folder'], needs: [] } }
  const reads = (path: string, own: unknown[] = []): RouteTable => ({
    [`GET /api/recipes/${UPDATE}`]: { ...ABOUT, versions: [{ version: 1, note: 'From Landing page', created_at: '2026-11-02T10:05:00Z', sha256: 'a' }], version: 1, current_version: 1 } as unknown as Json,
    'GET /api/connectors/workdir': { path, usable: path !== '', access: 'edit' },
    'GET /api/teams/folders': own as Json,
  })
  const field = (box: HTMLElement): HTMLElement => within(box).getByText('The folder it reads').closest<HTMLElement>('.k-field')!

  it('says that none is chosen, and takes one for the new project', async () => {
    const box = await openStart({ ...reads(''), 'POST /api/teams': { team: { id: 'x', name: 'X' }, folder: 'D:/Shop', access: 'read' }, 'POST /api/say?dept=x': SENT })
    expect(await within(box).findByText('Landing page has no folder of yours, so the team finds nothing to read.')).toBeInTheDocument()
    expect(within(box).getByRole('link', { name: 'Choose one' })).toHaveAttribute('href', '/settings?group=workdir')
    fireEvent.change(within(box).getByRole('combobox', { name: 'Project' }), { target: { value: '' } })
    expect(field(box)).toHaveTextContent('No folder is chosen, so the team finds nothing to read. Choose one here.')
    fireEvent.change(within(box).getByRole('textbox', { name: 'The full path of the folder' }), { target: { value: 'D:/Shop' } })
    fireEvent.click(within(box).getByRole('radio', { name: 'Only read' }))
    await waitFor(() => expect(within(box).getByRole('combobox', { name: 'Budget' })).toBeEnabled())
    go(box)
    await waitFor(() => expect(here()).toMatch(/^\/team\/x/))
    expect(page.writes()[0]).toEqual(['POST /api/teams', expect.objectContaining({ folder: 'D:/Shop', access: 'read' })])
  })

  it('names the folder that will be read: the one of the project, or the working folder', async () => {
    const box = await openStart(reads('D:/Work', [{ team_id: 'p1', name: 'Landing page', path: 'D:/Landing', access: 'edit', usable: true }]))
    expect(await within(box).findByText('D:/Landing')).toBeInTheDocument()
    fireEvent.change(within(box).getByRole('combobox', { name: 'Project' }), { target: { value: 'p2' } })
    expect(field(box)).toHaveTextContent('D:/Work')
    fireEvent.change(within(box).getByRole('combobox', { name: 'Project' }), { target: { value: '' } })
    expect(within(box).getByRole('textbox', { name: 'The full path of the folder' })).toHaveAttribute('placeholder', 'D:/Work')
    expect(field(box)).toHaveTextContent('Your working folder, unless you choose another one.')
  })
})

it('takes an amount of your own, and refuses one that is no amount', async () => {
  const box = await openStart({ 'POST /api/say?dept=p1': SENT })
  fireEvent.change(within(box).getByRole('textbox', { name: MONTH }), { target: { value: 'May' } })
  fireEvent.change(within(box).getByRole('combobox', { name: 'Budget' }), { target: { value: 'own' } })
  const own = within(box).getByRole('textbox', { name: 'Your own amount in dollars' })
  fireEvent.change(own, { target: { value: 'lots' } })
  go(box)
  expect(await within(box).findByText('An amount from $1 to $10,000, please.')).toBeInTheDocument()
  expect(page.writes()).toEqual([])
  fireEvent.change(own, { target: { value: '7' } })
  go(box)
  await waitFor(() => expect(page.writes()).toHaveLength(1))
  expect(page.writes()[0][1]).toMatchObject({ usd_budget: 7 })
})

it('a refused start says why and keeps what you wrote', async () => {
  const box = await openStart({ 'POST /api/say?dept=p1': () => errorEnvelope(503, 'provider_unavailable', 'No model is usable right now.') })
  fireEvent.change(within(box).getByRole('textbox', { name: MONTH }), { target: { value: 'May' } })
  go(box)
  expect(await within(box).findByRole('alert')).toBeInTheDocument()
  expect(within(box).getByRole('textbox', { name: MONTH })).toHaveValue('May')
  expect(within(box).getByRole('button', { name: 'Start' })).toBeEnabled()
})

it('without a model nothing is sent: the gate opens first', async () => {
  const box = await openStart({ [SETUP]: { ready: false, providers: {} }, 'GET /api/connectors/setup?refresh=true': { ready: false, providers: {} } })
  fireEvent.change(within(box).getByRole('textbox', { name: MONTH }), { target: { value: 'May' } })
  go(box)
  await waitFor(() => expect(screen.getAllByRole('dialog').length).toBe(2))
  expect(page.writes()).toEqual([])
})

it('Escape closes the window and gives the focus back to Start', async () => {
  const box = await openStart()
  fireEvent.keyDown(box, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(within(screen.getByRole('article')).getByRole('button', { name: 'Start' })).toHaveFocus()
})

it('knows a file from a line by the words that ask for it', () => {
  expect(asksForFile('The file with the hours')).toBe(true)
  expect(asksForFile('Which files?')).toBe(true)
  expect(asksForFile('Your profile')).toBe(false)
})
