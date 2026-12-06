import { useEffect, useState, type ReactElement, type ReactNode } from 'react'
import { useDisclosure } from '../../hooks/useDisclosure'
import { Fold } from './Fold'
import { Icon } from './Icon'
import '../../styles/ui-disclosure.css'

export interface DisclosureProps {
  title: ReactNode
  /** A glyph before the title. */
  icon?: ReactNode
  /** A count or a short note after the title (tabular figures). */
  meta?: ReactNode
  /** `section` is a heading row; `row` is a compact, indented row inside a list or tree. */
  level?: 'section' | 'row'
  /** Controlled: the caller's own state, which must start `false`. Leave it out and the component keeps its own, starting closed. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** True when this one holds what the person is looking at (the selected note, a search match, the route's team). Opens it
   *  on mount or when it flips to true; never closes it, never opens a sibling. */
  reveal?: boolean
  /** Closed children are not mounted (the default). `false` keeps them mounted but hidden, e.g. a form that must keep its input. */
  lazy?: boolean
  className?: string
  children: ReactNode
}

/** The one disclosure (D530). Closed on mount, always: there is NO `defaultOpen`. The header is a native `<button>`, so Enter and
 *  Space work as the browser defines them; `aria-expanded` and `aria-controls` point at a `role="region"` panel that is always in the DOM (closed: `hidden`, children unmounted when lazy).
 *  Trees (the Vault, the Org list) are built from `useDisclosureSet` + `useTreeNav` instead; this is for sections and rows. */
export function Disclosure({
  title,
  icon,
  meta,
  level = 'section',
  open,
  onOpenChange,
  reveal,
  lazy = true,
  className,
  children,
}: DisclosureProps): ReactElement {
  const own = useDisclosure({ reveal })
  const controlled = open !== undefined
  const isOpen = controlled ? open : own.open

  // A controlled disclosure is the caller's state: a reveal asks the caller to open it.
  useEffect(() => {
    if (controlled && reveal && !open) onOpenChange?.(true)
    // only a change of `reveal` is a reveal; a re-render must not undo the person's own close
  }, [reveal])

  // The region element is ALWAYS in the DOM, so the header's `aria-controls` never points at nothing. Closed it is `hidden`: at
  // once when its children stay mounted (`lazy={false}`), and once the closing tween has ended when they are lazy.
  const [settled, setSettled] = useState(!isOpen)
  useEffect(() => {
    if (isOpen) setSettled(false)
  }, [isOpen])

  const toggle = (): void => {
    const next = !isOpen
    if (!controlled) own.setOpen(next)
    onOpenChange?.(next)
  }

  const panel = (
    <div
      id={own.panelProps.id}
      role="region"
      aria-labelledby={own.panelProps['aria-labelledby']}
      className="ui-disc-panel"
      hidden={lazy ? !isOpen && settled : !isOpen}
    >
      {lazy ? <Fold open={isOpen} onExitComplete={() => setSettled(true)}>{children}</Fold> : children}
    </div>
  )

  return (
    <div className={['ui-disc', `ui-disc-${level}`, className].filter(Boolean).join(' ')} data-open={isOpen ? 'true' : 'false'}>
      <button
        type="button"
        id={own.buttonProps.id}
        className="ui-disc-head"
        aria-expanded={isOpen}
        aria-controls={own.buttonProps['aria-controls']}
        onClick={toggle}
      >
        <span className="ui-disc-chev" aria-hidden="true">
          <Icon name="chevron" size={14} />
        </span>
        {icon !== undefined && <span className="ui-disc-icon">{icon}</span>}
        <span className="ui-disc-title">{title}</span>
        {meta !== undefined && <span className="ui-disc-meta">{meta}</span>}
      </button>
      {panel}
    </div>
  )
}
