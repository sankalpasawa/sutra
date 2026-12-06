/** New project: the where chip offers two explicit choices (N07-WHERE, deck 07).
 *
 *    "A new folder in Sutra's folder"   the default; the folder `~/Documents/Sutra Pro/<name>` the server makes (team_admin.py:288-294)
 *    "A folder I already have"          the desktop folder dialog, or a typed path in a browser
 *
 *  Served path with `fetch` answered by exact `METHOD /path` keys (liveHarness): a call outside the table fails the test.
 */
import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { NewProjectScreen } from '../screens/NewProjectScreen'
import { routeFetch, type Harness } from '../test/liveHarness'
import { chooseOwnFolder, useSutraFolder } from '../test/newProjectDriver'

const MADE = { team: { id: 'pulse', name: 'Pulse', purpose: '', node_status: 'idle', functions: [] }, folder: '~/Documents/Sutra Pro/Pulse', access: 'edit' }

let net: Harness

function renderBox(): void {
  render(
    <MemoryRouter initialEntries={['/', '/new']} initialIndex={1}>
      <Routes>
        <Route path="/" element={<p>the page behind the box</p>} />
        <Route path="/new" element={<NewProjectScreen />} />
      </Routes>
    </MemoryRouter>,
  )
}

const nameBox = (): HTMLElement => screen.getByRole('textbox', { name: 'Project name' })
const chip = (): HTMLElement => screen.getByRole('button', { name: /Change where it is saved|Choose a different folder/ })
const items = (): HTMLElement[] => screen.getAllByRole('menuitemradio')

beforeEach(() => {
  net = routeFetch({ 'POST /api/teams': MADE })
})
afterEach(() => {
  const stray = net.unmatched()
  net.restore()
  delete (window as unknown as { sutraDesktop?: unknown }).sutraDesktop
  vi.unstubAllGlobals()
  expect(stray).toEqual([])
})

describe('the where chip (N07-WHERE)', () => {
  it('starts closed and names the Sutra folder without a placeholder', () => {
    renderBox()
    expect(screen.getByText('Saved in Documents/Sutra Pro, in a folder named after the project')).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent('<project name>')
    expect(chip()).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('opens a menu with exactly two choices, the first one checked, and the folder it will make', () => {
    renderBox()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.click(chip())

    expect(chip()).toHaveAttribute('aria-expanded', 'true')
    const menu = screen.getByRole('menu', { name: 'Where the work is saved' })
    expect(within(menu).getAllByRole('menuitemradio')).toHaveLength(2)
    const [made, own] = items()
    expect(made).toHaveTextContent("A new folder in Sutra's folder")
    expect(made).toHaveTextContent('Made at ~/Documents/Sutra Pro/Pulse')
    expect(made).toHaveAttribute('aria-checked', 'true')
    expect(own).toHaveTextContent('A folder I already have')
    expect(own).toHaveAttribute('aria-checked', 'false')
    expect(made).toHaveFocus()
  })

  it('says the folder is named after the project until a name is typed, and writes it with backslashes on Windows', () => {
    vi.stubGlobal('navigator', Object.create(window.navigator, { platform: { value: 'Win32', configurable: true } }))
    renderBox()
    fireEvent.click(chip())
    expect(items()[0]).toHaveTextContent('Made in Documents/Sutra Pro, named after the project')
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    expect(items()[0]).toHaveTextContent('Made at Documents\\Sutra Pro\\Pulse')
  })

  it('in a browser, which has no folder dialog, says it takes a typed path', () => {
    renderBox()
    fireEvent.click(chip())
    expect(items()[1]).toHaveTextContent('A browser has no folder dialog: you type the full path of the folder')
    fireEvent.click(items()[1])
    expect(screen.getByRole('textbox', { name: 'Source folder path' })).toBeInTheDocument()
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it("in the desktop app, takes the folder from its dialog and never offers a typed path", async () => {
    const chooseFolder = vi.fn().mockResolvedValue('~/work/from-dialog')
    ;(window as unknown as { sutraDesktop?: unknown }).sutraDesktop = { chooseFolder }
    renderBox()
    fireEvent.click(chip())
    expect(items()[1]).toHaveTextContent('For work on files that are already on this computer')
    fireEvent.click(items()[1])
    expect(chooseFolder).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('group', { name: /^Allow Sutra Pro's team to read and edit files in ~\/work\/from-dialog ?\?$/ })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Source folder path' })).not.toBeInTheDocument()
  })

  it('shows a folder of its own with its answer and a visible button, not a hover title, back to the Sutra folder', async () => {
    renderBox()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    chooseOwnFolder()
    fireEvent.change(screen.getByRole('textbox', { name: 'Source folder path' }), { target: { value: '~/work/pulse' } })
    fireEvent.click(screen.getByRole('button', { name: 'Use folder' }))
    fireEvent.click(screen.getByRole('button', { name: 'Read only' }))

    expect(screen.getByText('~/work/pulse')).toBeInTheDocument()
    const back = screen.getByRole('button', { name: "Use Sutra's folder instead" })
    expect(back).toHaveTextContent("Use Sutra's folder instead")
    expect(back).not.toHaveAttribute('title')
    expect(screen.queryByRole('button', { name: 'Remove the folder' })).not.toBeInTheDocument()

    // the way back leaves the chip on the Sutra folder, and Create sends no folder at all
    useSutraFolder()
    expect(screen.getByText('Saved in Documents/Sutra Pro/Pulse')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: "Use Sutra's folder instead" })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    expect(await screen.findByText('Project made')).toBeInTheDocument()
    expect(net.calls()).toEqual([{ method: 'POST', url: '/api/teams', body: { name: 'Pulse' } }])
  })

  it('takes the first choice from the menu while a folder of its own is set: the folder and its answer are dropped', () => {
    renderBox()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    chooseOwnFolder()
    fireEvent.change(screen.getByRole('textbox', { name: 'Source folder path' }), { target: { value: '~/work/pulse' } })
    fireEvent.click(screen.getByRole('button', { name: 'Use folder' }))
    fireEvent.click(screen.getByRole('button', { name: 'Read and edit' }))

    fireEvent.click(screen.getByRole('button', { name: 'Folder ~/work/pulse, Read and edit. Choose a different folder' }))
    expect(items()[0]).toHaveAttribute('aria-checked', 'false')
    expect(items()[1]).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(items()[0])
    expect(screen.getByText('Saved in Documents/Sutra Pro/Pulse')).toBeInTheDocument()
    expect(screen.queryByText('~/work/pulse')).not.toBeInTheDocument()
  })

  it('Escape closes the menu and gives the chip the focus, and the box stays; the arrows move between the two choices', () => {
    renderBox()
    fireEvent.click(chip())
    expect(items()[0]).toHaveFocus()
    fireEvent.keyDown(items()[0], { key: 'ArrowDown' })
    expect(items()[1]).toHaveFocus()
    fireEvent.keyDown(items()[1], { key: 'ArrowDown' })
    expect(items()[0]).toHaveFocus()
    fireEvent.keyDown(items()[0], { key: 'ArrowUp' })
    expect(items()[1]).toHaveFocus()

    fireEvent.keyDown(items()[1], { key: 'Escape' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(chip()).toHaveFocus()
    expect(screen.getByRole('dialog', { name: 'Create project' })).toBeInTheDocument()
    expect(screen.queryByText('the page behind the box')).not.toBeInTheDocument()
  })

  it('closes on a click anywhere outside it', () => {
    renderBox()
    fireEvent.click(chip())
    expect(screen.getByRole('menu')).toBeInTheDocument()
    fireEvent.mouseDown(nameBox())
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })
})
