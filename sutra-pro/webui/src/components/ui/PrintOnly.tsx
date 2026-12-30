import type { ReactElement } from 'react'
import { createPortal } from 'react-dom'
import { Markdown } from '../chat/markdown'
import '../../styles/print.css'

/** A paper as a printer gets it: only its words, in black on white, and nothing of the app around them. On the screen it is not there. */
export const PrintOnly = ({ text }: { text: string }): ReactElement =>
  createPortal(
    <div className="print-only" aria-hidden="true">
      <Markdown className="md-doc" text={text} />
    </div>,
    document.body,
  )
