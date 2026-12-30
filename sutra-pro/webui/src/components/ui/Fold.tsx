import type { ReactElement, ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useMotion } from '../../lib/theme'
import { DUR, EASE_OUT } from '../../motion/transitions'

/** A body that glides open and shut: a height tween (`DUR.fast`). The children exist only while it is open, so a closed fold
 *  costs nothing. With little or no movement (Settings, Look) there is no tween at all: the global `MotionConfig` drops transforms
 *  but keeps height animations, so this branches itself. */
export function Fold({
  open,
  children,
  className,
  onExitComplete,
}: {
  open: boolean
  children: ReactNode
  className?: string
  /** Called once the closing tween has finished and the children are gone (at once under reduced motion). */
  onExitComplete?: () => void
}): ReactElement {
  const still = useMotion() !== 'all'
  const transition = { duration: still ? 0 : DUR.fast, ease: EASE_OUT }
  return (
    <AnimatePresence initial={false} onExitComplete={onExitComplete}>
      {open && (
        <motion.div
          key="fold"
          className={className}
          style={{ overflow: 'hidden' }}
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={transition}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  )
}
