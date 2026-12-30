import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { draftFromText, sortWords } from '../api/recipeDraft'
import { EMPTY_FORM, LIMITS } from '../api/recipes'
import { RecipesScreen } from '../screens/RecipesScreen'
import { NEW_KEY, dropWords } from '../screens/recipes/keptWords'
import { formProblems, lastTimeWords, usedWords } from '../screens/recipes/words'
import { recipeReads } from '../test/fixtures/recipes'
import { errorEnvelope, jsonResponse, routeFetch } from '../test/liveHarness'
import type { RouteTable } from '../test/liveHarness'
import { here, openPage } from '../test/startKit'
import type { Page } from '../test/startKit'

/** Writing a recipe: a new one, a change, a text that is pasted, a file. */
const TIDY = 'rcp_5f4e3d2c1b0a'
const NEVER = ['Do not change, create or delete any file in the folder.', 'Do not run anything that changes the folder.']

let page: Page | null = null
afterEach(() => {
  page?.close()
  page = null
  dropWords(NEW_KEY)
  dropWords(TIDY)
})
const open = async (at: string, over: RouteTable = {}): Promise<void> => {
  page = openPage(<RecipesScreen />, { ...(recipeReads() as RouteTable), ...over }, at)
  await screen.findByRole('textbox', { name: 'Name' })
}
const box = (name: string): HTMLElement => screen.getByRole('textbox', { name })
const type = (name: string, value: string): void => void fireEvent.change(box(name), { target: { value } })
const press = (name: string): void => void fireEvent.click(screen.getByRole('button', { name }))
const steps = (): string[] => screen.getAllByRole('textbox', { name: /^Step \d+$/ }).map((x) => (x as HTMLInputElement).value)

describe('a new recipe', () => {
  it('is saved with its lines split and its empty steps left out, and then it is open', async () => {
    await open('/recipes?new=1', { 'POST /api/recipes': () => jsonResponse({ id: TIDY, version: 1 }, 201) })
    type('Name', ' Menu ')
    type('Step 1', 'Ask')
    type('What it asks you for', 'Words\n\n')
    press('Save')
    expect(await screen.findByRole('article', { name: 'Tidy the docs folder' })).toBeInTheDocument()
    expect(page?.writes()).toEqual([['POST /api/recipes', { title: 'Menu', body: { overview: '', procedure: ['Ask'], specifications: [], advice: [], forbidden: [], needs: [{ label: 'Words' }] }, note: '' }]])
    expect(here()).toBe(`/recipes?recipe=${TIDY}`)
  })

  it('says at the field what is missing, goes there, and sends nothing', async () => {
    await open('/recipes?new=1')
    press('Save')
    expect(await screen.findByText('Give it a name.')).toBeInTheDocument()
    expect(screen.getByText('Write at least one step.')).toBeInTheDocument()
    await waitFor(() => expect(box('Name')).toHaveFocus())
    type('Name', 'Menu')
    expect(screen.queryByText('Give it a name.')).toBeNull()
    expect(page?.writes()).toEqual([])
  })

  it('keeps every word when the server refuses, beside its sentence', async () => {
    await open('/recipes?new=1', { 'POST /api/recipes': () => errorEnvelope(422, 'validation', '$2 stands for something the recipe asks you for, but it asks for only 1.') })
    type('Name', 'Menu')
    type('Step 1', 'Write in $2 words')
    press('Save')
    expect(await screen.findByRole('alert')).toHaveTextContent('$2 stands for something')
    expect(box('Step 1')).toHaveValue('Write in $2 words')
  })

  it('sorts a pasted text into the fields and leaves what you already wrote where the text says nothing', async () => {
    await open('/recipes?new=1')
    type('Never do this', 'Never invent a dish')
    type('A text to make the recipe from', 'Menu of the week\nFor the cafe.\n1. Ask the cook\n2. Write it\nCheck:\n- One page')
    press('Sort it in')
    await waitFor(() => expect(box('Name')).toHaveValue('Menu of the week'))
    expect(box('What it is for')).toHaveValue('For the cafe.')
    expect(steps()).toEqual(['Ask the cook', 'Write it'])
    expect(box('The result must be like this')).toHaveValue('One page')
    expect(box('Never do this')).toHaveValue('Never invent a dish')
    expect(page?.writes()).toEqual([])
  })

  it('Cancel asks before words are lost, and asks nothing when there are none', async () => {
    await open('/recipes?new=1')
    type('Name', 'Menu')
    press('Cancel')
    const ask = await screen.findByRole('dialog', { name: 'Leave without saving?' })
    fireEvent.click(within(ask).getByRole('button', { name: 'Keep writing' }))
    expect(box('Name')).toHaveValue('Menu')
    press('Cancel')
    fireEvent.click(await screen.findByRole('button', { name: 'Leave' }))
    expect(await screen.findByRole('navigation', { name: 'Recipes' })).toBeInTheDocument()
    press('New recipe')
    expect(await screen.findByRole('textbox', { name: 'Name' })).toHaveValue('')
    press('Cancel')
    expect(await screen.findByRole('navigation', { name: 'Recipes' })).toBeInTheDocument()
  })

  it('keeps unsaved words while you look at another page', async () => {
    await open('/recipes?new=1')
    type('Name', 'Menu')
    page?.close()
    document.body.innerHTML = ''
    await open('/recipes?new=1')
    expect(box('Name')).toHaveValue('Menu')
  })
})

describe('the steps', () => {
  const start = (): Promise<void> => open('/recipes?new=1')

  it('Enter adds one below, the cross takes one out, and the last one stays', async () => {
    await start()
    type('Step 1', 'Ask')
    fireEvent.keyDown(box('Step 1'), { key: 'Enter' })
    expect(steps()).toEqual(['Ask', '', ''])
    await waitFor(() => expect(box('Step 2')).toHaveFocus())
    press('Take step 3 out')
    press('Take step 2 out')
    expect(steps()).toEqual(['Ask'])
    expect(screen.getByRole('button', { name: 'Take step 1 out' })).toBeDisabled()
  })

  it('the arrow keys on the handle move a step, and a pasted list becomes a step for each line', async () => {
    await start()
    fireEvent.paste(box('Step 1'), { clipboardData: { getData: () => '1. Ask\n2. Write\n3. Send' } })
    expect(steps()).toEqual(['Ask', 'Write', 'Send', ''])
    fireEvent.keyDown(screen.getByRole('button', { name: 'Move step 3' }), { key: 'ArrowUp' })
    expect(steps()).toEqual(['Ask', 'Send', 'Write', ''])
    await waitFor(() => expect(screen.getByRole('button', { name: 'Move step 2' })).toHaveFocus())
  })
})

describe('a change', () => {
  it('sends a new version with what changed, and only then', async () => {
    await open(`/recipes?edit=${TIDY}`, { [`PUT /api/recipes/${TIDY}`]: { id: TIDY, version: 2 } })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Change the recipe.')
    expect(screen.getByText('Version 1 stays under Earlier versions.')).toBeInTheDocument()
    type('What changed in this version?', 'adds a check')
    press('Save')
    await screen.findByRole('article', { name: 'Tidy the docs folder' })
    expect(page?.writes()).toHaveLength(1)
    expect(page?.writes()[0]).toMatchObject([`PUT /api/recipes/${TIDY}`, { title: 'Tidy the docs folder', note: 'adds a check', body: { forbidden: NEVER } }])
  })
})

it('a file is read into the editor, and nothing is saved', async () => {
  page = openPage(<RecipesScreen />, { ...(recipeReads() as RouteTable), 'POST /api/recipes/import': { title: 'Menu', body: { overview: '', procedure: ['Ask'] }, draft: true } }, '/recipes')
  const file = new File(['x'], 'menu.md')
  Object.defineProperty(file, 'text', { value: () => Promise.resolve('# Menu\n## Procedure\n1. Ask') })
  fireEvent.change(await screen.findByLabelText('A recipe file'), { target: { files: [file] } })
  expect(await screen.findByRole('textbox', { name: 'Name' })).toHaveValue('Menu')
  expect(page.writes()).toEqual([['POST /api/recipes/import', { markdown: '# Menu\n## Procedure\n1. Ask' }]])
})

describe('the words of a recipe', () => {
  it('sortWords loses no line, whatever the heads are', () => {
    expect(sortWords('Pay\r\nSteps, in order:\n- Read\n* Count\nGood to know\nAsk first\nNever do this:\nSend it\nWhat it asks you for\nMonth')).toEqual({
      ...EMPTY_FORM,
      title: 'Pay',
      procedure: 'Read\nCount',
      advice: 'Ask first',
      forbidden: 'Send it',
      needs: 'Month',
    })
    expect(sortWords('')).toEqual(EMPTY_FORM)
  })

  it('only a file that "Save as a file" wrote goes to the server', async () => {
    const net = routeFetch({ 'POST /api/recipes/import': { title: 'Menu', body: { procedure: ['Ask'] }, draft: true } })
    try {
      expect((await draftFromText('Menu\n- Ask')).procedure).toBe('Ask')
      expect(net.calls()).toEqual([])
      expect((await draftFromText('# Menu\n\n## Procedure\n1. Ask')).title).toBe('Menu')
      expect(net.calls()).toHaveLength(1)
    } finally {
      net.restore()
    }
  })

  it('formProblems names the line that is too long and the list that is', () => {
    const good = { ...EMPTY_FORM, title: 'A', procedure: 'x' }
    expect(formProblems(good)).toEqual({})
    expect(formProblems({ ...good, advice: `a\n${'x'.repeat(LIMITS.line + 1)}` }).advice).toMatch(/^Line 2 is too long/)
    expect(formProblems({ ...good, needs: Array.from({ length: LIMITS.needs + 1 }, () => 'x').join('\n') }).needs).toMatch(/at most 9 things/)
  })

  it('says how often it was used and what the last time cost, and nothing when nobody knows', () => {
    expect(usedWords({ used: 0, lastUsed: null })).toBe('not used yet')
    expect(usedWords({ used: 1, lastUsed: '2020-05-03T10:00:00Z' })).toBe('used once, 3 May 2020')
    expect(usedWords({ used: 4, lastUsed: '2020-05-03T10:00:00Z' })).toBe('used 4 times, last 3 May 2020')
    expect(lastTimeWords(null)).toBe('')
    expect(lastTimeWords({ usd: 0.4, seconds: 90 })).toBe('less than $1 and 1 min the last time')
    expect(lastTimeWords({ usd: null, seconds: 7200 })).toBe('2 h the last time')
  })
})
