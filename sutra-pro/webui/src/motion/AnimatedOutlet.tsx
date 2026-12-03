import type { ReactElement } from 'react'
import { useLocation, useOutlet } from 'react-router-dom'
import { motion } from 'framer-motion'
import { DUR, EASE_OUT } from './transitions'

/** Drop-in for <Outlet/> that fades each routed screen in while the shell
 *  (sidebar / ribbon) stays put. Keyed on pathname: a route change remounts the
 *  wrapper, which plays its enter. We deliberately use enter-only (no
 *  AnimatePresence "wait" exit) because "wait" can stall and blank the app when
 *  the user navigates faster than an exit completes — reliability over a leave
 *  animation. Reduced motion keeps the opacity fade and drops the rise. */
export function AnimatedOutlet(): ReactElement {
  const location = useLocation()
  const outlet = useOutlet()
  return (
    <motion.div
      key={location.pathname}
      className="route-motion"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: DUR.base, ease: EASE_OUT }}
    >
      {outlet}
    </motion.div>
  )
}
