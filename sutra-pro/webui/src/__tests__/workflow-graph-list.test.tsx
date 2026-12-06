/** The Agent Org List view is a COLLAPSED tree (D536): only the roots show on mount, every parent says aria-expanded="false", a
 *  selection opens exactly the nodes above it, the arrow keys walk it, a leaf row activates its node, and a row's name and state are
 *  separate columns (so the name never shares a flex line that can crush it to "sutra-/pulse"). */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { WorkflowGraphPane } from '../components/graph/WorkflowGraphPane'
import type { GraphViewWire } from '../three/graphLayout'

/** root > growth > { identity, priority > step }, root > ops > ops.audit, and one lone team with no children. */
const WIRE: GraphViewWire = {
  nodes: [
    { id: 'root', kind: 'root', label: 'Sutra Pro', status: 'idle' },
    { id: 'growth', kind: 'department', label: 'sutra-pulse', status: 'running', detail: 'A long description of what this team is making for the owner right now' },
    { id: 'growth.identity', kind: 'function', label: 'Identity', status: 'idle', fn: 'identity' },
    { id: 'growth.priority', kind: 'function', label: 'Priority', status: 'running', fn: 'priority' },
    { id: 'growth-step-a', kind: 'step', label: 'Draft the landing copy', status: 'running' },
    { id: 'ops', kind: 'department', label: 'Operations', status: 'idle' },
    { id: 'ops.audit', kind: 'function', label: 'Audit', status: 'idle', fn: 'audit' },
    { id: 'lone', kind: 'department', label: 'Lone team', status: 'idle' },
  ],
  edges: [
    { src: 'root', dst: 'growth', kind: 'contains' },
    { src: 'growth', dst: 'growth.identity', kind: 'has_function' },
    { src: 'growth', dst: 'growth.priority', kind: 'has_function' },
    { src: 'growth.priority', dst: 'growth-step-a', kind: 'has_step' },
    { src: 'root', dst: 'ops', kind: 'contains' },
    { src: 'ops', dst: 'ops.audit', kind: 'has_function' },
  ],
}

afterEach(cleanup)

interface Seen {
  selected: string[]
  opened: string[]
}
function list(selectedId: string | null = null): Seen & { rerender: (id: string | null) => void } {
  const seen: Seen = { selected: [], opened: [] }
  const ui = (sel: string | null): JSX.Element => (
    <WorkflowGraphPane
      wire={WIRE}
      mode="graph"
      view="list"
      selectedId={sel}
      onSelect={(id) => seen.selected.push(id)}
      onOpen={(id) => seen.opened.push(id)}
      unread={new Set(['lone'])}
    />
  )
  const { rerender } = render(ui(selectedId))
  return { ...seen, selected: seen.selected, opened: seen.opened, rerender: (id) => rerender(ui(id)) }
}
const items = (): HTMLElement[] => screen.getAllByRole('treeitem')
const row = (id: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(`.wgobtn[data-id="${id}"]`)
  if (!el) throw new Error(`no row ${id}`)
  return el
}
const expanded = (): string[] =>
  items()
    .filter((el) => el.getAttribute('aria-expanded') === 'true')
    .map((el) => el.getAttribute('data-id') ?? '')

describe('the List view starts collapsed', () => {
  it('shows only the roots on mount, every parent aria-expanded="false", leaves have no aria-expanded', () => {
    list()
    expect(items().map((el) => el.getAttribute('data-id'))).toEqual(['root', 'lone'])
    expect(row('root')).toHaveAttribute('aria-expanded', 'false')
    expect(row('lone')).not.toHaveAttribute('aria-expanded') // a leaf is not a branch
    expect(screen.queryByText('sutra-pulse')).toBeNull()
  })

  it('a click opens a parent and shows exactly its children, nothing deeper', () => {
    list()
    fireEvent.click(row('root'))
    expect(items().map((el) => el.getAttribute('data-id'))).toEqual(['root', 'growth', 'ops', 'lone'])
    expect(row('growth')).toHaveAttribute('aria-expanded', 'false')
    expect(expanded()).toEqual(['root'])
  })

  it("a selection opens exactly its ancestors: a depth-3 node opens its two parents and no sibling's", () => {
    const l = list()
    l.rerender('growth.priority')
    expect(expanded()).toEqual(['root', 'growth']) // not priority itself, not ops
    expect(row('growth.priority')).toHaveAttribute('aria-current', 'true')
    expect(row('ops')).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Draft the landing copy')).toBeNull() // the selected node's own children stay shut
    expect(screen.queryByText('Audit')).toBeNull()
  })

  it('a selection that is on mount opens its way at once', () => {
    list('growth.priority')
    expect(expanded()).toEqual(['root', 'growth'])
  })

  it('what the person closed after a reveal stays closed on the next render of the same selection', () => {
    const l = list('growth.priority')
    fireEvent.click(row('root')) // close
    expect(row('root')).toHaveAttribute('aria-expanded', 'false')
    l.rerender('growth.priority')
    expect(row('root')).toHaveAttribute('aria-expanded', 'false')
  })
})

describe('keyboard', () => {
  const key = (el: HTMLElement, k: string): void => void fireEvent.keyDown(el, { key: k })

  it('ArrowRight opens a closed parent, then enters it; ArrowLeft goes back up, then closes', () => {
    list()
    row('root').focus()
    key(row('root'), 'ArrowRight')
    expect(row('root')).toHaveAttribute('aria-expanded', 'true')
    key(row('root'), 'ArrowRight')
    expect(document.activeElement).toBe(row('growth'))
    key(row('growth'), 'ArrowLeft') // closed child: to the parent
    expect(document.activeElement).toBe(row('root'))
    key(row('root'), 'ArrowLeft') // open parent: closes
    expect(row('root')).toHaveAttribute('aria-expanded', 'false')
  })

  it('ArrowDown / ArrowUp walk the visible rows; Home and End jump to the first and last', () => {
    list()
    fireEvent.click(row('root'))
    row('root').focus()
    key(row('root'), 'ArrowDown')
    expect(document.activeElement).toBe(row('growth'))
    key(row('growth'), 'ArrowDown')
    expect(document.activeElement).toBe(row('ops'))
    key(row('ops'), 'ArrowUp')
    expect(document.activeElement).toBe(row('growth'))
    key(row('growth'), 'End')
    expect(document.activeElement).toBe(row('lone'))
    key(row('lone'), 'Home')
    expect(document.activeElement).toBe(row('root'))
  })

  it('exactly one row is tabbable', () => {
    list()
    fireEvent.click(row('root'))
    expect(items().filter((el) => el.getAttribute('tabindex') === '0')).toHaveLength(1)
  })
})

describe('activating a row', () => {
  it('a leaf row selects and opens its node', () => {
    const l = list()
    fireEvent.click(row('lone'))
    expect(l.selected).toEqual(['lone'])
    expect(l.opened).toEqual(['lone'])
  })

  it('a parent row only opens and closes; its "Open" button is what selects and opens the node', () => {
    const l = list()
    fireEvent.click(row('root'))
    expect(l.selected).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Open Sutra Pro' }))
    expect(l.selected).toEqual(['root'])
    expect(l.opened).toEqual(['root'])
  })
})

describe('a row is columns, not one flex line', () => {
  it('the name, the description and the state are separate elements of one row; the unseen dot has its own column', () => {
    list()
    fireEvent.click(row('root'))
    const growth = row('growth')
    const name = within(growth).getByText('sutra-pulse')
    expect(name).toHaveClass('wgolab')
    expect(within(growth).getByText(/A long description/)).toHaveClass('wgosub')
    const state = growth.querySelector('.wgost') as HTMLElement
    expect(state).not.toBeNull()
    expect(state.textContent).not.toBe('')
    expect(name.parentElement).toBe(growth)
    expect(state.parentElement).toBe(growth)
    expect(name).not.toBe(state)
    expect(row('lone').querySelector('.wgodot .wgounread')).not.toBeNull()
  })
})
