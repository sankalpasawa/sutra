import { describe, expect, it } from 'vitest'
import { diff, layout, validate, type GraphViewWire } from '../three/graphLayout'
import { chipText, statusLook, statusWord, summary, sentenceOf } from '../three/graphRender'

/* ---------------- validate ---------------- */
describe('validate', () => {
  const view: GraphViewWire = {
    nodes: [
      { id: 'root', kind: 'root', label: 'Root', status: 'idle' },
      { id: 'web', kind: 'department', label: 'Web', status: 'running', dept_id: 'web' },
      { id: 'web.identity', kind: 'function', label: 'Identity', status: 'waiting', fn: 'identity' },
      { id: 'gone', kind: 'division', label: 'Gone', status: 'archived' }, // archived → dropped, no warning
      { id: 'weird', kind: 'department', label: 'Weird', status: 'glowing' }, // unknown status → idle + warning
    ],
    edges: [
      { src: 'root', dst: 'web', kind: 'contains' },
      { src: 'web', dst: 'web.identity', kind: 'has_function' },
      { src: 'web.identity', dst: 'web', kind: 'handoff' }, // a cross link
      { src: 'web', dst: 'gone', kind: 'contains' }, // to an archived node → silently skipped
    ],
  }
  const { graph, warnings } = validate(view)

  it('drops archived nodes without a warning and renames "Root" to "Your org"', () => {
    const ids = graph.nodes.map((n) => n.id)
    expect(ids).toEqual(['root', 'web', 'web.identity', 'weird'])
    expect(graph.nodes.find((n) => n.id === 'root')?.label).toBe('Your org')
    expect(warnings.some((w) => w.includes('gone'))).toBe(false)
  })
  it('coerces an unknown status to idle with a warning', () => {
    expect(graph.nodes.find((n) => n.id === 'weird')?.status).toBe('idle')
    expect(warnings.some((w) => w.includes('"weird"') && w.includes('idle'))).toBe(true)
  })
  it('builds the tree from contains/has_function edges and keeps the rest as cross links', () => {
    expect(graph.links).toEqual([
      { from: 'root', to: 'web', kind: 'contains' },
      { from: 'web', to: 'web.identity', kind: 'has_function' },
    ])
    expect(graph.cross).toEqual([{ from: 'web.identity', to: 'web', kind: 'handoff', label: '' }])
  })
  it('throws a TypeError when the value is not a graph (so a view keeps its last picture)', () => {
    expect(() => validate({} as GraphViewWire)).toThrow(TypeError)
    expect(() => validate({ nodes: [], edges: 7 as unknown as [] })).toThrow(TypeError)
  })
})

/* ---------------- layout ---------------- */
describe('layout', () => {
  const { graph } = validate({
    nodes: [
      { id: 'root', kind: 'root', label: 'Root', status: 'idle' },
      { id: 'a', kind: 'department', label: 'A', status: 'idle' },
      { id: 'b', kind: 'department', label: 'B', status: 'idle' },
    ],
    edges: [
      { src: 'root', dst: 'a', kind: 'contains' },
      { src: 'root', dst: 'b', kind: 'contains' },
    ],
  })
  const laid = layout(graph)
  it('places each node with a box and stacks children one row below the parent', () => {
    const by = Object.fromEntries(laid.nodes.map((n) => [n.id, n]))
    expect(by.root.y).toBe(40) // pad
    expect(by.a.y).toBeGreaterThan(by.root.y)
    expect(by.a.y).toBe(by.b.y) // siblings share a row
    expect(by.a.x).toBeLessThan(by.b.x) // left to right in order
    expect(laid.width).toBeGreaterThan(0)
  })
  it('draws a tree link per parent edge', () => {
    expect(laid.links.map((l) => `${l.from}>${l.to}`).sort()).toEqual(['root>a', 'root>b'])
  })
})

/* ---------------- diff ---------------- */
describe('diff', () => {
  const prev = { nodes: [{ id: 'a', status: 'idle' }, { id: 'b', status: 'running' }] }
  const next = { nodes: [{ id: 'b', status: 'fault' }, { id: 'c', status: 'idle' }] }
  it('reports added, removed and status changes', () => {
    const d = diff(prev, next)
    expect(d.added).toEqual(['c'])
    expect(d.removed).toEqual(['a'])
    expect(d.status).toEqual([{ id: 'b', from: 'running', to: 'fault' }])
  })
  it('treats a missing prev as "everything is new"', () => {
    expect(diff(null, next).added).toEqual(['b', 'c'])
  })
})

/* ---------------- render helpers ---------------- */
describe('statusLook / statusWord', () => {
  it('gives fault a red stroke and a "!" badge, waiting an amber "?"', () => {
    expect(statusLook('fault').badge).toBe('!')
    expect(statusLook('fault').stroke).toBe('var(--red)')
    expect(statusLook('waiting').badge).toBe('?')
    expect(statusLook('running').ring).toBe(true)
  })
  it('falls back to idle for an unknown status', () => {
    expect(statusLook('nonsense').status).toBe('idle')
  })
  it('names who a waiting function waits on', () => {
    expect(statusWord('waiting', 'function', 'adaptation')).toBe('waiting on Strategist')
    expect(statusWord('filed', 'department')).toBe('filed')
  })
})

describe('chipText', () => {
  it('shows a function persona + its open/closed atom counts', () => {
    const chip = chipText({ id: 'web.identity', kind: 'function', label: 'Identity', fn: 'identity', meta: { stats: { atoms_total: 7, atoms_open: 1, atoms_closed: 5 } } })
    expect(chip.line1).toBe('Client Lead')
    expect(chip.line2).toBe('Identity · 1 open · 5 closed')
  })
  it('shows a step label + its detail', () => {
    const chip = chipText({ id: 's', kind: 'step', label: 'Ship it', detail: 'the hero section' })
    expect(chip.line1).toBe('Ship it')
    expect(chip.line2).toBe('the hero section')
  })
})

describe('summary', () => {
  it('counts the kinds and the nodes waiting on the owner', () => {
    const { parts, waiting } = summary({
      nodes: [
        { id: 'root', kind: 'root', label: '', status: 'idle', parent: null, detail: '', chat_session_id: null, org_node_id: null, dept_id: null, task_id: null, fn: null, step_ref: null, version: null, meta: {} },
        { id: 'a', kind: 'department', label: '', status: 'waiting_on_you', parent: 'root', detail: '', chat_session_id: null, org_node_id: null, dept_id: null, task_id: null, fn: null, step_ref: null, version: null, meta: {} },
      ],
    })
    expect(parts).toContain('1 team')
    expect(waiting).toBe(1)
  })
})

describe('sentenceOf', () => {
  const base = { nodes: [{ id: 'a', kind: 'department' as const, label: 'Web', status: 'idle' as const, parent: null, detail: '', chat_session_id: null, org_node_id: null, dept_id: null, task_id: null, fn: null, step_ref: null, version: null, meta: {} }] }
  it('leads with a node that now needs the owner', () => {
    const next = { nodes: [{ ...base.nodes[0], status: 'waiting_on_you' as const }] }
    expect(sentenceOf(base, next)).toBe('Web is waiting on you')
  })
  it('announces an added node under its parent', () => {
    const next = {
      nodes: [
        base.nodes[0],
        { id: 'b', kind: 'division' as const, label: 'Brand', status: 'idle' as const, parent: 'a', detail: '', chat_session_id: null, org_node_id: null, dept_id: null, task_id: null, fn: null, step_ref: null, version: null, meta: {} },
      ],
    }
    expect(sentenceOf(base, next)).toBe('Brand was added under Web')
  })
})
