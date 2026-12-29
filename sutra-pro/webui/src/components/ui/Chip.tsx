import { forwardRef } from 'react'
import type { ButtonHTMLAttributes, ReactElement } from 'react'
import { Icon } from './Icon'
import type { IconName } from './Icon'

/** A choice of the box a request is written in: what it is now, and a menu behind it. */
export const Chip = forwardRef<HTMLButtonElement, { icon: IconName; children: string } & ButtonHTMLAttributes<HTMLButtonElement>>(function Chip({ icon, children, ...rest }, ref): ReactElement {
  return (
    <button ref={ref} type="button" className="chip" {...rest}>
      <Icon name={icon} size={14} />
      <span className="k-ell">{children}</span>
      <Icon name="down" size={12} />
    </button>
  )
})
