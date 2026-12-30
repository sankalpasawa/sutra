import type { ReactElement } from 'react'
import { Face } from '../../components/ui/Face'
import { Icon } from '../../components/ui/Icon'
import type { Caller } from './words'

/** The face of who made a call. A call that the app made for itself has the app's sign. */
export const CallerSign = ({ who, size, live }: { who: Caller; size: number; live?: boolean }): ReactElement =>
  who.face ? (
    <Face kind={who.face} no={who.no} size={size} state={live ? 'work' : 'idle'} />
  ) : (
    <span className="rc-app" style={{ width: size, height: size }} aria-hidden="true">
      <Icon name="box" size={13} />
    </span>
  )
