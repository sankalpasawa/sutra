import { useRef } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useDisclosureSet, useTreeNav } from '../hooks/useDisclosure'

/** WAI-ARIA tree keys + roving tabindex (useTreeNav), on a small tree built the way the Vault and the Org list will be. */

interface N {
  id: string
  kids?: N[]
}
const TREE: N[] = [
  { id: 'dept', kids: [{ id: 'a.md' }, { id: 'runs', kids: [{ id: 'report.md' }] }] },
  { id: 'top.md' },
]

function Tree() {
  const ref = useRef<HTMLDivElement>(null)
  const set = useDisclosureSet()
  useTreeNav(ref)
  const rows = (nodes: N[], level: number): JSX.Element[] =>
    nodes.flatMap((n) => {
      const branch = n.kids !== undefined
      const open = branch && set.isOpen(n.id)
      return [
        <button
          key={n.id}
          type="button"
          role="treeitem"
          aria-level={level}
          aria-expanded={branch ? open : undefined}
          onClick={() => branch && set.toggle(n.id)}
        >
          {n.id}
        </button>,
        ...(open ? rows(n.kids!, level + 1) : []),
      ]
    })
  return (
    <div role="tree" aria-label="Notes" ref={ref}>
      {rows(TREE, 1)}
    </div>
  )
}

const item = (name: string): HTMLElement => screen.getByRole('treeitem', { name })
const press = (name: string, key: string): void => {
  const el = item(name)
  el.focus()
  fireEvent.keyDown(el, { key })
}
const tabbable = (): string[] =>
  screen
    .getAllByRole('treeitem')
    .filter((el) => el.getAttribute('tabindex') === '0')
    .map((el) => el.textContent ?? '')

describe('useTreeNav', () => {
  it('everything starts closed, and exactly one item is tabbable (the first)', async () => {
    render(<Tree />)
    expect(screen.getAllByRole('treeitem').map((el) => el.textContent)).toEqual(['dept', 'top.md'])
    await waitFor(() => expect(tabbable()).toEqual(['dept']))
  })

  it('the tabbable item follows focus, and there is still exactly one', async () => {
    render(<Tree />)
    await waitFor(() => expect(tabbable()).toEqual(['dept']))
    item('top.md').focus()
    await waitFor(() => expect(tabbable()).toEqual(['top.md']))
  })

  it('Down and Up move through the visible items; Home and End jump to the ends', async () => {
    render(<Tree />)
    press('dept', 'ArrowDown')
    expect(item('top.md')).toHaveFocus()
    press('top.md', 'ArrowUp')
    expect(item('dept')).toHaveFocus()
    press('dept', 'End')
    expect(item('top.md')).toHaveFocus()
    press('top.md', 'Home')
    expect(item('dept')).toHaveFocus()
    await waitFor(() => expect(tabbable()).toEqual(['dept']))
  })

  it('Right opens a closed branch, then moves to its first child; Right on a leaf does nothing', async () => {
    render(<Tree />)
    press('dept', 'ArrowRight')
    expect(item('dept')).toHaveAttribute('aria-expanded', 'true')
    expect(item('dept')).toHaveFocus() // it opened; it did not also move
    await waitFor(() => expect(screen.getAllByRole('treeitem').map((el) => el.textContent)).toEqual(['dept', 'a.md', 'runs', 'top.md']))

    press('dept', 'ArrowRight')
    expect(item('a.md')).toHaveFocus()
    press('a.md', 'ArrowRight')
    expect(item('a.md')).toHaveFocus()
  })

  it('Left closes an open branch; on a closed branch or a leaf it moves to the parent', async () => {
    render(<Tree />)
    press('dept', 'ArrowRight')
    press('dept', 'ArrowRight') // to a.md
    press('runs', 'ArrowRight') // opens runs
    await waitFor(() => expect(item('report.md')).toBeInTheDocument())

    press('report.md', 'ArrowLeft') // a leaf: to its parent
    expect(item('runs')).toHaveFocus()
    press('runs', 'ArrowLeft') // open branch: closes, focus stays
    expect(item('runs')).toHaveAttribute('aria-expanded', 'false')
    expect(item('runs')).toHaveFocus()
    press('runs', 'ArrowLeft') // closed branch: to the parent
    expect(item('dept')).toHaveFocus()
    press('dept', 'ArrowLeft') // open top-level branch: closes
    expect(item('dept')).toHaveAttribute('aria-expanded', 'false')
    await waitFor(() => expect(screen.getAllByRole('treeitem')).toHaveLength(2))
    press('dept', 'ArrowLeft') // a closed root has no parent: stays
    expect(item('dept')).toHaveFocus()
  })

  it('stays exactly one tabbable item after rows appear and disappear', async () => {
    render(<Tree />)
    press('dept', 'ArrowRight')
    await waitFor(() => expect(screen.getAllByRole('treeitem')).toHaveLength(4))
    press('dept', 'ArrowRight') // focus a.md
    await waitFor(() => expect(tabbable()).toEqual(['a.md']))
    press('dept', 'ArrowLeft') // dept closes, a.md leaves the DOM
    await waitFor(() => expect(screen.getAllByRole('treeitem')).toHaveLength(2))
    await waitFor(() => expect(tabbable()).toHaveLength(1))
  })

  it('leaves a key typed inside a control within a row to that control', () => {
    render(<Tree />)
    const el = item('dept')
    const inner = document.createElement('input')
    el.appendChild(inner)
    const down = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })
    inner.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(false)
    expect(item('top.md')).not.toHaveFocus()
  })

  it('ignores a key with a modifier (browser and OS shortcuts)', () => {
    render(<Tree />)
    const el = item('dept')
    el.focus()
    fireEvent.keyDown(el, { key: 'ArrowDown', altKey: true })
    expect(el).toHaveFocus()
  })
})
