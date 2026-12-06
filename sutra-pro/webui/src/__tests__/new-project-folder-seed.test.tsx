import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { NewProjectScreen } from '../screens/NewProjectScreen'
import { newFolderRoute } from '../screens/start/folderDrop'
import { routeFetch, type Harness } from '../test/liveHarness'

/** N09-FLOW: the New project page that a folder dropped on Start opens (`/new?folder=&name=&files=`). The page reads those once: the
 *  project is named for the folder and lives in it, a summary line says what the folder is, the brief box asks what to do with it, and
 *  the trust question is still the owner's to answer. Create writes only what the owner confirms (exact body below). */

const MADE = { team: { id: 'cafe-site', name: 'cafe-site', purpose: '', node_status: 'idle', functions: [] }, folder: '/Users/me/cafe-site', access: 'edit' }
const DROPPED = '/new?folder=%2FUsers%2Fme%2Fcafe-site&name=cafe-site&files=24'

let net: Harness
beforeEach(() => {
  net = routeFetch({
    'GET /api/engine/settings': { output_types: [], effective: { usd_budget: 20 } },
    'POST /api/teams': MADE,
  })
})
afterEach(() => {
  const stray = net.unmatched()
  net.restore()
  expect(stray).toEqual([])
})

const open = (entry: string): void => {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <NewProjectScreen />
    </MemoryRouter>,
  )
}
const nameBox = (): HTMLElement => screen.getByRole('textbox', { name: 'Project name' })
const briefBox = (): HTMLElement => screen.getByRole('textbox', { name: 'What should we make first?' })

describe('New project, opened for a dropped folder', () => {
  it('names the project for the folder, summarises it, and asks about the files in it', () => {
    open(DROPPED)
    expect(nameBox()).toHaveValue('cafe-site')
    expect(screen.getByText('cafe-site · 24 files')).toHaveAttribute('role', 'status')
    const question = screen.getByRole('group', { name: /^Allow Sutra Pro's team to read and edit files in \/Users\/me\/cafe-site ?\?$/ })
    expect(question.querySelector('code')).toHaveTextContent('/Users/me/cafe-site')
    expect(briefBox()).toHaveAttribute('placeholder', 'What should we do with what is in this folder?')
    expect(screen.getByRole('button', { name: 'Create project' })).toBeDisabled() // waits for the answer to the trust question
    expect(net.calls().filter((c) => c.method !== 'GET')).toEqual([])
  })

  it('says only the name when the drop could not count the files', () => {
    open('/new?folder=%2FUsers%2Fme%2Fcafe-site&name=cafe-site')
    expect(screen.getByText('cafe-site')).toHaveAttribute('role', 'status')
    expect(screen.queryByText(/ · \d+ files?$/)).toBeNull()
  })

  it('creates the project in that folder with the answer the owner gives, and nothing before it', async () => {
    open(DROPPED)
    fireEvent.click(screen.getByRole('button', { name: 'Read only' }))
    expect(screen.getByRole('button', { name: 'Folder /Users/me/cafe-site, Read only. Choose a different folder' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    await waitFor(() => expect(net.calls().filter((c) => c.method === 'POST')).toEqual([{ method: 'POST', url: '/api/teams', body: { name: 'cafe-site', folder: '/Users/me/cafe-site', access: 'read' } }]))
  })

  it('reads the address once: a name the owner changes stays theirs, and removing the folder drops its summary and its wording', () => {
    open(DROPPED)
    fireEvent.change(nameBox(), { target: { value: 'Café' } })
    expect(nameBox()).toHaveValue('Café')
    fireEvent.click(within(screen.getByRole('group', { name: /Allow Sutra Pro's team/ })).getByRole('button', { name: 'Cancel' })) // the trust question's own Cancel drops the folder
    expect(screen.queryByText('cafe-site · 24 files')).toBeNull()
    expect(briefBox()).toHaveAttribute('placeholder', 'What should we make first? (optional)')
    expect(nameBox()).toHaveValue('Café')
  })

  it('does not follow the address afterwards: the same page opened on another folder keeps the first', () => {
    function Elsewhere(): JSX.Element {
      const go = useNavigate()
      return (
        <button type="button" onClick={() => go('/new?folder=%2FUsers%2Fme%2Fother&name=other&files=9')}>
          another address
        </button>
      )
    }
    render(
      <MemoryRouter initialEntries={[DROPPED]}>
        <NewProjectScreen />
        <Elsewhere />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'another address' }))
    expect(nameBox()).toHaveValue('cafe-site')
    expect(screen.getByText('cafe-site · 24 files')).toBeInTheDocument()
    expect(screen.queryByText('other · 9 files')).toBeNull()
  })

  it('opens plain, as before, with no folder in the address or a blank one', () => {
    open('/new')
    expect(nameBox()).toHaveValue('')
    expect(briefBox()).toHaveAttribute('placeholder', 'What should we make first? (optional)')
    expect(screen.queryByRole('group', { name: /Allow Sutra Pro's team/ })).toBeNull()
  })

  it('opens for exactly the address Start builds, whatever the path holds', () => {
    open(newFolderRoute('/Users/me/My Café & Co', 3))
    expect(nameBox()).toHaveValue('My Café & Co')
    expect(screen.getByText('My Café & Co · 3 files')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: /files in \/Users\/me\/My Café & Co ?\?$/ })).toBeInTheDocument()
  })
})
