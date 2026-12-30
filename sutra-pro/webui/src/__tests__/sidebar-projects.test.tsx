/** The owner's projects in the sidebar: sections, the menus, dragging, the archive with its Undo, and the writes to the server. The body of every
 *  PUT /api/sections is compared whole. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { CLIENTS, INTERNAL, START, TEAMS, dept, mountSidebar, refuse, sec, wire } from '../test/sidebarKit'
import type { Server } from '../test/sidebarKit'

const SITE = 'prj_0a1b2c3d4e5f'
let s: Server
const mount = async (o: Parameters<typeof mountSidebar>[0] = {}): Promise<void> => void (s = await mountSidebar(o))
const head = (name: string): HTMLElement => screen.getByRole('button', { name })
const group = (name: string): HTMLElement => head(name).closest('.sb-sec') as HTMLElement
const row = (name: string): HTMLElement => screen.getByText(name).closest('.sb-line') as HTMLElement
const menu = (name: string): HTMLElement => {
  fireEvent.click(screen.getByRole('button', { name: `More for ${name}` }))
  return screen.getByRole('menu')
}
const item = (name: string | RegExp): HTMLElement => screen.getByRole('menuitem', { name })
const names = (box: HTMLElement): string[] => [...box.querySelectorAll('.projrow .label')].map((n) => n.textContent ?? '')

function dataTransfer() {
  const data = new Map<string, string>()
  return { effectAllowed: '', dropEffect: '', types: [] as string[], setData: (t: string, v: string) => void data.set(t, v), getData: (t: string) => data.get(t) ?? '' }
}
function drag(project: string, target: () => Element, drop = true): void {
  const dataTransferred = { dataTransfer: dataTransfer() }
  fireEvent.dragStart(row(project), dataTransferred)
  fireEvent.dragOver(target(), dataTransferred)
  if (drop) fireEvent.drop(target(), dataTransferred)
}

beforeEach(() => localStorage.clear())
afterEach(async () => {
  await act(() => s.settled())
  const stray = s.h.unmatched()
  cleanup()
  s.h.restore()
  expect(stray).toEqual([])
})

describe('the list', () => {
  it('shows every section with its projects, then the rest, open, each with its count and its page', async () => {
    await mount()
    expect(names(group('Clients'))).toEqual(['Inbox agent'])
    expect(within(group('Internal')).getByText('Drag projects here')).toBeInTheDocument()
    expect(names(group('No section'))).toEqual(['Hiring plan', 'Landing page'])
    expect(within(group('No section')).getByLabelText('2 projects')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Inbox agent/ })).toHaveAttribute('href', '/team/p2')
  })

  it('shows every one of 45 projects, with no cap', async () => {
    await mount({ doc: wire([]), rows: Array.from({ length: 45 }, (_, i) => dept(`t${i}`, `Project ${i}`)) })
    expect(names(group('Projects'))).toHaveLength(45)
  })

  it('shows a project of several teams first in No section, with its state, on its own page', async () => {
    await mount({ plans: [{ id: 'prj_0a1b2c3d4e5f', title: 'Website', status: 'awaiting_approval', paused: false }] })
    expect(names(group('No section'))).toEqual(['Website', 'Hiring plan', 'Landing page'])
    const link = screen.getByRole('link', { name: /Website/ })
    expect(link).toHaveAttribute('href', '/project/prj_0a1b2c3d4e5f')
    expect(link).toHaveAttribute('title', 'Website: Needs your answer')
    expect(screen.queryByRole('button', { name: 'More for Website' })).not.toBeInTheDocument() // the server can neither rename nor file one
  })

  it('keeps every plan that works or waits, and only the five newest that ended', async () => {
    const plan = (i: number, status: string, paused = false) => ({ id: `prj_${String(i).padStart(12, '0')}`, title: `Plan ${i}`, status, paused, teams: 2, waiting: 0 })
    await mount({ plans: [...Array.from({ length: 7 }, (_, i) => plan(i, 'done')), plan(7, 'running'), plan(8, 'running', true)] })
    expect(names(group('No section')).filter((n) => n.startsWith('Plan'))).toEqual(['Plan 0', 'Plan 1', 'Plan 2', 'Plan 3', 'Plan 4', 'Plan 7', 'Plan 8'])
    expect(screen.getByRole('link', { name: /Plan 8/ })).toHaveAttribute('title', 'Plan 8: Paused')
  })

  it('leaves out a plan that ended without giving work to several teams: it has nothing to show, or its one team stands there', async () => {
    const plan = (title: string, status: string, teams: number) => ({ id: `prj_${title.toLowerCase().padEnd(12, '0')}`, title, status, paused: false, teams, waiting: 0 })
    await mount({ plans: [plan('Unplanned', 'stopped', 0), plan('Single', 'done', 1), plan('Fresh', 'planning', 0)] })
    expect(names(group('No section'))).toEqual(['Fresh', 'Hiring plan', 'Landing page'])
  })

  it('a project in which a question waits says so, and says how it stands again once it is answered', async () => {
    let waiting = 1
    await mount({ over: { 'GET /api/projects': () => [{ id: SITE, title: 'Website', status: 'running', paused: false, teams: 2, waiting }] } })
    await waitFor(() => expect(screen.getByRole('link', { name: /Website/ })).toHaveAttribute('title', 'Website: Needs your answer'))
    waiting = 0
    act(() => s.h.emit('needs_you.changed', {}))
    await waitFor(() => expect(screen.getByRole('link', { name: /Website/ })).toHaveAttribute('title', 'Website: Being made'))
  })

  it('a team that waits for a permission of its project needs you too, and the other teams do not', async () => {
    await mount({ over: { 'GET /api/needs-you': [{ dept_id: null, approval: { depts: ['p1'] } }] } })
    await waitFor(() => expect(screen.getByRole('link', { name: /Landing page/ })).toHaveAttribute('title', 'Landing page: Needs your answer'))
    expect(screen.getByRole('link', { name: /Hiring plan/ })).toHaveAttribute('title', 'Hiring plan: Not started yet')
  })

  describe('the teams of a project of several teams', () => {
    const site = (over: object = {}) => ({ id: SITE, title: 'Website', status: 'running', paused: false, teams: 3, waiting: 0, ...over })
    const rows = TEAMS.map((t) => ({ ...t, project_id: SITE }))

    it('stand inside of it, and one that you filed stays where you put it; the counts and the strip agree', async () => {
      await mount({ ready: false, rows, plans: [site()] })
      await screen.findByText('Website')
      expect(names(group('No section'))).toEqual(['Website'])
      expect(within(group('No section')).getByLabelText('1 project')).toBeInTheDocument()
      expect(names(group('Clients'))).toEqual(['Inbox agent'])
    })

    it('light its row while the page of one of them is open', async () => {
      await mount({ ready: false, rows, plans: [site()], at: '/team/p1' })
      await waitFor(() => expect(screen.getByRole('link', { name: /Website/ })).toHaveClass('active'))
      expect(names(group('No section'))).toEqual(['Website'])
    })

    it('stand on their own again once the project has no row, and when the projects cannot be read', async () => {
      const gone = Array.from({ length: 5 }, (_, i) => site({ id: `prj_00000000000${i}`, title: `Plan ${i}`, status: 'done' }))
      await mount({ rows, plans: [...gone, site({ status: 'done' })] })
      expect(names(group('No section')).slice(5)).toEqual(['Hiring plan', 'Landing page'])
      cleanup()
      s.h.restore()
      await mount({ rows, over: { 'GET /api/projects': refuse(500, 'no') } })
      expect(names(group('No section'))).toEqual(['Hiring plan', 'Landing page'])
    })

    it('are found by their name in Find, which lists the project and not them before you type', async () => {
      await mount({ ready: false, rows, plans: [site()], over: { 'GET /api/limits': refuse(500, 'no'), 'GET /api/results': [], 'GET /api/find?q=Landing': { teams: [], messages: [] }, 'GET /api/vault/search?q=Landing&offset=0&limit=6': { documents: [] } } })
      await screen.findByText('Website')
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
      const list = within(screen.getByRole('dialog', { name: 'Find' })).getByRole('group', { name: 'Projects' })
      expect(within(list).getAllByRole('option').map((o) => o.textContent)).toEqual([expect.stringContaining('Inbox agent'), expect.stringContaining('Website')])
      fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Landing' } })
      expect(screen.getByRole('option', { name: /Landing page/ })).toBeInTheDocument()
      expect(await screen.findByText('1 found')).toBeInTheDocument()
    })
  })

  it('says that projects come here when there is none', async () => {
    await mount({ rows: [], doc: wire([]) })
    expect(screen.getByText('Your projects come here.')).toBeInTheDocument()
  })

  it('says when the projects or the sections could not be read, and Try again reads them', async () => {
    let down = true
    await mount({ ready: false, over: { 'GET /api/sections': () => (down ? refuse(500, 'no')() : START) } })
    expect(await screen.findByText(/Your sections could not be loaded/)).toBeInTheDocument()
    down = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('button', { name: 'Clients' })).toBeInTheDocument()
    expect(s.puts()).toEqual([])
  })

  it('folds a section and keeps that; the page that is open shows its section without a save', async () => {
    await mount({ doc: wire([sec(CLIENTS, 'Clients', ['p2'], { collapsed: true })]), at: '/team/p2' })
    await waitFor(() => expect(head('Clients')).toHaveAttribute('aria-expanded', 'true'))
    expect(s.puts()).toEqual([])
    fireEvent.click(head('Clients')) // it was opened for this visit only
    expect(head('Clients')).toHaveAttribute('aria-expanded', 'false')
    expect(s.puts()).toEqual([])
    fireEvent.click(head('Clients'))
    await waitFor(() => expect(s.puts()).toEqual([wire([sec(CLIENTS, 'Clients', ['p2'])])]))
  })
})

describe('the menu of a project', () => {
  it('opens beside the row, with Open, Rename, Move, Archive and Delete; Escape gives the focus back', async () => {
    await mount()
    const box = menu('Landing page')
    expect(box.parentElement).toBe(document.body) // no row of the list can lie over it
    expect(within(box).getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Open', 'RenameF2', 'Move to a section', 'Archive', 'Delete…'])
    fireEvent.keyDown(item('Open'), { key: 'Escape' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'More for Landing page' })).toHaveFocus()
  })

  it('moves it to a section and to a new one, by keyboard too', async () => {
    await mount()
    menu('Landing page')
    item('Move to a section').focus()
    fireEvent.keyDown(item('Move to a section'), { key: 'ArrowRight' })
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Internal' }))
    await waitFor(() => expect(s.puts()).toEqual([wire([sec(CLIENTS, 'Clients', ['p2']), sec(INTERNAL, 'Internal', ['p1'])])]))
    expect(screen.getByRole('status')).toHaveTextContent('Landing page is in Internal.')

    menu('Hiring plan')
    fireEvent.click(item('Move to a section'))
    fireEvent.click(item('New section…'))
    const box = screen.getByRole('textbox', { name: 'Name of the new section' })
    expect(box).toHaveFocus()
    fireEvent.change(box, { target: { value: 'People' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    await waitFor(() => expect(names(group('People'))).toEqual(['Hiring plan']))
  })

  it('renames it with the token of the page and reads the list again', async () => {
    await mount({ over: { 'PATCH /api/teams/p1': ({ body }) => ((s.rows = [dept('p1', JSON.parse(String(body)).name), ...TEAMS.slice(1)]), s.rows[0]) } })
    menu('Landing page')
    fireEvent.click(item(/Rename/))
    const box = screen.getByRole('textbox', { name: 'New name for Landing page' })
    expect(box).toHaveValue('Landing page')
    fireEvent.change(box, { target: { value: '  Front   page ' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(await screen.findByText('Front page')).toBeInTheDocument()
    expect(s.h.calls().find((c) => c.method === 'PATCH')?.body).toEqual({ name: 'Front page' })
  })

  it('F2 on a row opens the box; Escape, the same name and an empty one send nothing', async () => {
    await mount()
    for (const [value, key] of [['Other', 'Escape'], ['Landing page', 'Enter'], ['  ', 'Enter']] as const) {
      fireEvent.keyDown(screen.getByRole('link', { name: /Landing page/ }), { key: 'F2' })
      const box = screen.getByRole('textbox', { name: 'New name for Landing page' })
      fireEvent.change(box, { target: { value } })
      fireEvent.keyDown(box, { key })
      expect(screen.getByText('Landing page')).toBeInTheDocument()
    }
    expect(s.writes()).toEqual([])
  })

  it('gives the keyboard back to the row: after Escape, and after a name was kept', async () => {
    await mount({ over: { 'PATCH /api/teams/p1': ({ body }) => ((s.rows = [dept('p1', JSON.parse(String(body)).name), ...TEAMS.slice(1)]), s.rows[0]) } })
    const link = (name: RegExp): HTMLElement => screen.getByRole('link', { name })
    fireEvent.keyDown(link(/Landing page/), { key: 'F2' })
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' })
    expect(link(/Landing page/)).toHaveFocus()
    fireEvent.keyDown(link(/Landing page/), { key: 'F2' })
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Front page' } })
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' })
    await waitFor(() => expect(link(/Front page/)).toHaveFocus())
  })

  it('a refused rename says why, with the name still in the box; Escape gives the old one back', async () => {
    await mount({ over: { 'PATCH /api/teams/p1': refuse(409, 'A project called Inbox agent already exists') } })
    menu('Landing page')
    fireEvent.click(item(/Rename/))
    const box = screen.getByRole('textbox', { name: 'New name for Landing page' })
    fireEvent.change(box, { target: { value: 'Inbox agent' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(await screen.findByRole('alert')).toHaveTextContent('A project called Inbox agent already exists')
    const again = screen.getByRole('textbox', { name: 'New name for Landing page' })
    expect(again).toHaveValue('Inbox agent')
    expect(again).toHaveFocus()
    fireEvent.keyDown(again, { key: 'Escape' })
    expect(screen.getByText('Landing page')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('names that begin alike are cut in their middle, so that their last words are seen', async () => {
    const [a, b] = ['Website refresh for the studio, first try', 'Website refresh for the studio, third try']
    await mount({ doc: wire([]), rows: [dept('p1', a), dept('p2', b), dept('p3', 'A long name that no other project of mine begins like')], ready: false })
    const cut = await waitFor(() => {
      const all = [...document.querySelectorAll('.label.cut')]
      expect(all).toHaveLength(2)
      return all
    })
    expect(cut.map((n) => n.textContent)).toEqual([b, a])
    expect(cut.map((n) => n.lastChild?.textContent)).toEqual([' third try', ' first try'])
    expect(screen.getByRole('link', { name: /third try/ })).toHaveAttribute('title', `${b}: Not started yet`)
  })

  it('asks before it deletes, says that the files stay, and leaves the page of the deleted project', async () => {
    await mount({ at: '/team/p2', over: { 'DELETE /api/teams/p2': () => ((s.rows = [TEAMS[0], TEAMS[2]]), { hidden: true }) } })
    menu('Inbox agent')
    fireEvent.click(item('Delete…'))
    expect(screen.getByRole('dialog', { name: 'Delete Inbox agent?' })).toHaveTextContent('Its files stay on this computer.')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(s.writes()).toEqual([])

    menu('Inbox agent')
    fireEvent.click(item('Delete…'))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.queryByText('Inbox agent')).not.toBeInTheDocument())
    expect(s.writes()[0]).toBe('DELETE /api/teams/p2')
    expect(screen.getByTestId('here')).toHaveTextContent(/^\/$/)
  })

  it('a refused delete says why and keeps the project', async () => {
    await mount({ over: { 'DELETE /api/teams/p1': refuse(409, 'Landing page is working') } })
    menu('Landing page')
    fireEvent.click(item('Delete…'))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Landing page is working')
    expect(screen.getByText('Landing page')).toBeInTheDocument()
  })

  it('a project at work can be neither archived nor deleted, and the menu says why', async () => {
    await mount({ rows: [dept('p1', 'Landing page', 'running')] })
    const box = menu('Landing page')
    for (const name of [/^Archive/, /^Delete/]) {
      const it = within(box).getByRole('menuitem', { name })
      expect(it).toHaveAttribute('aria-disabled', 'true')
      expect(it).toHaveTextContent('It is at work. Stop it first.')
      fireEvent.click(it)
    }
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(s.writes()).toEqual([])
  })
})

describe('dragging', () => {
  it('onto a section, an empty one, and out of every section: one PUT each', async () => {
    await mount()
    drag('Landing page', () => head('Clients'))
    await waitFor(() => expect(s.puts()).toHaveLength(1))
    drag('Hiring plan', () => screen.getByText('Drag projects here'))
    await waitFor(() => expect(s.puts()).toHaveLength(2))
    drag('Inbox agent', () => head('Internal'))
    await waitFor(() => expect(s.puts()).toHaveLength(3))
    expect(s.puts()[2]).toEqual(wire([sec(CLIENTS, 'Clients', ['p1']), sec(INTERNAL, 'Internal', ['p3', 'p2'])]))
  })

  it('marks the group under the pointer, and shows the archive while a project is held', async () => {
    await mount()
    expect(screen.queryByRole('button', { name: /^Archived/ })).not.toBeInTheDocument()
    drag('Landing page', () => head('Clients'), false)
    expect(group('Clients')).toHaveClass('over')
    fireEvent.drop(screen.getByRole('button', { name: /^Archived/ }), { dataTransfer: dataTransfer() })
    await waitFor(() => expect(s.puts()).toEqual([wire(START.sections, ['p1'])]))
    expect(group('Clients')).not.toHaveClass('over')
  })

  it('a file from outside is not a project, and a drop where it already is saves nothing', async () => {
    await mount()
    fireEvent.dragOver(head('Clients'), { dataTransfer: dataTransfer() })
    fireEvent.drop(head('Clients'), { dataTransfer: dataTransfer() })
    drag('Inbox agent', () => head('Clients'))
    await act(() => s.settled())
    expect(s.puts()).toEqual([])
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
  })

  it('a refused save says so, puts the list back and offers no Undo', async () => {
    await mount({ over: { 'PUT /api/sections': refuse(422, 'no') } })
    drag('Landing page', () => head('Clients'))
    expect(await screen.findByText('Sutra Pro refused that change to your sections.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
    await waitFor(() => expect(names(group('Clients'))).toEqual(['Inbox agent']))
  })
})

describe('the archive', () => {
  it('takes a project away with ten seconds to undo it, and Undo puts everything back', async () => {
    await mount()
    menu('Landing page')
    fireEvent.click(item('Archive'))
    await waitFor(() => expect(s.puts()).toEqual([wire(START.sections, ['p1'])]))
    expect(screen.queryByText('Landing page')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Landing page is in the archive.')
    expect(screen.getByRole('status')).toHaveTextContent('10 s')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(s.puts()[1]).toEqual(START))
    expect(screen.getByText('Landing page')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
  })

  it('leaves the keyboard on the next line, and Control Z takes it back', async () => {
    await mount({ doc: wire([sec(CLIENTS, 'Clients', ['p1', 'p2'])]) })
    menu('Landing page')
    fireEvent.click(item('Archive'))
    await waitFor(() => expect(screen.getByRole('link', { name: /Inbox agent/ })).toHaveFocus())
    fireEvent.keyDown(document.activeElement!, { key: 'z', ctrlKey: true })
    await waitFor(() => expect(names(group('Clients'))).toEqual(['Landing page', 'Inbox agent']))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    menu('section Clients')
    fireEvent.click(item(/^Delete the section/))
    await waitFor(() => expect(head('Projects')).toHaveFocus())
  })

  it('lists what is in it, a whole section too, each with a way back', async () => {
    await mount({ doc: wire([sec(CLIENTS, 'Clients', ['p2'], { archived: true })], ['p1']) })
    expect(screen.queryByText('Inbox agent')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Archived\s*2/ }))
    const box = screen.getByRole('dialog', { name: 'Archived projects' })
    const bring = (name: string): HTMLElement => within(box).getByRole('button', { name: `Bring back ${name}` })
    expect(within(box).getByRole('group', { name: 'Section Clients' })).toHaveTextContent('a section with 1 project')
    fireEvent.click(bring('Landing page'))
    await waitFor(() => expect(s.puts()[0]).toEqual(wire([sec(CLIENTS, 'Clients', ['p2'], { archived: true })])))
    fireEvent.click(bring('Clients'))
    await waitFor(() => expect(names(group('Clients'))).toEqual(['Inbox agent']))
  })

  it('opens, brings back or deletes one project of it, also one that went there with its section', async () => {
    await mount({ ready: false, doc: wire([sec(CLIENTS, 'Clients', ['p2', 'p3'], { archived: true })], ['p1']), over: { 'DELETE /api/teams/p3': () => ((s.rows = TEAMS.slice(0, 2)), { hidden: true }) } })
    await screen.findByRole('button', { name: /^Archived/ })
    const list = (): HTMLElement => (fireEvent.click(screen.getByRole('button', { name: /^Archived/ })), screen.getByRole('dialog', { name: 'Archived projects' }))
    fireEvent.click(within(list()).getByRole('link', { name: 'Landing page' }))
    expect(screen.getByTestId('here')).toHaveTextContent('/team/p1')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    const box = list()
    fireEvent.click(within(box).getByRole('button', { name: 'Bring back Inbox agent' }))
    await waitFor(() => expect(s.puts()).toEqual([wire([sec(CLIENTS, 'Clients', ['p3'], { archived: true })], ['p1'])]))
    expect(names(group('Projects'))).toEqual(['Inbox agent'])
    fireEvent.click(within(box).getByRole('button', { name: 'Delete Hiring plan' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(s.puts()[1]).toEqual(wire([sec(CLIENTS, 'Clients', [], { archived: true })], ['p1'])))
  })
})

describe('a section', () => {
  it('is made in a box: Enter keeps the name, Escape and an empty name do not', async () => {
    await mount()
    const open = (): HTMLElement => (fireEvent.click(screen.getByRole('button', { name: 'New section' })), screen.getByRole('textbox', { name: 'Name of the new section' }))
    fireEvent.keyDown(open(), { key: 'Escape' })
    fireEvent.keyDown(open(), { key: 'Enter' })
    expect(s.puts()).toEqual([])
    const box = open()
    expect(screen.getByText('Then drag projects into it.')).toBeInTheDocument()
    fireEvent.change(box, { target: { value: 'Research' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(await screen.findByRole('button', { name: 'Research' })).toHaveAttribute('aria-expanded', 'true')
    await waitFor(() => expect(s.puts()[0]).toMatchObject({ version: 2, sections: [{ name: 'Clients' }, { name: 'Internal' }, { name: 'Research', teams: [], collapsed: false }] }))
  })

  it('is renamed from its menu and by a double press on its name', async () => {
    await mount()
    menu('section Clients')
    fireEvent.click(item('Rename'))
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'New name for Clients' }), { key: 'Escape' })
    fireEvent.doubleClick(head('Clients'))
    const box = screen.getByRole('textbox', { name: 'New name for Clients' })
    fireEvent.change(box, { target: { value: 'Customers' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(await screen.findByRole('button', { name: 'Customers' })).toBeInTheDocument()
    expect(s.puts()).toHaveLength(1)
  })

  it('takes a new project, is archived with what is in it, and deleted without losing a project', async () => {
    await mount()
    menu('section Clients')
    expect(item('New project in it')).toHaveAttribute('href', `/?section=${CLIENTS}`)
    fireEvent.click(item('Archive its 1 project'))
    await waitFor(() => expect(s.puts()[0]).toEqual(wire([sec(CLIENTS, 'Clients', ['p2'], { archived: true }), sec(INTERNAL, 'Internal', [])])))
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await screen.findByRole('button', { name: 'Clients' })
    menu('section Clients')
    fireEvent.click(item(/^Delete the section/))
    await waitFor(() => expect(names(group('No section'))).toContain('Inbox agent'))
    expect(screen.getByRole('status')).toHaveTextContent('Clients is deleted. Its project is in no section.')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(names(group('Clients'))).toEqual(['Inbox agent']))
    await waitFor(() => expect(s.puts().at(-1)).toEqual(START))
  })

  it('cannot be archived while something in it works, and says how many', async () => {
    await mount({ rows: [dept('p1', 'Landing page', 'running'), dept('p2', 'Inbox agent', 'running')], doc: wire([sec(CLIENTS, 'Clients', ['p1', 'p2'])]) })
    menu('section Clients')
    expect(item(/^Archive its 2 projects/)).toHaveTextContent('Two of them are at work or need you')
    expect(item(/^Archive its 2 projects/)).toHaveAttribute('aria-disabled', 'true')
  })
})
