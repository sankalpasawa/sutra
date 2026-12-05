/** The Vault inside the app shell (D534): `/vault` is one more route under StandardLayout, so it has the one sidebar (the 68px icon
 *  rail there), the one theme toggle and the one badge primitive. The whole App is mounted against the exact URLs the served app
 *  reads; a URL that is not in the table is a failure. Nothing here starts a run or calls a model. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { TREE } from '../test/fixtures/vault'
import shellCss from '../styles/shell.css?raw'
import vaultCss from '../styles/vault.css?raw'

/** Every source file of the app (the stack-rules gate reads them the same way), keyed by its path under src/. */
const SOURCES = import.meta.glob<string>('../**/*.{ts,tsx,css}', { query: '?raw', import: 'default', eager: true })

// the served app: LIVE is on, so every read goes through the stubbed fetch, never to a mock
vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())

vi.mock('../three/GraphView', () => ({ GraphView: () => <div data-testid="graph" /> }))

const needsYou = (n: number): unknown[] =>
  Array.from({ length: n }, (_, i) => ({ id: `m${i}`, kind: 'question', dept: 'inbox', text: 'A question', session_id: 'cs_dept_inbox' }))

let h: Harness | null = null
let store: { settled: () => Promise<void> } | null = null

/** The whole App at `entry`, on a fresh module graph (a fresh team list, sections store and badge count). */
async function mountApp(entry: string, rows = 0): Promise<void> {
  h?.restore()
  h = routeFetch({
    'GET /api/departments': [],
    'GET /api/needs-you': needsYou(rows),
    'GET /api/sections': { version: 1, sections: [] },
    'GET /api/projects': [],
    'GET /api/vault/tree': TREE,
    // the start screen, which is what `/` shows
    'GET /api/chat/system': { agents: [] },
  })
  vi.resetModules()
  const { default: App } = await import('../App')
  store = (await import('../hooks/useSections')).sectionsStore
  render(
    <MemoryRouter initialEntries={[entry]}>
      <App />
    </MemoryRouter>,
  )
}

const sidebars = (): HTMLElement[] => screen.queryAllByRole('navigation', { name: 'Projects and sections' })
const themeToggles = (): HTMLElement[] => screen.queryAllByRole('button', { name: /Switch to (light|dark) theme/ })

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})
afterEach(async () => {
  cleanup()
  await act(() => store?.settled() ?? Promise.resolve())
  h?.restore()
  h = null
  vi.restoreAllMocks()
})

describe('/vault has the one app sidebar, as the icon rail', () => {
  it('exactly one sidebar at /vault and it is collapsed; at / it is the full one; the collapse button opens the rail', async () => {
    await mountApp('/vault')
    expect(await screen.findByRole('heading', { name: 'Vault' })).toBeInTheDocument()
    expect(sidebars()).toHaveLength(1)
    const rail = sidebars()[0]
    expect(rail).toHaveClass('collapsed')
    fireEvent.click(within(rail).getByRole('button', { name: 'Expand sidebar' }))
    expect(sidebars()).toHaveLength(1)
    expect(sidebars()[0]).not.toHaveClass('collapsed')
    expect(within(sidebars()[0]).getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument()
    expect(h!.unmatched()).toEqual([])

    cleanup()
    await mountApp('/')
    expect(await screen.findByRole('heading', { name: 'What should we make next?' })).toBeInTheDocument()
    expect(sidebars()).toHaveLength(1)
    expect(sidebars()[0]).not.toHaveClass('collapsed')
  })

  it('the Vault page draws inside the shared main pane, beside the sidebar, with its tree, reader and links panes', async () => {
    await mountApp('/vault')
    await screen.findByRole('heading', { name: 'Vault' })
    const app = document.querySelector('.app')!
    const main = app.querySelector(':scope > main.main')!
    expect(app.querySelectorAll(':scope > nav.sidebar')).toHaveLength(1)
    expect(main.querySelector('.vault')).not.toBeNull()
    expect(main.querySelector('.vtree')).not.toBeNull()
    expect(main.querySelector('.vreader')).not.toBeNull()
    expect(main.querySelector('aside.vlinks')).not.toBeNull()
  })

  it('has one theme toggle and no ribbon', async () => {
    await mountApp('/vault')
    await screen.findByRole('heading', { name: 'Vault' })
    expect(themeToggles()).toHaveLength(1)
    expect(document.querySelector('.ribbon')).toBeNull()
    expect(document.querySelector('.vault-app')).toBeNull()
  })
})

describe('the Attention badge in the collapsed sidebar', () => {
  it('is a badge dot "2" inside the nav item\'s one badge anchor when /api/needs-you returns 2 rows', async () => {
    await mountApp('/vault', 2)
    const rail = (await screen.findAllByRole('navigation', { name: 'Projects and sections' }))[0]
    expect(rail).toHaveClass('collapsed')
    const dot = await waitFor(() => {
      const el = rail.querySelector<HTMLElement>('a[href="/attention"] .badge-anchor .badge-dot')
      if (!el) throw new Error('no badge dot yet')
      return el
    })
    expect(dot).toHaveTextContent('2')
    expect(dot).toHaveAttribute('aria-label', '2 waiting')
    // one grid: the bell and its dot share the one anchor, and no second badge recipe is drawn in the rail
    expect(rail.querySelectorAll('.badge-dot')).toHaveLength(1)
    expect(rail.querySelectorAll('.bdg, .badge, .ph-badge')).toHaveLength(0)
    expect(h!.calls().filter((c) => c.url === '/api/needs-you')).not.toHaveLength(0)
  })

  it('draws no dot at count 0', async () => {
    await mountApp('/vault', 0)
    const rail = await screen.findByRole('navigation', { name: 'Projects and sections' })
    await waitFor(() => expect(h!.calls().some((c) => c.url === '/api/needs-you')).toBe(true))
    expect(rail.querySelector('a[href="/attention"] .badge-anchor')).not.toBeNull()
    expect(rail.querySelector('.badge-dot')).toBeNull()
  })
})

describe('the links pane under the compact sidebar', () => {
  it('starts closed, and the "Links and graph" button toggles the open state', async () => {
    await mountApp('/vault')
    await screen.findByRole('heading', { name: 'Vault' })
    const vault = document.querySelector('.vault')!
    const toggle = screen.getByRole('button', { name: 'Links and graph' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(vault).not.toHaveClass('links-open')
    fireEvent.click(toggle)
    expect(screen.getByRole('button', { name: 'Hide links' })).toHaveAttribute('aria-expanded', 'true')
    expect(vault).toHaveClass('links-open')
    fireEvent.click(screen.getByRole('button', { name: 'Hide links' }))
    expect(vault).not.toHaveClass('links-open')
  })
})

describe('the ribbon CSS is gone and the Vault fits the main pane', () => {
  it('shell.css has no .ribbon / .rico / .bdg / .vault-app / .spring rule', () => {
    for (const cls of ['ribbon', 'rico', 'bdg', 'vault-app', 'spring']) {
      expect(new RegExp(`\\.${cls}(?![\\w-])`).test(shellCss), `.${cls} is still styled in shell.css`).toBe(false)
    }
  })

  it('no source file mentions Ribbon or VaultLayout', () => {
    const files = Object.keys(SOURCES)
    expect(files.length).toBeGreaterThan(100) // the glob found the app, so an empty hit list means something
    const hits = files.filter((f) => !f.endsWith('vault-shell.test.tsx') && /\bRibbon\b|VaultLayout/.test(SOURCES[f]))
    expect(hits).toEqual([])
  })

  it('vault.css lays the links pane over the reader below 1280px and keeps it beside the reader above', () => {
    expect(vaultCss).toMatch(/@media \(max-width: 1279px\) \{[\s\S]*\.vlinks \{[^}]*position: absolute/)
    expect(vaultCss).toMatch(/\.vlinks \{\s*width: 320px;/)
    expect(vaultCss).toMatch(/\.vtree \{\s*width: 264px;/)
    expect(vaultCss).not.toMatch(/\.vlinks \{\s*display: none/)
  })
})
