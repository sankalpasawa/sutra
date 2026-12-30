import { useEffect, useRef, useState } from 'react'
import type { HTMLAttributes, ReactElement, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Button } from './Button'

/** How long a thing can be taken back (the owner's decision: 10 seconds). */
export const UNDO_MS = 10_000
const TICK_MS = 250
/** In a field Control Z takes back what was typed. */
const TYPING = 'input, textarea, select, [contenteditable="true"]'

/** One line at the foot of the window that says what was just done. */
export const Toast = ({ text, children, ...rest }: { text: ReactNode; children?: ReactNode } & HTMLAttributes<HTMLDivElement>): ReactElement =>
  createPortal(
    <div className="k-toast" role="status" {...rest}>
      <span>{text}</span>
      {children}
    </div>,
    document.body,
  )

/** A line that stays until you close it: what a press came to when nothing else on the page shows it. With `role="alert"` for a press that was refused. */
export const Note = ({ text, onClose, ...rest }: { text: string; onClose: () => void } & HTMLAttributes<HTMLDivElement>): ReactElement | null =>
  text === '' ? null : (
    <Toast text={text} {...rest}>
      <Button small look="ghost" onClick={onClose}>
        Close
      </Button>
    </Toast>
  )

/** The line after something was moved, put away or deleted: while it stands there, the button or Control Z takes it back. The time waits while the pointer
 *  or the keyboard is on the line; then `onGone`. Give it a `key` of what was done, so that the next one has its whole time. */
export function UndoToast({ text, onUndo, onGone }: { text: string; onUndo: () => void; onGone: () => void }): ReactElement | null {
  const [left, setLeft] = useState(UNDO_MS)
  const held = useRef(false)
  const act = useRef({ onUndo, onGone })
  act.current = { onUndo, onGone }
  const over = left <= 0
  useEffect(() => {
    if (over) return act.current.onGone()
    let at = Date.now()
    const tick = setInterval(() => {
      const past = Date.now() - at
      at += past
      if (!held.current) setLeft((ms) => ms - past)
    }, TICK_MS)
    const onKey = (e: KeyboardEvent): void => {
      if (e.key.toLowerCase() !== 'z' || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.defaultPrevented) return
      if (e.target instanceof HTMLElement && e.target.closest(TYPING)) return
      e.preventDefault()
      act.current.onUndo()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      clearInterval(tick)
      window.removeEventListener('keydown', onKey)
    }
  }, [over])
  if (over) return null
  const hold = (on: boolean) => (): void => {
    held.current = on
  }
  return (
    <Toast text={text} onPointerEnter={hold(true)} onPointerLeave={hold(false)} onFocus={hold(true)} onBlur={hold(false)}>
      <Button title="Control Z takes it back too" aria-keyshortcuts="Control+Z" onClick={onUndo}>
        Undo
      </Button>
      <span className="k-toast-left" aria-hidden="true">
        {Math.ceil(left / 1000)} s
      </span>
    </Toast>
  )
}
