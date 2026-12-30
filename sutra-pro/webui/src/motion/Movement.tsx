import type { ReactElement, ReactNode } from 'react'
import { MotionConfig } from 'framer-motion'
import { useMotion } from '../lib/theme'
import { DUR, EASE_OUT } from './transitions'

/** How much of the app moves, and how long a movement takes unless it says so itself: as picked in Settings, Look (without a pick: as the computer asks). `little` keeps a fade and lets nothing slide; `none`
 *  shows every change at once. */
export function Movement({ children }: { children: ReactNode }): ReactElement {
  const motion = useMotion()
  return (
    <MotionConfig reducedMotion={motion === 'all' ? 'never' : 'always'} transition={{ duration: motion === 'none' ? 0 : DUR.base, ease: EASE_OUT }}>
      {children}
    </MotionConfig>
  )
}
