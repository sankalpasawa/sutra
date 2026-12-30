import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { UNDO_MS } from '../components/ui/Toast'
import { RecipesScreen } from '../screens/RecipesScreen'
import { OWN, manyOwnRows, recipeById, recipeReads, recipeRows, starterRows } from '../test/fixtures/recipes'
import { errorEnvelope, jsonResponse } from '../test/liveHarness'
import type { RouteTable } from '../test/liveHarness'
import { here, openPage } from '../test/startKit'
import type { Page } from '../test/startKit'

/** The Recipes page over the live harness: the list, the open recipe, its versions, and what can be taken back. The editor has recipes-editor.test.tsx,
 *  a start has recipes-start.test.tsx. */
const UPDATE = 'rcp_0a1b2c3d4e5f' // three versions, from the project "Landing page"
const TIDY = 'rcp_5f4e3d2c1b0a'
const LAUNCH = 'rcp_9c8b7a6f5e4d' // put away
const REVIEW = 'starter-review-my-last-commits'

let page: Page
afterEach(() => page.close())
const open = (over: RouteTable = {}, at = '/recipes'): void => void (page = openPage(<RecipesScreen />, { ...(recipeReads() as RouteTable), ...over }, at))
const list = (): Promise<HTMLElement> => screen.findByRole('navigation', { name: 'Recipes' })
const reader = (name: string): Promise<HTMLElement> => screen.findByRole('article', { name })
const more = async (item: string | RegExp): Promise<void> => {
  fireEvent.click(screen.getByRole('button', { name: 'More' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: item }))
}

describe('the list', () => {
  it('shows yours with how often they were used, those that came with Sutra, and opens the first one', async () => {
    open()
    const nav = await list()
    expect(within(nav).getByRole('button', { name: /Monthly investor update.*used 2 times, last/ })).toBeInTheDocument()
    expect(within(nav).getByRole('button', { name: /Tidy the docs folder.*not used yet/ })).toBeInTheDocument()
    expect(within(nav).getByRole('button', { name: /Explain this folder/ })).toBeInTheDocument()
    expect(await reader('Monthly investor update')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Work you can start again.')
    expect(page.writes()).toEqual([])
  })

  it('shows every recipe of a long list', async () => {
    const rows = manyOwnRows(60, 'Recipe')
    open({ 'GET /api/recipes': [...rows, ...starterRows()], [`GET /api/recipes/${rows[0].id}`]: { ...recipeById(TIDY), id: rows[0].id, title: 'Recipe 1' } })
    expect(within(await list()).getAllByRole('button', { name: /^Recipe \d+/ })).toHaveLength(60)
  })

  it('says so when there is none, and names no recipe of its own', async () => {
    open({ 'GET /api/recipes': [], 'GET /api/recipes?archived=1': [] })
    expect(await screen.findByText(/None yet\. Write one, open a file, or save a run/)).toBeInTheDocument()
    expect(screen.queryByText(OWN[0].title)).toBeNull()
  })

  it('keeps the ones you put away in a fold, and brings one back', async () => {
    let away = recipeRows(true)
    open({ 'GET /api/recipes?archived=1': () => away, [`POST /api/recipes/${LAUNCH}/archive`]: () => ((away = []), { id: LAUNCH, status: 'active' }) })
    fireEvent.click(await screen.findByRole('button', { name: /^Put away/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Bring back Launch-day checklist' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Put away/ })).toBeNull())
    expect(page.writes()).toEqual([[`POST /api/recipes/${LAUNCH}/archive`, { archived: false }]])
  })

  it('says that the list could not be read, and reads it again', async () => {
    let up = false
    open({ 'GET /api/recipes': () => (up ? recipeRows(false) : errorEnvelope(500, 'internal', 'x')) })
    expect(await screen.findByText('Your recipes could not be read')).toBeInTheDocument()
    up = true
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await list()).toBeInTheDocument()
  })
})

describe('the open recipe', () => {
  it('shows its steps, what it asks for at its place, where it came from and what it cost the last time', async () => {
    open()
    const r = await reader('Monthly investor update')
    for (const part of ['Steps', 'It asks you for', 'The result must be like this', 'Good to know', 'Never do this']) expect(within(r).getByRole('heading', { name: part })).toBeInTheDocument()
    expect(within(r).getAllByText(/^which month \(for example November 2026\)$/i).length).toBeGreaterThan(2) // in the text, in a step and in the list
    expect(r).toHaveTextContent('Read the notes and commits from which month')
    expect(r).toHaveTextContent('The team is told this. What it can do is set by the folders and accounts you allow.')
    expect(r).toHaveTextContent('$6 and 30 min the last time.')
    expect(within(r).getByRole('link', { name: 'Landing page' })).toHaveAttribute('href', '/team/p1')
  })

  it('names its project without a link when that project is gone', async () => {
    open({ 'GET /api/departments': [] })
    const r = await reader('Monthly investor update')
    expect(r).toHaveTextContent('From Landing page.')
    expect(within(r).queryByRole('link', { name: 'Landing page' })).toBeNull()
  })

  it('reads an earlier version, and goes back to it as a new version', async () => {
    open({ [`POST /api/recipes/${UPDATE}/revert`]: { id: UPDATE, version: 4 } })
    await reader('Monthly investor update')
    await more(/Earlier versions/)
    fireEvent.click(await screen.findByRole('button', { name: 'Read version 2' }))
    expect(await screen.findByText(/This is version 2.*Version 3 is in use\./)).toBeInTheDocument()
    expect(here()).toBe(`/recipes?recipe=${UPDATE}&version=2`)
    expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Show version 3' }))
    await waitFor(() => expect(here()).toBe(`/recipes?recipe=${UPDATE}`))
    await more(/Earlier versions/)
    fireEvent.click(await screen.findByRole('button', { name: 'Read version 2' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Go back to this one' }))
    await waitFor(() => expect(here()).toBe(`/recipes?recipe=${UPDATE}`))
    expect(page.writes()).toEqual([[`POST /api/recipes/${UPDATE}/revert`, { version: 2 }]])
  })

  it('one that came with Sutra is copied, never changed or put away', async () => {
    open({ [`POST /api/recipes/${REVIEW}/copy`]: () => jsonResponse({ id: TIDY, version: 1 }, 201) }, `/recipes?recipe=${REVIEW}`)
    await reader('Review my last commits')
    expect(screen.queryByRole('button', { name: 'Change' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    expect(screen.queryByRole('menuitem', { name: 'Put away' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Make a copy' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Change the recipe.' })).toBeInTheDocument()
    expect(here()).toBe(`/recipes?edit=${TIDY}`)
    expect(page.writes()).toEqual([[`POST /api/recipes/${REVIEW}/copy`, {}]])
  })

  it('says what the server says when it refuses, and stays where it was', async () => {
    open({ [`POST /api/recipes/${UPDATE}/copy`]: () => errorEnvelope(422, 'validation', 'You have 200 recipes. Put one away first.') })
    await reader('Monthly investor update')
    await more('Make a copy')
    expect(await screen.findByRole('alert')).toHaveTextContent('You have 200 recipes. Put one away first.')
    expect(await reader('Monthly investor update')).toBeInTheDocument()
  })

  it('an address with a recipe that is gone says so, beside the list', async () => {
    open({ 'GET /api/recipes/rcp_ffffffffffff': () => errorEnvelope(404, 'not_found', 'gone') }, '/recipes?recipe=rcp_ffffffffffff')
    expect(await screen.findByText('That recipe is not here')).toBeInTheDocument()
    expect(await list()).toBeInTheDocument()
  })
})

describe('putting one away', () => {
  it('can be taken back for ten seconds, and then no longer', async () => {
    open({ [`POST /api/recipes/${UPDATE}/archive`]: { id: UPDATE, status: 'archived' } })
    await reader('Monthly investor update')
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    try {
      await more('Put away')
      expect(await screen.findByText('“Monthly investor update” is put away.')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
      await waitFor(() => expect(screen.queryByText(/is put away\./)).toBeNull())
      expect(page.writes().map(([, body]) => body)).toEqual([{ archived: true }, { archived: false }])

      await more('Put away')
      await screen.findByText(/is put away\./)
      act(() => void vi.advanceTimersByTime(UNDO_MS + 10))
      expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})
