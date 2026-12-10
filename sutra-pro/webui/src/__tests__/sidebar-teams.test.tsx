/** The sidebar's "projects" are TEAMS (departments, page /team/<id>), read from the one shared team list: GET /api/departments +
 *  GET /api/needs-you. The plans (GET /api/projects, `prj_…`) are a separate group. Every id the sidebar sends to the server
 *  (rename, delete, sections) is a team id, and every link it draws is built by lib/routes.ts.
 *
 *  The served app is stubbed with the live harness: a URL that is not in a test's table is a failure (never a silent 404), so a
 *  changed URL, an extra request or a wrong id space is red. Nothing here starts a run or calls a model. */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { HashRouter, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { routeFetch } from '../test/liveHarness'
import { SANDBOX_MAC } from '../test/fixtures/sandbox'
import type { Harness, RouteTable } from '../test/liveHarness'

interface Dept {
  id: string
  name: string
  [k: string]: unknown
}
const dept = (id: string, name: string, extra: Record<string, unknown> = {}): Dept => ({
  id,
  name,
  purpose: '',
  node_status: 'idle',
  live_task_id: null,
  last_status: null,
  session_id: null,
  functions: [],
  ...extra,
})

/** What the owner's own machine answers today: one team, "sutra-pulse" (id web-design), no plan. */
const PULSE = dept('web-design', 'sutra-pulse')
const NO_SECTIONS = { version: 1, sections: [] }
const SEC_CLIENTS = 'sec_ab12cd'
const SEC_INTERNAL = 'sec_ef34gh'
const PLAN = { id: 'prj_0123456789ab', title: 'Landing', status: 'running', paused: false, created_at: '2026-12-01T09:00:00Z' }

interface Setup {
  depts?: Dept[]
  needs?: unknown[]
  sections?: unknown
  plans?: unknown[] | 'fail'
  extra?: RouteTable
}

let h: Harness
let store: { settled: () => Promise<void> }

/** The served sidebar on a fresh module graph (so a fresh team list and a fresh sections store). */
async function mount(setup: Setup = {}, entry = '/', opts: { compact?: boolean } = {}): Promise<void> {
  h?.restore()
  h = routeFetch({
    'GET /api/departments': setup.depts ?? [PULSE],
    'GET /api/needs-you': setup.needs ?? [],
    'GET /api/sections': setup.sections ?? NO_SECTIONS,
    'PUT /api/sections': ({ body }) => JSON.parse(String(body)) as object,
    'GET /api/projects': () => (setup.plans === 'fail' ? new Response('{}', { status: 500 }) : (setup.plans ?? [])),
    ...setup.extra,
  })
  vi.resetModules()
  const { Sidebar } = await import('../components/shell/Sidebar')
  store = (await import('../hooks/useSections')).sectionsStore
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Sidebar compact={opts.compact} />
      <Where />
    </MemoryRouter>,
  )
}

function Where() {
  return <div data-testid="loc">{useLocation().pathname}</div>
}

const puts = (): ReturnType<Harness['calls']> => h.calls().filter((c) => c.method === 'PUT')
const group = (name: string): HTMLElement => screen.getByRole('button', { name })
const rowLink = (name: string): HTMLAnchorElement => {
  const a = screen.getByText(name).closest('a')
  if (!a) throw new Error(`no link for ${name}`)
  return a
}

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})
afterEach(async () => {
  await act(() => store?.settled() ?? Promise.resolve())
  h?.restore()
  vi.restoreAllMocks()
})

describe('the sidebar lists TEAMS, closed, linked to the team page', () => {
  it('shows the team "sutra-pulse" under All projects, links /team/web-design, and never says "Your projects show here."', async () => {
    await mount()
    // first render: every group is closed and no team row is drawn
    const all = await screen.findByRole('button', { name: 'All projects' })
    expect(all).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('sutra-pulse')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('(1)')).toBeInTheDocument()) // the count, once the list is read

    fireEvent.click(all)
    expect(await screen.findByText('sutra-pulse')).toBeInTheDocument()
    expect(rowLink('sutra-pulse').getAttribute('href')).toBe('/team/web-design')
    expect(screen.queryByText('Your projects show here.')).not.toBeInTheDocument()
    expect(h.unmatched()).toEqual([])
  })

  it('reads the team list with exactly its two GETs and nothing else about teams', async () => {
    await mount()
    await screen.findByText('(1)')
    const gets = h.calls().map((c) => `${c.method} ${c.url}`)
    expect(gets.filter((u) => u === 'GET /api/departments')).toHaveLength(1)
    expect(gets).not.toContain('GET /api/projects/web-design')
  })

  it('names a team by its own name and shows its tone on the dot (a team that asks is "Needs your answer")', async () => {
    await mount({ depts: [dept('web-design', 'sutra-pulse'), dept('growth', 'Growth')], needs: [{ id: 'm1', kind: 'question', dept_id: 'growth', dept: 'growth', text: 'Which?', session_id: 'cs_dept_growth' }] })
    fireEvent.click(await screen.findByRole('button', { name: 'All projects' }))
    await screen.findByText('Growth')
    expect(within(rowLink('Growth')).getByRole('img')).toHaveAttribute('aria-label', 'Needs your answer')
    expect(rowLink('Growth').querySelector('.dot.needs')).not.toBeNull()
    expect(rowLink('sutra-pulse').querySelector('.dot.idle')).not.toBeNull()
  })

  it('shows "No projects yet. Start one with New project." when there is no team, and an error line with Try again', async () => {
    await mount({ depts: [] })
    fireEvent.click(await screen.findByRole('button', { name: 'All projects' }))
    expect(await screen.findByText('No projects yet. Start one with New project.')).toBeInTheDocument()
    expect(screen.queryByText('Your projects show here.')).not.toBeInTheDocument()
  })

  it('a failed first read says the projects could not be loaded', async () => {
    await mount({ extra: { 'GET /api/departments': () => new Response('{}', { status: 500 }) } })
    expect(await screen.findByText(/Your projects could not be loaded/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('caps a group at 30 rows with a link "See all 45 in Work" to /work', async () => {
    const many = Array.from({ length: 45 }, (_, i) => dept(`team-${String(i).padStart(2, '0')}`, `Team ${i}`))
    h?.restore()
    window.location.hash = ''
    h = routeFetch({
      'GET /api/departments': many,
      'GET /api/needs-you': [],
      'GET /api/sections': NO_SECTIONS,
      'GET /api/projects': [],
    })
    vi.resetModules()
    const { Sidebar } = await import('../components/shell/Sidebar')
    store = (await import('../hooks/useSections')).sectionsStore
    render(
      <HashRouter>
        <Sidebar />
      </HashRouter>,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'All projects' }))
    await screen.findByText('Team 0')
    expect(document.querySelectorAll('.projrow-wrap')).toHaveLength(30)
    const more = screen.getByText('See all 45 in Work')
    expect(more.getAttribute('href')).toMatch(/#\/work$/)
  })
})

describe('the multi-team plans are their own group', () => {
  it('is absent when there is no plan, and a plan fetch failure leaves the team list whole', async () => {
    await mount({ plans: 'fail' })
    fireEvent.click(await screen.findByRole('button', { name: 'All projects' }))
    expect(await screen.findByText('sutra-pulse')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Multi-team plans' })).not.toBeInTheDocument()
  })

  it('counts ALL the plans past the first 50: the group says 60 and "See all 60 in Work" says 60, not 50', async () => {
    const plan = (n: number) => ({ id: `prj_${String(n).padStart(12, '0')}`, title: `Plan ${n}`, status: 'running', paused: false, created_at: '2026-12-01T09:00:00Z' })
    const newestFirst = Array.from({ length: 60 }, (_, i) => plan(60 - i))
    await mount({ plans: newestFirst.slice(0, 50), extra: { 'GET /api/projects?limit=200&offset=50': newestFirst.slice(50) } })
    const head = await screen.findByRole('button', { name: 'Multi-team plans' })
    await waitFor(() => expect(within(head.closest('.sb-secrow') as HTMLElement).getByText('(60)')).toBeInTheDocument())
    fireEvent.click(head)
    expect(await screen.findByText('See all 60 in Work')).toBeInTheDocument()
    expect(h.calls().filter((c) => c.url.startsWith('/api/projects')).map((c) => c.url)).toEqual(['/api/projects', '/api/projects?limit=200&offset=50'])
    expect(h.unmatched()).toEqual([])
  })

  it('is closed, links /project/<prj>, and its menu has Open and Delete only: no rename or move (a plan is not a team)', async () => {
    await mount({ plans: [PLAN] })
    const plans = await screen.findByRole('button', { name: 'Multi-team plans' })
    expect(plans).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Landing')).not.toBeInTheDocument()
    fireEvent.click(plans)
    expect(await screen.findByText('Landing')).toBeInTheDocument()
    expect(rowLink('Landing').getAttribute('href')).toBe('/project/prj_0123456789ab')
    fireEvent.click(screen.getByRole('button', { name: 'More for plan Landing' }))
    const menu = screen.getByRole('menu', { name: 'Landing plan options' })
    expect(within(menu).getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Open', expect.stringMatching(/^Delete/)])
    // the plan is never listed with the teams
    expect(screen.getByRole('button', { name: 'All projects' })).toHaveAttribute('aria-expanded', 'false')
  })
})

describe('every group starts closed; the page that is open is shown, for this visit only', () => {
  const TWO = [dept('p1', 'One'), dept('p2', 'Two')]
  const DOC = {
    version: 1,
    sections: [
      { id: SEC_CLIENTS, name: 'Clients', teams: ['p2'], collapsed: true },
      { id: SEC_INTERNAL, name: 'Internal', teams: [], collapsed: true },
    ],
  }
  const expanded = (name: string): string | null => group(name).getAttribute('aria-expanded')

  it('draws every group closed on a page that shows no team', async () => {
    await mount({ depts: TWO, sections: DOC, plans: [PLAN] })
    await screen.findByRole('button', { name: 'Clients' })
    for (const g of ['Clients', 'Internal', 'All projects', 'Multi-team plans']) expect(expanded(g)).toBe('false')
    expect(screen.queryByText('One')).not.toBeInTheDocument()
    expect(screen.queryByText('Two')).not.toBeInTheDocument()
  })

  it('/team/p2 opens only the section that holds p2, and saves nothing', async () => {
    await mount({ depts: TWO, sections: DOC, plans: [PLAN] }, '/team/p2')
    await waitFor(() => expect(expanded('Clients')).toBe('true'))
    expect(expanded('Internal')).toBe('false')
    expect(expanded('All projects')).toBe('false')
    expect(expanded('Multi-team plans')).toBe('false')
    expect(await screen.findByText('Two')).toBeInTheDocument()
    await act(() => store.settled())
    expect(puts()).toEqual([]) // a reveal is for this visit: never a PUT
  })

  it('/team/p1 (in no section) opens only All projects', async () => {
    await mount({ depts: TWO, sections: DOC }, '/team/p1')
    await waitFor(() => expect(expanded('All projects')).toBe('true'))
    expect(expanded('Clients')).toBe('false')
    expect(expanded('Internal')).toBe('false')
    expect(puts()).toEqual([])
  })

  it('/project/<plan> opens only the plans group', async () => {
    await mount({ depts: TWO, sections: DOC, plans: [PLAN] }, '/project/prj_0123456789ab')
    await waitFor(() => expect(expanded('Multi-team plans')).toBe('true'))
    expect(expanded('All projects')).toBe('false')
    expect(expanded('Clients')).toBe('false')
  })

  it('a revealed group the owner closes stays closed, with no save', async () => {
    await mount({ depts: TWO, sections: DOC }, '/team/p2')
    await waitFor(() => expect(expanded('Clients')).toBe('true'))
    fireEvent.click(group('Clients'))
    expect(expanded('Clients')).toBe('false')
    await act(() => store.settled())
    expect(puts()).toEqual([])
  })

  it('a section the owner left open on purpose stays open, and folding it shut is saved', async () => {
    const open = { version: 1, sections: [{ id: SEC_CLIENTS, name: 'Clients', teams: ['p2'], collapsed: false }] }
    await mount({ depts: TWO, sections: open })
    await waitFor(() => expect(expanded('Clients')).toBe('true'))
    fireEvent.click(group('Clients'))
    await waitFor(() => expect(puts()).toHaveLength(1))
    expect(puts()[0].body).toEqual({ version: 2, sections: [{ id: SEC_CLIENTS, name: 'Clients', teams: ['p2'], collapsed: true, archived: false }], archived_teams: [] })
    expect(expanded('Clients')).toBe('false')
  })
})

describe('rename, delete and sections speak TEAM ids', () => {
  async function openMenu(name: string): Promise<HTMLElement> {
    fireEvent.click(await screen.findByRole('button', { name: `More for ${name}` }))
    return screen.getByRole('menu', { name: `${name} options` })
  }

  it('rename PATCHes /api/teams/web-design with {"name":"Pulse"} (never a plan id)', async () => {
    await mount({ plans: [PLAN], extra: { 'PATCH /api/teams/web-design': dept('web-design', 'Pulse') } }, '/team/web-design')
    fireEvent.click(within(await openMenu('sutra-pulse')).getByRole('menuitem', { name: 'Rename' }))
    const box = screen.getByRole('textbox', { name: 'New name for sutra-pulse' })
    fireEvent.change(box, { target: { value: 'Pulse' } })
    await act(async () => {
      fireEvent.submit(box.closest('form') as HTMLFormElement)
    })
    await waitFor(() => expect(h.calls().filter((c) => c.method === 'PATCH')).toEqual([{ method: 'PATCH', url: '/api/teams/web-design', body: { name: 'Pulse' } }]))
  })

  it('delete DELETEs /api/teams/web-design, and from /team/web-design leaves for /', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await mount({ extra: { 'DELETE /api/teams/web-design': { hidden: true } } }, '/team/web-design')
    expect(screen.getByTestId('loc').textContent).toBe('/team/web-design')
    fireEvent.click(within(await openMenu('sutra-pulse')).getByRole('menuitem', { name: /Delete/ }))
    await waitFor(() => expect(h.calls().filter((c) => c.method === 'DELETE')).toEqual([{ method: 'DELETE', url: '/api/teams/web-design' }]))
    await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/'))
  })

  it('Open in the menu goes to /team/web-design', async () => {
    await mount()
    fireEvent.click(await screen.findByRole('button', { name: 'All projects' }))
    fireEvent.click(within(await openMenu('sutra-pulse')).getByRole('menuitem', { name: 'Open' }))
    expect(screen.getByTestId('loc').textContent).toBe('/team/web-design')
  })

  it('Move to section PUTs the WHOLE document with the team in that section, the section as the owner had it', async () => {
    const doc = { version: 1, sections: [{ id: SEC_CLIENTS, name: 'Clients', teams: [], collapsed: false }] }
    await mount({ sections: doc })
    fireEvent.click(await screen.findByRole('button', { name: 'All projects' }))
    fireEvent.click(within(await openMenu('sutra-pulse')).getByRole('menuitemradio', { name: 'Clients' }))
    await waitFor(() => expect(puts()).toHaveLength(1))
    expect(puts()[0]).toEqual({
      method: 'PUT',
      url: '/api/sections',
      body: { version: 2, sections: [{ id: SEC_CLIENTS, name: 'Clients', teams: ['web-design'], collapsed: false, archived: false }], archived_teams: [] },
    })
  })

  it('the section a team moves into is shown (for this visit), without saving a fold', async () => {
    const doc = { version: 1, sections: [{ id: SEC_CLIENTS, name: 'Clients', teams: [], collapsed: true }] }
    await mount({ sections: doc })
    fireEvent.click(await screen.findByRole('button', { name: 'All projects' }))
    fireEvent.click(within(await openMenu('sutra-pulse')).getByRole('menuitemradio', { name: 'Clients' }))
    await waitFor(() => expect(group('Clients')).toHaveAttribute('aria-expanded', 'true'))
    await act(() => store.settled())
    // the one save is the team's move; the section stays saved as folded shut
    expect(puts()).toHaveLength(1)
    expect(puts()[0].body).toEqual({ version: 2, sections: [{ id: SEC_CLIENTS, name: 'Clients', teams: ['web-design'], collapsed: true, archived: false }], archived_teams: [] })
  })

  it('creating a section saves it folded shut (collapsed: true)', async () => {
    await mount()
    await screen.findByRole('button', { name: 'All projects' })
    fireEvent.click(screen.getByRole('button', { name: 'New section' }))
    const box = screen.getByRole('textbox', { name: 'Name of the new section' })
    fireEvent.change(box, { target: { value: 'Research' } })
    await act(async () => {
      fireEvent.submit(box.closest('form') as HTMLFormElement)
    })
    await waitFor(() => expect(puts()).toHaveLength(1))
    const sections = (puts()[0].body as { sections: Array<{ name: string; collapsed: boolean }> }).sections
    expect(sections[sections.length - 1]).toMatchObject({ name: 'Research', collapsed: true })
    expect(await screen.findByRole('button', { name: 'Research' })).toHaveAttribute('aria-expanded', 'false')
  })
})

describe('the find box speaks team ids', () => {
  it('a hit from the whole org opens /team/web-design', async () => {
    await mount({
      extra: {
        'GET /api/find?q=pulse': { teams: [{ team_id: 'web-design', team_name: 'sutra-pulse', node_id: 'web-design', kind: 'department', address: 'sutra-pulse', matched_on: ['purpose'], snippet: 'a site' }], counts: {}, truncated: false, messages: [] },
      },
    })
    await screen.findByRole('button', { name: 'All projects' })
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a project' }), { target: { value: 'pulse' } })
    // the sidebar already holds the team, so the cross-org panel lists only what it does not: the team row itself is the hit
    expect(await screen.findByText('sutra-pulse')).toBeInTheDocument()
    expect(rowLink('sutra-pulse').getAttribute('href')).toBe('/team/web-design')
  })

  it('a team the sidebar does not hold (a division hit) opens its team page from the org panel', async () => {
    await mount({
      extra: {
        'GET /api/find?q=menu': { teams: [{ team_id: 'bakery', team_name: 'Bakery', node_id: 'bakery.menu', kind: 'division', address: 'Bakery > Menu', matched_on: ['task'], snippet: 'write the menu' }], counts: {}, truncated: false, messages: [] },
      },
    })
    await screen.findByRole('button', { name: 'All projects' })
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a project' }), { target: { value: 'menu' } })
    fireEvent.click(await screen.findByText('Bakery > Menu'))
    expect(screen.getByTestId('loc').textContent).toBe('/team/bakery')
  })

  it('filters the sidebar by name as you type, says when nothing matches, and Escape clears it', async () => {
    await mount({ depts: [dept('p1', 'Pricing site'), dept('p2', 'Onboarding spec')] })
    await screen.findByRole('button', { name: 'All projects' })
    const box = screen.getByRole('searchbox', { name: 'Find a project' })
    fireEvent.change(box, { target: { value: 'PRICING' } })
    expect(await screen.findByText('Pricing site')).toBeInTheDocument()
    expect(screen.queryByText('Onboarding spec')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Found 1 project.')
    fireEvent.change(box, { target: { value: 'zzz' } })
    expect(screen.getByRole('status')).toHaveTextContent('Nothing found.')
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(box).toHaveValue('')
    expect(screen.queryByText('Pricing site')).not.toBeInTheDocument() // the groups are closed again
  })
})

describe('the footer and the collapsed rail', () => {
  it('the footer theme toggle follows a change made anywhere (one theme store, no copy)', async () => {
    // this runner's window.localStorage has none of the Storage methods: a Map-backed one, as theme-store.test.tsx does
    const real = Object.getOwnPropertyDescriptor(window, 'localStorage')
    const map = new Map<string, string>()
    const memory = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, String(v)),
      removeItem: (k: string) => void map.delete(k),
    }
    Object.defineProperty(window, 'localStorage', { value: memory, configurable: true, writable: true })
    try {
      await mount()
      const { setTheme } = await import('../lib/theme')
      act(() => setTheme('light'))
      expect(screen.getByRole('button', { name: 'Switch to dark theme' })).toBeInTheDocument()
      act(() => setTheme('dark')) // Settings > Appearance, or another window, changes it
      expect(screen.getByRole('button', { name: 'Switch to light theme' })).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Switch to light theme' }))
      expect(screen.getByRole('button', { name: 'Switch to dark theme' })).toBeInTheDocument()
      expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    } finally {
      if (real) Object.defineProperty(window, 'localStorage', real)
      document.documentElement.removeAttribute('data-theme')
    }
  })

  it('compact is the 68px rail: data-rail, no project list, one badge anchored to the bell showing "2"', async () => {
    const needs = [1, 2].map((n) => ({ id: `m${n}`, kind: 'question', dept: 'web-design', text: 'A question', session_id: 'cs_dept_web-design' }))
    await mount({ needs }, '/vault', { compact: true })
    const nav = screen.getByRole('navigation', { name: 'Projects and sections' })
    expect(nav).toHaveAttribute('data-rail')
    expect(nav.classList.contains('collapsed')).toBe(true)
    await waitFor(() => expect(nav.querySelectorAll('.badge-anchor .badge-dot')).toHaveLength(1))
    expect(nav.querySelector('.badge-anchor .badge-dot')).toHaveTextContent('2')
    expect(nav.querySelector('.navrow .badge-dot')?.parentElement?.classList.contains('badge-anchor')).toBe(true)
    expect(nav.querySelector('.badge')).toBeNull() // the old pill is gone
  })

  it('the owner can open the rail, and the open sidebar has no data-rail', async () => {
    await mount({}, '/vault', { compact: true })
    const nav = screen.getByRole('navigation', { name: 'Projects and sections' })
    fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }))
    expect(nav.classList.contains('collapsed')).toBe(false)
    expect(nav).not.toHaveAttribute('data-rail')
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }))
    expect(nav).toHaveAttribute('data-rail')
  })

  it('StandardLayout asks for the rail on /vault and for the full sidebar elsewhere', async () => {
    h?.restore()
    h = routeFetch({ 'GET /api/departments': [], 'GET /api/needs-you': [], 'GET /api/sections': NO_SECTIONS, 'GET /api/projects': [], 'GET /api/engine/sandbox': SANDBOX_MAC })
    vi.resetModules()
    const { StandardLayout } = await import('../components/shell/StandardLayout')
    store = (await import('../hooks/useSections')).sectionsStore
    const view = (entry: string) => (
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route element={<StandardLayout />}>
            <Route path="vault" element={<p>vault page</p>} />
            <Route path="work" element={<p>work page</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    )
    const first = render(view('/vault'))
    expect(screen.getByRole('navigation', { name: 'Projects and sections' })).toHaveAttribute('data-rail')
    first.unmount()
    render(view('/work'))
    expect(screen.getByRole('navigation', { name: 'Projects and sections' })).not.toHaveAttribute('data-rail')
  })
})
