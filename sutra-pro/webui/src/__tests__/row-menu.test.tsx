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

/** The window and the list can move under an open menu (a resize, the owner scrolling the pane). */
describe('RowMenu while it is open', () => {
  const rect = (top: number, height: number): DOMRect => ({ top, bottom: top + height, left: 0, right: 250, width: 250, height, x: 0, y: top, toJSON: () => ({}) }) as DOMRect

  function InAList() {
    return (
      <nav aria-label="pane">
        <div className="nav-scroll" data-testid="list">
          <RowMenu buttonLabel="More for Cafe" menuLabel="Cafe options">
            {() => (
              <button type="button" role="menuitem">
                Open
              </button>
            )}
          </RowMenu>
        </div>
      </nav>
    )
  }

  /** The button's top, in a list that runs from 100 to 500. */
  function mount(): { moveTo: (top: number) => void } {
    render(<InAList />)
    let top = 200
    vi.spyOn(screen.getByTestId('list'), 'getBoundingClientRect').mockImplementation(() => rect(100, 400))
    vi.spyOn(screen.getByRole('button', { name: 'More for Cafe' }), 'getBoundingClientRect').mockImplementation(() => rect(top, 26))
    return { moveTo: (next) => (top = next) }
  }

  afterEach(() => vi.restoreAllMocks())

  it('follows its button when the window is resized', () => {
    const errors: unknown[] = []
    const caught = (e: ErrorEvent): void => {
      errors.push(e.error)
      e.preventDefault()
    }
    window.addEventListener('error', caught)
    const { moveTo } = mount()
    expect(open().style.top).toBe('230px')
    moveTo(300)
    fireEvent(window, new Event('resize'))
    window.removeEventListener('error', caught)
    expect(errors).toEqual([])
    expect(screen.getByRole('menu').style.top).toBe('330px')
  })

  it('follows its button when the list is scrolled, and closes once the button is scrolled out of it', () => {
    const { moveTo } = mount()
    open()
    moveTo(150)
    fireEvent.scroll(screen.getByTestId('list'))
    expect(screen.getByRole('menu').style.top).toBe('180px')
    moveTo(40)
    fireEvent.scroll(screen.getByTestId('list'))
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })
})
