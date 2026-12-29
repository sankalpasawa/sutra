import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, ReactElement, ReactNode, RefObject } from 'react'
import { createPortal } from 'react-dom'

export interface TriggerProps {
  ref: RefObject<HTMLButtonElement>
  onClick: () => void
  'aria-haspopup': 'menu' | 'dialog'
  'aria-expanded': boolean
}

const EDGE = 8
const GAP = 4

/** A button with a small window of its own (choices, a few settings, a menu). `trigger` draws the button and spreads what it is given on it.
 *  The window lies over everything: below its button, above it when there is no room below, or beside it (`side`). Escape and a press outside
 *  close it, and Escape gives the focus back to the button. */
export function Popover({
  label,
  role = 'dialog',
  width = 240,
  align = 'end',
  side,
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
  className?: string
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void
  trigger: (p: TriggerProps) => ReactElement
  /** `close(true)` also gives the focus back to the button. */
  children: (close: (back?: boolean) => void) => ReactNode
}): ReactElement {
  const button = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState<CSSProperties>({ left: 0, top: 0 })

  const close = (back = false): void => {
    setOpen(false)
    if (back) button.current?.focus()
  }

  useLayoutEffect(() => {
    if (!open || !button.current || !box.current) return
    const b = button.current.getBoundingClientRect()
    const h = box.current.offsetHeight
    const fit = (left: number): number => Math.max(EDGE, Math.min(left, window.innerWidth - width - EDGE))
    if (side) setAt({ left: fit(b.right + GAP), top: Math.max(EDGE, Math.min(b.top, window.innerHeight - h - EDGE)) })
    else {
      const left = fit(align === 'end' ? b.right - width : b.left)
      const above = b.bottom + GAP + h > window.innerHeight - EDGE && b.top - GAP - h > EDGE
      setAt(above ? { left, bottom: window.innerHeight - b.top + GAP } : { left, top: b.bottom + GAP })
    }
    const first = box.current.querySelector<HTMLElement>('[data-first], [role^="menuitem"]:not([aria-disabled="true"]), input:not([disabled]), textarea, select, button, a[href]')
    ;(first ?? box.current).focus({ preventScroll: true })
  }, [open, align, side, width])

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
          <div
            ref={box}
            className={`k-mn ${className}`}
            role={role}
            aria-label={label}
            tabIndex={-1}
            style={{ width, ...at }}
            onKeyDown={(e) => {
              onKeyDown?.(e)
              if (e.key === 'Escape' && !e.isPropagationStopped()) {
                e.stopPropagation()
                close(true)
              }
            }}
          >
            {children(close)}
          </div>,
          document.body,
        )}
    </>
  )
}
