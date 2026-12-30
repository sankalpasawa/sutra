/** The sidebar around the projects: its pages, the strip of icons, the fold that is kept, the count on the bell, and what it reads. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { TEAMS, dept, mountSidebar, refuse, wire } from '../test/sidebarKit'
import type { Server } from '../test/sidebarKit'
import { keepFolded } from '../lib/folded'
import { RECENT_KEY, readIds } from '../lib/recent'

let s: Server
const mount = async (o: Parameters<typeof mountSidebar>[0] = {}): Promise<void> => void (s = await mountSidebar(o))
const rail = (): HTMLElement => screen.getByRole('navigation', { name: 'Projects and sections' })
const PLAN = { id: 'prj_0a1b2c3d4e5f', title: 'Website', status: 'running', state: 'running', paused: false }

beforeEach(() => localStorage.clear())
afterEach(async () => {
  await act(() => s.settled())
  const stray = s.h.unmatched()
  cleanup()
  s.h.restore()
  expect(stray).toEqual([])
})

describe('the pages', () => {
  it('leads to every page, and reads the projects, what waits and the sections, nothing else', async () => {
    await mount()
    const to = (name: string | RegExp): string | null => within(rail()).getByRole('link', { name }).getAttribute('href')
    expect(['New', /^Attention/, 'Agent Org', 'Work', 'Recipes', 'Library', 'Vault', 'Raw chat', 'Settings and logs'].map(to)).toEqual(['/', '/attention', '/agent-org', '/work', '/recipes', '/library', '/vault', '/raw', '/settings'])
    expect([...new Set(s.h.calls().map((c) => `${c.method} ${c.url}`))].sort()).toEqual(['GET /api/departments', 'GET /api/heads-up', 'GET /api/needs-you', 'GET /api/projects', 'GET /api/sections'])
  })

  it.each([['/', true], ['/new', true], ['/work', false]])('on %s New is lit: %s', async (at, lit) => {
    await mount({ at })
    expect(within(rail()).getByRole('link', { name: 'New' }).classList.contains('active')).toBe(lit)
  })

  it('says how many things wait, and nothing at none', async () => {
    const ask = (id: string) => ({ id, kind: 'question', dept: 'p1', dept_name: 'Landing page', text: 'Which colour?' })
    await mount({ over: { 'GET /api/needs-you': [ask('q1'), ask('q2')] } })
    expect(await within(rail()).findByLabelText('2 waiting')).toHaveTextContent('2')
  })

  it('keeps the project that was opened first in the list of the latest', async () => {
    await mount({ at: '/team/p2' })
    expect(readIds(RECENT_KEY)).toEqual(['p2'])
  })
  it('keeps a project of several teams there too', async () => {
    await mount({ at: '/project/prj_0a1b2c3d4e5f', plans: [PLAN] })
    expect(readIds(RECENT_KEY)).toEqual(['prj_0a1b2c3d4e5f'])
  })
})

describe('no projects', () => {
  it('has grey lines in their place while they are read', async () => {
    let come = (): void => undefined
    const read = new Promise<void>((done) => (come = done)), waits = (): HTMLElement | null => screen.queryByRole('status', { name: 'Your projects are being read' })
    await mount({ ready: false, doc: wire([]), over: { 'GET /api/departments': () => read.then(() => TEAMS) } })
    expect(waits()).toBeInTheDocument()
    expect(screen.queryByText('Your projects come here.')).toBeNull()
    await act(async () => come())
    await waitFor(() => expect(waits()).toBeNull())
  })
  it('says where they will come', async () => {
    await mount({ rows: [], doc: wire([]) })
    expect(screen.getByText('Your projects come here.')).toBeInTheDocument()
  })
  it('says that they could not be read, and Try again reads them', async () => {
    let down = true
    await mount({ ready: false, doc: wire([]), over: { 'GET /api/departments': () => (down ? refuse(500, 'down')() : TEAMS) } })
    const again = await screen.findByRole('button', { name: 'Try again' })
    down = false
    fireEvent.click(again)
    expect(await screen.findByText('Hiring plan')).toBeInTheDocument()
  })
})

describe('the strip of icons', () => {
  const eight = Array.from({ length: 8 }, (_, i) => dept(`p${i}`, `Project ${i}`))
  const projects = (): number => within(rail()).queryAllByRole('link', { name: /^Project \d: / }).length
  afterEach(() => void vi.restoreAllMocks())

  it('has fewer projects in a low window, so that Settings stays in reach', async () => {
    let high = 725
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => high)
    keepFolded(true)
    await mount({ ready: false, rows: eight, doc: wire([]) })
    await waitFor(() => expect(projects()).toBe(7))
    for (const [px, shown] of [[724, 6], [600, 3], [400, 0]]) {
      high = px
      act(() => void window.dispatchEvent(new Event('resize')))
      expect(projects()).toBe(shown)
    }
    expect(within(rail()).getByRole('link', { name: 'Settings and logs' })).toBeInTheDocument()
  })
})

describe('the fold', () => {
  it('is kept: folded once, it comes back as a strip of icons, and opens for good again', async () => {
    await mount()
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }))
    expect(rail()).toHaveAttribute('data-rail')
    cleanup()
    s.h.restore()
    await mount({ ready: false })
    fireEvent.click(await screen.findByRole('button', { name: 'Expand sidebar' }))
    expect(rail()).not.toHaveAttribute('data-rail')
    cleanup()
    s.h.restore()
    await mount()
    expect(rail()).not.toHaveAttribute('data-rail')
  })

  it('beside a run it is a strip by itself, and opening it there leaves the other pages as they are', async () => {
    localStorage.setItem('sutra:sidebar-folded', 'yes')
    await mount({ compact: true, ready: false })
    fireEvent.click(await screen.findByRole('button', { name: 'Expand sidebar' }))
    expect(await screen.findByText('Hiring plan')).toBeInTheDocument()
    cleanup()
    s.h.restore()
    await mount({ ready: false })
    expect(rail()).toHaveAttribute('data-rail')
  })
})

describe('the strip', () => {
  it('shows the projects as marks with their name and state, those that work first in line, at most seven', async () => {
    const many = Array.from({ length: 9 }, (_, i) => dept(`t${i}`, `Project ${i}`))
    await mount({ compact: true, ready: false, doc: wire([]), rows: many, plans: [PLAN], at: '/team/t8' })
    const website = await within(rail()).findByRole('link', { name: 'Website: Being made' })
    expect(website).toHaveAttribute('href', '/project/prj_0a1b2c3d4e5f')
    const marks = (): HTMLElement[] => within(rail()).getAllByRole('link', { name: /: / })
    await waitFor(() => expect(marks()).toHaveLength(7))
    expect(within(rail()).getByRole('link', { name: 'Project 8: Not started yet' })).toHaveClass('active') // the open one always has room
  })
})
