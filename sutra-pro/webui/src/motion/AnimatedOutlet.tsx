import type { ReactElement } from 'react'
import { useLocation, useOutlet } from 'react-router-dom'
import { motion } from 'framer-motion'
import { useEnter } from './transitions'

/** Drop-in for <Outlet/> that fades each routed screen in while the shell
 *  (the sidebar) stays put. Keyed on pathname: a route change remounts the
 *  wrapper, which plays its enter. */
export function AnimatedOutlet(): ReactElement {
  const location = useLocation()
  const outlet = useOutlet()
  return (
    <motion.div
      key={location.pathname}
      className="route-motion"
      {...useEnter('below')}
    >
      {outlet}
    </motion.div>
  )
}
