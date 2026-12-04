import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Sidebar } from '../components/shell/Sidebar'
import { StartScreen } from '../screens/StartScreen'

/** Vite dev / tests: the sidebar runs on the mock (three projects, the "People & HR" section) and sends nothing. */
function renderSidebar(withStart = false) {
  return render(
    <MemoryRouter>
      <Sidebar />
      {withStart && <StartScreen />}
    </MemoryRouter>,
  )
}

// framer-motion measures a fold's `height: auto` and puts the scroll back; jsdom has no scrollTo
beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
})

const findBox = (): HTMLElement => screen.getByRole('searchbox', { name: 'Find a project' })
const submit = (box: HTMLElement): void => {
  const form = box.closest('form')
  if (!form) throw new Error('the name box has no form')
  fireEvent.submit(form)
}

describe('Sidebar find box', () => {
  it('filters the projects live as you type, says when nothing matches, and Escape clears it', () => {
    renderSidebar()
    fireEvent.change(findBox(), { target: { value: 'PRICING' } })
    expect(screen.getByText('Q3 pricing website')).toBeInTheDocument()
    expect(screen.queryByText('Gmail to Slack digest agent')).not.toBeInTheDocument()
    expect(screen.queryByText('Onboarding flow spec')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Found 1 project.')

    fireEvent.change(findBox(), { target: { value: 'zzz' } })
    expect(screen.getByRole('status')).toHaveTextContent('Nothing found.')
    expect(screen.queryByText('Q3 pricing website')).not.toBeInTheDocument()

    fireEvent.keyDown(findBox(), { key: 'Escape' })
    expect(findBox()).toHaveValue('')
    expect(screen.getByText('Gmail to Slack digest agent')).toBeInTheDocument()
    expect(screen.getByText('Q3 pricing website')).toBeInTheDocument()
  })

  it('matches every word anywhere in the name, and finds a section by its own name', () => {
    renderSidebar()
    fireEvent.change(findBox(), { target: { value: 'slack gmail' } })
    expect(screen.getByText('Gmail to Slack digest agent')).toBeInTheDocument()
    expect(screen.queryByText('People & HR')).not.toBeInTheDocument()

    fireEvent.change(findBox(), { target: { value: 'people' } })
    expect(screen.getByText('People & HR')).toBeInTheDocument()
    expect(screen.queryByText('All projects')).not.toBeInTheDocument()
    expect(screen.queryByText('Gmail to Slack digest agent')).not.toBeInTheDocument()
  })
})

describe('Sidebar sections', () => {
  it('names a new section, shows it (focused) and the Start screen offers it too', async () => {
    renderSidebar(true)
    fireEvent.change(findBox(), { target: { value: 'zzz' } })
    fireEvent.click(screen.getByRole('button', { name: 'New section' }))
    const box = screen.getByRole('textbox', { name: 'Name of the new section' })
    expect(box).toHaveFocus()
    fireEvent.change(box, { target: { value: '  Clients ' } })
    submit(box)

    const head = await screen.findByRole('button', { name: 'Clients' })
    expect(head).toHaveAttribute('aria-expanded', 'true')
    await waitFor(() => expect(head).toHaveFocus())
    expect(findBox()).toHaveValue('') // an old search never hides the new section
    expect(screen.queryByRole('textbox', { name: 'Name of the new section' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /all projects/i, expanded: false }))
    const menu = screen.getByRole('menu', { name: /where this project lives/i })
    expect(within(menu).getByRole('menuitemradio', { name: 'Clients' })).toBeInTheDocument()
  })

  it('drops the name on Escape, makes nothing from an empty name, and + closes an open box', () => {
    renderSidebar()
    const plus = screen.getByRole('button', { name: 'New section' })
    fireEvent.click(plus)
    const box = screen.getByRole('textbox', { name: 'Name of the new section' })
    fireEvent.change(box, { target: { value: 'Temp' } })
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(screen.queryByRole('textbox', { name: 'Name of the new section' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Temp' })).not.toBeInTheDocument()
    expect(plus).toHaveFocus()

    fireEvent.click(plus)
    submit(screen.getByRole('textbox', { name: 'Name of the new section' }))
    expect(screen.queryByRole('textbox', { name: 'Name of the new section' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^Rename or delete / })).toHaveLength(1)

    fireEvent.click(plus)
    expect(plus).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(plus)
    expect(screen.queryByRole('textbox', { name: 'Name of the new section' })).not.toBeInTheDocument()
  })

  it('folds a section shut and open again', async () => {
    renderSidebar()
    fireEvent.click(screen.getByRole('button', { name: 'People & HR' }))
    expect(screen.getByRole('button', { name: 'People & HR' })).toHaveAttribute('aria-expanded', 'false')
    await waitFor(() => expect(screen.queryByText('No projects in this section.')).not.toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'People & HR' }))
    expect(screen.getByRole('button', { name: 'People & HR' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('No projects in this section.')).toBeInTheDocument()
  })

  it('renames and deletes a section from its menu', () => {
    renderSidebar()
    fireEvent.click(screen.getByRole('button', { name: 'Rename or delete People & HR' }))
    const menu = screen.getByRole('menu', { name: 'People & HR options' })
    const rename = within(menu).getByRole('menuitem', { name: 'Rename' })
    expect(rename).toHaveFocus()
    fireEvent.click(rename)

    const box = screen.getByRole('textbox', { name: 'New name for People & HR' })
    expect(box).toHaveValue('People & HR')
    fireEvent.change(box, { target: { value: 'People' } })
    submit(box)
    expect(screen.getByRole('button', { name: 'People' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'People & HR' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Rename or delete People' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /Delete section/ }))
    expect(screen.queryByRole('button', { name: 'People' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New section' })).toHaveFocus()
  })

  it('closes the menu on Escape and goes back to its button; arrows move between the items', () => {
    renderSidebar()
    const more = screen.getByRole('button', { name: 'Rename or delete People & HR' })
    fireEvent.click(more)
    const menu = screen.getByRole('menu')
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(within(menu).getByRole('menuitem', { name: /Delete section/ })).toHaveFocus()
    fireEvent.keyDown(menu, { key: 'Escape' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(more).toHaveFocus()
  })
})
