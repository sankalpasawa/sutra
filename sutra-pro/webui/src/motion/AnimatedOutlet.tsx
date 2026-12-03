import type { ReactElement } from 'react'
import { useLocation, useOutlet } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { pageTransition, pageVariants } from './transitions'

/** Drop-in for <Outlet/> that transitions between routed screens while the shell
 *  (sidebar / ribbon) stays put. Keyed on pathname so every navigation glides
 *  instead of instant-swapping. mode="wait": the old screen leaves before the
 *  new one enters. */
export function AnimatedOutlet(): ReactElement {
  const location = useLocation()
  const outlet = useOutlet()
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={location.pathname}
        className="route-motion"
        variants={pageVariants}
        initial="initial"
        animate="enter"
        exit="exit"
        transition={pageTransition}
      >
        {outlet}
      </motion.div>
    </AnimatePresence>
  )
}
