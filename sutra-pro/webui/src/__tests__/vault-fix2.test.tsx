import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { fetchVaultNote } from '../api/live'
import { agoLabel } from '../lib/ago'
import { VaultScreen } from '../screens/VaultScreen'
import vaultCss from '../styles/vault.css?raw'
import liveSource from '../api/live.ts?raw'
import vaultHookSource from '../hooks/useVault.ts?raw'
import vaultTreeSource from '../screens/vault/VaultTree.tsx?raw'
import { routeFetch, type Harness, type RouteTable } from '../test/liveHarness'
import { REPORT_DOC, REPORT_GRAPH, REPORT_LINKS, REPORT_PATH, TREE, bigTree, enc, row } from '../test/fixtures/vault'

/** Wave 10 (FIX2-LIBVAULT) Vault fixes, against the exact URLs the server is asked: the pager row below the tree (TREE-7), the top-level
 *  Unfiled folder (VLT-7), a long run paged by the shared pager, never grown (FB-3, D575), the agent / run / updated chips (VLT-12, VLT-13), link rows that name their target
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

/* ---------------- FB-3: a long run is paged by the shared pager, never grown ---------------- */

describe('Vault tree: a run of more than a page is paged with numbered pages (FB-3, D575)', () => {
  it('lists 60 notes as 50 + 10 under one pager, reads the tree once and never asks for a run, and has no Show more notes', async () => {
    h = routeFetch({ [TREE_URL]: bigTree(60) })
    mount('/vault')
    await screen.findByRole('tree')
    fireEvent.click(node('d:web'))
    fireEvent.click(node('r:web/r1'))
    expect(node('r:web/r1').textContent).toBe('Build it60')
    expect(document.querySelectorAll('.vnote')).toHaveLength(50)
    const pager = document.querySelector<HTMLElement>('.vpager')!
    expect(within(pager).getByText('1–50 of 60')).toBeInTheDocument()
    fireEvent.click(within(pager).getByRole('button', { name: 'Page 2' }))
    expect(document.querySelectorAll('.vnote')).toHaveLength(10)
    expect(within(pager).getByText('51–60 of 60')).toBeInTheDocument()
    expect(screen.getByText('Doc 60')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /show more/i })).toBeNull()
    expect(screen.queryByText(/show more notes/i)).toBeNull()
    expect(calls()).toEqual([TREE_URL]) // exactly one read: no `?run=` page, however long the run
    expect(h.unmatched()).toEqual([])
  })

  it('a deep link to a note on the second page of a long run opens exactly its ancestors and turns to that page (the whole run is in the tree)', async () => {
    const last = 'departments/web/runs/r1/doc-055.md'
    h = routeFetch({ [TREE_URL]: bigTree(60), [docKey(last)]: { ...REPORT_DOC, path: last }, [linksKey(last)]: REPORT_LINKS, [graphKey(last)]: REPORT_GRAPH })
    mount(`/vault?note=${enc(last)}`)
    await waitFor(() => expect(node('d:web').getAttribute('aria-expanded')).toBe('true'))
    expect(node('r:web/r1').getAttribute('aria-expanded')).toBe('true')
    expect(node(last).getAttribute('aria-current')).toBe('true')
    expect(within(document.querySelector<HTMLElement>('.vpager')!).getByText('51–60 of 60')).toBeInTheDocument()
  })

  it('the run page route has no reader left: nothing in the client names it, and the "Show more notes" button, its hook state and its style are gone', () => {
    for (const [name, text] of [
      ['api/live.ts', liveSource],
      ['hooks/useVault.ts', vaultHookSource],
      ['screens/vault/VaultTree.tsx', vaultTreeSource],
    ] as const) {
      expect(text, name).not.toMatch(/Show more notes|fetchVaultRunPage|loadMore|moreBusy|moreError|vmore|tree\?run=/)
    }
    expect(vaultCss).not.toMatch(/\.vmore/)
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
