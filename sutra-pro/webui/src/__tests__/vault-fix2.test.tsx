import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { fetchVaultNote, fetchVaultRunPage } from '../api/live'
import { agoLabel } from '../lib/ago'
import { VaultScreen } from '../screens/VaultScreen'
import vaultCss from '../styles/vault.css?raw'
import { errorEnvelope, routeFetch, type Harness, type RouteTable } from '../test/liveHarness'
import { REPORT_DOC, REPORT_GRAPH, REPORT_LINKS, REPORT_PATH, TREE, bigTree, enc, row } from '../test/fixtures/vault'

/** Wave 10 (FIX2-LIBVAULT) Vault fixes, against the exact URLs the server is asked: the pager row below the tree (TREE-7), the top-level
 *  Unfiled folder (VLT-7), the paged run route (FB-3), the agent / run / updated chips (VLT-12, VLT-13), link rows that name their target
 *  (VLT-18), the caption strip (VLT-17) and the empty global graph (VLT-10). */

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
  vi.restoreAllMocks()
})

const TREE_URL = 'GET /api/vault/tree'
const docKey = (p: string): string => `GET /api/vault/doc?path=${enc(p)}`
const linksKey = (p: string): string => `GET /api/vault/links?path=${enc(p)}`
const graphKey = (p: string): string => `GET /api/vault/graph?scope=local&path=${enc(p)}`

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
const node = (key: string): HTMLElement => document.querySelector<HTMLElement>(`[data-node="${key}"]`)!
const calls = (): string[] => h!.calls().map((c) => `${c.method} ${c.url}`)
const reportRoutes = (doc: object = REPORT_DOC): RouteTable => ({
  [TREE_URL]: TREE,
  [docKey(REPORT_PATH)]: doc,
  [linksKey(REPORT_PATH)]: REPORT_LINKS,
  [graphKey(REPORT_PATH)]: REPORT_GRAPH,
})

/* ---------------- TREE-7: the pager is one row below the scrolling tree ---------------- */

describe('Vault tree: the pager of a long group sits below the scrolling region', () => {
  const open = (): void => {
    fireEvent.click(node('d:web'))
    fireEvent.click(node('r:web/r1'))
  }

  it('is outside .vtree-scroll, after it, inside the one row that names the group; closing the group takes it away', async () => {
    h = routeFetch({ [TREE_URL]: bigTree(120) })
    mount('/vault')
    await screen.findByRole('tree')
    expect(document.querySelector('.vpager')).toHaveAttribute('hidden') // nothing is long yet
    open()

    const nav = await screen.findByRole('navigation', { name: 'Build it pages' })
    const scroll = document.querySelector('.vtree-scroll')!
    const foot = document.querySelector('.vpager')!
    expect(foot).not.toHaveAttribute('hidden')
    expect(scroll.contains(nav)).toBe(false)
    expect(foot.contains(nav)).toBe(true)
    expect(foot.previousElementSibling).toBe(scroll)
    expect(foot.querySelector('.vpager-of')?.textContent).toBe('Build it')
    expect(within(foot as HTMLElement).getByText('1–50 of 120')).toBeInTheDocument()

    fireEvent.click(within(foot as HTMLElement).getByRole('button', { name: 'Next' }))
    expect(within(foot as HTMLElement).getByText('51–100 of 120')).toBeInTheDocument()
    expect(document.querySelectorAll('.vnote')).toHaveLength(50)

    fireEvent.click(node('r:web/r1')) // close the run
    await waitFor(() => expect(document.querySelector('.vpager')).toHaveAttribute('hidden'))
    expect(screen.queryByRole('navigation', { name: 'Build it pages' })).toBeNull()
  })
})

/* ---------------- VLT-7: one top-level Unfiled folder ---------------- */

describe('Vault tree: a top-level Unfiled folder', () => {
  it('gathers every note that belongs to no run, of a listed department or not, with its own icon', async () => {
    const t = {
      ...TREE,
      unfiled: [
        { ...row('departments/web/loose.md', 'A loose file'), department: 'web' },
        { ...row('departments/gone/x.md', 'X'), department: 'gone' },
      ],
    }
    h = routeFetch({ [TREE_URL]: t })
    mount('/vault')
    await screen.findByRole('tree')
    expect(Array.from(document.querySelectorAll('[role="treeitem"][aria-level="1"]')).map((el) => el.getAttribute('data-node'))).toEqual([
      'd:web',
      'd:ops',
      'unfiled',
      'lib',
      'notes',
      'tr',
    ])
    expect(node('d:web').textContent).toBe('Web3') // its runs only
    fireEvent.click(node('unfiled'))
    expect(Array.from(document.querySelectorAll('[role="group"][aria-label="Unfiled"] .vnote')).map((el) => el.textContent)).toEqual(['A loose file', 'X'])
    expect(node('unfiled').querySelector('svg[data-glyph="unfiled"]')).not.toBeNull()
    expect(node('d:web').querySelector('svg[data-glyph="unfiled"]')).toBeNull()
  })
})

/* ---------------- FB-3: the paged run route ---------------- */

describe('Vault tree: the rest of a run is read a page at a time', () => {
  const rows = (from: number, to: number): Record<string, unknown>[] =>
    Array.from({ length: to - from }, (_, i) => row(`departments/web/runs/r1/doc-${String(from + i + 1).padStart(3, '0')}.md`, `Doc ${from + i + 1}`))
  /** A tree whose run block lists 24 of its 30 notes: the server says `count: 30`. */
  const cut = (): object => {
    const t = bigTree(24) as unknown as { departments: Array<{ runs: Array<{ count: number; docs: unknown[] }> }> }
    t.departments[0].runs[0].count = 30
    return t
  }
  const RUN_PAGE = 'GET /api/vault/tree?run=run%3Aweb%2Fr1&offset=24&limit=24'

  it('"Show more notes" reads the next page by its exact URL, appends its notes and goes when the run has no more', async () => {
    h = routeFetch({ [TREE_URL]: cut(), [RUN_PAGE]: { docs: rows(24, 30), total: 30, offset: 24, limit: 24 } })
    mount('/vault')
    await screen.findByRole('tree')
    fireEvent.click(node('d:web'))
    fireEvent.click(node('r:web/r1'))
    expect(document.querySelectorAll('.vnote')).toHaveLength(24)
    expect(node('r:web/r1').textContent).toBe('Build it30') // the server's count, not what was listed

    fireEvent.click(screen.getByRole('button', { name: 'Show more notes' }))
    await waitFor(() => expect(document.querySelectorAll('.vnote')).toHaveLength(30))
    expect(screen.getByText('Doc 30')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Show more notes' })).toBeNull()
    expect(calls()).toEqual([TREE_URL, RUN_PAGE])
    expect(h.unmatched()).toEqual([])
  })

  it('a page that fails says why, keeps what is listed and can be asked again', async () => {
    let tries = 0
    h = routeFetch({
      [TREE_URL]: cut(),
      [RUN_PAGE]: () => (++tries === 1 ? errorEnvelope(500, 'internal', 'the page could not be read') : { docs: rows(24, 30), total: 30, offset: 24, limit: 24 }),
    })
    mount('/vault')
    await screen.findByRole('tree')
    fireEvent.click(node('d:web'))
    fireEvent.click(node('r:web/r1'))
    fireEvent.click(screen.getByRole('button', { name: 'Show more notes' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('the page could not be read')
    expect(document.querySelectorAll('.vnote')).toHaveLength(24)
    fireEvent.click(screen.getByRole('button', { name: 'Show more notes' }))
    await waitFor(() => expect(document.querySelectorAll('.vnote')).toHaveLength(30))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('a run the tree lists in full has no button', async () => {
    h = routeFetch({ [TREE_URL]: bigTree(24) })
    mount('/vault')
    await screen.findByRole('tree')
    fireEvent.click(node('d:web'))
    fireEvent.click(node('r:web/r1'))
    expect(screen.queryByRole('button', { name: 'Show more notes' })).toBeNull()
    expect(calls()).toEqual([TREE_URL])
  })

  it('fetchVaultRunPage asks the run route with its three parameters and says where the next page starts', async () => {
    h = routeFetch({ [RUN_PAGE]: { docs: rows(24, 48), total: 60, offset: 24, limit: 24 } })
    const page = await fetchVaultRunPage('run:web/r1', 24, 24)
    expect(h.calls()).toEqual([{ method: 'GET', url: '/api/vault/tree?run=run%3Aweb%2Fr1&offset=24&limit=24' }])
    expect(page.nodes).toHaveLength(24)
    expect(page.next).toBe(48)
    h.restore()
    h = routeFetch({ [RUN_PAGE]: { docs: rows(24, 30), total: 30, offset: 24, limit: 24 } })
    expect((await fetchVaultRunPage('run:web/r1', 24, 24)).next).toBeNull()
  })
})

/* ---------------- VLT-12 / VLT-13: the chips ---------------- */

describe('a note\'s chips come from what the server says of it', () => {
  const NOW = 1_800_000_000_000
  const docWith = (frontmatter: object, filing: object = {}, meta: object = { mtime: 1 }): object => ({ ...REPORT_DOC, filing, frontmatter, meta })
  const chipsOf = async (doc: object) => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW)
    h = routeFetch({ [docKey(REPORT_PATH)]: doc })
    const note = await fetchVaultNote(REPORT_PATH)
    h.restore()
    h = null
    return note.chips
  }

  it('kind, the agent with its initials and a colour, the run, the version and "updated 2h ago", in that order', async () => {
    const chips = await chipsOf(docWith({ kind: 'note', agent: 'W-3', run: 'r-241', version: 3, mtime: NOW / 1000 - 7200 }))
    expect(chips.map((c) => [c.label, c.tone, c.initials])).toEqual([
      ['note', 'type', undefined],
      ['W-3', 'agent', 'W3'],
      ['run r-241', 'plain', undefined],
      ['v3', 'plain', undefined],
      ['updated 2h ago', 'plain', undefined],
    ])
    expect(chips[1].color).toMatch(/^#[0-9A-F]{6}$/i)
    expect((await chipsOf(docWith({ agent: 'W-3' })))[1].color).toBe(chips[1].color) // the same agent is the same colour
  })

  it('a fact the server does not give is no chip; the filing stands in for a missing front-matter agent and run', async () => {
    expect((await chipsOf(docWith({ kind: 'note' }, {}, {}))).map((c) => c.label)).toEqual(['note'])
    const chips = await chipsOf(docWith({ kind: 'note' }, { agent: { name: 'identity' }, run: { id: 'r1', title: 'Build it' } }, {}))
    expect(chips.map((c) => c.label)).toEqual(['note', 'identity', 'run r1'])
    expect(chips[1].initials).toBe('ID')
  })

  it('the reader draws the agent chip with its initials in a coloured square (class vwho)', async () => {
    h = routeFetch(reportRoutes(docWith({ kind: 'note', agent: 'W-3' })))
    mount(`/vault?note=${enc(REPORT_PATH)}`)
    await screen.findByRole('heading', { level: 1, name: 'J2 run report' })
    const who = document.querySelector<HTMLElement>('.vfm .vwho')!
    expect(who.textContent).toBe('W3')
    expect(who.style.background).not.toBe('')
    expect(who.parentElement?.textContent).toBe('W3W-3')
    expect(vaultCss).toMatch(/\n\.vwho \{[^}]*border-radius/)
  })

  it('agoLabel: just now, minutes, hours, days, then the date', () => {
    const now = 1_800_000_000_000
    const at = (secondsAgo: number): string => agoLabel(now / 1000 - secondsAgo, now)
    expect([at(5), at(59), at(60), at(3599), at(3600), at(86399), at(86400), at(29 * 86400)]).toEqual(['just now', 'just now', '1m ago', '59m ago', '1h ago', '23h ago', '1d ago', '29d ago'])
    expect(at(30 * 86400)).toBe('2026-12-16')
    expect(agoLabel(now / 1000 + 500, now)).toBe('just now')
  })
})

/* ---------------- VLT-18: a link row names what its target is ---------------- */

describe('the links name their target', () => {
  it('the subtitle is the target\'s kind and department from the local graph; a target the graph does not hold says how it links', async () => {
    const links = {
      ...REPORT_LINKS,
      outgoing: [
        ...REPORT_LINKS.outgoing,
        { target: 'departments/web/runs/r9/far.md', type: 'note', title: 'Far note', kind: 'wikilink', relation: 'links_to', resolved: true },
      ],
    }
    h = routeFetch({ ...reportRoutes(), [linksKey(REPORT_PATH)]: links })
    mount(`/vault?note=${enc(REPORT_PATH)}`)
    await screen.findByRole('heading', { level: 1, name: 'J2 run report' })
    const pane = screen.getByRole('complementary', { name: 'Links and graph' })
    const other = (await within(pane).findByText('Other note', { selector: '.vlnm' })).closest('button')!
    await waitFor(() => expect(other.querySelector('.vlq')?.textContent).toBe('note · web'))
    const far = within(pane).getByText('Far note', { selector: '.vlnm' }).closest('button')!
    expect(far.querySelector('.vlq')?.textContent).toBe('links to')
  })
})

/* ---------------- VLT-17: the caption has a strip of its own ---------------- */

describe('the local graph caption', () => {
  it('sits in a strip after the canvas box, not over it', async () => {
    h = routeFetch(reportRoutes())
    mount(`/vault?note=${enc(REPORT_PATH)}`)
    await screen.findByRole('heading', { level: 1, name: 'J2 run report' })
    const wrap = await waitFor(() => {
      const w = document.querySelector<HTMLElement>('.vgraph-wrap')
      if (!w) throw new Error('no graph yet')
      return w
    })
    const canvas = wrap.querySelector('.vgraph-canvas')!
    const caption = wrap.querySelector('.vglabel')!
    expect(caption.textContent).toBe('this note and its neighbours · color = department')
    expect(canvas.querySelector('[aria-label="graph"]')).not.toBeNull()
    expect(canvas.contains(caption)).toBe(false)
    expect(canvas.nextElementSibling).toBe(caption)
  })

  it('the stylesheet gives the caption flow layout, never an absolute box over the canvas', () => {
    const decl = (sel: string): string => new RegExp(`\\n${sel.replace('.', '\\.')} \\{([^}]*)\\}`).exec(vaultCss)![1]
    expect(decl('.vglabel')).not.toContain('position: absolute')
    expect(decl('.vglabel')).toContain('flex: none')
    expect(decl('.vgraph-wrap')).toContain('flex-direction: column')
  })
})

/* ---------------- VLT-10: an empty global graph says so ---------------- */

describe('the whole-vault graph with nothing in it', () => {
  it('says "Nothing filed yet" instead of an empty dark stage, and draws no graph', async () => {
    h = routeFetch({ [TREE_URL]: TREE, 'GET /api/vault/graph?scope=global': { scope: 'global', center: null, nodes: [], edges: [], truncated: false, clustered: false, expand: null } })
    mount('/vault')
    await screen.findByRole('tree')
    fireEvent.click(screen.getByRole('button', { name: 'Open graph' }))
    const dialog = await screen.findByRole('dialog', { name: 'Vault graph' })
    expect(await within(dialog).findByText('Nothing filed yet')).toBeInTheDocument()
    expect(within(dialog).queryByRole('list', { name: 'graph' })).toBeNull()
    expect(within(dialog).getByText('0 nodes · color = department')).toBeInTheDocument()
  })

  it('a graph with nodes is drawn', async () => {
    h = routeFetch({
      [TREE_URL]: TREE,
      'GET /api/vault/graph?scope=global': { scope: 'global', nodes: [{ id: REPORT_PATH, label: 'J2 run report', color: 0 }], edges: [], truncated: false, clustered: false, expand: null },
    })
    mount('/vault')
    await screen.findByRole('tree')
    fireEvent.click(screen.getByRole('button', { name: 'Open graph' }))
    const dialog = await screen.findByRole('dialog', { name: 'Vault graph' })
    expect(await within(dialog).findByRole('list', { name: 'graph' })).toBeInTheDocument()
    expect(within(dialog).queryByText('Nothing filed yet')).toBeNull()
  })
})
