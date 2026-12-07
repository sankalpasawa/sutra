import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { VaultScreen } from '../screens/VaultScreen'
import { errorEnvelope, routeFetch, type Harness, type RouteTable } from '../test/liveHarness'
import { REPORT_DOC, REPORT_GRAPH, REPORT_LINKS, REPORT_PATH, TREE, enc } from '../test/fixtures/vault'

/** The note reader and the links pane, fed by the exact reads that open a note (D536, D540). */

vi.mock('../three/GraphView', () => ({
  GraphView: ({ data, onSelect }: { data: { nodes: { id: string; label: string }[] }; onSelect?: (id: string) => void }) => (
    <ul aria-label="graph">
      {data.nodes.map((n) => (
        <li key={n.id}>
          <button type="button" data-graph-node={n.id} onClick={() => onSelect?.(n.id)}>
            {n.label}
          </button>
        </li>
      ))}
    </ul>
  ),
}))

let h: Harness | null = null
afterEach(() => {
  cleanup()
  h?.restore()
  h = null
})

const OTHER = 'departments/web/runs/r2/other.md'
const TREE_URL = 'GET /api/vault/tree'
const docKey = (p: string): string => `GET /api/vault/doc?path=${enc(p)}`
const linksKey = (p: string): string => `GET /api/vault/links?path=${enc(p)}`
const graphKey = (p: string): string => `GET /api/vault/graph?scope=local&path=${enc(p)}`
const reportRoutes = (): RouteTable => ({
  [TREE_URL]: TREE,
  [docKey(REPORT_PATH)]: REPORT_DOC,
  [linksKey(REPORT_PATH)]: REPORT_LINKS,
  [graphKey(REPORT_PATH)]: REPORT_GRAPH,
})
const otherRoutes = (): RouteTable => ({
  [docKey(OTHER)]: { ...REPORT_DOC, path: OTHER, title: 'Other note', content: 'The other text.' },
  [linksKey(OTHER)]: { outgoing: [], backlinks: [] },
  [graphKey(OTHER)]: { nodes: [], edges: [] },
})

function Where(): JSX.Element {
  return <output data-testid="where">{useLocation().search}</output>
}
function mount(url: string): void {
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route
          path="/vault"
          element={
            <>
              <VaultScreen />
              <Where />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  )
}
const openReport = async (): Promise<HTMLElement> => {
  mount(`/vault?note=${enc(REPORT_PATH)}`)
  await screen.findByRole('heading', { level: 1, name: 'J2 run report' })
  return document.querySelector<HTMLElement>('.vdoc')!
}

describe('the note reader', () => {
  it('draws the breadcrumb as text: the filing objects joined, then the note path, never [object Object]', async () => {
    h = routeFetch(reportRoutes())
    await openReport()
    const crumb = document.querySelector('.vcrumbs')!
    expect(crumb.textContent).toBe('Web Design / Take the decisions for me / identity / departments/web/runs/r1/report.md')
    expect(document.body.textContent).not.toContain('[object Object]')
  })

  it('renders the body through the markdown renderer: a real table, bold, a list, no raw # or pipes, the brief once', async () => {
    h = routeFetch(reportRoutes())
    const doc = await openReport()

    const table = doc.querySelector('table')!
    expect(table.querySelectorAll('th')).toHaveLength(3)
    expect([...table.querySelectorAll('th')].map((th) => th.textContent)).toEqual(['Agent', 'Turns', 'Redirects'])
    expect(table.querySelectorAll('tbody tr')).toHaveLength(2)
    expect(doc.querySelector('strong')!.textContent).toBe('Outcome:')
    expect(doc.querySelectorAll('li').length).toBeGreaterThanOrEqual(2)
    expect(doc.textContent).not.toContain('| Agent')
    expect(doc.textContent).not.toContain('**')

    const texts: string[] = []
    const walk = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) texts.push((n.textContent ?? '').trim())
    expect(texts.filter((t) => t.startsWith('# '))).toEqual([])
    expect(doc.textContent!.split('Brief: Can you').length - 1).toBe(1)
    expect(doc.querySelector('.md.md-doc')).not.toBeNull()
  })

  it('keeps [[wikilinks]] clickable (class wl) and #tags marked, inside the rendered list', async () => {
    h = routeFetch(reportRoutes())
    const doc = await openReport()
    const link = within(doc).getByRole('button', { name: 'Other note' })
    expect(link.className).toContain('wl')
    expect(doc.querySelector('.vtag')!.textContent).toBe('#pilates')
  })

  it('a wikilink resolves by name, then opens that note and reveals it', async () => {
    h = routeFetch({
      ...reportRoutes(),
      ...otherRoutes(),
      [`GET /api/vault/resolve?ref=Other%20note&source=${enc(REPORT_PATH)}`]: { target: { type: 'doc', path: OTHER } },
    })
    const doc = await openReport()
    fireEvent.click(within(doc).getByRole('button', { name: 'Other note' }))
    await screen.findByRole('heading', { level: 1, name: 'Other note' })

    expect(screen.getByTestId('where').textContent).toBe(`?note=${enc(OTHER)}`)
    expect(document.querySelector(`[data-node="${OTHER}"]`)!.getAttribute('aria-current')).toBe('true')
    expect(document.querySelector('[data-node="r:web/r2"]')!.getAttribute('aria-expanded')).toBe('true')
  })

  it('a wikilink that names a department, not a note, says so and opens nothing', async () => {
    h = routeFetch({ ...reportRoutes(), [`GET /api/vault/resolve?ref=Other%20note&source=${enc(REPORT_PATH)}`]: { target: { type: 'department', ref: 'web', name: 'Web' } } })
    const doc = await openReport()
    fireEvent.click(within(doc).getByRole('button', { name: 'Other note' }))
    expect(await screen.findByText('“Other note” is not a note.')).toBeInTheDocument()
    expect(screen.getByTestId('where').textContent).toBe(`?note=${enc(REPORT_PATH)}`)
  })

  it('a wikilink the server cannot find shows the server\'s own sentence', async () => {
    h = routeFetch({
      ...reportRoutes(),
      [`GET /api/vault/resolve?ref=Other%20note&source=${enc(REPORT_PATH)}`]: () => errorEnvelope(404, 'not_found', "nothing named 'Other note'"),
    })
    const doc = await openReport()
    fireEvent.click(within(doc).getByRole('button', { name: 'Other note' }))
    expect(await screen.findByText("nothing named 'Other note'")).toBeInTheDocument()
  })

  it('a note that cannot be opened says why, in the server\'s words', async () => {
    h = routeFetch({ [TREE_URL]: TREE, [docKey(REPORT_PATH)]: () => errorEnvelope(404, 'not_found', 'This document is no longer there: ' + REPORT_PATH) })
    mount(`/vault?note=${enc(REPORT_PATH)}`)
    expect(await screen.findByRole('alert')).toHaveTextContent('This document is no longer there')
    expect(screen.getByText('This note could not be opened')).toBeInTheDocument()
  })
})

describe('the links pane and the local graph', () => {
  it('shows real links, backlinks and a local graph with more than one node', async () => {
    h = routeFetch(reportRoutes())
    await openReport()
    await waitFor(() => expect(document.querySelectorAll('.vlrow').length).toBe(2))

    const pane = screen.getByRole('complementary', { name: 'Links and graph' })
    const heading = (name: RegExp): string => within(pane).getByRole('heading', { name }).textContent ?? ''
    expect(heading(/^Links/)).toBe('Links 1')
    expect(heading(/^Backlinks/)).toBe('Backlinks 1')
    expect(within(pane).getByText('Other note', { selector: '.vlnm' })).toBeInTheDocument()
    expect(within(pane).getByText('see the report')).toBeInTheDocument()
    expect(within(within(pane).getByRole('list', { name: 'graph' })).getAllByRole('listitem').length).toBeGreaterThan(1)
  })

  it('a link row opens that note', async () => {
    h = routeFetch({ ...reportRoutes(), ...otherRoutes() })
    await openReport()
    const pane = screen.getByRole('complementary', { name: 'Links and graph' })
    fireEvent.click((await within(pane).findByText('note · web')).closest('button')!)
    await screen.findByRole('heading', { level: 1, name: 'Other note' })
    expect(screen.getByTestId('where').textContent).toBe(`?note=${enc(OTHER)}`)
  })

  it('when the links cannot be read the pane says so instead of showing zero, and the note still opens', async () => {
    h = routeFetch({ ...reportRoutes(), [linksKey(REPORT_PATH)]: () => errorEnvelope(500, 'internal', 'the link index is down') })
    await openReport()
    const pane = screen.getByRole('complementary', { name: 'Links and graph' })
    expect(await within(pane).findByText('the link index is down')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'J2 run report' })).toBeInTheDocument()
  })

  it('with no note selected the pane asks for one', async () => {
    h = routeFetch({ [TREE_URL]: TREE })
    mount('/vault')
    const pane = screen.getByRole('complementary', { name: 'Links and graph' })
    expect(within(pane).getByText('Pick a note to see its graph, links and backlinks.')).toBeInTheDocument()
  })
})

describe('the whole-vault graph', () => {
  const GLOBAL = {
    nodes: [
      { id: REPORT_PATH, label: 'J2 run report', color: 0 },
      { id: OTHER, label: 'Other note', color: 0 },
      { id: 'ref:run:web/r1', label: 'Build it', color: 0 },
    ],
    edges: [],
  }

  it('is read only when Open graph is pressed; a note node opens the note and closes it, a run node does neither', async () => {
    h = routeFetch({ ...reportRoutes(), ...otherRoutes(), 'GET /api/vault/graph?scope=global': GLOBAL })
    await openReport()
    expect(h.calls().some((c) => c.url === '/api/vault/graph?scope=global')).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Open graph' }))
    const dialog = await screen.findByRole('dialog', { name: 'Vault graph' })
    await within(dialog).findByRole('button', { name: 'Build it' })
    expect(h.calls().filter((c) => c.url === '/api/vault/graph?scope=global')).toHaveLength(1)

    fireEvent.click(within(dialog).getByRole('button', { name: 'Build it' }))
    expect(screen.getByRole('dialog', { name: 'Vault graph' })).toBeInTheDocument()
    expect(screen.getByTestId('where').textContent).toBe(`?note=${enc(REPORT_PATH)}`)

    fireEvent.click(within(dialog).getByRole('button', { name: 'Other note' }))
    await screen.findByRole('heading', { level: 1, name: 'Other note' })
    expect(screen.queryByRole('dialog', { name: 'Vault graph' })).toBeNull()
    expect(screen.getByTestId('where').textContent).toBe(`?note=${enc(OTHER)}`)
  })

  describe('above the server cap the graph is clustered: one node per group, and a group can be opened', () => {
    const GLOBAL_URL = 'GET /api/vault/graph?scope=global'
    const CLUSTERED = {
      scope: 'global',
      clustered: true,
      expand: null,
      nodes: [
        { id: 'group:library', label: 'Library', type: 'library', group: 'library', color: 1, count: 118 },
        { id: 'group:web', label: 'Web design', type: 'department', group: 'web', color: 0, count: 4 },
      ],
      edges: [{ source: 'group:web', target: 'group:library', kind: 'cluster', relation: 'links', weight: 3 }],
    }
    const OPENED = {
      scope: 'global',
      clustered: true,
      expand: 'web',
      nodes: [
        { id: REPORT_PATH, label: 'J2 run report', color: 0 },
        { id: OTHER, label: 'Other note', color: 0 },
        { id: 'group:library', label: 'Library', type: 'library', group: 'library', color: 1, count: 118 },
      ],
      edges: [],
    }

    it('shows the groups with their note counts and says they are groups', async () => {
      h = routeFetch({ ...reportRoutes(), [GLOBAL_URL]: CLUSTERED })
      await openReport()
      fireEvent.click(screen.getByRole('button', { name: 'Open graph' }))
      const dialog = await screen.findByRole('dialog', { name: 'Vault graph' })
      await within(dialog).findByRole('button', { name: 'Library (118)' })
      expect(within(dialog).getByRole('button', { name: 'Web design (4)' })).toBeInTheDocument()
      expect(within(dialog).getByText('2 groups · showing departments; open one to see its notes')).toBeInTheDocument()
      expect(within(dialog).queryByRole('button', { name: 'All groups' })).toBeNull()
    })

    it('a group opens with ?expand=<group>: its notes show, a note opens, and "All groups" reads the groups again', async () => {
      h = routeFetch({ ...reportRoutes(), ...otherRoutes(), [GLOBAL_URL]: CLUSTERED, [`${GLOBAL_URL}&expand=web`]: OPENED })
      await openReport()
      fireEvent.click(screen.getByRole('button', { name: 'Open graph' }))
      const dialog = await screen.findByRole('dialog', { name: 'Vault graph' })
      fireEvent.click(await within(dialog).findByRole('button', { name: 'Web design (4)' }))

      await within(dialog).findByRole('button', { name: 'Other note' })
      expect(h.calls().filter((c) => c.url.startsWith('/api/vault/graph?scope=global')).map((c) => c.url)).toEqual([
        '/api/vault/graph?scope=global',
        '/api/vault/graph?scope=global&expand=web',
      ])
      expect(within(dialog).getByText('Notes in Web design · 3 nodes · other groups stay as one node each')).toBeInTheDocument()
      // the other group stays one cluster node, with its count
      expect(within(dialog).getByRole('button', { name: 'Library (118)' })).toBeInTheDocument()
      expect(screen.getByTestId('where').textContent).toBe(`?note=${enc(REPORT_PATH)}`)

      fireEvent.click(within(dialog).getByRole('button', { name: 'All groups' }))
      await within(dialog).findByText('2 groups · showing departments; open one to see its notes')
      expect(h.calls().filter((c) => c.url.startsWith('/api/vault/graph?scope=global')).map((c) => c.url)).toEqual([
        '/api/vault/graph?scope=global',
        '/api/vault/graph?scope=global&expand=web',
        '/api/vault/graph?scope=global',
      ])
    })

    it('a note of an opened group opens the note and closes the graph', async () => {
      h = routeFetch({ ...reportRoutes(), ...otherRoutes(), [GLOBAL_URL]: CLUSTERED, [`${GLOBAL_URL}&expand=web`]: OPENED })
      await openReport()
      fireEvent.click(screen.getByRole('button', { name: 'Open graph' }))
      const dialog = await screen.findByRole('dialog', { name: 'Vault graph' })
      fireEvent.click(await within(dialog).findByRole('button', { name: 'Web design (4)' }))
      fireEvent.click(await within(dialog).findByRole('button', { name: 'Other note' }))
      await screen.findByRole('heading', { level: 1, name: 'Other note' })
      expect(screen.queryByRole('dialog', { name: 'Vault graph' })).toBeNull()
      expect(screen.getByTestId('where').textContent).toBe(`?note=${enc(OTHER)}`)
    })

    it('a group that cannot be read says why and keeps the groups on screen', async () => {
      h = routeFetch({ ...reportRoutes(), [GLOBAL_URL]: CLUSTERED, [`${GLOBAL_URL}&expand=web`]: () => errorEnvelope(500, 'internal', 'the group is down') })
      await openReport()
      fireEvent.click(screen.getByRole('button', { name: 'Open graph' }))
      const dialog = await screen.findByRole('dialog', { name: 'Vault graph' })
      fireEvent.click(await within(dialog).findByRole('button', { name: 'Web design (4)' }))
      expect(await within(dialog).findByRole('alert')).toHaveTextContent('the group is down')
      expect(within(dialog).getByRole('button', { name: 'Library (118)' })).toBeInTheDocument()
    })
  })

  it('says why when the graph cannot be read', async () => {
    h = routeFetch({ ...reportRoutes(), 'GET /api/vault/graph?scope=global': () => errorEnvelope(500, 'internal', 'the graph is down') })
    await openReport()
    fireEvent.click(screen.getByRole('button', { name: 'Open graph' }))
    expect(await screen.findByText('the graph is down')).toBeInTheDocument()
  })
})
