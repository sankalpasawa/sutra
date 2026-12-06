import { useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent, ReactElement, ReactNode } from 'react'
import { Icon } from '../../components/ui/Icon'
import '../../styles/team-chat.css'

/** The header's "..." menu button and its popover: closed until clicked, closed again by Escape, a click away or a choice. The team
 *  page and the project page share it; what is inside is the page's own (`children` gets the function that closes it). `onOpen` runs
 *  each time it opens (a page reads what the items need then). */
export function MenuShell({
  disabled = false,
  onOpen,
  children,
}: {
  disabled?: boolean
  onOpen?: () => void
  children: (close: () => void) => ReactNode
}): ReactElement {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const menuId = useId()

  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent): void => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      setOpen(false)
    }
  }

  return (
    <div className="team-menu" ref={root} onKeyDown={onKeyDown}>
      <button
        type="button"
        className="iconbtn team-menu-btn"
        aria-label="More actions"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
        onClick={() => {
          if (!open) onOpen?.()
          setOpen((o) => !o)
        }}
      >
        <Icon name="more" size={16} />
      </button>
      {open && (
        <div id={menuId} className="team-menu-pop" role="menu" aria-label="More actions">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}
