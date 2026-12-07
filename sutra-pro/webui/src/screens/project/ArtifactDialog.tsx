import { useEffect, useRef } from 'react'
import type { KeyboardEvent, ReactElement } from 'react'
import type { FileResult } from '../../api/auditScores'
import { Icon } from '../../components/ui/Icon'
import { FileView } from '../team/FileView'
import { FileChip } from './AuditScores'
import './agent-record.css'

const FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** One file a step made, opened in the shared viewer (`team/FileView` -> `components/ui/FileBody`: a page in a sandboxed frame, a picture as its bytes,
 *  text, code, a table, JSON and Markdown in the app). Esc closes it, Tab stays inside, and focus goes back to what opened it. The bar over it carries the
 *  result Audit wrote for the file (`result`, from `GET /api/audit-scores`) when the caller has one. */
export function ArtifactDialog({
  dept,
  run,
  file,
  title,
  result = null,
  onClose,
}: {
  dept: string
  run?: string
  file: string
  title: string
  result?: FileResult | null
  onClose: () => void
}): ReactElement {
  const panelRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const returnTo = document.activeElement as HTMLElement | null
    const first = panelRef.current?.querySelector<HTMLElement>(FOCUSABLE)
    ;(first ?? panelRef.current)?.focus()
    return () => returnTo?.focus?.()
  }, [])

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
      return
    }
    if (e.key !== 'Tab' || !panelRef.current) return
    const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE))
    if (items.length === 0) return
    const active = document.activeElement
    if (e.shiftKey && active === items[0]) {
      e.preventDefault()
      items[items.length - 1].focus()
    } else if (!e.shiftKey && active === items[items.length - 1]) {
      e.preventDefault()
      items[0].focus()
    }
  }

  return (
    <div className="as-overlay" onMouseDown={onClose}>
      <aside className="ar-file-dialog" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={panelRef} onKeyDown={onKeyDown} onMouseDown={(e) => e.stopPropagation()}>
        <div className="ar-file-head">
          <h2 className="ar-file-title trunc" title={title}>
            {title}
          </h2>
          <FileChip result={result} />
          <button type="button" className="iconbtn" aria-label="Close the file" onClick={onClose}>
            <Icon name="close" size={16} />
          </button>
        </div>
        <div className="ar-file-body">
          <FileView dept={dept} run={run || undefined} file={file} />
        </div>
      </aside>
    </div>
  )
}
