import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'

// the served app: the per-project "..." menu is wired to the teams API (rename/delete) and the sections store (move)
vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())

const team = (id: string, name: string, node_status: string) => ({ id, name, purpose: '', node_status, live_task_id: null, last_status: null, session_id: null, functions: [] })
const DEPARTMENTS = [team('gmail-slack', 'Gmail to Slack digest agent', 'running'), team('onboarding', 'Onboarding flow spec', 'idle')]
const DOC = { version: 1, sections: [{ id: 'sec_ab12cd', name: 'People & HR', teams: [], collapsed: true }] }

let h: Harness
let settled: () => Promise<void>

/** The served sidebar on a fresh module graph, with "All projects" open (the rows live there). */
async function renderSidebar(): Promise<void> {
  h = routeFetch({
    'GET /api/departments': DEPARTMENTS,
    'GET /api/needs-you': [],
    'GET /api/sections': DOC,
    'PUT /api/sections': ({ body }) => JSON.parse(String(body)) as object,
    'GET /api/projects': [],
  })
  vi.resetModules()
  const { Sidebar } = await import('../components/shell/Sidebar')
  settled = (await import('../hooks/useSections')).sectionsStore.settled
  render(
    <MemoryRouter>
      <Sidebar />
    </MemoryRouter>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'All projects' }))
}

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})
afterEach(async () => {
  await act(() => settled())
  h.restore()
  vi.restoreAllMocks()
})

const PROJECT = 'Gmail to Slack digest agent'

async function openMenu(name = PROJECT): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole('button', { name: `More for ${name}` }))
  return screen.getByRole('menu', { name: `${name} options` })
}

describe('the per-project "..." menu', () => {
  it('offers Open, Rename, Move to section and Delete', async () => {
    await renderSidebar()
    const menu = await openMenu()
    expect(within(menu).getByRole('menuitem', { name: 'Open' })).toBeInTheDocument()
    expect(within(menu).getByRole('menuitem', { name: 'Rename' })).toBeInTheDocument()
    expect(within(menu).getByText('Move to section')).toBeInTheDocument()
    expect(within(menu).getByRole('menuitemradio', { name: 'People & HR' })).toBeInTheDocument()
    expect(within(menu).getByRole('menuitem', { name: /Delete/ })).toBeInTheDocument()
    // not in any section yet, so no "No section" choice
    expect(within(menu).queryByRole('menuitem', { name: 'No section' })).not.toBeInTheDocument()
  })

  it('Rename opens an inline name box for the project', async () => {
    await renderSidebar()
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Rename' }))
    expect(screen.getByRole('textbox', { name: `New name for ${PROJECT}` })).toHaveValue(PROJECT)
  })

  it('Move to a section files the project there (the menu then offers "No section")', async () => {
    await renderSidebar()
    fireEvent.click(within(await openMenu()).getByRole('menuitemradio', { name: 'People & HR' }))
    // the section it went into opens; its row has its own menu, which now offers to take it back to All projects
    const again = await openMenu()
    expect(within(again).getByRole('menuitem', { name: 'No section' })).toBeInTheDocument()
    expect(within(again).getByRole('menuitemradio', { name: 'People & HR' })).toHaveAttribute('aria-checked', 'true')
  })

  it('Delete asks the owner first, with a question that says the runs and files stay', async () => {
    await renderSidebar()
    // an idle project can be deleted; a running one has Delete disabled ("Working. Stop it first.")
    const idle = 'Onboarding flow spec'
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const menu = await openMenu(idle)
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Delete/ }))
    expect(confirm).toHaveBeenCalledWith(`Delete ${idle}? It leaves the sidebar. Its runs and files stay on disk.`)
    // the owner said no, so the project is still there and nothing was sent
    expect(screen.getByText(idle)).toBeInTheDocument()
    expect(h.calls().filter((c) => c.method === 'DELETE')).toEqual([])
  })

  it('a running project cannot be deleted (Delete is disabled)', async () => {
    await renderSidebar()
    // PROJECT (Gmail to Slack digest agent) is running
    expect(within(await openMenu()).getByRole('menuitem', { name: /Delete/ })).toBeDisabled()
  })
})
