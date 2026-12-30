import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactElement, ReactNode, RefObject } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'framer-motion'
import type { MotionStyle } from 'framer-motion'
import { useEnter } from '../../motion/transitions'
import { FOCUSABLE } from './focusable'

export interface TriggerProps {
  ref: RefObject<HTMLButtonElement>
  onClick: () => void
  'aria-haspopup': 'menu' | 'dialog'
  'aria-expanded': boolean
}

const EDGE = 8
const GAP = 4
const MOST_HIGH = 640

/** A button with a small window of its own (choices, a few settings, a menu). `trigger` draws the button and spreads what it is given on it.
 *  The window lies over everything: below its button, above it when there is more room, or beside it (`side`), and it scrolls when it is higher than
 *  that room. It does not reach past the right edge of what `within` names. Escape and a press outside close it, and Escape gives the focus back to the
 *  button. So does Tab past its last control: the page goes on after the button. */
export function Popover({
  label,
  role = 'dialog',
  width = 240,
  align = 'end',
  side,
  within,
  className = '',
  onKeyDown,
  trigger,
  children,
}: {
  label: string
  role?: 'dialog' | 'menu'
  width?: number
  align?: 'start' | 'end'
  side?: boolean
  /** A selector of something around the button. */
  within?: string
  className?: string
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void
  trigger: (p: TriggerProps) => ReactElement
  /** `close(true)` also gives the focus back to the button. */
  children: (close: (back?: boolean) => void) => ReactNode
}): ReactElement {
  const button = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const enter = useEnter() // it only fades: its place, and that of a second menu, are measured while it comes in
  const [at, setAt] = useState<MotionStyle>({ left: 0, top: 0 })

  const close = (back = false): void => {
    setOpen(false)
    if (back) button.current?.focus()
  }

  const tab = (e: KeyboardEvent): void => {
    const all = Array.from(box.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])
    const at = all.indexOf(document.activeElement as HTMLElement)
    if (e.shiftKey ? at > 0 : at >= 0 && at < all.length - 1) return
    if (e.shiftKey) e.preventDefault() // back from the first one is the button itself
    close(true)
  }

  useLayoutEffect(() => {
    if (!open || !button.current || !box.current) return
    const b = button.current.getBoundingClientRect()
    const h = box.current.offsetHeight
    const right = (within && button.current.closest(within)?.getBoundingClientRect().right) || window.innerWidth - EDGE
    const fit = (left: number): number => Math.max(EDGE, Math.min(left, right - width))
    if (side) setAt({ left: fit(b.right + GAP), top: Math.max(EDGE, Math.min(b.top, window.innerHeight - h - EDGE)) })
    else {
      const left = fit(align === 'end' ? b.right - width : b.left)
      const below = window.innerHeight - EDGE - b.bottom - GAP
      const above = b.top - GAP - EDGE
      const up = h > below && above > below
      setAt({ left, maxHeight: Math.min(MOST_HIGH, up ? above : below), ...(up ? { bottom: window.innerHeight - b.top + GAP } : { top: b.bottom + GAP }) })
    }
    const first = box.current.querySelector<HTMLElement>('[data-first], [role^="menuitem"]:not([aria-disabled="true"]), input:not([disabled]), textarea, select, button, a[href]')
    ;(first ?? box.current).focus({ preventScroll: true })
  }, [open, align, side, width, within])

  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent): void => {
      if (e.target instanceof Node && !box.current?.contains(e.target) && !button.current?.contains(e.target)) setOpen(false)
    }
    const away = (): void => setOpen(false)
    document.addEventListener('pointerdown', outside)
    window.addEventListener('resize', away)
    return () => {
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('resize', away)
    }
  }, [open])

  return (
    <>
      {trigger({ ref: button, onClick: () => setOpen((o) => !o), 'aria-haspopup': role, 'aria-expanded': open })}
      {open &&
        createPortal(
          <motion.div
            {...enter}
            ref={box}
            className={`k-mn ${className}`}
            role={role}
            aria-label={label}
            tabIndex={-1}
            style={{ width, ...at }}
            onKeyDown={(e) => {
              onKeyDown?.(e)
              if (e.isPropagationStopped()) return
              if (e.key === 'Tab') tab(e)
              else if (e.key === 'Escape') {
                e.stopPropagation()
                close(true)
              }
            }}
          >
            {children(close)}
          </motion.div>,
          document.body,
        )}
    </>
  )
}
