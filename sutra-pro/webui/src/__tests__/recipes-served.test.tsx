import { render, renderHook, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { useRecipeDetail, useRecipeList } from '../hooks/useRecipes'
import { RecipesScreen } from '../screens/RecipesScreen'

// As the served app: LIVE on, so the hooks read the real routes (fetch is stubbed here).
vi.mock('../api/config', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/config')>()), LIVE: true }))

function stubFetch(status: number, body: unknown) {
  const f = vi.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body })
  vi.stubGlobal('fetch', f)
  return f
}

describe('Recipes in the served app', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('loads, then shows the real list: never the sample recipes', async () => {
    const f = stubFetch(200, [
      { id: 'starter-explain-this-folder', title: 'Explain this folder', kind: 'starter', status: 'active', version: 1, overview: 'A plain guide.', updated_at: null },
    ])
    const { result } = renderHook(() => useRecipeList(false))
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current).toMatchObject({ own: [], starters: [{ title: 'Explain this folder' }] })
    expect(f.mock.calls[0][0]).toBe('/api/recipes')
  })

  it("is 'off' when the server has no Recipes routes, and 'error' — empty — when the list fails", async () => {
    stubFetch(404, { detail: 'Not Found' })
    const off = renderHook(() => useRecipeList(false))
    await waitFor(() => expect(off.result.current.status).toBe('off'))
    stubFetch(500, { error: { code: 'internal', message: 'Something went wrong on the server.' } })
    const failed = renderHook(() => useRecipeList(true))
    await waitFor(() => expect(failed.result.current.status).toBe('error'))
    expect(failed.result.current).not.toHaveProperty('own')
  })

  it("a recipe that is not there is 'missing', not a sample", async () => {
    stubFetch(404, { error: { code: 'not_found', message: 'that recipe was not found', details: {} } })
    const { result } = renderHook(() => useRecipeDetail('rcp_0123456789ab', null))
    await waitFor(() => expect(result.current.status).toBe('missing'))
  })

  it('says Recipes are switched off, with no list and no buttons, when the switch is off', async () => {
    stubFetch(404, { detail: 'Not Found' })
    render(
      <MemoryRouter>
        <RecipesScreen />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('heading', { name: 'Recipes are switched off' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New recipe' })).toBeNull()
    expect(screen.queryByText('Monthly investor update')).toBeNull()
  })
})
