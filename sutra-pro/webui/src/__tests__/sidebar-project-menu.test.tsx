import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Sidebar } from '../components/shell/Sidebar'

/** Vite dev / tests: the sidebar runs on the mock projects and sends nothing; the per-project "..." menu is wired to the
 *  teams API (rename/delete) and the sections store (move), which this exercises at the UI level. */
function renderSidebar() {
  return render(
    <MemoryRouter>
      <Sidebar />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
})

const PROJECT = 'Gmail to Slack digest agent'

function openMenu(): HTMLElement {
  fireEvent.click(screen.getByRole('button', { name: `More for ${PROJECT}` }))
  return screen.getByRole('menu', { name: `${PROJECT} options` })
}

describe('the per-project "..." menu', () => {
  it('offers Open, Rename, Move to section and Delete', () => {
    renderSidebar()
    const menu = openMenu()
    expect(within(menu).getByRole('menuitem', { name: 'Open' })).toBeInTheDocument()
    expect(within(menu).getByRole('menuitem', { name: 'Rename' })).toBeInTheDocument()
    expect(within(menu).getByText('Move to section')).toBeInTheDocument()
    expect(within(menu).getByRole('menuitemradio', { name: 'People & HR' })).toBeInTheDocument()
    expect(within(menu).getByRole('menuitem', { name: /Delete/ })).toBeInTheDocument()
    // not in any section yet, so no "No section" choice
    expect(within(menu).queryByRole('menuitem', { name: 'No section' })).not.toBeInTheDocument()
  })

  it('Rename opens an inline name box for the project', () => {
    renderSidebar()
    fireEvent.click(within(openMenu()).getByRole('menuitem', { name: 'Rename' }))
    expect(screen.getByRole('textbox', { name: `New name for ${PROJECT}` })).toHaveValue(PROJECT)
  })

  it('Move to a section files the project there (the menu then offers "No section")', () => {
    renderSidebar()
    fireEvent.click(within(openMenu()).getByRole('menuitemradio', { name: 'People & HR' }))
    // reopen: the project is now in a section, so it can be taken back to All projects
    const again = openMenu()
    expect(within(again).getByRole('menuitem', { name: 'No section' })).toBeInTheDocument()
    expect(within(again).getByRole('menuitemradio', { name: 'People & HR' })).toHaveAttribute('aria-checked', 'true')
  })

  it('Delete asks the owner first, with a question that says the runs and files stay', () => {
    renderSidebar()
    // an idle project can be deleted; a running one has Delete disabled ("Working. Stop it first.")
    const idle = 'Onboarding flow spec'
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    fireEvent.click(screen.getByRole('button', { name: `More for ${idle}` }))
    const menu = screen.getByRole('menu', { name: `${idle} options` })
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Delete/ }))
    expect(confirm).toHaveBeenCalledWith(`Delete ${idle}? It leaves the sidebar. Its runs and files stay on disk.`)
    // the owner said no, so the project is still there
    expect(screen.getByText(idle)).toBeInTheDocument()
  })

  it('a running project cannot be deleted (Delete is disabled)', () => {
    renderSidebar()
    // PROJECT (Gmail to Slack digest agent) is running in the mock
    expect(within(openMenu()).getByRole('menuitem', { name: /Delete/ })).toBeDisabled()
  })
})
