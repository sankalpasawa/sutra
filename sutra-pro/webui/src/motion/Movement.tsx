import type { ReactElement, ReactNode } from 'react'
import { MotionConfig } from 'framer-motion'
import { useMotion } from '../lib/theme'

/** How much of the app moves, as picked in Settings, Look (without a pick: as the computer asks). `little` keeps a fade and lets nothing slide; `none`
 *  shows every change at once. */
export function Movement({ children }: { children: ReactNode }): ReactElement {
  const motion = useMotion()
  return (
    <MotionConfig reducedMotion={motion === 'all' ? 'never' : 'always'} transition={motion === 'none' ? { duration: 0 } : undefined}>
      {children}
    </MotionConfig>
  )
}
