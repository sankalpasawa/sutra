import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { NewProjectScreen } from '../screens/NewProjectScreen'

function renderScreen(): ReturnType<typeof render> {
  return render(
    <MemoryRouter>
      <NewProjectScreen />
    </MemoryRouter>,
  )
}

const nameBox = (): HTMLElement => screen.getByRole('textbox', { name: 'Project name' })
const briefBox = (): HTMLElement => screen.getByRole('textbox', { name: 'What should we make first?' })

describe('NewProjectScreen (vite dev / tests: no backend)', () => {
  afterEach(() => {
    delete (window as unknown as { sutraDesktop?: unknown }).sutraDesktop
    vi.unstubAllGlobals()
  })

  it('keeps Create disabled until the project has a name, and says where its work is saved', () => {
    renderScreen()
    const create = screen.getByRole('button', { name: 'Create project' })
    expect(create).toBeDisabled()
    expect(screen.getByText('Saved in Documents/Sutra Pro/<project name>')).toBeInTheDocument()

    fireEvent.change(nameBox(), { target: { value: '   ' } })
    expect(create).toBeDisabled()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    expect(create).toBeEnabled()
    expect(screen.getByText('Saved in Documents/Sutra Pro/Pulse')).toBeInTheDocument()
  })

  it('asks what the team may do in a typed folder; Cancel drops the folder', () => {
    renderScreen()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.click(screen.getByRole('button', { name: /choose a folder of your own/i }))
    const path = screen.getByRole('textbox', { name: 'Source folder path' })
    expect(screen.getByRole('button', { name: 'Create project' })).toBeDisabled() // the path is not confirmed yet
    fireEvent.change(path, { target: { value: '~/work/pulse' } })
    fireEvent.click(screen.getByRole('button', { name: 'Use folder' }))

    // (jsdom's name computation puts a space around the inline <code>; the visible words are checked exactly)
    const question = screen.getByRole('group', { name: /^Allow Sutra Pro's team to read and edit files in ~\/work\/pulse ?\?$/ })
    expect(question.querySelector('p')).toHaveTextContent(/^Allow Sutra Pro's team to read and edit files in ~\/work\/pulse\?$/)
    expect(screen.getByRole('button', { name: 'Read and edit' })).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Create project' })).toBeDisabled() // waits for the answer

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('group', { name: /Allow Sutra Pro's team/ })).not.toBeInTheDocument()
    expect(screen.getByText('Saved in Documents/Sutra Pro/Pulse')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create project' })).toBeEnabled()
  })

  it('keeps the answer beside the folder, and the folder can be removed', () => {
    renderScreen()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.click(screen.getByRole('button', { name: /choose a folder of your own/i }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Source folder path' }), { target: { value: '~/work/pulse' } })
    fireEvent.click(screen.getByRole('button', { name: 'Use folder' }))
    fireEvent.click(screen.getByRole('button', { name: 'Read only' }))

    expect(screen.getByRole('button', { name: 'Folder ~/work/pulse, Read only. Choose a different folder' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create project' })).toBeEnabled()

    fireEvent.click(screen.getByRole('button', { name: 'Remove the folder' }))
    expect(screen.getByText('Saved in Documents/Sutra Pro/Pulse')).toBeInTheDocument()
  })

  it("uses the desktop app's folder dialog when there is one", async () => {
    const chooseFolder = vi.fn().mockResolvedValue('~/work/from-dialog')
    ;(window as unknown as { sutraDesktop?: unknown }).sutraDesktop = { chooseFolder }
    renderScreen()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.click(screen.getByRole('button', { name: /choose a folder of your own/i }))
    expect(chooseFolder).toHaveBeenCalledTimes(1)
    const question = await screen.findByRole('group', { name: /^Allow Sutra Pro's team to read and edit files in ~\/work\/from-dialog ?\?$/ })
    expect(question.querySelector('p')).toHaveTextContent(/^Allow Sutra Pro's team to read and edit files in ~\/work\/from-dialog\?$/)
    expect(screen.queryByRole('textbox', { name: 'Source folder path' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Read and edit' }))
    expect(screen.getByRole('button', { name: /Folder ~\/work\/from-dialog, Read and edit/ })).toBeInTheDocument()
  })

  it('shows no credits anywhere (D423): the first request goes with the default budget', () => {
    renderScreen()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.change(briefBox(), { target: { value: 'A landing page' } })
    expect(screen.getByRole('button', { name: 'Create and start' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: /^Budget/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: /credits/i })).not.toBeInTheDocument()
    expect(document.body).not.toHaveTextContent(/credit/i)
  })

  it('marks a file that cannot go and says why', () => {
    const { container } = renderScreen()
    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File([], 'empty.txt'), new File(['# Brief'], 'brief.md')] } })
    expect(screen.getByText('Not added: empty.txt. That file is empty.')).toBeInTheDocument()
    expect(screen.getByText('empty.txt').closest('.file-chip')).toHaveClass('npf-chip-bad')
    expect(screen.getByText('brief.md').closest('.file-chip')).not.toHaveClass('npf-chip-bad')
    fireEvent.click(screen.getByRole('button', { name: 'Remove empty.txt' }))
    expect(screen.queryByText(/Not added/)).not.toBeInTheDocument()
  })

  it('shows the made project at once and opens no connection', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    renderScreen()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.change(briefBox(), { target: { value: 'A landing page' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))

    expect(screen.getByRole('heading', { name: 'Pulse', level: 1 })).toBeInTheDocument()
    expect(screen.getByText('Project made')).toBeInTheDocument()
    expect(screen.getByText(/Your first request is with the team\./)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open the project' })).toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'New project' }))
    expect(nameBox()).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Create project' })).toBeDisabled()
  })
})
