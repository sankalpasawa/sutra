import type { ReactElement } from 'react'
import { useLocation } from 'react-router-dom'
import { Sidebar } from './Sidebar'
import { CliSetupGate } from '../setup/CliSetupGate'
import { useNarrow } from '../../lib/theme'
import { AnimatedOutlet } from '../../motion/AnimatedOutlet'

/** The default app frame: the sidebar + animated main pane (a request asks for what it needs when it is sent, screens/start/useGate). A project and the Vault need
 *  the width, so there the sidebar starts as a strip of icons (the owner can still open it, and can switch this off in Settings, Look). */
export function StandardLayout(): ReactElement {
  const { pathname } = useLocation()
  const narrow = useNarrow()
  return (
    <div className="app">
      <Sidebar compact={narrow && /^\/(team|project|vault)(\/|$)/.test(pathname)} />
      <main className="main">
        <AnimatedOutlet />
      </main>
      <CliSetupGate />
    </div>
  )
}
