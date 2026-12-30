import { StrictMode } from 'react'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { draftFromText, sortWords } from '../api/recipeDraft'
import { EMPTY_FORM, LIMITS } from '../api/recipes'
import { RecipesScreen } from '../screens/RecipesScreen'
import { dropWords } from '../screens/recipes/keptWords'
import { formProblems, inSentence, lastTimeWords, usedWords } from '../screens/recipes/words'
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
  dropWords()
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

  it('never puts a pasted text over your own words, keeps the text then, and takes back only what the text filled in', async () => {
    await open('/recipes?new=1')
    type('Name', 'Food')
    type('Step 1', 'Look what is there')
    const text = 'Menu of the week\nFor the cafe.\n1. Ask the cook\n2. Write it\nCheck:\n- One page'
    type('A text to make the recipe from', text)
    press('Sort it in')
    await waitFor(() => expect(box('What it is for')).toHaveValue('For the cafe.'))
    expect(box('Name')).toHaveValue('Food')
    expect(steps()).toEqual(['Look what is there', ''])
    expect(box('A text to make the recipe from')).toHaveValue(text)
    expect(screen.getByText('The text is sorted in. Your own words stay under Name and Steps, in order, and the text stays above.')).toBeInTheDocument()

    type('What it is for', 'For the cafe on the corner.')
    press('Undo')
    expect(box('What it is for')).toHaveValue('For the cafe on the corner.') // written since
    expect(box('The result must be like this')).toHaveValue('')
    expect(box('Name')).toHaveValue('Food')
  })

  it('Undo after sorting gives the empty fields and the text back', async () => {
    await open('/recipes?new=1')
    type('A text to make the recipe from', 'Menu\n1. Ask the cook')
    press('Sort it in')
    await waitFor(() => expect(box('Name')).toHaveValue('Menu'))
    expect(box('A text to make the recipe from')).toHaveValue('')
    press('Undo')
    expect(box('Name')).toHaveValue('')
    expect(steps()).toEqual(['', ''])
    expect(box('A text to make the recipe from')).toHaveValue('Menu\n1. Ask the cook')
  })

  it('says so when every field of the text has your own words already', async () => {
    await open('/recipes?new=1')
    type('Name', 'Food')
    type('A text to make the recipe from', 'Menu')
    press('Sort it in')
    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing was sorted in: your own words stand under Name.')
    expect(box('Name')).toHaveValue('Food')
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
    type('A text to make the recipe from', 'From the cook')
    page?.close()
    cleanup()
    await open('/recipes?new=1')
    expect(box('Name')).toHaveValue('Menu')
    expect(box('A text to make the recipe from')).toHaveValue('From the cook')
  })

  it('stands in the list while it is not saved, and another new one begins empty beside it', async () => {
    await open('/recipes?new=1')
    type('Name', 'Menu')
    fireEvent.click(screen.getByRole('link', { name: 'Recipes' }))
    fireEvent.click(await screen.findByRole('button', { name: 'New recipe' }))
    expect(await screen.findByRole('textbox', { name: 'Name' })).toHaveValue('')
    expect(here()).toBe('/recipes?new=2')
    type('Name', 'Bread')
    fireEvent.click(screen.getByRole('link', { name: 'Recipes' }))
    expect(await screen.findByRole('button', { name: /^Bread.*not saved yet/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Menu.*not saved yet/ }))
    expect(await screen.findByRole('textbox', { name: 'Name' })).toHaveValue('Menu')
    press('Cancel')
    fireEvent.click(await screen.findByRole('button', { name: 'Leave' }))
    expect(await screen.findByRole('button', { name: /^Bread/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Menu/ })).toBeNull()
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
    press('Add a step')
    expect(steps()).toEqual(['Ask', ''])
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
    expect(screen.queryByText(/not saved yet/)).toBeNull()
  })

  it('that is begun and left is told in the list and in the recipe, and goes on from there', async () => {
    await open(`/recipes?edit=${TIDY}`)
    type('Good to know', 'Ask the owner of the folder')
    fireEvent.click(screen.getByRole('link', { name: 'Recipes' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Tidy the docs folder.*your change is not saved yet/ }))
    const r = await screen.findByRole('article', { name: 'Tidy the docs folder' })
    expect(within(r).getByRole('status')).toHaveTextContent('The change is not saved yet, and a start does not have it.')
    fireEvent.click(within(r).getByRole('button', { name: 'Go on with it' }))
    expect(await screen.findByRole('textbox', { name: 'Good to know' })).toHaveValue('Ask the owner of the folder')
  })

  it('says under "Never do this" that the words are no lock', async () => {
    await open(`/recipes?edit=${TIDY}`)
    expect(screen.getByText('The team is told this. What it can do is set by the folders and accounts you allow.')).toBeInTheDocument()
  })
})

const IMPORT: RouteTable = { 'POST /api/recipes/import': { title: 'Menu', body: { overview: '', procedure: ['Ask'] }, draft: true } }
const pickFile = async (text = '# Menu\n## Procedure\n1. Ask'): Promise<void> => {
  const file = new File(['x'], 'menu.md')
  Object.defineProperty(file, 'text', { value: () => Promise.resolve(text) })
  fireEvent.change(await screen.findByLabelText('A recipe file'), { target: { files: [file] } })
}

it('a file is read into the editor, and nothing is saved', async () => {
  page = openPage(<RecipesScreen />, { ...(recipeReads() as RouteTable), ...IMPORT }, '/recipes')
  await pickFile()
  expect(await screen.findByRole('textbox', { name: 'Name' })).toHaveValue('Menu')
  expect(page.writes()).toEqual([['POST /api/recipes/import', { markdown: '# Menu\n## Procedure\n1. Ask' }]])
})

it('a file that is far too long is refused, and the server does not see it', async () => {
  page = openPage(<RecipesScreen />, { ...(recipeReads() as RouteTable), ...IMPORT }, '/recipes')
  await pickFile('a'.repeat(30_001))
  expect(await screen.findByRole('alert')).toHaveTextContent('menu.md is too long for a recipe: the most is 30,000 characters.')
  expect(page.writes()).toEqual([])
})

it('a file is a draft of its own beside the one you began, and Undo takes it away until you write in it', async () => {
  await open('/recipes?new=1', IMPORT)
  type('Name', 'Bread')
  fireEvent.click(screen.getByRole('link', { name: 'Recipes' }))
  await pickFile()
  await waitFor(() => expect(box('Name')).toHaveValue('Menu'))
  expect(screen.getByText('“menu.md” is open as a recipe that is not saved yet.')).toBeInTheDocument()
  press('Undo')
  expect(await screen.findByRole('button', { name: /^Bread.*not saved yet/ })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Menu.*not saved yet/ })).toBeNull()

  await pickFile()
  await waitFor(() => expect(box('Name')).toHaveValue('Menu'))
  type('Name', 'Menu of May')
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
})

it('the draft of a run leaves a begun recipe as it is, and the same run opens the same draft', async () => {
  const state = { recipeDraft: { title: 'Close the books', body: { procedure: ['Gather the numbers'] }, draft: true }, recipeDraftFrom: 'Year end' }
  await open('/recipes?new=1')
  type('Name', 'Bread')
  for (const name of ['Close the books', 'Close them']) {
    page?.close()
    cleanup()
    page = openPage(<StrictMode><RecipesScreen /></StrictMode>, recipeReads() as RouteTable, { pathname: '/recipes', state })
    expect(await screen.findByRole('textbox', { name: 'Name' })).toHaveValue(name)
    type('Name', 'Close them')
  }
  fireEvent.click(screen.getByRole('link', { name: 'Recipes' }))
  expect(await screen.findByRole('button', { name: /^Close them.*not saved yet, from Year end/ })).toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: /not saved yet/ })).toHaveLength(2)
})

describe('the words of a recipe', () => {
  it('a blank begins with a small letter inside a sentence, and a name keeps its own', () => {
    expect(inSentence('Which month', 'Read the hours of ')).toBe('which month')
    expect(inSentence('The file with the hours', 'from ')).toBe('the file with the hours')
    expect(inSentence('Which month', '')).toBe('Which month')
    expect(inSentence('Which month', 'Ready. ')).toBe('Which month')
    expect(inSentence('Monday or Friday', 'on ')).toBe('Monday or Friday')
  })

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
