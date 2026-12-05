import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { RecipesScreen } from '../screens/RecipesScreen'
import { OWN, STARTERS, recipeById, recipeRows } from '../test/fixtures/recipes'
import { errorEnvelope, jsonResponse, routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'

/** The Recipes screen against the live harness: every read is served by exact URL from the test fixtures
 *  (src/test/fixtures/recipes.ts); every write goes to its real route through the same stub, so nothing reaches a
 *  server and nothing starts. A URL the screen asks for that is not in the table fails the test. */

const UPDATE = 'rcp_0a1b2c3d4e5f' // Monthly investor update (3 versions)
const TIDY = 'rcp_5f4e3d2c1b0a' // Tidy the docs folder
const REVIEW = 'starter-review-my-last-commits'

/** All the reads the screen can make for the fixture recipes. */
function reads(): RouteTable {
  const table: RouteTable = {
    'GET /api/recipes': recipeRows(false),
    'GET /api/recipes?archived=1': recipeRows(true),
  }
  for (const r of [...OWN, ...STARTERS]) {
    table[`GET /api/recipes/${r.id}`] = recipeById(r.id)!
    for (const v of r.versions.map((x) => x.version)) {
      if (v !== (r.current_version ?? r.version)) table[`GET /api/recipes/${r.id}?version=${v}`] = recipeById(r.id, v)!
    }
  }
  return table
}

let h: Harness | null = null
afterEach(() => {
  h?.restore()
  h = null
})

/** Serve the reads plus the writes of one test, then open the screen once its list has come. */
async function renderScreen(writes: RouteTable = {}) {
  h = routeFetch({ ...reads(), ...writes })
  render(
    <MemoryRouter>
      <RecipesScreen />
    </MemoryRouter>,
  )
  await screen.findByRole('list', { name: 'Your recipes' })
  return h
}
const writesOf = (harness: Harness) => harness.calls().filter((c) => c.method !== 'GET')
const openCard = async (name: RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }))
}
const view = (title: string) => screen.findByRole('article', { name: title })

describe('RecipesScreen', () => {
  it('lists your recipes and the four starters from GET /api/recipes', async () => {
    const harness = await renderScreen()
    expect(screen.getByRole('heading', { name: 'Recipes', level: 1 })).toBeInTheDocument()
    const yours = screen.getByRole('list', { name: 'Your recipes' })
    expect(within(yours).getAllByRole('button').map((b) => b.querySelector('.rcp-card-title')?.textContent)).toEqual([
      'Monthly investor update',
      'Tidy the docs folder',
    ])
    expect(within(screen.getByRole('list', { name: 'Starter recipes' })).getAllByRole('button')).toHaveLength(4)
    expect(screen.getByRole('heading', { name: 'Pick a recipe' })).toBeInTheDocument()
    expect(harness.calls()).toEqual([{ method: 'GET', url: '/api/recipes' }])
  })

  it('shows the put-away recipes on their own, without the starters', async () => {
    const harness = await renderScreen()
    fireEvent.click(screen.getByRole('button', { name: 'Put away' }))
    expect(await screen.findByText('Launch-day checklist')).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: 'Recipes put away' })).getByText('Launch-day checklist')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Starter recipes' })).toBeNull()
    expect(harness.calls().map((c) => c.url)).toEqual(['/api/recipes', '/api/recipes?archived=1'])
  })

  it('opens a recipe: its steps, what it asks for, its versions and its file', async () => {
    const harness = await renderScreen()
    await openCard(/Monthly investor update/)
    const v = await view('Monthly investor update')
    expect(within(v).getByText('Steps, in order')).toBeInTheDocument()
    expect(within(v).getByText('Which month (for example November 2026)')).toBeInTheDocument()
    expect(within(v).getAllByText('$1').length).toBeGreaterThan(1) // the blank, drawn where the steps use it
    expect(within(v).getByRole('region', { name: 'Versions' })).toBeInTheDocument()
    expect(within(v).getByRole('link', { name: 'Save as a file' })).toHaveAttribute('href', `/api/recipes/${UPDATE}/export`)
    expect(harness.calls().map((c) => c.url)).toEqual(['/api/recipes', `/api/recipes/${UPDATE}`])
  })

  it('a starter can be started or copied, never changed or put away', async () => {
    const harness = await renderScreen({ [`POST /api/recipes/${REVIEW}/copy`]: () => jsonResponse({ id: TIDY, version: 1 }, 201) })
    await openCard(/Review my last commits/)
    const v = await view('Review my last commits')
    expect(within(v).queryByRole('button', { name: 'Change' })).toBeNull()
    expect(within(v).queryByRole('button', { name: 'Put away' })).toBeNull()
    fireEvent.click(within(v).getByRole('button', { name: 'Make a copy to change' }))
    // the copy opens as the owner's own recipe
    expect(await screen.findByRole('article', { name: 'Tidy the docs folder' })).toBeInTheDocument()
    expect(writesOf(harness)).toEqual([{ method: 'POST', url: `/api/recipes/${REVIEW}/copy`, body: {} }])
  })

  it('reads an earlier version, then goes back to it as a new version', async () => {
    const harness = await renderScreen({ [`POST /api/recipes/${UPDATE}/revert`]: { id: UPDATE, version: 4 } })
    await openCard(/Monthly investor update/)
    const versions = within(await view('Monthly investor update')).getByRole('region', { name: 'Versions' })
    fireEvent.click(within(versions).getAllByRole('button', { name: 'Read' })[0])
    expect(await screen.findByText(/You are reading version 2\. Version 3 is the one in use/)).toBeInTheDocument()
    expect(harness.calls().some((c) => c.url === `/api/recipes/${UPDATE}?version=2`)).toBe(true)
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull() // Start always uses the one in use
    fireEvent.click(screen.getByRole('button', { name: 'Go back to this version' }))
    await waitFor(() => expect(writesOf(harness)).toHaveLength(1))
    expect(writesOf(harness)).toEqual([{ method: 'POST', url: `/api/recipes/${UPDATE}/revert`, body: { version: 2 } }])
  })

  it('Start asks for each blank and sends them once, with one client id', async () => {
    const harness = await renderScreen({
      [`POST /api/recipes/${UPDATE}/start`]: { message_id: 7, turn: 'started', duplicate: false, client_id: 'x', recipe: 'Monthly investor update' },
    })
    await openCard(/Monthly investor update/)
    await view('Monthly investor update')
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    const form = screen.getByRole('form', { name: 'Start Monthly investor update' })
    fireEvent.change(within(form).getByLabelText(/Which month/), { target: { value: ' November 2026 ' } })
    const go = within(form).getByRole('button', { name: 'Start' })
    fireEvent.click(go)
    fireEvent.click(go) // a second press while sending starts nothing
    expect(await screen.findByText(/Sent to Sutra Pro/)).toBeInTheDocument()
    const sent = writesOf(harness)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ method: 'POST', url: `/api/recipes/${UPDATE}/start`, body: { blanks: ['November 2026'] } })
    expect((sent[0].body as { client_id: string }).client_id).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
  })

  it('a retry after a failed start sends the same client id, so the server can tell it is the same send', async () => {
    let n = 0
    const harness = await renderScreen({
      [`POST /api/recipes/${TIDY}/start`]: () =>
        ++n === 1
          ? errorEnvelope(503, 'provider_unavailable', 'No model is usable right now.')
          : jsonResponse({ duplicate: true, message_id: 7, client_id: 'x' }),
    })
    await openCard(/Tidy the docs folder/)
    await view('Tidy the docs folder')
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    const form = screen.getByRole('form', { name: 'Start Tidy the docs folder' })
    expect(within(form).getByText('This recipe asks you for nothing.')).toBeInTheDocument()
    fireEvent.click(within(form).getByRole('button', { name: 'Start' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('No model is usable right now.')
    fireEvent.click(within(form).getByRole('button', { name: 'Start' }))
    expect(await screen.findByText('That was already sent.')).toBeInTheDocument()
    const [first, second] = writesOf(harness)
    expect(first.body).toEqual({ blanks: [], client_id: (second.body as { client_id: string }).client_id })
  })

  it('a refused start shows the server’s sentence and keeps the form', async () => {
    await renderScreen({
      [`POST /api/recipes/${UPDATE}/start`]: () =>
        errorEnvelope(422, 'validation', '“Which month”: That line looks like it holds a key, a token or a password, and those are never kept.'),
    })
    await openCard(/Monthly investor update/)
    await view('Monthly investor update')
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    const form = screen.getByRole('form', { name: 'Start Monthly investor update' })
    fireEvent.change(within(form).getByLabelText(/Which month/), { target: { value: 'sk-secret' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Start' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('looks like it holds a key')
    expect(within(form).getByLabelText(/Which month/)).toHaveValue('sk-secret')
  })

  it('a new recipe is saved with its lines split; a refusal keeps what was typed beside the server’s words', async () => {
    const harness = await renderScreen({
      'POST /api/recipes': () =>
        errorEnvelope(422, 'validation', '$2 stands for something the recipe asks you for, but it asks for only 1. To write a dollar sign, write $$'),
    })
    fireEvent.click(screen.getByRole('button', { name: 'New recipe' }))
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: ' Menu ' } })
    fireEvent.change(screen.getByLabelText('Steps, in order'), { target: { value: 'Ask\n\nWrite in $2 words' } })
    fireEvent.change(screen.getByLabelText('What it asks you for when you start'), { target: { value: 'Words' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('$2 stands for something the recipe asks you for')
    expect(screen.getByLabelText('Name')).toHaveValue(' Menu ')
    expect(writesOf(harness)).toEqual([
      {
        method: 'POST',
        url: '/api/recipes',
        body: {
          title: 'Menu',
          body: { overview: '', procedure: ['Ask', 'Write in $2 words'], specifications: [], advice: [], forbidden: [], needs: [{ label: 'Words' }] },
          note: '',
        },
      },
    ])
  })

  it('Change sends a new version to the recipe’s own route, then shows it', async () => {
    const harness = await renderScreen({ [`PUT /api/recipes/${TIDY}`]: { id: TIDY, version: 2 } })
    await openCard(/Tidy the docs folder/)
    fireEvent.click(within(await view('Tidy the docs folder')).getByRole('button', { name: 'Change' }))
    expect(screen.getByText(/Saving makes version 2/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('What changed (optional)'), { target: { value: 'adds a check' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('article', { name: 'Tidy the docs folder' })).toBeInTheDocument()
    const sent = writesOf(harness)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ method: 'PUT', url: `/api/recipes/${TIDY}`, body: { title: 'Tidy the docs folder', note: 'adds a check' } })
  })

  it('puts a recipe away at its route', async () => {
    const harness = await renderScreen({ [`POST /api/recipes/${TIDY}/archive`]: { id: TIDY, status: 'archived' } })
    await openCard(/Tidy the docs folder/)
    fireEvent.click(within(await view('Tidy the docs folder')).getByRole('button', { name: 'Put away' }))
    await waitFor(() => expect(writesOf(harness)).toHaveLength(1))
    expect(writesOf(harness)).toEqual([{ method: 'POST', url: `/api/recipes/${TIDY}/archive`, body: { archived: true } }])
  })

  it('reads a pasted recipe file into a draft that is not saved', async () => {
    const harness = await renderScreen({
      'POST /api/recipes/import': {
        title: 'Menu',
        body: { overview: 'For the cafe', procedure: ['Ask', 'Write'], specifications: [], advice: [], forbidden: [], needs: [] },
        draft: true,
      },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Read a file' }))
    fireEvent.change(screen.getByLabelText('Or paste it here'), { target: { value: '# Menu\n## Procedure\n- Ask\n- Write' } })
    fireEvent.click(screen.getByRole('button', { name: 'Read it' }))
    expect(await screen.findByText(/This is a draft read from your file/)).toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toHaveValue('Menu')
    expect(screen.getByLabelText('Steps, in order')).toHaveValue('Ask\nWrite')
    expect(writesOf(harness)).toEqual([{ method: 'POST', url: '/api/recipes/import', body: { markdown: '# Menu\n## Procedure\n- Ask\n- Write' } }])
  })
})
