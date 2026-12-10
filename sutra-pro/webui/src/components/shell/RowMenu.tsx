import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactElement, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '../ui/Icon'

/** The space between the button and its menu, and the least space between a menu and the window's edge. */
const GAP = 4
const EDGE = 8

export interface MenuPlace {
  top: number
  left: number
  /** The most the menu may be tall; past it the menu scrolls inside itself. */
  maxHeight: number
}

/** Where a menu of `size` goes, in window coordinates, so that all of it is inside a window of `view`: under its button, else over
 *  it, else pushed up from the window's bottom edge; its right edge on the button's. Pure. */
export function placeMenu(
  button: { top: number; bottom: number; right: number },
  size: { width: number; height: number },
  view: { width: number; height: number },
): MenuPlace {
  const maxHeight = Math.max(0, view.height - 2 * EDGE)
  const height = Math.min(size.height, maxHeight)
  const under = button.bottom + GAP
  const over = button.top - GAP - height
  const top = under + height <= view.height - EDGE ? under : over >= EDGE ? over : view.height - EDGE - height
  const left = Math.min(button.right - size.width, view.width - EDGE - size.width)
  return { top: Math.max(EDGE, top), left: Math.max(EDGE, left), maxHeight }
}

/** Wraps an item's action: the menu closes, then the action runs. */
export type Choose = (act: () => void) => () => void

const ITEMS = '[role^="menuitem"]:not([disabled])'

/** The one "..." menu of the left pane (projects, plans, sections). Arrow keys, Home and End move, Escape closes and returns to the
 *  button, a press outside closes.
 *
 *  The menu is NOT drawn beside its button: a row sits inside a fold that hides its overflow, inside a list that scrolls, so a menu
 *  there is cut off and painted over by the rows after it. It is portalled to the sidebar's own `<nav>` (so the peeking sidebar
 *  still holds it) and fixed to the window, where `placeMenu` keeps all of it on screen. */
export function RowMenu({
  buttonLabel,
  menuLabel,
  wrapClass = '',
  buttonClass = '',
  menuClass = '',
  children,
}: {
  buttonLabel: string
  menuLabel: string
  wrapClass?: string
  buttonClass?: string
  menuClass?: string
  /** The items, each a `role="menuitem"` (or `menuitemradio`) button. */
  children: (choose: Choose) => ReactNode
}): ReactElement {
  const [open, setOpen] = useState(false)
  const [place, setPlace] = useState<MenuPlace | null>(null)
  const [, setMoved] = useState(0)
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const menuId = useId()
  const placed = open && place !== null

  // measured after every draw while open (the items can change under it: a section made, a project that stopped working)
  useLayoutEffect(() => {
    const b = button.current
    const m = menu.current
    if (!open || !b || !m) {
      if (place !== null) setPlace(null)
      return
    }
    const size = { width: m.offsetWidth, height: m.scrollHeight + m.offsetHeight - m.clientHeight }
    const next = placeMenu(b.getBoundingClientRect(), size, { width: window.innerWidth, height: window.innerHeight })
    if (!place || place.top !== next.top || place.left !== next.left || place.maxHeight !== next.maxHeight) setPlace(next)
  })

  useEffect(() => {
    if (placed) menu.current?.querySelector<HTMLElement>(ITEMS)?.focus({ preventScroll: true })
  }, [placed])

  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent): void => {
      const target = e.target as Node
      if (!menu.current?.contains(target) && !button.current?.contains(target)) setOpen(false)
    }
    // the window or the list moved under the menu: it follows its button, and closes once the button is scrolled out of the list
    const follow = (e: Event): void => {
      if (e.target instanceof Node && menu.current?.contains(e.target)) return // the menu's own scroll; a resize's target is the window
      const b = button.current
      const list = b?.closest('.nav-scroll')?.getBoundingClientRect()
      const at = b?.getBoundingClientRect()
      if (list && at && list.height > 0 && (at.bottom <= list.top || at.top >= list.bottom)) setOpen(false)
      else setMoved((n) => n + 1)
    }
    document.addEventListener('mousedown', away)
    window.addEventListener('scroll', follow, true)
    window.addEventListener('resize', follow)
    return () => {
      document.removeEventListener('mousedown', away)
      window.removeEventListener('scroll', follow, true)
      window.removeEventListener('resize', follow)
    }
  }, [open])

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>): void {
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>(ITEMS) ?? [])
    const at = items.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      button.current?.focus()
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      items[(at + step + items.length) % items.length]?.focus()
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      items[e.key === 'Home' ? 0 : items.length - 1]?.focus()
    } else if (e.key === 'Tab') {
      setOpen(false)
      button.current?.focus() // the menu is drawn elsewhere in the page: Tab goes on from the button, as if it were beside it
    }
  }

  const choose: Choose = (act) => () => {
    setOpen(false)
    act()
  }

  return (
    <div className={`sb-menuwrap ${wrapClass}`.trim()}>
      <button
        ref={button}
        type="button"
        className={`iconbtn sb-more ${buttonClass}`.trim()}
        aria-label={buttonLabel}
        title="More"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setOpen((o) => !o)
        }}
      >
        <Icon name="more" size={16} />
      </button>
      {open &&
        createPortal(
          <div
            ref={menu}
            id={menuId}
            className={`sb-menu ${menuClass}`.trim()}
            role="menu"
            aria-label={menuLabel}
            style={place ?? { top: 0, left: 0 }}
            onKeyDown={onKeyDown}
          >
            {children(choose)}
          </div>,
          button.current?.closest('nav') ?? document.body,
        )}
    </div>
  )
}
