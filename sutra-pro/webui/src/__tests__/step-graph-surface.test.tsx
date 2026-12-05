import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StepGraph } from '../screens/project/StepGraph'
import type { ProjectSnapshot } from '../api/project'
import { setTheme } from '../lib/theme'
import facadeSource from '../screens/project/StepGraph.tsx?raw'

/** The project page's step flow: a lazy Three.js scene inside WebGLBoundary, with the one flat SVG as
 *  the fallback (reduced motion, or WebGL that cannot run). jsdom has no WebGL, so the react-three-fiber
 *  Canvas is replaced HERE (and only here) by a div that renders its children as plain elements; the
 *  scene's own code (layout, colours, click wiring) is the real one. */

const stage = vi.hoisted(() => ({ reduced: false, webglDown: false }))

vi.mock('framer-motion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('framer-motion')>()),
  useReducedMotion: () => stage.reduced,
}))

vi.mock('@react-three/fiber', () => ({
  Canvas: ({ children }: { children: ReactNode }) => {
    if (stage.webglDown) throw new Error('Error creating WebGL context.')
    return <div data-testid="r3f-canvas">{children}</div>
  },
  useThree: (pick: (s: unknown) => unknown) =>
    pick({
      size: { width: 900, height: 300 },
      camera: { position: { set: () => undefined }, zoom: 1, updateProjectionMatrix: () => undefined },
      invalidate: () => undefined,
    }),
}))

vi.mock('@react-three/drei', () => ({
  Line: ({ color, dashed }: { color: string; dashed?: boolean }) => (
    <i data-testid="edge" data-color={color} data-dashed={dashed ? 'yes' : 'no'} />
  ),
  MapControls: () => null,
}))

const PID = 'prj_abc123def456'
const A = 'nd_000000000002'
const B = 'nd_000000000003'
const C = 'nd_000000000004'
const SNAP: ProjectSnapshot = {
  project: {
    id: PID,
    title: 'Inbox digest agent',
    status: 'running',
    paused: false,
    failure_policy: 'stop_branch',
    decide_for_me: false,
    budget_credits: 4000,
    budget_usd: 20,
    caps: { plan: [{ dept: 'pulse' }] },
    stop_reason: '',
  },
  nodes: [
    { id: 'nd_000000000001', project_id: PID, role: 'planner', state: 'done' },
    { id: A, project_id: PID, role: 'worker', title: 'Read Gmail', state: 'done', depends_on: [] },
    { id: B, project_id: PID, role: 'worker', title: 'Build the digest', state: 'running', depends_on: [A] },
    { id: C, project_id: PID, role: 'worker', title: 'Write the summary', state: 'running', depends_on: [A] },
  ],
  edges: [
    { from: A, to: B, kind: 'depends_on' },
    { from: A, to: C, kind: 'depends_on' },
    { from: B, to: C, kind: 'conflict' },
  ],
  caps: { plan: [{ dept: 'pulse' }] },
  spend: { calls: 15, usd: 2.23, unpriced: 0 },
  approvals: [],
  cards: [],
  system_cards: [],
  questions: [],
  request: 'Read my Gmail and send a short Slack digest.',
  last_message_seq: 0,
}

/** A real Storage in memory: this runner's `window.localStorage` has none of the Storage methods (the same
 *  workaround theme-store.test.tsx uses), and the theme store needs one to remember a pick. */
class MemoryStorage implements Storage {
  private map = new Map<string, string>()
  get length(): number {
    return this.map.size
  }
  clear(): void {
    this.map.clear()
  }
  getItem(k: string): string | null {
    return this.map.get(k) ?? null
  }
  key(i: number): string | null {
    return Array.from(this.map.keys())[i] ?? null
  }
  removeItem(k: string): void {
    this.map.delete(k)
  }
  setItem(k: string, v: string): void {
    this.map.set(k, String(v))
  }
}
const resetTheme = (): void => {
  document.documentElement.removeAttribute('data-theme')
  document.documentElement.style.removeProperty('--amber')
  document.documentElement.style.removeProperty('--line-2')
}
const realStorage = Object.getOwnPropertyDescriptor(window, 'localStorage')

beforeEach(() => {
  Object.defineProperty(window, 'localStorage', { value: new MemoryStorage(), configurable: true, writable: true })
  resetTheme()
  stage.reduced = false
  stage.webglDown = false
  // the scene's intrinsic elements (<mesh>, <planeGeometry>) are not DOM; React says so, which is expected here
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => {
  cleanup()
  resetTheme()
  if (realStorage) Object.defineProperty(window, 'localStorage', realStorage)
  vi.restoreAllMocks()
})

const meshOf = (id: string): HTMLElement => document.querySelector(`mesh[name="${id}"]`) as HTMLElement

describe('the step flow is a Three.js scene', () => {
  it('draws the steps and the hand-offs in the lazy scene, not as an SVG', async () => {
    const { container } = render(<StepGraph snapshot={SNAP} />)
    expect(await screen.findByTestId('r3f-canvas')).toBeInTheDocument()
    // three steps (the planner is not a step), each a node of the scene
    expect([A, B, C].map((id) => meshOf(id) !== null)).toEqual([true, true, true])
    expect(document.querySelectorAll('mesh')).toHaveLength(3)
    // three edges: two "comes after" lines and one dashed "shares files" line
    const edges = screen.getAllByTestId('edge')
    expect(edges.map((e) => e.getAttribute('data-dashed'))).toEqual(['no', 'no', 'yes'])
    expect(container.querySelector('svg')).toBeNull()
    expect(screen.getByRole('img', { name: '3 steps and the order they run in' })).toBeInTheDocument()
    expect(screen.getByText('A dashed line means two steps use the same files, so one waits for the other.')).toBeInTheDocument()
  })

  it('paints the lines with the tokens of the theme in force and repaints when the theme changes', async () => {
    const root = document.documentElement
    root.style.setProperty('--amber', '#aa5500')
    root.style.setProperty('--line-2', '#cccccc')
    render(<StepGraph snapshot={SNAP} />)
    await screen.findByTestId('r3f-canvas')
    expect(screen.getAllByTestId('edge').map((e) => e.getAttribute('data-color'))).toEqual(['#cccccc', '#cccccc', '#aa5500'])
    // the dark theme redefines the tokens; the scene follows the store
    root.style.setProperty('--amber', '#ffcc66')
    root.style.setProperty('--line-2', '#333333')
    act(() => setTheme('dark'))
    expect(screen.getAllByTestId('edge').map((e) => e.getAttribute('data-color'))).toEqual(['#333333', '#333333', '#ffcc66'])
  })
})

describe('the flat fallback', () => {
  const labels = ['Read Gmail', 'Build the digest', 'Write the summary']
  const expectFlat = (container: HTMLElement): void => {
    expect(screen.queryByTestId('r3f-canvas')).toBeNull()
    const wide = container.querySelector('svg.pw-flow-h') as SVGElement
    expect(container.querySelectorAll('svg')).toHaveLength(2)
    expect([...wide.querySelectorAll('text.pw-gn1')].map((t) => t.textContent)).toEqual(labels)
    expect(wide.querySelectorAll('line.pw-edge-conflict')).toHaveLength(1)
    expect(wide.querySelectorAll('line')).toHaveLength(3)
  }

  it('is drawn when WebGL cannot run, with the same step labels', async () => {
    stage.webglDown = true
    const { container } = render(<StepGraph snapshot={SNAP} />)
    await screen.findByRole('img', { name: '3 steps and the order they run in' })
    expectFlat(container)
  })

  it('is drawn straight away when the viewer prefers reduced motion', () => {
    stage.reduced = true
    const { container } = render(<StepGraph snapshot={SNAP} />)
    expectFlat(container)
  })
})

describe('clicking a step', () => {
  it('calls onSelectStep with the step id in the scene', async () => {
    const onSelectStep = vi.fn()
    render(<StepGraph snapshot={SNAP} onSelectStep={onSelectStep} />)
    await screen.findByTestId('r3f-canvas')
    fireEvent.click(meshOf(B))
    expect(onSelectStep.mock.calls).toEqual([[B]])
  })

  it('calls onSelectStep with the step id in the flat drawing, by click and by keyboard', () => {
    stage.reduced = true
    const onSelectStep = vi.fn()
    const { container } = render(<StepGraph snapshot={SNAP} onSelectStep={onSelectStep} />)
    const wide = container.querySelector('svg.pw-flow-h') as SVGElement
    const step = within(wide as unknown as HTMLElement).getByRole('button', { name: 'Build the digest, Working' })
    fireEvent.click(step)
    fireEvent.keyDown(step, { key: 'Enter' })
    expect(onSelectStep.mock.calls).toEqual([[B], [B]])
  })

  it('draws no buttons when nothing listens', () => {
    stage.reduced = true
    render(<StepGraph snapshot={SNAP} />)
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })
})

describe('the facade holds no drawing of its own', () => {
  it('has no <svg in screens/project/StepGraph.tsx', () => {
    expect(facadeSource).not.toContain('<svg')
  })
})
