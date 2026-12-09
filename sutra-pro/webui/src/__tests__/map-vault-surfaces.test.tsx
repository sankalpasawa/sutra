/** D530: the Map and the Vault graphs are Three.js scenes, loaded lazily inside WebGLBoundary, with a 2D / List drawing when the scene cannot
 *  run. `graph-surfaces.test.tsx` covers the Agent Org workflow and chart; this covers the other two surfaces:
 *   - the Map (AgentOrgScreen, view Map) mounts the lazy SolarSystem scene (a Canvas) and, when the Canvas throws, shows the Teams list;
 *   - the Vault's local graph (the links pane) and its global graph (Open graph) mount the lazy Graph3D scene (a Canvas) and, when the
 *     Canvas throws or the viewer prefers reduced motion, draw the same nodes as the 2D picture (`svg.g2d`) with their labels.
 *  `@react-three/fiber`'s Canvas is stood in for ONLY here (a Canvas cannot run in jsdom), by a div, or by a throw. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AgentOrgScreen } from '../screens/AgentOrgScreen'
import { VaultScreen } from '../screens/VaultScreen'
import { routeFetch, type Harness, type RouteTable } from '../test/liveHarness'
import { REPORT_DOC, REPORT_GRAPH, REPORT_LINKS, REPORT_PATH, TREE, enc } from '../test/fixtures/vault'

/** The first lazy `import()` of a scene transforms three.js on a cold cache: well over findBy's default 1s on a loaded machine. */
const COLD = { timeout: 15000 }
const stub = vi.hoisted(() => ({ fail: false, reduce: false }))

vi.mock('@react-three/fiber', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@react-three/fiber')>()
  return {
    ...actual,
    Canvas: () => {
      if (stub.fail) throw new Error('WebGL context lost')
      return <div data-testid="r3f-canvas" />
    },
  }
})
vi.mock('framer-motion', async (importOriginal) => ({ ...(await importOriginal<typeof import('framer-motion')>()), useReducedMotion: () => stub.reduce }))

let harness: Harness
beforeEach(() => {
  stub.fail = false
  stub.reduce = false
})
afterEach(() => {
  cleanup()
  harness.restore()
  vi.restoreAllMocks()
})

/* ---------------- the Map ---------------- */

const GRAPH = {
  version: 1,
  chart_version: 1,
  nodes: [
    { id: 'root', kind: 'root', label: 'Sutra Pro', status: 'idle', chat_session_id: 'cs_org' },
    { id: 'web-design', kind: 'department', label: 'sutra-pulse', status: 'idle', dept_id: 'web-design', chat_session_id: 'cs_0000000000aa' },
  ],
  edges: [{ src: 'root', dst: 'web-design', kind: 'contains' }],
}
const CHART = [
  { id: 'root', kind: 'root', name: 'Sutra Pro', parent_id: null, position: 0 },
  { id: 'web-design', kind: 'department', name: 'sutra-pulse', parent_id: 'root', position: 0, purpose: 'Design' },
]
const DEPARTMENTS = [{ id: 'web-design', name: 'sutra-pulse', purpose: 'Design', node_status: 'waiting', last_status: null, live_task_id: null, session_id: 'cs_dept_web-design', functions: [] }]
const ORG: RouteTable = {
  'GET /api/state?dept=web-design&since=1000000000': { status: 'running' }, // the team is being made: the Agent Org asks whether its run is quiet (D611); this one is not
  'GET /api/graph?level=chart': GRAPH,
  'GET /api/chart': { version: 1, nodes: CHART },
  'GET /api/chart/notes': { notes: [], total: 0 },
  'GET /api/chart/changes?limit=50&newest=true': [],
  'GET /api/chats': [],
  'GET /api/departments': DEPARTMENTS,
  'GET /api/needs-you': [],
}

function openMap(): void {
  harness = routeFetch(ORG)
  render(
    <MemoryRouter initialEntries={['/agent-org']}>
      <AgentOrgScreen />
    </MemoryRouter>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Map' }))
}

describe('the Map is a lazy Three.js scene inside WebGLBoundary', () => {
  it('mounts the scene (a Canvas) and not the Teams list', async () => {
    openMap()
    expect(await screen.findByTestId('r3f-canvas', {}, COLD)).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Teams' })).toBeNull()
    expect(harness.unmatched()).toEqual([])
  })

  it('a scene that cannot run (the Canvas throws) falls back to the Teams list, each team a link to its page', async () => {
    stub.fail = true
    vi.spyOn(console, 'error').mockImplementation(() => {})
    openMap()
    const list = await screen.findByRole('list', { name: 'Teams' }, COLD)
    expect(screen.queryByTestId('r3f-canvas')).toBeNull()
    expect(within(list).getByRole('link', { name: 'sutra-pulse' })).toHaveAttribute('href', '/team/web-design')
  })
})

/* ---------------- the Vault graphs ---------------- */

const VAULT: RouteTable = {
  'GET /api/vault/tree': TREE,
  [`GET /api/vault/doc?path=${enc(REPORT_PATH)}`]: REPORT_DOC,
  [`GET /api/vault/links?path=${enc(REPORT_PATH)}`]: REPORT_LINKS,
  [`GET /api/vault/graph?scope=local&path=${enc(REPORT_PATH)}`]: REPORT_GRAPH,
  'GET /api/vault/graph?scope=global': { scope: 'global', center: null, nodes: REPORT_GRAPH.nodes, edges: [], truncated: false, clustered: false, expand: null },
}

async function openVault(): Promise<HTMLElement> {
  harness = routeFetch(VAULT)
  render(
    <MemoryRouter initialEntries={[`/vault?note=${enc(REPORT_PATH)}`]}>
      <VaultScreen />
    </MemoryRouter>,
  )
  await screen.findByRole('heading', { level: 1, name: 'J2 run report' })
  return screen.getByRole('complementary', { name: 'Links and graph' })
}

describe('the Vault local graph', () => {
  it('mounts the lazy scene (a Canvas), not the 2D picture', async () => {
    const pane = await openVault()
    expect(await within(pane).findByTestId('r3f-canvas', {}, COLD)).toBeInTheDocument()
    expect(pane.querySelector('svg.g2d')).toBeNull()
  })

  it('a scene that cannot run falls back to the 2D picture with the same node labels', async () => {
    stub.fail = true
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const pane = await openVault()
    await within(pane).findByText('Other note', { selector: 'text.g2d-label' }, COLD)
    expect(screen.queryByTestId('r3f-canvas')).toBeNull()
    expect([...pane.querySelectorAll('svg.g2d text.g2d-label')].map((t) => t.textContent).sort()).toEqual(['J2 run report', 'Other note', 'The plan'])
  })

  it('prefers-reduced-motion gets the 2D picture and never starts the scene', async () => {
    stub.reduce = true
    const pane = await openVault()
    expect(await within(pane).findByText('The plan', { selector: 'text.g2d-label' })).toBeInTheDocument()
    expect(screen.queryByTestId('r3f-canvas')).toBeNull()
  })
})

describe('the Vault global graph (Open graph)', () => {
  it('mounts the lazy scene in the overlay, and falls back to the 2D picture when it cannot run', async () => {
    await openVault()
    fireEvent.click(screen.getByRole('button', { name: 'Open graph' }))
    const dialog = await screen.findByRole('dialog', { name: 'Vault graph' })
    expect(await within(dialog).findByTestId('r3f-canvas', {}, COLD)).toBeInTheDocument()
    expect(dialog.querySelector('svg.g2d')).toBeNull()
    cleanup()
    harness.restore()

    stub.fail = true
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await openVault()
    fireEvent.click(screen.getByRole('button', { name: 'Open graph' }))
    const failed = await screen.findByRole('dialog', { name: 'Vault graph' })
    await within(failed).findByText('Other note', { selector: 'text.g2d-label' }, COLD)
    expect(within(failed).queryByTestId('r3f-canvas')).toBeNull()
  })
})

describe('the source gate', () => {
  const raw = import.meta.glob('../three/{GraphView,Graph3D,SolarSystem}.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
  const src = (name: string): string => raw[`../three/${name}.tsx`]

  it('GraphView loads Graph3D lazily inside WebGLBoundary with the 2D fallback; both scenes draw with a react-three-fiber Canvas', () => {
    expect(src('GraphView')).toMatch(/lazy\(\(\) => import\('\.\/Graph3D'\)\)/)
    expect(src('GraphView')).toContain('<WebGLBoundary fallback={fallback}>')
    expect(src('Graph3D')).toMatch(/import\s*\{[^}]*\bCanvas\b[^}]*\}\s*from\s*'@react-three\/fiber'/)
    expect(src('SolarSystem')).toMatch(/import\s*\{[^}]*\bCanvas\b[^}]*\}\s*from\s*'@react-three\/fiber'/)
  })
})
