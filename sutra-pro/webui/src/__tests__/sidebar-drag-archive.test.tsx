/** The sidebar's drag, archive, rename and Undo (deck 02): a project row is dragged onto a section, onto All projects or onto the
 *  Archived group; a project or a section is archived from its menu; a section is renamed by a double-click; every move and
 *  archive shows an Undo toast that puts the document from before back with ONE PUT.
 *
 *  The served app is stubbed with the live harness (exact method + URL; a URL not in the table is a failure). The body of every
 *  PUT /api/sections is compared whole: version 2, the sections with their `archived` flags, and `archived_teams`. Nothing here
 *  starts a run or calls a model. */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'

const dept = (id: string, name: string) => ({ id, name, purpose: '', node_status: 'idle', live_task_id: null, last_status: null, session_id: null, functions: [] })
const TEAMS = [dept('p1', 'Landing page'), dept('p2', 'Inbox agent'), dept('p3', 'Hiring plan')]
const CLIENTS = 'sec_cl0001'
const INTERNAL = 'sec_in0002'
const sec = (id: string, name: string, teams: string[], extra: Record<string, unknown> = {}) => ({ id, name, teams, collapsed: false, archived: false, ...extra })

/** What GET /api/sections answers: Clients holds p2, Internal is empty, both left open on purpose. */
const START = { version: 2, sections: [sec(CLIENTS, 'Clients', ['p2']), sec(INTERNAL, 'Internal', [])], archived_teams: [] }

let h: Harness
let store: { settled: () => Promise<void> }
let kept: object

const PLAN = { id: 'prj_0123456789ab', title: 'Launch', status: 'running', paused: false, created_at: '2026-12-01T09:00:00Z' }

async function mount(doc: object = START, entry = '/', plans: object[] = []): Promise<void> {
  h?.restore()
  kept = JSON.parse(JSON.stringify(doc))
  h = routeFetch({
    'GET /api/departments': TEAMS,
    'GET /api/needs-you': [],
    'GET /api/projects': plans,
    'GET /api/sections': () => kept,
    'PUT /api/sections': ({ body }) => {
      kept = JSON.parse(String(body)) as object
      return kept
    },
  })
  vi.resetModules()
  const { Sidebar } = await import('../components/shell/Sidebar')
  store = (await import('../hooks/useSections')).sectionsStore
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Sidebar />
    </MemoryRouter>,
  )
  await screen.findByRole('button', { name: 'All projects' })
}

const puts = (): Array<{ url: string; body: unknown }> => h.calls().filter((c) => c.method === 'PUT').map((c) => ({ url: c.url, body: c.body }))
const wire = (sections: object[], archived: string[] = []) => ({ version: 2, sections, archived_teams: archived })
const group = (name: string): HTMLElement => screen.getByRole('button', { name })
const sectionOf = (name: string): HTMLElement => group(name).closest('.sb-sec') as HTMLElement
const wrapOf = (project: string): HTMLElement => screen.getByText(project).closest('.projrow-wrap') as HTMLElement

/** The slice of DataTransfer a drag needs; jsdom has none. */
function dataTransfer() {
  const data = new Map<string, string>()
  return {
    effectAllowed: '',
    dropEffect: '',
    types: [] as string[],
    setData: (type: string, value: string) => void data.set(type, value),
    getData: (type: string) => data.get(type) ?? '',
  }
}

/** Drag a project row and hold it over `target` (no drop yet). */
function dragOver(project: string, target: Element, dt = dataTransfer()): ReturnType<typeof dataTransfer> {
  fireEvent.dragStart(wrapOf(project), { dataTransfer: dt })
  fireEvent.dragOver(target, { dataTransfer: dt })
  return dt
}
function drag(project: string, target: Element): void {
  const dt = dragOver(project, target)
  fireEvent.drop(target, { dataTransfer: dt })
}

async function openAll(): Promise<void> {
  fireEvent.click(group('All projects'))
  await screen.findByText('Landing page')
}

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})
afterEach(async () => {
  await act(() => store?.settled() ?? Promise.resolve())
  const stray = h?.unmatched() ?? []
  h?.restore()
  vi.restoreAllMocks()
  expect(stray).toEqual([])
})

describe('dragging a project row', () => {
  it('onto a section files it there with ONE PUT of the whole document, and says so with an Undo', async () => {
    await mount()
    await openAll()
    const dt = dragOver('Landing page', group('Clients'))
    expect(dt.getData('application/x-sutra-project')).toBe('p1') // the row carries its team id
    expect(sectionOf('Clients')).toHaveClass('sb-over') // the group under the pointer is marked
    fireEvent.drop(group('Clients'), { dataTransfer: dt })

    await waitFor(() => expect(puts()).toHaveLength(1))
    expect(puts()[0]).toEqual({ url: '/api/sections', body: wire([sec(CLIENTS, 'Clients', ['p2', 'p1']), sec(INTERNAL, 'Internal', [])]) })
    expect(sectionOf('Clients')).not.toHaveClass('sb-over')
    expect(await screen.findByText('Moved Landing page to Clients.')).toBeInTheDocument()
  })

  it('Undo puts the document from before back with one PUT and takes the toast away', async () => {
    await mount()
    await openAll()
    drag('Landing page', group('Clients'))
    await screen.findByText('Moved Landing page to Clients.')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))

    await waitFor(() => expect(puts()).toHaveLength(2))
    expect(puts()[1].body).toEqual(START)
    expect(screen.queryByText('Moved Landing page to Clients.')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
  })

  it('onto an empty section ("Drag projects here") files it there', async () => {
    await mount()
    await openAll()
    const zone = screen.getByText('Drag projects here')
    expect(zone).toHaveClass('sb-dropzone')
    dragOver('Landing page', zone)
    expect(sectionOf('Internal')).toHaveClass('sb-over')
    fireEvent.drop(zone, { dataTransfer: dataTransfer() }) // the id comes from the row's drag, so a bare drop carries the same one
    await waitFor(() => expect(puts()).toHaveLength(1))
    expect(puts()[0].body).toEqual(wire([sec(CLIENTS, 'Clients', ['p2']), sec(INTERNAL, 'Internal', ['p1'])]))
  })

  it('out of a section and onto All projects takes it out of every section', async () => {
    await mount()
    fireEvent.click(group('All projects'))
    await screen.findByText('Landing page')
    expect(screen.getByText('Inbox agent')).toBeInTheDocument() // Clients is open: its row is drawn
    drag('Inbox agent', group('All projects'))
    await waitFor(() => expect(puts()).toHaveLength(1))
    expect(puts()[0].body).toEqual(wire([sec(CLIENTS, 'Clients', []), sec(INTERNAL, 'Internal', [])]))
    expect(await screen.findByText('Moved Inbox agent to All projects.')).toBeInTheDocument()
  })

  it('onto the Archived group archives it: the group appears while a project is being dragged, then holds it', async () => {
    await mount()
    await openAll()
    expect(screen.queryByRole('button', { name: /^Archived/ })).not.toBeInTheDocument() // nothing archived: no group
    fireEvent.dragStart(wrapOf('Landing page'), { dataTransfer: dataTransfer() })
    const archived = await screen.findByRole('button', { name: 'Archived' })
    const dt = dataTransfer()
    fireEvent.dragOver(archived, { dataTransfer: dt })
    fireEvent.drop(archived, { dataTransfer: dt })

    await waitFor(() => expect(puts()).toHaveLength(1))
    expect(puts()[0].body).toEqual(wire([sec(CLIENTS, 'Clients', ['p2']), sec(INTERNAL, 'Internal', [])], ['p1']))
    expect(await screen.findByText('Archived Landing page.')).toBeInTheDocument()
    expect(group('Archived')).toHaveAttribute('aria-expanded', 'true') // where it went is shown
    expect(within(sectionOf('Archived')).getByText('Landing page')).toBeInTheDocument()
  })

  it('a file or a text dragged in from outside is not a project: nothing is marked and nothing is saved', async () => {
    await mount()
    await openAll()
    fireEvent.dragOver(group('Clients'), { dataTransfer: dataTransfer() })
    fireEvent.drop(group('Clients'), { dataTransfer: dataTransfer() })
    expect(sectionOf('Clients')).not.toHaveClass('sb-over')
    await act(() => store.settled())
    expect(puts()).toEqual([])
  })

  it('dropping where it already is changes nothing: no PUT, no toast', async () => {
    await mount()
    fireEvent.click(group('All projects'))
    await screen.findByText('Inbox agent')
    drag('Inbox agent', group('Clients'))
    await act(() => store.settled())
    expect(puts()).toEqual([])
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
  })

  it('a refused save shows the sentence, puts the old document back and offers no Undo', async () => {
    await mount()
    await openAll()
    h.restore()
    h = routeFetch({
      'GET /api/departments': TEAMS,
      'GET /api/needs-you': [],
      'GET /api/projects': [],
      'GET /api/sections': () => kept,
      'PUT /api/sections': () => new Response(JSON.stringify({ error: { code: 'validation', message: 'The sections were refused' } }), { status: 422, headers: { 'Content-Type': 'application/json' } }),
    })
    drag('Landing page', group('Clients'))
    expect(await screen.findByText('Sutra Pro refused that change to your sections.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
    await waitFor(() => expect(within(sectionOf('Clients')).queryByText('Landing page')).not.toBeInTheDocument())
  })
})

describe('the menu is the keyboard path', () => {
  const openMenu = async (name: string): Promise<HTMLElement> => {
    fireEvent.click(await screen.findByRole('button', { name: `More for ${name}` }))
    return screen.getByRole('menu', { name: `${name} options` })
  }

  it('"Move to section" still files the project, with the same Undo', async () => {
    await mount()
    await openAll()
    fireEvent.click(within(await openMenu('Landing page')).getByRole('menuitemradio', { name: 'Internal' }))
    await waitFor(() => expect(puts()).toHaveLength(1))
    expect(puts()[0].body).toEqual(wire([sec(CLIENTS, 'Clients', ['p2']), sec(INTERNAL, 'Internal', ['p1'])]))
    expect(await screen.findByText('Moved Landing page to Internal.')).toBeInTheDocument()
  })

  it('a row is draggable, and its link is not (the row drags, not the address)', async () => {
    await mount()
    await openAll()
    expect(wrapOf('Landing page')).toHaveAttribute('draggable', 'true')
    expect(screen.getByText('Landing page').closest('a')).toHaveAttribute('draggable', 'false')
  })

  it('Archive moves a project to the Archived group; its menu then offers Unarchive, which brings it back', async () => {
    await mount()
    await openAll()
    fireEvent.click(within(await openMenu('Landing page')).getByRole('menuitem', { name: /^Archive/ }))
    await waitFor(() => expect(puts()).toHaveLength(1))
    expect(puts()[0].body).toEqual(wire([sec(CLIENTS, 'Clients', ['p2']), sec(INTERNAL, 'Internal', [])], ['p1']))
    expect(await screen.findByText('Archived Landing page.')).toBeInTheDocument()
    expect(within(sectionOf('All projects')).queryByText('Landing page')).not.toBeInTheDocument()

    fireEvent.click(within(await openMenu('Landing page')).getByRole('menuitem', { name: /^Unarchive/ }))
    await waitFor(() => expect(puts()).toHaveLength(2))
    expect(puts()[1].body).toEqual(START)
    expect(await screen.findByText('Landing page is back in All projects.')).toBeInTheDocument()
  })
})

describe('archiving a section', () => {
  const openSectionMenu = (name: string): HTMLElement => {
    fireEvent.click(screen.getByRole('button', { name: `More for section ${name}` }))
    return screen.getByRole('menu', { name: `${name} options` })
  }

  it('says what it moves, flags the section archived with its projects, and draws it inside Archived', async () => {
    await mount()
    const menu = openSectionMenu('Clients')
    expect(within(menu).getByRole('menuitem', { name: /Archive section/ })).toHaveTextContent('Moves it and its 1 project to Archived')
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Archive section/ }))

    await waitFor(() => expect(puts()).toHaveLength(1))
    expect(puts()[0].body).toEqual(wire([sec(CLIENTS, 'Clients', ['p2'], { archived: true }), sec(INTERNAL, 'Internal', [])]))
    expect(await screen.findByText('Archived the section Clients.')).toBeInTheDocument()
    // no longer among the owner's sections: it is inside the Archived group, with its project
    const inside = within(sectionOf('Archived'))
    expect(inside.getByRole('button', { name: 'Clients' })).toHaveAttribute('aria-expanded', 'false') // closed, like every group
    expect(screen.queryByText('Inbox agent')).not.toBeInTheDocument()
    fireEvent.click(inside.getByRole('button', { name: 'Clients' }))
    expect(await inside.findByText('Inbox agent')).toBeInTheDocument()
  })

  it('an archived section offers Unarchive section (and no Rename), and Undo takes the archive back', async () => {
    await mount(wire([sec(CLIENTS, 'Clients', ['p2'], { archived: true }), sec(INTERNAL, 'Internal', [])]))
    fireEvent.click(group('Archived'))
    const menu = openSectionMenu('Clients')
    expect(within(menu).queryByRole('menuitem', { name: 'Rename' })).not.toBeInTheDocument()
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Unarchive section/ }))
    await waitFor(() => expect(puts()).toHaveLength(1))
    expect(puts()[0].body).toEqual(START)

    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(puts()).toHaveLength(2))
    expect(puts()[1].body).toEqual(wire([sec(CLIENTS, 'Clients', ['p2'], { archived: true }), sec(INTERNAL, 'Internal', [])]))
  })

  it('the Archived group is closed until the owner opens it, and is last in the list', async () => {
    await mount(wire([sec(CLIENTS, 'Clients', ['p2'])], ['p3']), '/', [PLAN])
    const archived = await screen.findByRole('button', { name: 'Archived' })
    expect(archived).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Hiring plan')).not.toBeInTheDocument()
    const order = [...document.querySelectorAll('.sb-projects > .sb-sec')].map((g) => g.querySelector('.sb-secname')?.textContent)
    expect(order).toEqual(['Clients', 'All projects', 'Multi-team plans', 'Archived'])
    fireEvent.click(archived)
    expect(await screen.findByText('Hiring plan')).toBeInTheDocument()
  })

  it('opening a project that is archived opens only the Archived group, and saves nothing', async () => {
    await mount(wire([sec(CLIENTS, 'Clients', ['p2'])], ['p3']), '/team/p3')
    await waitFor(() => expect(group('Archived')).toHaveAttribute('aria-expanded', 'true'))
    expect(group('All projects')).toHaveAttribute('aria-expanded', 'false')
    await act(() => store.settled())
    expect(puts()).toEqual([])
  })
})

describe('double-click a section name to rename it', () => {
  const rename = (value: string, how: 'enter' | 'escape' | 'blur' = 'enter'): void => {
    const box = screen.getByRole('textbox', { name: 'New name for Clients' })
    fireEvent.change(box, { target: { value } })
    if (how === 'enter') fireEvent.submit(box.closest('form') as HTMLFormElement)
    else if (how === 'escape') fireEvent.keyDown(box, { key: 'Escape' })
  }

  it('opens the name box on the name; Enter saves it with ONE PUT', async () => {
    await mount()
    fireEvent.doubleClick(group('Clients'))
    expect(screen.getByRole('textbox', { name: 'New name for Clients' })).toHaveValue('Clients')
    rename('Customers')
    await waitFor(() => expect(puts()).toHaveLength(1))
    expect(puts()[0].body).toEqual(wire([sec(CLIENTS, 'Customers', ['p2']), sec(INTERNAL, 'Internal', [])]))
    expect(await screen.findByRole('button', { name: 'Customers' })).toBeInTheDocument()
  })

  it('Escape keeps the old name and saves nothing', async () => {
    await mount()
    fireEvent.doubleClick(group('Clients'))
    rename('Customers', 'escape')
    expect(await screen.findByRole('button', { name: 'Clients' })).toBeInTheDocument()
    await act(() => store.settled())
    expect(puts()).toEqual([])
  })

  it('an empty name keeps the old one and saves nothing', async () => {
    await mount()
    fireEvent.doubleClick(group('Clients'))
    rename('   ')
    expect(await screen.findByRole('button', { name: 'Clients' })).toBeInTheDocument()
    await act(() => store.settled())
    expect(puts()).toEqual([])
    expect(screen.queryByRole('alert')).not.toBeInTheDocument() // dropped quietly, not refused with a sentence
  })

  it('the two clicks of the double-click fold and unfold the section, so it ends as it was', async () => {
    await mount()
    expect(group('Clients')).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(group('Clients'))
    fireEvent.click(group('Clients'))
    fireEvent.doubleClick(group('Clients'))
    expect(screen.getByRole('textbox', { name: 'New name for Clients' })).toBeInTheDocument()
    rename('Clients', 'escape')
    expect(await screen.findByRole('button', { name: 'Clients' })).toHaveAttribute('aria-expanded', 'true')
    await act(() => store.settled())
    expect((kept as { sections: Array<{ collapsed: boolean }> }).sections[0].collapsed).toBe(false)
  })

  it('an archived section cannot be renamed by a double-click', async () => {
    await mount(wire([sec(CLIENTS, 'Clients', ['p2'], { archived: true })]))
    fireEvent.click(group('Archived'))
    fireEvent.doubleClick(group('Clients'))
    expect(screen.queryByRole('textbox', { name: 'New name for Clients' })).not.toBeInTheDocument()
  })
})
