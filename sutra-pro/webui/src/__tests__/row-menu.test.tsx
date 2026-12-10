/** The one "..." menu of the left pane (components/shell/RowMenu.tsx): drawn outside the folds and rows that would cut it off, and
 *  placed so all of it is in the window. The real-browser half is the layout audit's "menu:" pages (scripts/layout/config.mjs). */
import { fireEvent, render, screen } from '@testing-library/react'
import { RowMenu, placeMenu } from '../components/shell/RowMenu'

const VIEW = { width: 1000, height: 800 }
const SIZE = { width: 200, height: 300 }
const button = (top: number, right = 250) => ({ top, bottom: top + 26, right })

describe('placeMenu', () => {
  it('opens under its button, its right edge on the button’s', () => {
    expect(placeMenu(button(100), SIZE, VIEW)).toEqual({ top: 130, left: 50, maxHeight: 784 })
  })

  it('opens over its button when there is no room under it', () => {
    expect(placeMenu(button(700), SIZE, VIEW).top).toBe(700 - 4 - 300)
  })

  it('is pushed up from the bottom edge when it fits neither under nor over', () => {
    expect(placeMenu(button(300), { width: 200, height: 600 }, VIEW).top).toBe(800 - 8 - 600)
  })

  it('a menu taller than the window starts at the top edge and is as tall as the window allows (it scrolls)', () => {
    expect(placeMenu(button(400), { width: 200, height: 2000 }, VIEW)).toEqual({ top: 8, left: 50, maxHeight: 784 })
  })

  it('never leaves the window sideways', () => {
    expect(placeMenu(button(100, 40), SIZE, VIEW).left).toBe(8)
    expect(placeMenu(button(100, 1200), SIZE, VIEW).left).toBe(1000 - 8 - 200)
  })
})

function InAFold() {
  return (
    <nav aria-label="pane">
      <div data-testid="fold" style={{ overflow: 'hidden' }}>
        <RowMenu buttonLabel="More for Cafe" menuLabel="Cafe options">
          {(choose) => (
            <>
              <button type="button" role="menuitem" onClick={choose(() => {})}>
                Open
              </button>
              <button type="button" role="menuitemradio" aria-checked="false" onClick={choose(() => {})}>
                Clients
              </button>
              <button type="button" role="menuitem" disabled>
                Delete
              </button>
            </>
          )}
        </RowMenu>
      </div>
    </nav>
  )
}

const open = (): HTMLElement => {
  fireEvent.click(screen.getByRole('button', { name: 'More for Cafe' }))
  return screen.getByRole('menu', { name: 'Cafe options' })
}

describe('RowMenu', () => {
  it('is drawn on the sidebar’s nav, outside the fold its button sits in', () => {
    render(<InAFold />)
    const menu = open()
    expect(screen.getByTestId('fold')).not.toContainElement(menu)
    expect(menu.parentElement).toBe(screen.getByRole('navigation', { name: 'pane' }))
  })

  it('arrow keys reach every item that can be chosen, the section choices too, and wrap', () => {
    render(<InAFold />)
    const menu = open()
    expect(screen.getByRole('menuitem', { name: 'Open' })).toHaveFocus()
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(screen.getByRole('menuitemradio', { name: 'Clients' })).toHaveFocus()
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(screen.getByRole('menuitem', { name: 'Open' })).toHaveFocus()
    fireEvent.keyDown(menu, { key: 'End' })
    expect(screen.getByRole('menuitemradio', { name: 'Clients' })).toHaveFocus()
  })

  it('Escape closes and returns to the button; a press outside closes; a press inside does not', () => {
    render(<InAFold />)
    fireEvent.keyDown(open(), { key: 'Escape' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'More for Cafe' })).toHaveFocus()

    const menu = open()
    fireEvent.mouseDown(menu)
    expect(screen.getByRole('menu')).toBeInTheDocument()
    fireEvent.mouseDown(document.body)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('Tab closes and leaves the focus on the button, so the next stop is the one after the row', () => {
    render(<InAFold />)
    fireEvent.keyDown(open(), { key: 'Tab' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'More for Cafe' })).toHaveFocus()
  })
})
