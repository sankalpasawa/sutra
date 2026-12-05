import type { ReactElement } from 'react'
import { Icon } from './Icon'
import type { IconName } from './Icon'

/** An icon with a count badge pinned to its top-right corner (the Attention
 *  bell). The dot is anchored to the glyph, never over it; a count of 0 draws
 *  no dot. Geometry lives in styles/layout.css (.badge-anchor, .badge-dot). */
export function BadgeAnchor({
  icon,
  count,
  label,
  size = 18,
}: {
  icon: IconName
  count: number
  /** What the count counts, for the accessible name: "2 waiting". */
  label?: string
  size?: number
}): ReactElement {
  return (
    <span className="badge-anchor">
      <Icon name={icon} size={size} />
      {count > 0 && (
        <span className="badge-dot" role="img" aria-label={`${count} ${label ?? 'waiting'}`}>
          {count}
        </span>
      )}
    </span>
  )
}
