import type { ReactElement, ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** One line at the foot of the window that says what was just done, with the way back (`children`: the button). */
export const Toast = ({ text, children }: { text: ReactNode; children?: ReactNode }): ReactElement =>
  createPortal(
    <div className="k-toast" role="status">
      <span>{text}</span>
      {children}
    </div>,
    document.body,
  )
