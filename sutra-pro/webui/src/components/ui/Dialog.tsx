import { useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent, ReactElement, ReactNode } from 'react'
import { motion } from 'framer-motion'
import type { MotionStyle } from 'framer-motion'
import { useEnter } from '../../motion/transitions'
import { Button, IconButton } from './Button'
import { FOCUSABLE } from './focusable'
import './dialog.css'

/** The one modal dialog (D571): an overlay with a titled box. Focus moves to the box when it opens and goes back to what had it when it closes; Tab
 *  stays inside; Escape and the close control (the X) both call `onClose`, so the caller decides what "close" means (here: "Not now"). A click on the
 *  dim area does nothing, so a question is never answered by accident. The title is the dialog's accessible name; `children` is the body and `foot` the
 *  actions. `bare` draws neither the title nor the padding, high up on the page (the Find window): there a click on the dim area closes it. */
export function Dialog({ title, onClose, width, foot, bare, children }: { title: string; onClose: () => void; width?: number; foot?: ReactNode; bare?: boolean; children?: ReactNode }): ReactElement {
  const box = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const [opener] = useState(() => document.activeElement) // before a field inside takes the focus for itself

  useEffect(() => {
    if (!box.current?.contains(document.activeElement)) box.current?.focus({ preventScroll: true })
    return () => {
      if (opener instanceof HTMLElement && document.contains(opener)) opener.focus({ preventScroll: true })
    }
  }, [opener])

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
    <motion.div {...useEnter()} className={`dlg-overlay${bare ? ' bare' : ''}`} onKeyDown={onKeyDown} onMouseDown={(e) => bare && e.target === e.currentTarget && onClose()}>
      <motion.div {...useEnter('below')} className="dlg-box" role="dialog" aria-modal="true" {...(bare ? { 'aria-label': title } : { 'aria-labelledby': titleId })} tabIndex={-1} ref={box} style={(width ? { '--dlg-w': `${width}px` } : {}) as MotionStyle}>
        {!bare && (
          <div className="dlg-head">
            <h2 id={titleId} className="dlg-title">
              {title}
            </h2>
            <IconButton icon="x" label="Close" onClick={onClose} />
          </div>
        )}
        {children}
        {foot && <div className="dlg-acts">{foot}</div>}
      </motion.div>
    </motion.div>
  )
}

/** A question before something that cannot be taken back, or that stops work: what happens, then the way out and the act itself. `bad` is an act that takes something away. */
export function Confirm({ title, text, yes, no = 'Cancel', bad, busy, error, onYes, onClose, children }: { title: string; text?: ReactNode; yes: string; no?: string; bad?: boolean; busy?: boolean; error?: string; onYes: () => void; onClose: () => void; children?: ReactNode }): ReactElement {
  return (
    <Dialog
      title={title}
      onClose={onClose}
      foot={
        <>
          <Button look="ghost" onClick={onClose}>
            {no}
          </Button>
          <Button look={bad ? 'bad' : 'primary'} disabled={busy} onClick={onYes}>
            {yes}
          </Button>
        </>
      }
    >
      {text && <p className="dlg-body">{text}</p>}
      {children}
      {error && (
        <p className="k-bad" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  )
}
