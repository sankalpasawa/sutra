import { useEffect, useId, useRef } from 'react'
import type { KeyboardEvent, ReactElement, ReactNode } from 'react'
import { Icon } from './Icon'
import './dialog.css'

const FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** The one modal dialog (D571): an overlay with a titled box. Focus moves to the box when it opens and goes back to what had it when it closes; Tab
 *  stays inside; Escape and the close control (the X) both call `onClose`, so the caller decides what "close" means (here: "Not now"). A click on the
 *  dim area does nothing, so a question is never answered by accident. The title is the dialog's accessible name; `children` is the body and the actions. */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }): ReactElement {
  const box = useRef<HTMLDivElement>(null)
  const titleId = useId()

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    box.current?.focus({ preventScroll: true })
    return () => {
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true })
    }
  }, [])

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      e.preventDefault()
      onClose()
      return
    }
    if (e.key !== 'Tab' || !box.current) return
    const items = Array.from(box.current.querySelectorAll<HTMLElement>(FOCUSABLE))
    if (items.length === 0) {
      e.preventDefault()
      return
    }
    const active = document.activeElement
    if (e.shiftKey && (active === items[0] || active === box.current)) {
      e.preventDefault()
      items[items.length - 1].focus()
    } else if (!e.shiftKey && active === items[items.length - 1]) {
      e.preventDefault()
      items[0].focus()
    }
  }

  return (
    <div className="dlg-overlay" onKeyDown={onKeyDown}>
      <div className="dlg-box" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} ref={box}>
        <div className="dlg-head">
          <h2 id={titleId} className="dlg-title">
            {title}
          </h2>
          <button type="button" className="iconbtn" aria-label="Close" onClick={onClose}>
            <Icon name="close" size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}
