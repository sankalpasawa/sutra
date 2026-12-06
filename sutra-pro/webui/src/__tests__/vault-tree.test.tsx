import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { VaultScreen } from '../screens/VaultScreen'
import { routeFetch, type Harness, type RouteTable } from '../test/liveHarness'
import { REPORT_DOC, REPORT_GRAPH, REPORT_LINKS, REPORT_PATH, TREE, bigTree, enc, row } from '../test/fixtures/vault'

/** The Vault tree and the screen around it, against the exact URLs the server is asked (D536, D537). */

vi.mock('../three/GraphView', () => ({
  GraphView: ({ data }: { data: { nodes: { id: string; label: string }[] } }) => (
    <ul aria-label="graph">
      {data.nodes.map((n) => (
        <li key={n.id}>{n.label}</li>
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

const TREE_URL = 'GET /api/vault/tree'
const docKey = (p: string): string => `GET /api/vault/doc?path=${enc(p)}`
const linksKey = (p: string): string => `GET /api/vault/links?path=${enc(p)}`
const graphKey = (p: string): string => `GET /api/vault/graph?scope=local&path=${enc(p)}`

/** The three reads that open one note. */
function noteRoutes(path: string, doc: object, links: object, graph: object): RouteTable {
  return { [docKey(path)]: doc, [linksKey(path)]: links, [graphKey(path)]: graph }
}
const reportRoutes = (): RouteTable => noteRoutes(REPORT_PATH, REPORT_DOC, REPORT_LINKS, REPORT_GRAPH)

function Where(): JSX.Element {
  const loc = useLocation()
  return <output data-testid="where">{loc.search}</output>
}
function mount(url: string): ReturnType<typeof render> {
  return render(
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

const items = (): HTMLElement[] => screen.queryAllByRole('treeitem')
const expanded = (): string[] =>
  items()
    .filter((el) => el.getAttribute('aria-expanded') === 'true')
    .map((el) => el.getAttribute('data-node') ?? '')
const node = (key: string): HTMLElement => document.querySelector<HTMLElement>(`[data-node="${key}"]`)!
/** The note and the tree load independently (GET /api/vault/doc and GET /api/vault/tree), so the reader can show the note before the tree has
 *  opened its ancestors, most often when the machine is busy. Wait for the tree; never read it the moment the reader's heading appears. */
const opened = (keys: string[]): Promise<void> => waitFor(() => expect(expanded().sort()).toEqual([...keys].sort()))
const treeDrawn = (): Promise<void> => waitFor(() => expect(items().length).toBeGreaterThan(0))
const calls = (): string[] => h!.calls().map((c) => `${c.method} ${c.url}`)

describe('Vault tree: closed, nothing selected', () => {
  it('first render: every group closed, no note listed, "Pick a note", and the tree is the only request', async () => {
    h = routeFetch({ [TREE_URL]: TREE })
    mount('/vault')
    await screen.findByRole('tree', { name: 'Vault notes' })

    expect(items().length).toBeGreaterThan(0)
    expect(items().every((el) => el.getAttribute('aria-expanded') === 'false')).toBe(true)
    expect(document.querySelectorAll('[aria-expanded="true"]')).toHaveLength(0)
    expect(document.querySelectorAll('.vnote')).toHaveLength(0)
    expect(screen.getByText('Pick a note')).toBeInTheDocument()
    expect(calls()).toEqual([TREE_URL])
    expect(h.unmatched()).toEqual([])
  })

  it('the top level lists the departments, the library, the notes and the transcripts, each with its note count', async () => {
    h = routeFetch({ [TREE_URL]: TREE })
    mount('/vault')
    await screen.findByRole('tree')
    expect(items().map((el) => el.getAttribute('data-node'))).toEqual(['d:web', 'd:ops', 'unfiled', 'lib', 'notes', 'tr'])
    expect(node('d:web').textContent).toBe('Web3') // the 3 documents of its runs; its loose file is in Unfiled
    expect(node('unfiled').textContent).toBe('Unfiled1')
    expect(node('lib').textContent).toBe('Library1')
  })
})

describe('Vault tree: a selection opens exactly its ancestors', () => {
  it('?note= opens the department and the run of that note, nothing else, marks it current and asks for it once', async () => {
    h = routeFetch({ [TREE_URL]: TREE, ...reportRoutes() })
    mount(`/vault?note=${enc(REPORT_PATH)}`)
    await screen.findByRole('heading', { level: 1, name: 'J2 run report' })

    await opened(['d:web', 'r:web/r1'])
    expect(node('d:ops').getAttribute('aria-expanded')).toBe('false')
    expect(node('r:web/r2').getAttribute('aria-expanded')).toBe('false')
    expect(node('lib').getAttribute('aria-expanded')).toBe('false')
    expect(node(REPORT_PATH).getAttribute('aria-current')).toBe('true')
    expect(node('departments/web/runs/r1/plan.md').getAttribute('aria-current')).toBeNull()
    expect(calls()).toEqual([TREE_URL, docKey(REPORT_PATH), linksKey(REPORT_PATH), graphKey(REPORT_PATH)])
    expect(calls().filter((c) => c.startsWith('GET /api/vault/doc'))).toHaveLength(1)
  })

  it('a backlink into a closed branch opens only that branch (and sets ?note=)', async () => {
    const ops = 'departments/ops/runs/o1/ops.md'
    h = routeFetch({
      [TREE_URL]: TREE,
      ...reportRoutes(),
      [linksKey(REPORT_PATH)]: { ...REPORT_LINKS, backlinks: [{ source: ops, title: 'Ops note', kind: 'wikilink', relation: 'links_to', quote: null }] },
      ...noteRoutes(ops, { ...REPORT_DOC, path: ops, title: 'Ops note', content: 'Ops text.' }, { outgoing: [], backlinks: [] }, { nodes: [], edges: [] }),
    })
    mount(`/vault?note=${enc(REPORT_PATH)}`)
    await screen.findByRole('heading', { level: 1, name: 'J2 run report' })
    await opened(['d:web', 'r:web/r1'])
    expect(node('d:ops').getAttribute('aria-expanded')).toBe('false')

    fireEvent.click(await screen.findByRole('button', { name: /Ops note/ }))
    await screen.findByRole('heading', { level: 1, name: 'Ops note' })

    expect(screen.getByTestId('where').textContent).toBe(`?note=${enc(ops)}`)
    await opened(['d:ops', 'd:web', 'r:ops/o1', 'r:web/r1'])
    expect(node('r:web/r2').getAttribute('aria-expanded')).toBe('false')
    expect(node('lib').getAttribute('aria-expanded')).toBe('false')
    expect(node('tr').getAttribute('aria-expanded')).toBe('false')
    expect(node(ops).getAttribute('aria-current')).toBe('true')
  })

  it('the person closing a revealed branch stays closed through re-renders', async () => {
    h = routeFetch({ [TREE_URL]: TREE, ...reportRoutes() })
    mount(`/vault?note=${enc(REPORT_PATH)}`)
    await screen.findByRole('heading', { level: 1, name: 'J2 run report' })
    await opened(['d:web', 'r:web/r1'])
    expect(node('r:web/r1').getAttribute('aria-expanded')).toBe('true')

    fireEvent.click(node('r:web/r1'))
    expect(node('r:web/r1').getAttribute('aria-expanded')).toBe('false')

    // state changes inside the tree: the box is typed in and cleared before the search delay, then the tree is toggled
    const box = screen.getByRole('searchbox', { name: 'Search the vault' })
    fireEvent.change(box, { target: { value: 'x' } })
    fireEvent.change(box, { target: { value: '' } })
    fireEvent.click(node('d:ops'))
    fireEvent.click(node('d:ops'))
    expect(node('r:web/r1').getAttribute('aria-expanded')).toBe('false')
    expect(node('d:web').getAttribute('aria-expanded')).toBe('true')
    expect(h.unmatched()).toEqual([])
  })

  it('a note the tree does not hold (a packaged generic) opens nothing in the tree, but the reader shows it', async () => {
    const generic = 'library/prd/other-generic.md'
    h = routeFetch({
      [TREE_URL]: TREE,
      ...noteRoutes(generic, { ...REPORT_DOC, path: generic, title: 'Other generic', filing: { department: null, run: null, agent: null }, content: 'Packaged text.' }, { outgoing: [], backlinks: [] }, { nodes: [], edges: [] }),
    })
    mount(`/vault?note=${enc(generic)}`)
    await screen.findByRole('heading', { level: 1, name: 'Other generic' })
    await treeDrawn() // an empty list before the tree is drawn would pass this check for the wrong reason

    expect(expanded()).toEqual([])
    expect(document.querySelector('[aria-current="true"]')).toBeNull()
    expect(screen.getByText('Packaged text.')).toBeInTheDocument()
  })

  it('"Collapse all" closes everything and there is no way to expand everything', async () => {
    h = routeFetch({ [TREE_URL]: TREE, ...reportRoutes() })
    mount(`/vault?note=${enc(REPORT_PATH)}`)
    await screen.findByRole('heading', { level: 1, name: 'J2 run report' })
    await opened(['d:web', 'r:web/r1'])
    expect(screen.queryByRole('button', { name: /expand all/i })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }))
    expect(node('d:web').getAttribute('aria-expanded')).toBe('false')
    await waitFor(() => expect(expanded()).toEqual([])) // the run inside leaves with the fold's exit animation
  })
})

describe('Vault tree: groups page at 50', () => {
  const open = (): void => {
    fireEvent.click(node('d:web'))
    fireEvent.click(node('r:web/r1'))
  }

  it('a group of 120 notes shows 50 rows "1–50 of 120", and Next shows "51–100 of 120"', async () => {
    h = routeFetch({ [TREE_URL]: bigTree(120) })
    mount('/vault')
    await screen.findByRole('tree')
    open()

    expect(document.querySelectorAll('.vnote')).toHaveLength(50)
    expect(screen.getByText('1–50 of 120')).toBeInTheDocument()
    expect(screen.getByText('Doc 1')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByText('51–100 of 120')).toBeInTheDocument()
    expect(document.querySelectorAll('.vnote')).toHaveLength(50)
    expect(screen.getByText('Doc 51')).toBeInTheDocument()
    expect(screen.queryByText('Doc 1')).toBeNull()
  })

  it('a group that fits one page has no pager', async () => {
    h = routeFetch({ [TREE_URL]: bigTree(50) })
    mount('/vault')
    await screen.findByRole('tree')
    open()
    expect(document.querySelectorAll('.vnote')).toHaveLength(50)
    expect(screen.queryByRole('navigation')).toBeNull()
  })

  it('revealing a note turns its group to the page that holds it', async () => {
    const last = 'departments/web/runs/r1/doc-120.md'
    h = routeFetch({
      [TREE_URL]: bigTree(120),
      ...noteRoutes(last, { ...REPORT_DOC, path: last, title: 'Doc 120', content: 'Last one.' }, { outgoing: [], backlinks: [] }, { nodes: [], edges: [] }),
    })
    mount(`/vault?note=${enc(last)}`)
    await screen.findByRole('heading', { level: 1, name: 'Doc 120' })

    await waitFor(() => expect(screen.getByText('101–120 of 120')).toBeInTheDocument())
    expect(node(last).getAttribute('aria-current')).toBe('true')
    expect(document.querySelectorAll('.vnote')).toHaveLength(20)
  })
})

describe('Vault tree: the server folded it', () => {
  it('says so when `truncated` is true', async () => {
    h = routeFetch({ [TREE_URL]: { ...TREE, truncated: true, doc_rows: 4000 } })
    mount('/vault')
    await screen.findByRole('tree')
    expect(screen.getByText('Showing the newest 4,000 notes')).toBeInTheDocument()
  })

  it('says nothing when it is not', async () => {
    h = routeFetch({ [TREE_URL]: TREE })
    mount('/vault')
    await screen.findByRole('tree')
    expect(screen.queryByText(/Showing the newest/)).toBeNull()
  })
})

describe('Vault tree: states', () => {
  it('shows the server\'s own words when the vault is off', async () => {
    h = routeFetch({
      [TREE_URL]: () =>
        new Response(JSON.stringify({ error: { code: 'not_found', message: 'the vault is off: set SUTRA_VAULT_V1=1' } }), { status: 404, headers: { 'Content-Type': 'application/json' } }),
    })
    mount('/vault')
    expect(await screen.findByRole('alert')).toHaveTextContent('the vault is off: set SUTRA_VAULT_V1=1')
    expect(screen.queryByRole('tree')).toBeNull()
  })

  it('an empty vault says nothing has been filed, and lists no sample rows', async () => {
    h = routeFetch({ [TREE_URL]: { departments: [], unfiled: [], library: { templates: [], skills: [] }, notes: [], transcripts: [], doc_rows: 0, truncated: false } })
    mount('/vault')
    expect(await screen.findByText('Nothing has been filed in the vault yet.')).toBeInTheDocument()
    expect(items()).toHaveLength(0)
  })

  it('a struck row (listed, gone from disk) is drawn struck and is not opened by a click', async () => {
    const gone = 'departments/web/runs/r1/gone.md'
    const t = { ...TREE, departments: [{ ...TREE.departments[0], runs: [{ ...TREE.departments[0].runs[0], docs: [row(gone, 'Gone', { missing: true })] }] }] }
    h = routeFetch({ [TREE_URL]: t })
    mount('/vault')
    await screen.findByRole('tree')
    fireEvent.click(node('d:web'))
    fireEvent.click(node('r:web/r1'))
    fireEvent.click(node(gone))
    expect(screen.getByTestId('where').textContent).toBe('')
    expect(node(gone).className).toContain('missing')
    expect(calls()).toEqual([TREE_URL])
  })
})
