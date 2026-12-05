import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { RecipesScreen } from '../screens/RecipesScreen'
import { OWN, STARTERS, manyOwnRows, starterRows } from '../test/fixtures/recipes'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'

/** The Recipes rail is paged: the owner's own recipes, 25 to a page, on the shared pager; the four starters stay beneath. */

let h: Harness | null = null
afterEach(() => {
  h?.restore()
  h = null
})

const renderScreen = () =>
  render(
    <MemoryRouter>
      <RecipesScreen />
    </MemoryRouter>,
  )

const titles = (list: HTMLElement): (string | null | undefined)[] =>
  within(list).getAllByRole('button').map((b) => b.querySelector('.rcp-card-title')?.textContent)
const count = () => screen.getByText(/ of \d+$/).textContent
const turn = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

describe('Recipes rail paging', () => {
  it('asks GET /api/recipes once; 60 rows are 25 to a page, "1–25 of 60", and page 3 holds the last 10', async () => {
    h = routeFetch({ 'GET /api/recipes': [...manyOwnRows(60, 'Recipe'), ...starterRows()] })
    renderScreen()
    const yours = await screen.findByRole('list', { name: 'Your recipes' })
    expect(count()).toBe('1–25 of 60')
    expect(titles(yours)).toHaveLength(25)
    expect(titles(yours)[0]).toBe('Recipe 1')
    expect(titles(yours)[24]).toBe('Recipe 25')

    turn('Page 3')
    expect(count()).toBe('51–60 of 60')
    const last = screen.getByRole('list', { name: 'Your recipes' })
    expect(titles(last)).toHaveLength(10)
    expect(titles(last)[0]).toBe('Recipe 51')
    expect(titles(last)[9]).toBe('Recipe 60')
    // the four starters are not paged away
    expect(within(screen.getByRole('list', { name: 'Starter recipes' })).getAllByRole('button')).toHaveLength(STARTERS.length)
    expect(h.calls()).toEqual([{ method: 'GET', url: '/api/recipes' }])
  })

  it('one page of recipes shows no pager', async () => {
    h = routeFetch({ 'GET /api/recipes': [...manyOwnRows(25, 'Recipe'), ...starterRows()] })
    renderScreen()
    await screen.findByRole('list', { name: 'Your recipes' })
    expect(screen.queryByRole('navigation', { name: 'Your recipes pages' })).toBeNull()
    expect(screen.queryByText(/ of \d+$/)).toBeNull()
  })

  it('the Put away toggle asks the exact archived URL and starts again at page 1', async () => {
    h = routeFetch({
      'GET /api/recipes': [...manyOwnRows(60, 'Recipe'), ...starterRows()],
      'GET /api/recipes?archived=1': manyOwnRows(40, 'Old', 'archived'),
    })
    renderScreen()
    await screen.findByRole('list', { name: 'Your recipes' })
    turn('Page 3')
    expect(count()).toBe('51–60 of 60')

    fireEvent.click(screen.getByRole('button', { name: 'Put away' }))
    const away = await screen.findByRole('list', { name: 'Recipes put away' })
    expect(count()).toBe('1–25 of 40')
    expect(titles(away)[0]).toBe('Old 1')
    expect(screen.queryByRole('list', { name: 'Starter recipes' })).toBeNull()
    expect(h.calls()).toEqual([
      { method: 'GET', url: '/api/recipes' },
      { method: 'GET', url: '/api/recipes?archived=1' },
    ])
  })

  it('shows no sample recipe: with nothing served the empty state shows and no name from the old sample appears', async () => {
    h = routeFetch({ 'GET /api/recipes': [] })
    renderScreen()
    expect(await screen.findByText(/You have no recipes yet/)).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Starter recipes' })).toBeNull())
    for (const r of [...OWN, ...STARTERS]) expect(screen.queryByText(r.title)).toBeNull()
    expect(h.calls()).toEqual([{ method: 'GET', url: '/api/recipes' }])
  })
})
