import type { ReactElement, ReactNode } from 'react'
import { useDisclosure } from '../../hooks/useDisclosure'
import { Icon } from '../ui/Icon'
import type { IconName } from '../ui/Icon'

/** One line of a session: a sign, what it is, a quiet word after it. With `children` it opens to them; they are made when it is opened. */
export function OpenLine({ icon, head, sub, bad, title, state, children }: { icon: IconName; head: ReactNode; sub?: ReactNode; bad?: boolean; title?: string; state?: string; children?: () => ReactNode }): ReactElement {
  const d = useDisclosure()
  const words = (
    <>
      <span className="as-chev" aria-hidden="true">
        {children && <Icon name="right" size={14} />}
      </span>
      <span className="k-m as-sign">
        <Icon name={icon} size={14} />
      </span>
      <span className="as-what" title={title}>
        {head}
      </span>
      {sub && <span className={`k-t13 as-sub ${bad ? 'k-bad' : 'k-m'}`}>{sub}</span>}
    </>
  )
  if (!children)
    return (
      <p className="as-line" data-state={state}>
        {words}
      </p>
    )
  return (
    <div className="as-fold" data-state={state} data-open={d.open}>
      <button type="button" className="as-line" {...d.buttonProps}>
        {words}
      </button>
      {d.open && <div {...d.panelProps}>{children()}</div>}
    </div>
  )
}
