import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseRunGraph } from '../api/runGraph'
import { capText, secondsText, WorkGraph, workGraphLayouts } from '../screens/team/WorkGraph'

/** P149, P150 (D626): the run's workflow graph (graph.json) under "How it was made": parts, what each waits for, the dashed line between two
 *  parts that write the same file, and the parts built at the same time. jsdom has no WebGL: the Canvas is a plain div here. */

const stage = vi.hoisted(() => ({ reduced: true, text: '' }))

vi.mock('framer-motion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('framer-motion')>()),
  useReducedMotion: () => stage.reduced,
}))
vi.mock('@react-three/fiber', () => ({
  Canvas: ({ children }: { children: ReactNode }) => <div data-testid="r3f-canvas">{children}</div>,
  useThree: (pick: (s: unknown) => unknown) =>
    pick({ size: { width: 900, height: 300 }, camera: { position: { set: () => undefined }, zoom: 1, updateProjectionMatrix: () => undefined }, invalidate: () => undefined }),
}))
vi.mock('@react-three/drei', () => ({
  Line: ({ dashed }: { dashed?: boolean }) => <i data-testid="edge" data-dashed={dashed ? 'yes' : 'no'} />,
  MapControls: () => null,
}))
vi.mock('../api/teamResult', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/teamResult')>()),
  fetchFileText: vi.fn(async () => {
    if (!stage.text) throw new Error('GET /api/artifact -> 404')
    return stage.text
  }),
}))

const GRAPH = {
  schema: 'graph/1',
  nodes: [
    { id: 'W-1', name: 'research', status: 'done', level: 0, writes: ['agent/research.md'], alone: false },
    { id: 'W-2', name: 'gmail client', status: 'running', level: 1, writes: ['agent/gmail.py'], alone: false },
    { id: 'W-3', name: 'slack client', status: 'running', level: 1, writes: ['agent/slack.py'], alone: false },
    { id: 'W-4', name: 'runner', status: 'registered', level: 2, writes: ['agent/run.py'], alone: false },
    { id: 'W-5', name: 'runner fix', status: 'registered', level: 2, writes: ['agent/run.py'], alone: false },
  ],
  edges: [
    { type: 'needs', from: 'W-1', to: 'W-2' },
    { type: 'needs', from: 'W-1', to: 'W-3' },
    { type: 'needs', from: 'W-2', to: 'W-4' },
    { type: 'conflict', a: 'W-4', b: 'W-5', why: 'agent/run.py' },
    { type: 'mystery', from: 'W-1', to: 'W-5' },
  ],
  cycles: [],
  levels: 3,
  cap: 2,
  waves: [{ wave: 1, members: ['W-2', 'W-3'], rounds: 1, seconds: 250, builder_seconds: 437, saved_seconds: 187 }],
  live: { wave: 2, round: 1, members: ['W-4', 'W-5'], running: ['W-4', 'W-5'] },
}

beforeEach(() => {
  stage.reduced = true
  stage.text = JSON.stringify(GRAPH)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('the run graph file', () => {
  it('reads graph/1 and drops what it does not know', () => {
    const g = parseRunGraph(GRAPH)
    expect(g?.nodes.map((n) => n.id)).toEqual(['W-1', 'W-2', 'W-3', 'W-4', 'W-5'])
    expect(g?.edges.map((e) => e.type)).toEqual(['needs', 'needs', 'needs', 'conflict'])
    expect(g?.waves[0]).toEqual({ wave: 1, members: ['W-2', 'W-3'], rounds: 1, seconds: 250, builderSeconds: 437, savedSeconds: 187 })
    expect(g?.cap).toBe(2)
  })

  it('is null for another schema or no nodes', () => {
    expect(parseRunGraph({ schema: 'map/1', nodes: [] })).toBeNull()
    expect(parseRunGraph(null)).toBeNull()
    expect(parseRunGraph({ schema: 'graph/1' })).toBeNull()
  })

  it('lays parts out in columns by level, with a dashed line for a shared file', () => {
    const l = workGraphLayouts(parseRunGraph(GRAPH)!)!
    expect(l.count).toBe(5)
    const x = Object.fromEntries(l.horizontal.boxes.map((b) => [b.id, b.x]))
    expect(x['W-1']).toBeLessThan(x['W-2'])
    expect(x['W-2']).toBe(x['W-3'])
    expect(x['W-2']).toBeLessThan(x['W-4'])
    expect(l.horizontal.lines.map((ln) => ln.conflict)).toEqual([false, false, false, true])
    expect(l.horizontal.boxes.find((b) => b.id === 'W-2')?.stateLabel).toBe('Working')
  })

  it('says how many build at once, in plain words', () => {
    expect(capText(1)).toBe('Parts are built one at a time.')
    expect(capText(3)).toMatch(/^Up to 3 parts are built at the same time\./)
    expect(secondsText(40)).toBe('40 s')
    expect(secondsText(437)).toBe('7 min')
  })
})

describe('How the work ran', () => {
  it('draws the flat graph and lists the parts built together', async () => {
    render(<WorkGraph dept="pulse" live={false} />)
    expect(await screen.findByRole('heading', { name: 'How the work ran' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: '5 parts and what each waits for' })).toBeInTheDocument()
    expect(screen.getByText(/^Up to 2 parts are built at the same time\./)).toBeInTheDocument()
    const together = screen.getByRole('list', { name: 'Parts built at the same time' })
    expect(together).toHaveTextContent('W-2 and W-3 were built together in 4 min; one after another they would have taken about 7 min.')
    expect(screen.getByRole('status')).toHaveTextContent('Building together now: W-4 and W-5.')
  })

  it('draws the Three.js scene when motion is allowed', async () => {
    stage.reduced = false
    render(<WorkGraph dept="pulse" live={false} />)
    expect(await screen.findByTestId('r3f-canvas')).toBeInTheDocument()
    expect(screen.getAllByTestId('edge').map((e) => e.getAttribute('data-dashed'))).toEqual(['no', 'no', 'no', 'yes'])
  })

  it('shows nothing for a run that has no graph', async () => {
    stage.text = ''
    const { container } = render(<WorkGraph dept="pulse" live={false} />)
    await new Promise((r) => setTimeout(r, 20))
    expect(container).toBeEmptyDOMElement()
  })
})
