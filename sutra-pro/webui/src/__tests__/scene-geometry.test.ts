/** The pure maths of the Agent Org scenes (three/sceneGeometry.ts) and what a scene paints for a node (three/scenePaint.ts specOf):
 *  they are what the Three.js scenes stand on, and jsdom can run them where it cannot run a Canvas. */
import { describe, expect, it } from 'vitest'
import { centreOf, endAngle, fitView, FOV, MIN_FIT_SCALE, revealShift, sampleCubic, toWorld } from '../three/sceneGeometry'
import { nodeAppearance } from '../three/graphRender'
import { layout, validate, type LaidNode } from '../three/graphLayout'
import { specOf, textureSize, PAD, SCALE } from '../three/scenePaint'

const PAGE = { width: 400, height: 200 }

describe('toWorld / centreOf', () => {
  it('puts the middle of the page at the origin and turns y upward', () => {
    expect(toWorld(PAGE, 200, 100)).toEqual([0, 0])
    expect(toWorld(PAGE, 0, 0)).toEqual([-200, 100]) // the top left of the page is up and to the left
    expect(toWorld(PAGE, 400, 200)).toEqual([200, -100])
  })
  it('the centre of a box is the centre of its rectangle', () => {
    expect(centreOf(PAGE, { x: 100, y: 50, w: 100, h: 40 })).toEqual([-50, 30])
  })
})

describe('sampleCubic', () => {
  it('walks a graphLayout path from its start to its end, steps + 1 points', () => {
    const pts = sampleCubic('M10,20 C10,60 90,60 90,100', 4)
    expect(pts).toHaveLength(5)
    expect(pts[0]).toEqual([10, 20])
    expect(pts[4]).toEqual([90, 100])
    expect(pts[2]).toEqual([50, 60]) // the midpoint of this symmetric curve
  })
  it('reads negative and decimal coordinates', () => {
    const pts = sampleCubic('M-1.5,2.5 C0,0 1,1 3.5,-4', 2)
    expect(pts[0]).toEqual([-1.5, 2.5])
    expect(pts[2]).toEqual([3.5, -4])
  })
  it('draws nothing for a path that is not one cubic (never a wrong line)', () => {
    expect(sampleCubic('')).toEqual([])
    expect(sampleCubic('M1,2 L3,4')).toEqual([])
  })
  it('every path graphLayout writes is sampled (tree links and cross links)', () => {
    const { graph } = validate({
      nodes: [
        { id: 'r', kind: 'root', label: 'R', status: 'idle' },
        { id: 'a', kind: 'department', label: 'A', status: 'idle' },
        { id: 'b', kind: 'department', label: 'B', status: 'idle' },
      ],
      edges: [
        { src: 'r', dst: 'a', kind: 'contains' },
        { src: 'r', dst: 'b', kind: 'contains' },
        { src: 'a', dst: 'b', kind: 'handoff' },
      ],
    })
    const laid = layout(graph)
    expect(laid.links.length + laid.edges.length).toBe(3)
    for (const e of [...laid.links, ...laid.edges]) expect(sampleCubic(e.d).length).toBeGreaterThan(2)
  })
})

describe('endAngle', () => {
  it('is the direction of the last segment', () => {
    expect(endAngle([[0, 0], [1, 0]])).toBe(0)
    expect(endAngle([[0, 0], [0, 1]])).toBeCloseTo(Math.PI / 2)
    expect(endAngle([[0, 0], [-1, 0]])).toBeCloseTo(Math.PI)
    expect(endAngle([[0, 0]])).toBe(0)
  })
})

describe('fitView', () => {
  const tan = Math.tan((FOV * Math.PI) / 360)
  it('shows a drawing that fits at its natural size (1 layout px = 1 screen px) and centres it', () => {
    const { distance, scale } = fitView({ width: 600, height: 300 }, { w: 1200, h: 800 })
    expect(scale).toBe(1)
    expect(distance).toBeCloseTo(800 / (2 * tan)) // the camera height at which 800 world units fill 800 px
  })
  it('shrinks a bigger drawing to fit, but never below MIN_FIT_SCALE', () => {
    const fits = fitView({ width: 2000, height: 600 }, { w: 1000, h: 800 })
    expect(fits.scale).toBeCloseTo(1000 / (2000 * 1.08))
    const huge = fitView({ width: 20000, height: 600 }, { w: 1000, h: 800 })
    expect(huge.scale).toBe(MIN_FIT_SCALE)
    expect(huge.distance).toBeGreaterThan(fits.distance)
  })
  it('survives a viewport that has not been measured yet', () => {
    const { distance } = fitView(PAGE, { w: 0, h: 0 })
    expect(Number.isFinite(distance)).toBe(true)
    expect(distance).toBeGreaterThan(0)
  })
})

describe('revealShift', () => {
  const view = { w: 1000, h: 500 }
  const cam = { x: 0, y: 0, z: 500 / (2 * Math.tan((FOV * Math.PI) / 360)) } // shows exactly 1000 x 500 world units
  it('does nothing for a box already in view', () => {
    expect(revealShift(cam, view, { cx: 100, cy: 50, w: 100, h: 40 }, 20)).toEqual({ dx: 0, dy: 0 })
  })
  it('slides right and up for a box past the right and top edges, just far enough to leave the margin', () => {
    const s = revealShift(cam, view, { cx: 600, cy: 300, w: 100, h: 40 }, 20)
    expect(s.dx).toBeCloseTo(600 + 50 + 20 - 500)
    expect(s.dy).toBeCloseTo(300 + 20 + 20 - 250)
  })
  it('slides left and down for a box past the left and bottom edges', () => {
    const s = revealShift(cam, view, { cx: -600, cy: -300, w: 100, h: 40 }, 20)
    expect(s.dx).toBeCloseTo(-600 - 50 - 20 + 500)
    expect(s.dy).toBeCloseTo(-300 - 20 - 20 + 250)
  })
})

describe('what a scene paints for a node (the same words and looks as the 2D fallback)', () => {
  const node = (over: Partial<LaidNode>): LaidNode => ({
    id: 'n',
    kind: 'department',
    label: 'sutra-pulse',
    status: 'running',
    detail: '',
    parent: null,
    chat_session_id: null,
    org_node_id: null,
    dept_id: null,
    task_id: null,
    fn: null,
    step_ref: null,
    version: null,
    meta: {},
    depth: 1,
    x: 0,
    y: 0,
    w: 168,
    h: 54,
    ...over,
  })
  const o = { selected: false, current: false, unread: false, fresh: false }

  it('carries the label, the status look, and the size', () => {
    const s = specOf(node({}), o)
    expect(s.line1).toBe('sutra-pulse')
    expect(s.w).toBe(168)
    expect(s.h).toBe(54)
    expect(s.ring).toBe(true) // a running box has its ring
    expect(s.stroke).toBe(nodeAppearance('running').stroke)
  })
  it('a waiting-on-you box carries its amber badge; a fault its red one', () => {
    expect(specOf(node({ status: 'waiting_on_you' }), o).badge).toBe('?')
    expect(specOf(node({ status: 'fault' }), o).badge).toBe('!')
    expect(specOf(node({ status: 'idle' }), o).badge).toBe('')
  })
  it('an added box is dashed in the accent colour and tagged; a moved one is tagged "moved"', () => {
    const added = specOf(node({}), { ...o, mark: { mark: 'add', tag: 'added by task' } })
    expect(added.tag).toBe('added')
    expect(added.dash).toBe('5 3')
    expect(added.stroke).toBe('var(--primary)')
    expect(specOf(node({}), { ...o, mark: { mark: 'move', tag: 'moved' } }).tag).toBe('moved')
    expect(specOf(node({}), o).tag).toBe('')
  })
  it('the unseen dot, the selection, the team ring and the flash are carried through', () => {
    const s = specOf(node({ kind: 'division' }), { selected: true, current: true, unread: true, fresh: true })
    expect(s).toMatchObject({ selected: true, current: true, unread: true, fresh: true, division: true })
  })
  it('a long label is cut to the box (never painted past it)', () => {
    expect(specOf(node({ label: 'A very long team name that cannot fit inside one box', w: 100 }), o).line1.endsWith('…')).toBe(true)
  })
  it('the texture is the box plus its padding at SCALE pixels per layout pixel', () => {
    expect(textureSize(168, 54)).toEqual({ w: (168 + 2 * PAD) * SCALE, h: (54 + 2 * PAD) * SCALE })
  })
})
