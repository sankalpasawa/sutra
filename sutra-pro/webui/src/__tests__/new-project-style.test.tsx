/** New project: Form or Conversation, a per-viewer choice in Settings > Appearance (N08-ASHA).
 *
 *  Kept in this browser only (localStorage `sutra:new-project-style`), default Form; the Settings group and the screen read the one store.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { AppearanceGroup } from '../screens/settings/AppearanceGroup'
import { NewProjectScreen } from '../screens/NewProjectScreen'
import { NEW_PROJECT_STYLE_KEY, getNewProjectStyle, setNewProjectStyle } from '../screens/new/newProjectStyle'
import { routeFetch, type Harness } from '../test/liveHarness'
import { installMemoryStorage } from '../test/memoryStorage'

let net: Harness
let mem: ReturnType<typeof installMemoryStorage>

beforeEach(() => {
  mem = installMemoryStorage()
  setNewProjectStyle('form')
  net = routeFetch({ 'GET /api/appearance': { version: 1, avatars: 'classic' } })
})
afterEach(() => {
  const stray = net.unmatched()
  net.restore()
  mem.restore()
  setNewProjectStyle('form')
  expect(stray).toEqual([])
})

const group = (): HTMLElement => screen.getByRole('group', { name: 'New project' })
const pressed = (name: string): string | null => within(group()).getByRole('button', { name }).getAttribute('aria-pressed')

describe('the New project style store', () => {
  it('is Form until Conversation is chosen, and the key holds only that choice', () => {
    expect(getNewProjectStyle()).toBe('form')
    setNewProjectStyle('conversation')
    expect(getNewProjectStyle()).toBe('conversation')
    expect(mem.store.getItem(NEW_PROJECT_STYLE_KEY)).toBe('conversation')
    setNewProjectStyle('form')
    expect(getNewProjectStyle()).toBe('form')
    expect(mem.store.getItem(NEW_PROJECT_STYLE_KEY)).toBeNull() // the default leaves nothing behind
  })

  it('reads anything it does not know as Form', () => {
    mem.store.setItem(NEW_PROJECT_STYLE_KEY, 'wizard')
    expect(getNewProjectStyle()).toBe('form')
  })

  it('keeps a choice for this page when storage cannot (private window, blocked site data)', () => {
    mem.restore() // this runner's own localStorage has none of the Storage methods: every access throws
    setNewProjectStyle('conversation')
    expect(getNewProjectStyle()).toBe('conversation')
    setNewProjectStyle('form')
    expect(getNewProjectStyle()).toBe('form')
  })
})

describe('Settings > Appearance > New project', () => {
  it('shows Form pressed by default, and Conversation after it is picked; the choice is stored', async () => {
    render(<AppearanceGroup />)
    expect(await screen.findByRole('group', { name: 'New project' })).toBeInTheDocument()
    expect(pressed('Form')).toBe('true')
    expect(pressed('Conversation')).toBe('false')

    fireEvent.click(within(group()).getByRole('button', { name: 'Conversation' }))
    expect(pressed('Conversation')).toBe('true')
    expect(pressed('Form')).toBe('false')
    expect(mem.store.getItem(NEW_PROJECT_STYLE_KEY)).toBe('conversation')
    expect(net.calls().filter((c) => c.method !== 'GET')).toEqual([]) // a per-viewer choice: nothing is written to the server
  })

  it('and the New project screen follows it, in either direction, without a reload', async () => {
    render(
      <MemoryRouter>
        <AppearanceGroup />
        <NewProjectScreen />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('heading', { name: 'Create project' })).toBeInTheDocument()
    fireEvent.click(within(group()).getByRole('button', { name: 'Conversation' }))
    expect(screen.getByRole('heading', { name: 'What are we making?' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Create project' })).not.toBeInTheDocument()
    fireEvent.click(within(group()).getByRole('button', { name: 'Form' }))
    expect(screen.getByRole('heading', { name: 'Create project' })).toBeInTheDocument()
  })

  it('follows a change made in another window (the storage event)', () => {
    render(
      <MemoryRouter>
        <NewProjectScreen />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: 'Create project' })).toBeInTheDocument()
    mem.store.setItem(NEW_PROJECT_STYLE_KEY, 'conversation')
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: NEW_PROJECT_STYLE_KEY }))
    })
    expect(screen.getByRole('heading', { name: 'What are we making?' })).toBeInTheDocument()
  })
})
