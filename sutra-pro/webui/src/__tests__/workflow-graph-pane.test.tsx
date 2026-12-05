/** The workflow graph's pane behaviour: pan, zoom, Fit, the live/polling/offline chip and the
 *  unseen-message dots. These assert the transform the SVG actually carries and the dot that
 *  actually lands on a node, so a broken pan/zoom/Fit or a dropped `unread` prop fails here. */
import { render, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { WorkflowGraphPane } from '../components/graph/WorkflowGraphPane'
import type { GraphViewWire } from '../three/graphLayout'

const WIRE: GraphViewWire = {
  nodes: [
    { id: 'root', kind: 'root', label: 'Sutra Pro', status: 'idle', chat_session_id: 'cs_org' },
    { id: 'growth', kind: 'department', label: 'Growth', status: 'running', dept_id: 'growth', chat_session_id: 'cs_0000000000aa' },
    { id: 'ops', kind: 'department', label: 'Operations', status: 'idle', dept_id: 'ops', chat_session_id: 'cs_0000000000bb' },
  ],
  edges: [
    { src: 'root', dst: 'growth', kind: 'contains' },
    { src: 'root', dst: 'ops', kind: 'contains' },
  ],
}

/** The pane's current pan/zoom, read off the <g transform> the component writes. */
function xf(root: HTMLElement): { x: number; y: number; k: number } {
  const g = root.querySelector('svg.wgsvg > g')
  const m = /^translate\((-?[\d.]+) (-?[\d.]+)\) scale\((-?[\d.]+)\)$/.exec(g?.getAttribute('transform') ?? '')
  if (!m) throw new Error(`no transform on the drawing: ${g?.getAttribute('transform')}`)
  return { x: Number(m[1]), y: Number(m[2]), k: Number(m[3]) }
}
const stageOf = (root: HTMLElement): HTMLElement => root.querySelector('.wgstage') as HTMLElement

/** jsdom has no PointerEvent that carries clientX/clientY, so build the pointer event by hand
 *  (React listens on the native event name, whatever class the event is). */
function pointer(el: HTMLElement, type: 'pointerdown' | 'pointermove' | 'pointerup', x: number, y: number): void {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 })
  Object.defineProperty(e, 'pointerId', { value: 1 })
  Object.defineProperty(e, 'pointerType', { value: 'mouse' })
  fireEvent(el, e)
}

const pane = (extra: Partial<React.ComponentProps<typeof WorkflowGraphPane>> = {}) => (
  <WorkflowGraphPane wire={WIRE} mode="graph" view="graph" selectedId={null} onSelect={() => {}} {...extra} />
)

describe('WorkflowGraphPane (2D fallback) — pan, zoom and Fit', () => {
  it('a drag pans the drawing by exactly the pointer delta', () => {
    const { container } = render(pane())
    const home = xf(container)
    const stage = stageOf(container)
    pointer(stage, 'pointerdown', 100, 100)
    pointer(stage, 'pointermove', 160, 140)
    pointer(stage, 'pointerup', 160, 140)
    expect(xf(container)).toEqual({ x: home.x + 60, y: home.y + 40, k: home.k })
  })

  it('a pointer move inside the click slop (4px) does not pan', () => {
    const { container } = render(pane())
    const home = xf(container)
    const stage = stageOf(container)
    pointer(stage, 'pointerdown', 100, 100)
    pointer(stage, 'pointermove', 102, 102)
    pointer(stage, 'pointerup', 102, 102)
    expect(xf(container)).toEqual(home)
  })

  it('the wheel zooms by 2^(-deltaY/500) and clamps to 0.25…4', () => {
    const { container } = render(pane())
    expect(xf(container).k).toBe(1)
    fireEvent.wheel(stageOf(container), { deltaY: -100, deltaMode: 0 })
    expect(xf(container).k).toBe(1.15) // 2^0.2 = 1.1487, written with two decimals
    fireEvent.wheel(stageOf(container), { deltaY: -10000, deltaMode: 0 })
    expect(xf(container).k).toBe(4) // MAX_SCALE
    fireEvent.wheel(stageOf(container), { deltaY: 10000, deltaMode: 0 })
    expect(xf(container).k).toBe(0.25) // MIN_SCALE
  })

  it('Fit undoes a pan and a zoom and centres the drawing again', () => {
    const { container } = render(pane())
    const home = xf(container)
    const stage = stageOf(container)
    pointer(stage, 'pointerdown', 0, 0)
    pointer(stage, 'pointermove', 90, 70)
    pointer(stage, 'pointerup', 90, 70)
    fireEvent.wheel(stage, { deltaY: -200, deltaMode: 0 })
    expect(xf(container)).not.toEqual(home)
    fireEvent.click(screen.getByRole('button', { name: 'Fit' }))
    expect(xf(container)).toEqual(home)
  })
})

describe('WorkflowGraphPane (2D fallback) — the live chip', () => {
  it.each([
    ['live', '● live', 'Updates arrive as they happen'],
    ['polling', '○ polling', 'Checking every 2 seconds'],
    ['offline', '○ offline', 'Not connected'],
  ] as const)('%s reads %s', (state, words, title) => {
    const { container } = render(pane({ live: state }))
    const chip = container.querySelector('.wglive') as HTMLElement
    expect(chip.textContent).toBe(words)
    expect(chip.getAttribute('title')).toBe(title)
    expect(chip.className).toContain(`wglive-${state}`)
  })
})

describe('WorkflowGraphPane (2D fallback) — unseen-message dots', () => {
  it('draws the dot on the node whose chat has an unseen message, and on no other', () => {
    const { container } = render(pane({ unread: new Set(['growth']) }))
    expect(container.querySelectorAll('circle.wgunread')).toHaveLength(1)
    expect(container.querySelector('g.wgnode[data-id="growth"] circle.wgunread')).not.toBeNull()
    expect(container.querySelector('g.wgnode[data-id="ops"] circle.wgunread')).toBeNull()
  })

  it('draws no dot when nothing is unseen', () => {
    const { container } = render(pane({ unread: new Set<string>() }))
    expect(container.querySelectorAll('circle.wgunread')).toHaveLength(0)
  })

  it('the List view marks the same row (once its parent is open: a selection opens the way to it)', () => {
    const { container } = render(pane({ view: 'list', selectedId: 'ops', unread: new Set(['ops']) }))
    expect(container.querySelector('.wgobtn[data-id="ops"] .wgounread')).not.toBeNull()
    expect(container.querySelector('.wgobtn[data-id="growth"] .wgounread')).toBeNull()
  })
})
