/** The graph-surface gate (the owner's stack rule: graph views are Three.js scenes, lazy, inside WebGLBoundary, with ONE 2D fallback).
 *   - the Agent Org screen, workflow view and org chart view, mounts the lazy scene (a Canvas) and NOT the SVG;
 *   - a scene that cannot run (the Canvas throws: no context, a lost context) or a viewer who prefers reduced motion gets the 2D
 *     fallback with the same node labels; a browser with no WebGL at all never starts the scene;
 *   - the List view is not a graph surface: no Canvas;
 *   - source gates: no `wgsvg` graph SVG outside components/graph/ and three/, and each scene file draws with react-three-fiber.
 *  `@react-three/fiber`'s Canvas is stood in for ONLY here (a Canvas cannot run in jsdom), by a div, or by a throw. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AgentOrgScreen } from '../screens/AgentOrgScreen'
import { routeFetch, type Harness, type RouteTable } from '../test/liveHarness'

/** The first lazy `import()` of a scene transforms three.js on a cold cache: well over findBy's default 1s on a loaded machine. */
const COLD = { timeout: 15000 }
const stub = vi.hoisted(() => ({ fail: false, reduce: false }))

vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())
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
const TABLE: RouteTable = {
  'GET /api/graph?level=chart': GRAPH,
  'GET /api/chart': { version: 1, nodes: CHART },
  'GET /api/chart/notes': { notes: [], total: 0 },
  'GET /api/chart/changes?limit=50&newest=true': [],
  'GET /api/chats': [],
  'GET /api/departments': [],
  'GET /api/needs-you': [],
}

let harness: Harness
const realGetContext = HTMLCanvasElement.prototype.getContext
const hadWebGL = 'WebGLRenderingContext' in globalThis

/** This browser "has WebGL": the probe finds the interface and gets a context. */
function giveWebGL(): void {
  ;(globalThis as { WebGLRenderingContext?: unknown }).WebGLRenderingContext = class {}
  HTMLCanvasElement.prototype.getContext = (() => ({ getExtension: () => null })) as unknown as typeof HTMLCanvasElement.prototype.getContext
}

beforeEach(() => {
  stub.fail = false
  stub.reduce = false
})
afterEach(() => {
  cleanup()
  harness.restore()
  HTMLCanvasElement.prototype.getContext = realGetContext
  if (!hadWebGL) delete (globalThis as { WebGLRenderingContext?: unknown }).WebGLRenderingContext
  vi.restoreAllMocks()
})

function mount(): HTMLElement {
  harness = routeFetch(TABLE)
  return render(
    <MemoryRouter initialEntries={['/agent-org']}>
      <AgentOrgScreen />
    </MemoryRouter>,
  ).container
}
const teamBox = (): Promise<HTMLElement> => screen.findByRole('button', { name: /^sutra-pulse, team/ })

describe('Agent Org graph surfaces are Three.js scenes', () => {
  it('the workflow view mounts the lazy scene (a Canvas) and not the SVG', async () => {
    giveWebGL()
    const root = mount()
    expect(await screen.findByTestId('r3f-canvas', {}, COLD)).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Workflow graph' })).toBeInTheDocument()
    expect(root.querySelector('svg.wgsvg')).toBeNull()
    expect(root.querySelector('g.wgnode')).toBeNull()
    expect(harness.unmatched()).toEqual([])
  })

  it('the org chart view mounts its own scene (a Canvas) and not the SVG', async () => {
    giveWebGL()
    const root = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Org chart' }))
    expect(await screen.findByRole('group', { name: 'Org chart' }, COLD)).toBeInTheDocument()
    expect(screen.getByTestId('r3f-canvas')).toBeInTheDocument()
    expect(root.querySelector('svg.wgsvg')).toBeNull()
  })

  it('a scene that cannot run (the Canvas throws) falls back to the 2D picture with the same labels', async () => {
    giveWebGL()
    stub.fail = true
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const root = mount()
    expect(await teamBox()).toBeInTheDocument() // the 2D box, spoken as before
    expect(screen.queryByTestId('r3f-canvas')).toBeNull()
    expect(root.querySelector('svg.wgsvg')).not.toBeNull()
    expect(root.querySelector('g.wgnode[data-id="web-design"]')).not.toBeNull()
  })

  it('prefers-reduced-motion gets the 2D picture and never starts the scene', async () => {
    giveWebGL()
    stub.reduce = true
    const root = mount()
    expect(await teamBox()).toBeInTheDocument()
    expect(screen.queryByTestId('r3f-canvas')).toBeNull()
    expect(root.querySelector('svg.wgsvg')).not.toBeNull()
  })

  it('a browser with no WebGL at all never starts the scene', async () => {
    const root = mount() // jsdom: no WebGLRenderingContext
    expect(await teamBox()).toBeInTheDocument()
    expect(screen.queryByTestId('r3f-canvas')).toBeNull()
    expect(root.querySelector('svg.wgsvg')).not.toBeNull()
  })

  it('the List view is an outline, not a graph surface: no Canvas', async () => {
    giveWebGL()
    mount()
    await screen.findByTestId('r3f-canvas', {}, COLD)
    fireEvent.click(screen.getByRole('button', { name: 'List' }))
    await waitFor(() => expect(screen.getByRole('tree')).toBeInTheDocument())
    expect(screen.queryByTestId('r3f-canvas')).toBeNull()
  })
})

/* ---------------- the source gates ---------------- */

const raw = import.meta.glob('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const production: Record<string, string> = {}
for (const [key, code] of Object.entries(raw)) {
  if (key.startsWith('../') && !/\/(__tests__|e2e|test)\//.test(key)) production[key.slice(3)] = code
}

/** The files that draw a graph as an <svg> with the graph class (`wgsvg`), outside the two folders allowed to. */
function svgGraphOutsideTheStack(files: Record<string, string>): string[] {
  return Object.entries(files)
    .filter(([file]) => !file.startsWith('components/graph/') && !file.startsWith('three/'))
    .filter(([, code]) => /<svg[^>]*\bwgsvg\b/.test(code))
    .map(([file]) => file)
}

describe('the graph-surface source gates', () => {
  it('reads the real source (a gate that scans nothing proves nothing)', () => {
    expect(production['screens/AgentOrgScreen.tsx']).toContain('WorkflowGraphPane')
    expect(production['components/graph/WorkflowGraph2D.tsx']).toContain('wgsvg')
  })

  it('no graph SVG outside components/graph/ and three/', () => {
    expect(svgGraphOutsideTheStack(production)).toEqual([])
  })

  it('the gate sees an svg.wgsvg added to a screen', () => {
    expect(svgGraphOutsideTheStack({ ...production, 'screens/X.tsx': 'return <svg className="wgsvg" />' })).toEqual(['screens/X.tsx'])
  })

  it.each(['three/WorkflowScene.tsx', 'three/OrgChartScene.tsx'])('%s draws with react-three-fiber (it imports Canvas)', (file) => {
    expect(production[file]).toMatch(/import\s*\{[^}]*\bCanvas\b[^}]*\}\s*from\s*'@react-three\/fiber'/)
  })

  it('the pane loads each scene lazily and inside WebGLBoundary; the screen goes through the pane, never the 2D module', () => {
    const pane = production['components/graph/WorkflowGraphPane.tsx']
    expect(pane).toMatch(/lazy\(\(\) => import\('\.\.\/\.\.\/three\/WorkflowScene'\)\)/)
    expect(pane).toMatch(/lazy\(\(\) => import\('\.\.\/\.\.\/three\/OrgChartScene'\)\)/)
    expect(pane).toContain('<WebGLBoundary fallback=')
    const screenSrc = production['screens/AgentOrgScreen.tsx']
    expect(screenSrc).not.toContain('WorkflowGraph2D')
    expect(screenSrc).not.toMatch(/from '..\/three\/Workflow(Scene|Graph)'/)
  })
})
