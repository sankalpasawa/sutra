import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Sidebar } from '../components/shell/Sidebar'
import { StartScreen } from '../screens/StartScreen'
import { sectionsStore } from '../hooks/useSections'
import { routeFetch, type Harness, type FetchInit } from '../test/liveHarness'
import { tableFor } from '../test/liveFixtures'

// the served app, `fetch` answered by exact `METHOD /path?query` keys: a read or write outside the table fails the test (afterEach)
vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())

/** The sidebar on the sections document the server holds (one section, "People & HR", folded shut, no team in it) and no team;
 *  the find box and the team rows are proven in sidebar-teams.test.tsx. PUT /api/sections is answered with the document it was
 *  sent, as the server does. */
const SECTIONS = { version: 1, sections: [{ id: 'sec_hr0001', name: 'People & HR', teams: [], collapsed: true }] }
let net: Harness
let held: unknown

/** Renders the sidebar and waits for the sections the server holds (the first read answers after the first paint). */
async function renderSidebar(withStart = false): Promise<void> {
  render(
    <MemoryRouter>
      <Sidebar />
      {withStart && <StartScreen />}
    </MemoryRouter>,
  )
  await screen.findByRole('button', { name: 'People & HR' })
}

// framer-motion measures a fold's `height: auto` and puts the scroll back; jsdom has no scrollTo
beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  held = JSON.parse(JSON.stringify(SECTIONS))
  net = routeFetch({
    'GET /api/departments': [],
    'GET /api/projects': [],
    'GET /api/needs-you': [],
    // what the Start screen (rendered beside the sidebar in the first test) reads once
    ...tableFor(['/api/ops/welcome', '/api/engine/settings', '/api/chats/cs_org', '/api/chats/cs_org/messages?after=0&limit=200']),
    'GET /api/sections': () => held as object,
    'PUT /api/sections': (init: FetchInit) => {
      held = JSON.parse(String(init.body))
      return held as object
    },
  })
})
afterEach(async () => {
  await sectionsStore.settled()
  const stray = net.unmatched()
  net.restore()
  vi.restoreAllMocks()
  expect(stray).toEqual([])
})

const findBox = (): HTMLElement => screen.getByRole('searchbox', { name: 'Find a project' })
const submit = (box: HTMLElement): void => {
  const form = box.closest('form')
  if (!form) throw new Error('the name box has no form')
  fireEvent.submit(form)
}

describe('Sidebar sections', () => {
  it('names a new section, shows it (focused) and the Start screen offers it too', async () => {
    await renderSidebar(true)
    fireEvent.change(findBox(), { target: { value: 'zzz' } })
    fireEvent.click(screen.getByRole('button', { name: 'New section' }))
    const box = screen.getByRole('textbox', { name: 'Name of the new section' })
    expect(box).toHaveFocus()
    fireEvent.change(box, { target: { value: '  Clients ' } })
    submit(box)

    const head = await screen.findByRole('button', { name: 'Clients' })
    expect(head).toHaveAttribute('aria-expanded', 'false') // a new section starts folded shut, like every group
    await waitFor(() => expect(head).toHaveFocus())
    expect(findBox()).toHaveValue('') // an old search never hides the new section
    expect(screen.queryByRole('textbox', { name: 'Name of the new section' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByTitle('Where this project lives'))
    const menu = screen.getByRole('menu', { name: /where this project lives/i })
    expect(within(menu).getByRole('menuitemradio', { name: 'Clients' })).toBeInTheDocument()

    // the whole document went to the server, once: the old section and the new one
    await sectionsStore.settled()
    const put = net.calls().filter((c) => c.method === 'PUT')
    expect(put.map((c) => c.url)).toEqual(['/api/sections'])
    expect((put[0].body as { sections: { name: string }[] }).sections.map((x) => x.name)).toEqual(['People & HR', 'Clients'])
  })

  it('drops the name on Escape, makes nothing from an empty name, and + closes an open box', async () => {
    await renderSidebar()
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

  it('opens a section (folded shut at first) and folds it shut again', async () => {
    await renderSidebar()
    expect(screen.getByRole('button', { name: 'People & HR' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('No projects in this section.')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'People & HR' }))
    expect(screen.getByRole('button', { name: 'People & HR' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('No projects in this section.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'People & HR' }))
    expect(screen.getByRole('button', { name: 'People & HR' })).toHaveAttribute('aria-expanded', 'false')
    await waitFor(() => expect(screen.queryByText('No projects in this section.')).not.toBeInTheDocument())
  })

  it('renames and deletes a section from its menu', async () => {
    await renderSidebar()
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

  it('closes the menu on Escape and goes back to its button; arrows move between the items', async () => {
    await renderSidebar()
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
