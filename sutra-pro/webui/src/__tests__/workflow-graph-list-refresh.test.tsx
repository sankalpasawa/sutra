/** FIX-WEB-SHELL 3: the Agent Org List view re-opened a branch the owner had closed on every live refresh. The poll (useOrgChart, every 2 s)
 *  and the SSE events hand the pane a NEW wire object each time, which rebuilt the model and ran the reveal again. A selection opens the
 *  nodes above it ONCE; after that only the owner's own clicks open and close. */
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { WorkflowGraphPane } from '../components/graph/WorkflowGraphPane'
import type { GraphViewWire } from '../three/graphLayout'

const wire = (): GraphViewWire => ({
  nodes: [
    { id: 'root', kind: 'root', label: 'Sutra Pro', status: 'idle' },
    { id: 'growth', kind: 'department', label: 'sutra-pulse', status: 'running' },
    { id: 'growth.priority', kind: 'function', label: 'Priority', status: 'running', fn: 'priority' },
    { id: 'ops', kind: 'department', label: 'Operations', status: 'idle' },
    { id: 'ops.audit', kind: 'function', label: 'Audit', status: 'idle', fn: 'audit' },
  ],
  edges: [
    { src: 'root', dst: 'growth', kind: 'contains' },
    { src: 'growth', dst: 'growth.priority', kind: 'has_function' },
    { src: 'root', dst: 'ops', kind: 'contains' },
    { src: 'ops', dst: 'ops.audit', kind: 'has_function' },
  ],
})

afterEach(cleanup)

const ui = (w: GraphViewWire, selectedId: string | null): JSX.Element => (
  <WorkflowGraphPane wire={w} mode="graph" view="list" selectedId={selectedId} onSelect={() => {}} onOpen={() => {}} />
)
const row = (id: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(`.wgobtn[data-id="${id}"]`)
  if (!el) throw new Error(`no row ${id}`)
  return el
}
const expanded = (): string[] =>
  [...document.querySelectorAll<HTMLElement>('[role="treeitem"][aria-expanded="true"]')].map((el) => el.getAttribute('data-id') ?? '')

describe('the List view keeps what the owner closed, across live refreshes', () => {
  it('select growth.priority, close growth, then a poll lands with the same data in a NEW object: growth stays closed', () => {
    const { rerender } = render(ui(wire(), 'growth.priority'))
    expect(expanded()).toEqual(['root', 'growth'])
    fireEvent.click(row('growth'))
    expect(expanded()).toEqual(['root'])
    rerender(ui(wire(), 'growth.priority')) // the 2 s poll: identical data, a new object
    expect(expanded()).toEqual(['root'])
    rerender(ui(wire(), 'growth.priority')) // and the next one
    expect(expanded()).toEqual(['root'])
  })

  it('a refresh that changes a status still leaves the closed branch closed', () => {
    const { rerender } = render(ui(wire(), 'growth.priority'))
    fireEvent.click(row('growth'))
    const next = wire()
    next.nodes![2] = { ...next.nodes![2], status: 'idle' }
    rerender(ui(next, 'growth.priority'))
    expect(expanded()).toEqual(['root'])
  })

  it('choosing ANOTHER node opens its ancestors, and choosing the first one again opens its ancestors again', () => {
    const { rerender } = render(ui(wire(), 'growth.priority'))
    fireEvent.click(row('growth'))
    rerender(ui(wire(), 'ops.audit'))
    expect(expanded()).toEqual(['root', 'ops'])
    rerender(ui(wire(), 'growth.priority'))
    expect(expanded()).toEqual(['root', 'growth', 'ops'])
  })

  it('clearing the selection and choosing the same node again is a new selection: its ancestors open again', () => {
    const { rerender } = render(ui(wire(), 'growth.priority'))
    fireEvent.click(row('growth'))
    rerender(ui(wire(), null))
    expect(expanded()).toEqual(['root'])
    rerender(ui(wire(), 'growth.priority'))
    expect(expanded()).toEqual(['root', 'growth'])
  })

  it('a selection whose node arrives in a later refresh is opened when it arrives, once', () => {
    const early = wire()
    early.nodes = early.nodes!.filter((n) => n.id !== 'growth.priority')
    early.edges = early.edges!.filter((e) => e.dst !== 'growth.priority')
    const { rerender } = render(ui(early, 'growth.priority'))
    expect(expanded()).toEqual([])
    rerender(ui(wire(), 'growth.priority'))
    expect(expanded()).toEqual(['root', 'growth'])
    fireEvent.click(row('growth'))
    rerender(ui(wire(), 'growth.priority'))
    expect(expanded()).toEqual(['root'])
  })
})
