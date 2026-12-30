/** "Save as a recipe" on a finished project, end to end.
 *
 *  The press (project header, or a finished run in Attention) POSTs
 *  /api/projects/{id}/save-as-recipe {} (sutra_app/orchestrator/api/recipes.py:156-159) and hands
 *  the draft it answers to the Recipes screen as router state; the editor opens prefilled and Save
 *  keeps it with POST /api/recipes (api/recipes.py:102-105). Each test asserts the exact
 *  method+path+body and the words that came back — a break anywhere in that chain fails it.
 *
 *  Nothing reaches a server: LIVE is on and fetch is stubbed, and no route here starts a project,
 *  a run or a chat turn (save-as-recipe is written by code, no model call). */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactElement } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { recipeDraftFrom } from '../api/recipeDraft'
import { saveAsRecipe } from '../api/recipes'
import { RecipesScreen } from '../screens/RecipesScreen'
import { NEW_KEY, dropWords } from '../screens/recipes/keptWords'

const PROJECT = 'prj_9f8e7d6c5b4a'
const SAVED_ID = 'rcp_0123456789ab'

/** What the server answers for POST /api/projects/{id}/save-as-recipe. */
const DRAFT = {
  title: 'Close the books',
  body: {
    overview: 'Saved from a finished project.',
    procedure: ['Gather the numbers', 'Write the summary', 'Send it to the board'],
    specifications: ['One page, no jargon'],
    advice: [],
    forbidden: [],
    needs: [],
  },
  draft: true,
}

const SAVED_RECIPE = {
  id: SAVED_ID,
  title: DRAFT.title,
  kind: 'own',
  status: 'active',
  version: 1,
  current_version: 1,
  body: DRAFT.body,
  versions: [{ version: 1, note: '', created_at: '2026-12-04T09:00:00Z', sha256: 'abc' }],
  updated_at: '2026-12-04T09:00:00Z',
}

type Answer = { status: number; body: unknown }

function stubFetch(answer: (url: string, method: string) => Answer) {
  const f = vi.fn((url: string, init?: RequestInit) => {
    const { status, body } = answer(url, String(init?.method ?? 'GET'))
    return Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as unknown as Response)
  })
  vi.stubGlobal('fetch', f)
  return f
}

type Stub = ReturnType<typeof stubFetch>

/** The server as it answers while Recipes are on. */
const served = (url: string, method: string): Answer => {
  if (method === 'POST' && url === `/api/projects/${PROJECT}/save-as-recipe`) return { status: 200, body: DRAFT }
  if (method === 'POST' && url === '/api/recipes') return { status: 201, body: { id: SAVED_ID, version: 1 } }
  if (method === 'GET' && url.startsWith(`/api/recipes/${SAVED_ID}`)) return { status: 200, body: SAVED_RECIPE }
  if (method === 'GET' && url.startsWith('/api/recipes')) return { status: 200, body: [] }
  return { status: 404, body: { error: { code: 'not_found', message: 'not here', details: {} } } }
}

/** The one call to that route, with its body and the token it carried. */
function callOf(f: Stub, url: string, method: string): { body: unknown; token: unknown } {
  const hit = f.mock.calls.find(([u, init]) => u === url && String(init?.method ?? 'GET') === method)
  if (!hit) throw new Error(`no ${method} ${url} among ${f.mock.calls.map(([u, i]) => `${String(i?.method ?? 'GET')} ${u}`).join(', ')}`)
  const init = hit[1] ?? {}
  const headers = new Headers(init.headers)
  return { body: init.body == null ? null : JSON.parse(String(init.body)), token: headers.get('X-Sutra-Token') }
}

/** Shows the router state, so a test can see the draft cleared from the history entry. */
function StateProbe(): ReactElement {
  const location = useLocation()
  return <div data-testid="router-state">{JSON.stringify(location.state)}</div>
}

function renderRecipes(state: unknown) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: '/recipes', state }]}>
      <RecipesScreen />
      <StateProbe />
    </MemoryRouter>,
  )
}

const steps = (): string[] => screen.getAllByRole('textbox', { name: /^Step \d+$/ }).map((x) => (x as HTMLInputElement).value)

describe('Save a finished project as a recipe', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    dropWords(NEW_KEY)
  })

  it('POSTs /api/projects/{id}/save-as-recipe {} with the token, and opens the editor prefilled from the draft', async () => {
    const f = stubFetch(served)

    // What the project header / a finished run does on the press.
    const draft = await saveAsRecipe(PROJECT)
    expect(callOf(f, `/api/projects/${PROJECT}/save-as-recipe`, 'POST')).toEqual({ body: {}, token: expect.any(String) })
    expect(draft).toMatchObject({ title: 'Close the books', draft: true })

    renderRecipes({ recipeDraft: draft, recipeDraftFrom: 'Year end' })

    expect(await screen.findByRole('heading', { level: 1, name: 'Keep this run as a recipe.' })).toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toHaveValue('Close the books')
    expect(screen.getByLabelText('What it is for')).toHaveValue('Saved from a finished project.')
    expect(steps()).toEqual(['Gather the numbers', 'Write the summary', 'Send it to the board'])
    expect(screen.getByLabelText('The result must be like this')).toHaveValue('One page, no jargon')
    expect(screen.getByText(/Filled in from what the team did/)).toBeInTheDocument()

    // The draft is in hand: the history entry no longer carries it, so a reload does not re-open it.
    await waitFor(() => expect(screen.getByTestId('router-state')).toHaveTextContent('null'))
  })

  it('Save keeps the draft: POST /api/recipes with the drafted words, then the saved recipe opens', async () => {
    const f = stubFetch(served)
    const draft = await saveAsRecipe(PROJECT)
    renderRecipes({ recipeDraft: draft })

    expect(await screen.findByRole('heading', { level: 1, name: 'Keep this run as a recipe.' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(callOf(f, '/api/recipes', 'POST')).toBeTruthy())
    expect(callOf(f, '/api/recipes', 'POST')).toEqual({
      body: {
        title: 'Close the books',
        body: {
          overview: 'Saved from a finished project.',
          procedure: ['Gather the numbers', 'Write the summary', 'Send it to the board'],
          specifications: ['One page, no jargon'],
          advice: [],
          forbidden: [],
          needs: [],
        },
        note: '',
      },
      token: expect.any(String),
    })

    // It is a saved recipe now: the screen reads it back and shows it.
    expect(await screen.findByRole('article', { name: 'Close the books' })).toBeInTheDocument()
    expect(callOf(f, `/api/recipes/${SAVED_ID}`, 'GET')).toBeTruthy()
  })

  it('a change the owner makes to the draft is what gets saved', async () => {
    const f = stubFetch(served)
    const draft = await saveAsRecipe(PROJECT)
    renderRecipes({ recipeDraft: draft, recipeDraftFrom: 'this run' })

    expect(await screen.findByRole('heading', { level: 1, name: 'Keep this run as a recipe.' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Closing the books, monthly' } })
    fireEvent.change(screen.getByLabelText('Step 2'), { target: { value: '  ' } })
    fireEvent.change(screen.getByLabelText('Step 3'), { target: { value: 'Write it up' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(callOf(f, '/api/recipes', 'POST')).toBeTruthy())
    expect(callOf(f, '/api/recipes', 'POST').body).toMatchObject({
      title: 'Closing the books, monthly',
      body: { procedure: ['Gather the numbers', 'Write it up'] }, // the empty step is left out, as the server requires
    })
  })

  it('Save remembers the project it came from in the first version, when a project of that name exists', async () => {
    const f = stubFetch((url, method) => (url === '/api/departments' ? { status: 200, body: [{ id: 'year-end', name: 'Year end', node_status: 'idle' }] } : served(url, method)))
    renderRecipes({ recipeDraft: DRAFT, recipeDraftFrom: 'Year end' })
    expect(await screen.findByRole('link', { name: 'Year end' })).toHaveAttribute('href', '/team/year-end')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(callOf(f, '/api/recipes', 'POST')).toBeTruthy())
    expect(callOf(f, '/api/recipes', 'POST').body).toMatchObject({ note: 'From Year end' })
  })

  it('opens no editor without a draft, and ignores state that is not one', async () => {
    const f = stubFetch(served)
    renderRecipes({ from: '/project/prj_1' })

    expect(await screen.findByRole('heading', { level: 1, name: 'Work you can start again.' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Name')).toBeNull()
    expect(f.mock.calls.every(([, init]) => String(init?.method ?? 'GET') === 'GET')).toBe(true)

    expect(recipeDraftFrom(null)).toBeNull()
    expect(recipeDraftFrom({})).toBeNull()
    expect(recipeDraftFrom({ recipeDraft: 'Close the books' })).toBeNull()
    expect(recipeDraftFrom({ recipeDraft: { title: '  ', body: { procedure: [] } } })).toBeNull()
    expect(recipeDraftFrom({ recipeDraft: { title: 'Close the books' } })?.form).toMatchObject({
      title: 'Close the books',
      procedure: '',
      needs: '',
    })
    expect(recipeDraftFrom({ recipeDraft: DRAFT })?.from).toBe('')
  })

  it('says that Recipes are switched off when they are, and shows no editor', async () => {
    stubFetch((url, method) => (method === 'POST' && url.endsWith('/save-as-recipe') ? { status: 200, body: DRAFT } : { status: 404, body: { detail: 'Not Found' } }))
    const draft = await saveAsRecipe(PROJECT)
    renderRecipes({ recipeDraft: draft })

    expect(await screen.findByRole('heading', { name: 'Recipes are switched off' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Name')).toBeNull()
  })
})
