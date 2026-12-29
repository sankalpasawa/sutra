import { forwardRef } from 'react'
import type { ButtonHTMLAttributes, ReactElement, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from './Icon'
import type { IconName } from './Icon'

/** `primary` is the one blue button of a page; `outline` is every other thing to press; `ghost` has no frame; `bad` takes something away. */
export type Look = 'outline' | 'primary' | 'ghost' | 'bad'
interface Shape {
  look?: Look
  icon?: IconName
  /** An icon after the words. */
  end?: IconName
  small?: boolean
  /** Pressed: its menu or panel is open. */
  on?: boolean
}
const classOf = ({ look = 'outline', small, on }: Shape, more = ''): string => ['btn', look === 'outline' ? '' : look, small ? 'sm' : '', on ? 'on' : '', more].filter(Boolean).join(' ')
const inside = ({ icon, end }: Shape, children: ReactNode): ReactElement => (
  <>
    {icon && <Icon name={icon} size={14} />}
    {children}
    {end && <Icon name={end} size={14} />}
  </>
)

export const Button = forwardRef<HTMLButtonElement, Shape & ButtonHTMLAttributes<HTMLButtonElement>>(function Button({ look, icon, end, small, on, className, children, ...rest }, ref) {
  return (
    <button ref={ref} type="button" className={classOf({ look, small, on }, className)} {...rest}>
      {inside({ icon, end }, children)}
    </button>
  )
})

/** A button that opens another page of the app. */
export function LinkButton({ to, look, icon, end, small, className, children, title }: Shape & { to: string; className?: string; children: ReactNode; title?: string }): ReactElement {
  return (
    <Link to={to} className={classOf({ look, small }, className)} title={title}>
      {inside({ icon, end }, children)}
    </Link>
  )
}

/** A button that is only an icon: `label` is its name, for a screen reader and on hover. */
export const IconButton = forwardRef<HTMLButtonElement, { icon: IconName; label: string; small?: boolean; on?: boolean; size?: number } & ButtonHTMLAttributes<HTMLButtonElement>>(function IconButton(
  { icon, label, small, on, size, className, title, ...rest },
  ref,
) {
  return (
    <button ref={ref} type="button" className={['iconbtn', small ? 'sm' : '', on ? 'on' : '', className].filter(Boolean).join(' ')} aria-label={label} title={title ?? label} {...rest}>
      <Icon name={icon} size={size ?? (small ? 14 : 16)} />
    </button>
  )
})
