import { render, renderHook, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { useRecipeDetail, useRecipeList } from '../hooks/useRecipes'
import { RecipesScreen } from '../screens/RecipesScreen'
import { OWN } from '../test/fixtures/recipes'
import { errorEnvelope, jsonResponse, routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'

// The Recipes hooks read the network and nothing else: every test serves the routes by exact URL (fetch is the harness's).

const NOT_FOUND = () => jsonResponse({ detail: 'Not Found' }, 404)

describe('Recipes in the served app', () => {
  let h: Harness | null = null
  afterEach(() => {
    h?.restore()
    h = null
  })

  it('loads, then shows the real list: never the sample recipes', async () => {
    h = routeFetch({
      'GET /api/recipes': [
        { id: 'starter-explain-this-folder', title: 'Explain this folder', kind: 'starter', status: 'active', version: 1, overview: 'A plain guide.', updated_at: null },
      ],
    })
    const { result } = renderHook(() => useRecipeList(false))
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current).toMatchObject({ own: [], starters: [{ title: 'Explain this folder' }] })
    expect(h.calls()).toEqual([{ method: 'GET', url: '/api/recipes' }])
  })

  it("is 'off' when the server has no Recipes routes, and 'error' — empty — when the list fails", async () => {
    h = routeFetch({
      'GET /api/recipes': NOT_FOUND,
      'GET /api/recipes?archived=1': () => errorEnvelope(500, 'internal', 'Something went wrong on the server.'),
    })
    const off = renderHook(() => useRecipeList(false))
    await waitFor(() => expect(off.result.current.status).toBe('off'))
    const failed = renderHook(() => useRecipeList(true))
    await waitFor(() => expect(failed.result.current.status).toBe('error'))
    expect(failed.result.current).not.toHaveProperty('own')
    expect(h.calls().map((c) => c.url)).toEqual(['/api/recipes', '/api/recipes?archived=1'])
  })

  it("a recipe that is not there is 'missing', not a sample", async () => {
    h = routeFetch({ 'GET /api/recipes/rcp_0123456789ab': () => errorEnvelope(404, 'not_found', 'that recipe was not found') })
    const { result } = renderHook(() => useRecipeDetail('rcp_0123456789ab', null))
    await waitFor(() => expect(result.current.status).toBe('missing'))
  })

  it('says Recipes are switched off, with no list and no buttons, when the switch is off', async () => {
    h = routeFetch({ 'GET /api/recipes': NOT_FOUND })
    render(
      <MemoryRouter>
        <RecipesScreen />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('heading', { name: 'Recipes are switched off' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New recipe' })).toBeNull()
    expect(screen.queryByText(OWN[0].title)).toBeNull()
  })
})
