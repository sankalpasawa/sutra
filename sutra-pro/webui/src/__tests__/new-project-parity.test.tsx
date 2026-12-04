/** New project box — the parity parts the old Create project box had and this one had lost
 *  (sutra_app/ui/static/js/create_project.js, sutra_app/ui/static/js/attach_bar.js).
 *
 *    the backdrop closes the box            create_project.js:234 (`if (e.target === el) close()`)
 *    the lead above a suggested name        create_project.js:114
 *    a file chip's size and kind tile       attach_bar.js:42-50, :57-66
 *    Windows separators and example path    create_project.js (state.win), newProject.ts isWindows
 *    where the project's files can be read  the box's own sentence
 *
 *  Nothing here is LIVE, so no call leaves the page (the box creates its project from the mock).
 */
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { NewProjectScreen, SUGGESTED_NAME_LEAD } from '../screens/NewProjectScreen'

const nameBox = (): HTMLElement => screen.getByRole('textbox', { name: 'Project name' })
const theBox = (): HTMLElement => screen.getByRole('dialog', { name: 'Create project' })

/** The box on /new with the page behind it, as the app mounts it. */
function renderInApp(at = '/new'): void {
  render(
    <MemoryRouter initialEntries={['/', at]} initialIndex={1}>
      <Routes>
        <Route path="/" element={<p>the page behind the box</p>} />
        <Route path="/new" element={<NewProjectScreen />} />
      </Routes>
    </MemoryRouter>,
  )
}

/** The button that opened the box, focused before it renders — what the focus goes back to. */
function openerButton(): HTMLButtonElement {
  const button = document.createElement('button')
  button.textContent = 'New project'
  document.body.appendChild(button)
  button.focus()
  return button
}

afterEach(() => {
  document.querySelectorAll('body > button').forEach((b) => b.remove())
  vi.unstubAllGlobals()
})

/* ---------------- (c) the backdrop closes the box ---------------- */

describe('the backdrop', () => {
  it('closes the box when the frame around the form is clicked, and gives the focus back', () => {
    const opener = openerButton()
    renderInApp()
    expect(nameBox()).toHaveFocus()

    fireEvent.click(theBox())

    expect(screen.getByText('the page behind the box')).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Create project' })).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
  })

  it('leaves a click inside the form alone: only the frame itself closes', () => {
    renderInApp()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })

    fireEvent.click(nameBox())
    fireEvent.click(screen.getByRole('button', { name: /choose a folder of your own/i }))

    expect(screen.queryByText('the page behind the box')).not.toBeInTheDocument()
    expect(theBox()).toBeInTheDocument()
  })

  it('does not close while the box is working', () => {
    renderInApp()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    // the project is made at once without a backend, so the box is on its "Project made" panel:
    // the frame there has no form to leave, and a click on it must not navigate away
    fireEvent.click(screen.getByText('Project made').closest('.np') as HTMLElement)
    expect(screen.queryByText('the page behind the box')).not.toBeInTheDocument()
  })
})

/* ---------------- the lead above a name the box did not invent ---------------- */

describe('a suggested name', () => {
  it('fills the name in and says it is a suggestion (opened from a card: /new?name=)', () => {
    renderInApp('/new?name=Caf%C3%A9%20site')
    expect(nameBox()).toHaveValue('Café site')
    expect(screen.getByText(SUGGESTED_NAME_LEAD)).toBeInTheDocument()
    expect(SUGGESTED_NAME_LEAD).toBe('Sutra suggests this name for the new project. Change it if you like.')
    // the field points at the lead, so a screen reader reads it with the name
    expect(nameBox()).toHaveAttribute('aria-describedby', 'npf-lead')
    // and Create is ready at once: the suggestion is a name
    expect(screen.getByRole('button', { name: 'Create project' })).toBeEnabled()
  })

  it('keeps the lead while the owner renames it, and drops it with the form it was for', () => {
    renderInApp('/new?name=Pulse')
    fireEvent.change(nameBox(), { target: { value: 'Pulse two' } })
    expect(screen.getByText(SUGGESTED_NAME_LEAD)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    fireEvent.click(screen.getByRole('button', { name: 'New project' }))
    expect(nameBox()).toHaveValue('')
    expect(screen.queryByText(SUGGESTED_NAME_LEAD)).not.toBeInTheDocument()
  })

  it('says nothing about a suggestion when the box opens plain', () => {
    renderInApp()
    expect(nameBox()).toHaveValue('')
    expect(screen.queryByText(SUGGESTED_NAME_LEAD)).not.toBeInTheDocument()
    expect(nameBox()).not.toHaveAttribute('aria-describedby')
  })
})

/* ---------------- (d) what a file chip says ---------------- */

describe('a file chip', () => {
  /** A File of an exact size, so the chip's words can be asserted exactly. */
  const sized = (name: string, bytes: number): File => new File([new Uint8Array(bytes)], name)

  function pick(...files: File[]): void {
    const { container } = render(
      <MemoryRouter>
        <NewProjectScreen />
      </MemoryRouter>,
    )
    fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, { target: { files } })
  }

  const chipOf = (name: string): HTMLElement => screen.getByText(name).closest('.file-chip') as HTMLElement

  it('prints the name, the size and a tile for the kind', () => {
    pick(sized('brief.md', 2048), sized('shot.png', 500), sized('deck.pdf', 1_572_864))

    expect(chipOf('brief.md')).toHaveTextContent('(2.0 KB)')
    expect(chipOf('brief.md').querySelector('.fc-tile')).toHaveTextContent('TXT')

    expect(chipOf('shot.png')).toHaveTextContent('(500 B)')
    expect(chipOf('shot.png').querySelector('.fc-tile')).toHaveTextContent('IMG')

    expect(chipOf('deck.pdf')).toHaveTextContent('(1.5 MB)')
    expect(chipOf('deck.pdf').querySelector('.fc-tile')).toHaveTextContent('PDF')
  })

  it('keeps the tile out of the chip read aloud: the name already says what it is', () => {
    pick(sized('shot.jpeg', 10))
    expect(chipOf('shot.jpeg').querySelector('.fc-tile')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByRole('button', { name: 'Remove shot.jpeg' })).toBeInTheDocument()
  })

  it('says the size of a file that cannot go, beside why it cannot', () => {
    pick(sized('sheet.xlsx', 3072))
    expect(chipOf('sheet.xlsx')).toHaveClass('npf-chip-bad')
    expect(chipOf('sheet.xlsx')).toHaveTextContent('(3.0 KB)')
    expect(chipOf('sheet.xlsx').querySelector('.fc-tile')).toHaveTextContent('TXT')
  })

  it('says where the project keeps them once there is one to keep', () => {
    render(
      <MemoryRouter>
        <NewProjectScreen />
      </MemoryRouter>,
    )
    const line = 'Files are kept with the project. Every run and chat of the project can read them. They stay on this computer.'
    expect(screen.queryByText(line)).not.toBeInTheDocument()

    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [sized('brief.md', 8)] } })
    expect(screen.getByText(line)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Remove brief.md' }))
    expect(screen.queryByText(line)).not.toBeInTheDocument()
  })
})

/* ---------------- Windows: the separators and the example path ---------------- */

describe('on Windows (navigator.platform)', () => {
  /** jsdom's navigator, with the platform the test wants. `isWindows()` reads it at render. */
  const onPlatform = (platform: string): void => {
    vi.stubGlobal('navigator', Object.create(window.navigator, { platform: { value: platform, configurable: true } }))
  }

  it('writes where the work is saved with backslashes, and gives a Windows example path', () => {
    onPlatform('Win32')
    renderInApp()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })

    expect(screen.getByText('Saved in Documents\\Sutra Pro\\Pulse')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /choose a folder of your own/i }))
    expect(screen.getByRole('textbox', { name: 'Source folder path' })).toHaveAttribute(
      'placeholder',
      'C:\\Users\\you\\Documents\\my-project',
    )
    expect(screen.getByText('The full path of a folder on this computer, for example C:\\Users\\you\\Documents\\my-project')).toBeInTheDocument()
  })

  it('keeps forward slashes and the home example everywhere else', () => {
    onPlatform('MacIntel')
    renderInApp()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })

    expect(screen.getByText('Saved in Documents/Sutra Pro/Pulse')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /choose a folder of your own/i }))
    expect(screen.getByRole('textbox', { name: 'Source folder path' })).toHaveAttribute('placeholder', '~/Documents/my-project')
  })
})
