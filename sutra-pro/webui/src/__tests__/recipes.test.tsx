import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { RecipesScreen } from '../screens/RecipesScreen'

/** Vite dev / tests: the hooks give the sample recipes synchronously; every write still goes to
 *  its real route, through a stubbed fetch, so nothing reaches a server and nothing starts. */
function stubFetch(status: number, body: unknown) {
  const f = vi.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body })
  vi.stubGlobal('fetch', f)
  return f
}
const call = (f: ReturnType<typeof vi.fn>, i = 0) => {
  const [url, init] = f.mock.calls[i] as [string, RequestInit]
  return { url, method: init.method, body: JSON.parse(String(init.body)) }
}

function renderScreen() {
  return render(
    <MemoryRouter>
      <RecipesScreen />
    </MemoryRouter>,
  )
}
const openCard = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const view = (title: string) => screen.getByRole('article', { name: title })

describe('RecipesScreen', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('lists your recipes and the four starters right away', () => {
    renderScreen()
    expect(screen.getByRole('heading', { name: 'Recipes', level: 1 })).toBeInTheDocument()
    const yours = screen.getByRole('list', { name: 'Your recipes' })
    expect(within(yours).getAllByRole('button').map((b) => b.querySelector('.rcp-card-title')?.textContent)).toEqual([
      'Monthly investor update',
      'Tidy the docs folder',
    ])
    expect(within(screen.getByRole('list', { name: 'Starter recipes' })).getAllByRole('button')).toHaveLength(4)
    expect(screen.getByRole('heading', { name: 'Pick a recipe' })).toBeInTheDocument()
  })

  it('shows the put-away recipes on their own, without the starters', () => {
    renderScreen()
    fireEvent.click(screen.getByRole('button', { name: 'Put away' }))
    expect(within(screen.getByRole('list', { name: 'Recipes put away' })).getByText('Launch-day checklist')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Starter recipes' })).toBeNull()
  })

  it('opens a recipe: its steps, what it asks for, its versions and its file', () => {
    renderScreen()
    openCard(/Monthly investor update/)
    const v = view('Monthly investor update')
    expect(within(v).getByText('Steps, in order')).toBeInTheDocument()
    expect(within(v).getByText('Which month (for example November 2026)')).toBeInTheDocument()
    expect(within(v).getAllByText('$1').length).toBeGreaterThan(1) // the blank, drawn where the steps use it
    expect(within(v).getByRole('region', { name: 'Versions' })).toBeInTheDocument()
    expect(within(v).getByRole('link', { name: 'Save as a file' })).toHaveAttribute('href', '/api/recipes/rcp_0a1b2c3d4e5f/export')
  })

  it('a starter can be started or copied, never changed or put away', async () => {
    const f = stubFetch(201, { id: 'rcp_5f4e3d2c1b0a', version: 1 })
    renderScreen()
    openCard(/Review my last commits/)
    const v = view('Review my last commits')
    expect(within(v).queryByRole('button', { name: 'Change' })).toBeNull()
    expect(within(v).queryByRole('button', { name: 'Put away' })).toBeNull()
    fireEvent.click(within(v).getByRole('button', { name: 'Make a copy to change' }))
    // the copy (here: a sample id) opens as the owner's own recipe
    expect(await screen.findByRole('article', { name: 'Tidy the docs folder' })).toBeInTheDocument()
    expect(call(f)).toEqual({ url: '/api/recipes/starter-review-my-last-commits/copy', method: 'POST', body: {} })
  })

  it('reads an earlier version, then goes back to it as a new version', async () => {
    const f = stubFetch(200, { id: 'rcp_0a1b2c3d4e5f', version: 4 })
    renderScreen()
    openCard(/Monthly investor update/)
    const versions = within(view('Monthly investor update')).getByRole('region', { name: 'Versions' })
    fireEvent.click(within(versions).getAllByRole('button', { name: 'Read' })[0])
    expect(screen.getByText(/You are reading version 2\. Version 3 is the one in use/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull() // Start always uses the one in use
    fireEvent.click(screen.getByRole('button', { name: 'Go back to this version' }))
    await waitFor(() => expect(f).toHaveBeenCalledTimes(1))
    expect(call(f)).toEqual({ url: '/api/recipes/rcp_0a1b2c3d4e5f/revert', method: 'POST', body: { version: 2 } })
  })

  it('Start asks for each blank and sends them once, with one client id', async () => {
    const f = stubFetch(202, { message_id: 7, turn: 'started', duplicate: false, client_id: 'x', recipe: 'Monthly investor update' })
    renderScreen()
    openCard(/Monthly investor update/)
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    const form = screen.getByRole('form', { name: 'Start Monthly investor update' })
    fireEvent.change(within(form).getByLabelText(/Which month/), { target: { value: ' November 2026 ' } })
    const go = within(form).getByRole('button', { name: 'Start' })
    fireEvent.click(go)
    fireEvent.click(go) // a second press while sending starts nothing
    expect(await screen.findByText(/Sent to Sutra Pro/)).toBeInTheDocument()
    expect(f).toHaveBeenCalledTimes(1)
    const sent = call(f)
    expect(sent).toMatchObject({ url: '/api/recipes/rcp_0a1b2c3d4e5f/start', method: 'POST', body: { blanks: ['November 2026'] } })
    expect(sent.body.client_id).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
  })

  it('a retry after a failed start sends the same client id, so the server can tell it is the same send', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({ error: { code: 'provider_unavailable', message: 'No model is usable right now.', details: {} } }) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ duplicate: true, message_id: 7, client_id: 'x' }) })
    vi.stubGlobal('fetch', f)
    renderScreen()
    openCard(/Tidy the docs folder/)
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    const form = screen.getByRole('form', { name: 'Start Tidy the docs folder' })
    expect(within(form).getByText('This recipe asks you for nothing.')).toBeInTheDocument()
    fireEvent.click(within(form).getByRole('button', { name: 'Start' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('No model is usable right now.')
    fireEvent.click(within(form).getByRole('button', { name: 'Start' }))
    expect(await screen.findByText('That was already sent.')).toBeInTheDocument()
    expect(call(f, 0).body).toEqual({ blanks: [], client_id: call(f, 1).body.client_id })
  })

  it('a refused start shows the server’s sentence and keeps the form', async () => {
    stubFetch(422, { error: { code: 'validation', message: '“Which month”: That line looks like it holds a key, a token or a password, and those are never kept.', details: {} } })
    renderScreen()
    openCard(/Monthly investor update/)
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    const form = screen.getByRole('form', { name: 'Start Monthly investor update' })
    fireEvent.change(within(form).getByLabelText(/Which month/), { target: { value: 'sk-secret' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Start' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('looks like it holds a key')
    expect(within(form).getByLabelText(/Which month/)).toHaveValue('sk-secret')
  })

  it('a new recipe is saved with its lines split; a refusal keeps what was typed beside the server’s words', async () => {
    const f = stubFetch(422, {
      error: { code: 'validation', message: '$2 stands for something the recipe asks you for, but it asks for only 1. To write a dollar sign, write $$', details: {} },
    })
    renderScreen()
    fireEvent.click(screen.getByRole('button', { name: 'New recipe' }))
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: ' Menu ' } })
    fireEvent.change(screen.getByLabelText('Steps, in order'), { target: { value: 'Ask\n\nWrite in $2 words' } })
    fireEvent.change(screen.getByLabelText('What it asks you for when you start'), { target: { value: 'Words' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('$2 stands for something the recipe asks you for')
    expect(screen.getByLabelText('Name')).toHaveValue(' Menu ')
    expect(call(f)).toEqual({
      url: '/api/recipes',
      method: 'POST',
      body: {
        title: 'Menu',
        body: { overview: '', procedure: ['Ask', 'Write in $2 words'], specifications: [], advice: [], forbidden: [], needs: [{ label: 'Words' }] },
        note: '',
      },
    })
  })

  it('Change sends a new version to the recipe’s own route, then shows it', async () => {
    const f = stubFetch(200, { id: 'rcp_5f4e3d2c1b0a', version: 2 })
    renderScreen()
    openCard(/Tidy the docs folder/)
    fireEvent.click(within(view('Tidy the docs folder')).getByRole('button', { name: 'Change' }))
    expect(screen.getByText(/Saving makes version 2/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('What changed (optional)'), { target: { value: 'adds a check' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('article', { name: 'Tidy the docs folder' })).toBeInTheDocument()
    expect(call(f)).toMatchObject({ url: '/api/recipes/rcp_5f4e3d2c1b0a', method: 'PUT', body: { title: 'Tidy the docs folder', note: 'adds a check' } })
  })

  it('puts a recipe away at its route', async () => {
    const f = stubFetch(200, { id: 'rcp_5f4e3d2c1b0a', status: 'archived' })
    renderScreen()
    openCard(/Tidy the docs folder/)
    fireEvent.click(within(view('Tidy the docs folder')).getByRole('button', { name: 'Put away' }))
    await waitFor(() => expect(f).toHaveBeenCalledTimes(1))
    expect(call(f)).toEqual({ url: '/api/recipes/rcp_5f4e3d2c1b0a/archive', method: 'POST', body: { archived: true } })
  })

  it('reads a pasted recipe file into a draft that is not saved', async () => {
    const f = stubFetch(200, {
      title: 'Menu',
      body: { overview: 'For the cafe', procedure: ['Ask', 'Write'], specifications: [], advice: [], forbidden: [], needs: [] },
      draft: true,
    })
    renderScreen()
    fireEvent.click(screen.getByRole('button', { name: 'Read a file' }))
    fireEvent.change(screen.getByLabelText('Or paste it here'), { target: { value: '# Menu\n## Procedure\n- Ask\n- Write' } })
    fireEvent.click(screen.getByRole('button', { name: 'Read it' }))
    expect(await screen.findByText(/This is a draft read from your file/)).toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toHaveValue('Menu')
    expect(screen.getByLabelText('Steps, in order')).toHaveValue('Ask\nWrite')
    expect(f).toHaveBeenCalledTimes(1) // read, not saved
    expect(call(f)).toEqual({ url: '/api/recipes/import', method: 'POST', body: { markdown: '# Menu\n## Procedure\n- Ask\n- Write' } })
  })
})
